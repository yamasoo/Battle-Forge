"""Offline exports: single-file HTML, static ZIP, portable folder ZIP and the preflight check."""

from __future__ import annotations

import base64
import html as html_lib
import io
import json
import re
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path
from typing import Any

from fastapi import HTTPException

from .security import _is_within
from .media import _detect_audio_mime, _detect_shared_mime, _resolve_as_target_url, _resolve_local_bgm_file, _resolve_shared_asset_file
from .config import ALLOWED_LOOPBACK_HOSTS, _BUILTIN_PREFIXES
from . import config as cfg


_ASSET_REF_RE = re.compile(r"""(?:src|href)=["'](\./assets/[^"']+)["']""")


_SCRIPT_MODULE_RE = re.compile(
    r"""<script\s+type=["']module["'][^>]*\bsrc=["'](\./assets/[^"']+\.js)["'][^>]*></script>"""
)


_PRELOAD_RE = re.compile(
    r"""<link\s+rel=["']modulepreload["'][^>]*\bhref=["'](\./assets/[^"']+\.js)["'][^>]*>"""
)


_STYLESHEET_RE = re.compile(
    r"""<link\s+rel=["']stylesheet["'][^>]*\bhref=["'](\./assets/[^"']+\.css)["'][^>]*>"""
)


def _safe_json_for_script(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False).replace("</", "<\\/")


def _resolve_dist_asset(rel_ref: str) -> Path:
    rel = rel_ref.lstrip("./")
    if "studio" in Path(rel).name.lower():
        raise HTTPException(status_code=500, detail="Refused to bundle Studio asset into Runtime export.")
    path = (cfg.DIST_DIR / rel).resolve()
    if not _is_within(path, cfg.DIST_DIR) or not path.is_file():
        raise HTTPException(status_code=503, detail=f"Missing built Runtime asset: {rel}")
    return path


def _inline_local_as_audio_assets(pack: dict[str, Any], max_bytes: int = 30 * 1024 * 1024) -> dict[str, Any]:
    """For offline HTML/ZIP export, inline local Audio Studio proxy URLs into data: URIs when reachable."""
    assets = pack.get("assets")
    if not isinstance(assets, dict) or not assets:
        return pack
    needs_copy = any(
        isinstance(a, dict)
        and isinstance(a.get("uri"), str)
        and (
            a["uri"].startswith("./api/integrations/as-audio?")
            or a["uri"].startswith("./api/local-bgm/file?")
            or a["uri"].startswith("./api/shared-assets/file?")
        )
        for a in assets.values()
    )
    if not needs_copy:
        return pack

    cloned = json.loads(json.dumps(pack))
    cloned_assets = cloned.get("assets") or {}
    for asset in cloned_assets.values():
        if not isinstance(asset, dict):
            continue
        uri = str(asset.get("uri") or "")
        if uri.startswith("./api/shared-assets/file?"):
            parsed = urllib.parse.urlparse(uri)
            qs = urllib.parse.parse_qs(parsed.query)
            rel = (qs.get("path") or [""])[0]
            if not rel:
                continue
            try:
                fp = _resolve_shared_asset_file(rel)
                raw = fp.read_bytes()
                if len(raw) > max_bytes:
                    continue
                mime = _detect_shared_mime(raw, fp.name)
                b64 = base64.b64encode(raw).decode("ascii")
                asset["uri"] = f"data:{mime};base64,{b64}"
                asset["mimeType"] = mime
                asset["source"] = "inline"
            except Exception:
                continue
            continue
        if uri.startswith("./api/local-bgm/file?"):
            parsed = urllib.parse.urlparse(uri)
            qs = urllib.parse.parse_qs(parsed.query)
            rel = (qs.get("path") or [""])[0]
            if not rel:
                continue
            try:
                fp = _resolve_local_bgm_file(rel)
                raw = fp.read_bytes()
                if len(raw) > max_bytes:
                    continue
                mime = _detect_audio_mime(raw, fp.name, None)
                b64 = base64.b64encode(raw).decode("ascii")
                asset["uri"] = f"data:{mime};base64,{b64}"
                asset["mimeType"] = mime
                asset["source"] = "inline"
            except Exception:
                continue
            continue
        if not uri.startswith("./api/integrations/as-audio?"):
            continue
        parsed = urllib.parse.urlparse(uri)
        qs = urllib.parse.parse_qs(parsed.query)
        base = (qs.get("base") or [""])[0]
        path = (qs.get("path") or [""])[0]
        if not base or not path:
            continue
        try:
            target = _resolve_as_target_url(base, path)
            with urllib.request.urlopen(target, timeout=15.0) as resp:
                raw = resp.read(max_bytes + 1)
                if len(raw) > max_bytes:
                    continue
                mime = _detect_audio_mime(raw, target, resp.headers.get("Content-Type"))
                b64 = base64.b64encode(raw).decode("ascii")
                asset["uri"] = f"data:{mime};base64,{b64}"
                asset["mimeType"] = mime
                asset["source"] = "inline"
        except Exception:
            continue
    return cloned


def _inline_local_uri(uri: str, max_bytes: int = 30 * 1024 * 1024) -> str | None:
    """A data: URI for a shared-library file, a local BGM file or an Audio Studio song, else None."""
    try:
        parsed = urllib.parse.urlparse(uri)
        qs = urllib.parse.parse_qs(parsed.query)
        if uri.startswith("./api/shared-assets/file?"):
            fp = _resolve_shared_asset_file((qs.get("path") or [""])[0])
            raw = fp.read_bytes()
            mime = _detect_shared_mime(raw, fp.name)
        elif uri.startswith("./api/local-bgm/file?"):
            fp = _resolve_local_bgm_file((qs.get("path") or [""])[0])
            raw = fp.read_bytes()
            mime = _detect_audio_mime(raw, fp.name, None)
        elif uri.startswith("./api/integrations/as-audio?"):
            base = (qs.get("base") or [""])[0]
            path = (qs.get("path") or [""])[0]
            if not base or not path:
                return None
            target = _resolve_as_target_url(base, path)
            with urllib.request.urlopen(target, timeout=15.0) as resp:
                raw = resp.read(max_bytes + 1)
                mime = _detect_audio_mime(raw, target, resp.headers.get("Content-Type"))
        else:
            return None
    except Exception:
        return None
    if len(raw) > max_bytes:
        return None
    return f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}"


def inline_local_strings(obj: Any) -> Any:
    """Embed every shared-library / local BGM / Audio Studio file a bundle points at (any field)."""
    cache: dict[str, str] = {}

    def _swap(value: str) -> str:
        if not value.startswith(("./api/shared-assets/file?", "./api/local-bgm/file?", "./api/integrations/as-audio?")):
            return value
        if value not in cache:
            cache[value] = _inline_local_uri(value) or value
        return cache[value]

    return _walk_strings(obj, _swap)


def _builtin_rel(uri: str) -> str | None:
    """Return `builtin/...` sub-path for a bundled built-in asset URI, else None."""
    clean = uri.split("?", 1)[0].split("#", 1)[0]
    for prefix in _BUILTIN_PREFIXES:
        if clean.startswith(prefix):
            return "builtin/" + urllib.parse.unquote(clean[len(prefix):])
    return None


LFS_POINTER_PREFIX = b"version https://git-lfs.github.com/spec/"


def is_lfs_pointer(path: Path) -> bool:
    """True when `path` is a Git LFS pointer (a ~130-byte text stub), not the real file.

    That happens when the repository was cloned without git-lfs installed; the real image or
    MP3 then has to be fetched with `git lfs pull`.
    """
    try:
        if path.stat().st_size > 1024:
            return False
        with path.open("rb") as fh:
            return fh.read(len(LFS_POINTER_PREFIX)) == LFS_POINTER_PREFIX
    except OSError:
        return False


def _resolve_builtin_file(rel: str) -> Path | None:
    """Find a built-in asset in dist/assets (after build) or public/assets (source).

    LFS pointer stubs are treated as missing, so exports report them instead of shipping a
    broken image.
    """
    for base in (cfg.DIST_DIR / "assets", cfg.PUBLIC_DIR / "assets"):
        target = (base / rel).resolve()
        if _is_within(target, base) and target.is_file() and not is_lfs_pointer(target):
            return target
    return None


def count_lfs_pointers(root: Path | None = None) -> int:
    """How many built-in assets are still LFS pointers (0 when everything is downloaded)."""
    base = root or (cfg.PUBLIC_DIR / "assets" / "builtin")
    if not base.is_dir():
        return 0
    return sum(1 for p in base.rglob("*") if p.is_file() and p.suffix.lower() in {".png", ".mp3"} and is_lfs_pointer(p))


def _walk_strings(obj: Any, fn) -> Any:
    """Return a copy of `obj` with every string passed through `fn`."""
    if isinstance(obj, dict):
        return {k: _walk_strings(v, fn) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_walk_strings(v, fn) for v in obj]
    if isinstance(obj, str):
        return fn(obj)
    return obj


def collect_builtin_asset_refs(pack: dict[str, Any]) -> dict[str, Path]:
    """Map every built-in asset sub-path the pack references to its file on disk."""
    found: dict[str, Path] = {}

    def _visit(value: str) -> str:
        rel = _builtin_rel(value)
        if rel and rel not in found:
            fp = _resolve_builtin_file(rel)
            if fp is not None:
                found[rel] = fp
        return value

    _walk_strings(pack, _visit)
    return found


def _mime_for_builtin(fp: Path, raw: bytes) -> str:
    suffix = fp.suffix.lower()
    if suffix in {".png", ".jpg", ".jpeg", ".webp", ".svg"}:
        return _detect_shared_mime(raw, fp.name)
    return _detect_audio_mime(raw, fp.name, None)


def inline_builtin_assets(pack: dict[str, Any], max_bytes: int = 30 * 1024 * 1024) -> dict[str, Any]:
    """Replace built-in asset URIs with data: URIs so a single-file HTML plays from file://."""
    refs = collect_builtin_asset_refs(pack)
    if not refs:
        return pack
    cache: dict[str, str] = {}

    def _swap(value: str) -> str:
        rel = _builtin_rel(value)
        if not rel or rel not in refs:
            return value
        if rel not in cache:
            fp = refs[rel]
            raw = fp.read_bytes()
            if len(raw) > max_bytes:
                return value
            cache[rel] = f"data:{_mime_for_builtin(fp, raw)};base64,{base64.b64encode(raw).decode('ascii')}"
        return cache[rel]

    return _walk_strings(pack, _swap)


def export_preflight(pack: dict[str, Any]) -> dict[str, Any]:
    """Look at every asset URL in `pack` before exporting and say what will (not) make it.

    Returns an estimate of the inlined size plus lists of references that will be missing in
    the exported game: built-in files that do not exist, Studio-only URLs whose file is gone,
    Audio Studio streams (need that service running), and external web links (need internet).
    """
    seen: set[str] = set()
    report: dict[str, Any] = {
        "estimatedBytes": 0,
        "inlined": 0,
        "missing": [],
        "needsService": [],
        "external": [],
        "localOnlyStripped": 0,
    }

    def _add_size(n: int) -> None:
        report["estimatedBytes"] += n * 4 // 3  # base64 in the single-file HTML

    def _visit(value: str) -> str:
        if value in seen:
            return value
        seen.add(value)
        rel = _builtin_rel(value)
        if rel:
            fp = _resolve_builtin_file(rel)
            if fp is None:
                report["missing"].append(value)
            else:
                report["inlined"] += 1
                _add_size(fp.stat().st_size)
            return value
        for prefix, resolver in (
            ("./api/shared-assets/file?", _resolve_shared_asset_file),
            ("./api/local-bgm/file?", _resolve_local_bgm_file),
        ):
            if value.startswith(prefix):
                path = (urllib.parse.parse_qs(urllib.parse.urlparse(value).query).get("path") or [""])[0]
                try:
                    fp = resolver(path)
                    report["inlined"] += 1
                    _add_size(fp.stat().st_size)
                except HTTPException:
                    report["missing"].append(value)
                return value
        if value.startswith("./api/integrations/as-audio?"):
            report["needsService"].append(value)
        elif value.startswith("data:") and ";base64," in value[:80]:
            report["inlined"] += 1
            report["estimatedBytes"] += len(value)
        elif re.match(r"^https?://", value):
            host = (urllib.parse.urlparse(value).hostname or "").lower()
            if host not in ALLOWED_LOOPBACK_HOSTS:
                report["external"].append(value)
            else:
                report["missing"].append(value)  # another local server: not reachable for players
        return value

    assets = pack.get("assets") if isinstance(pack.get("assets"), dict) else {}
    for a in (assets or {}).values():
        if isinstance(a, dict) and isinstance(a.get("uri"), str):
            _visit(a["uri"])
    strat = pack.get("strategic") if isinstance(pack.get("strategic"), dict) else None
    for a in (strat or {}).get("assets") or []:
        if not isinstance(a, dict):
            continue
        if a.get("localOnly"):
            report["localOnlyStripped"] += 1
        elif isinstance(a.get("path"), str):
            _visit(a["path"])
    # Built-in references can also appear outside `assets` (e.g. presets); count those too.
    _walk_strings(pack, lambda v: _visit(v) if _builtin_rel(v) else v)
    report["estimatedBytes"] += len(json.dumps(pack, ensure_ascii=False).encode("utf-8"))
    return report


def _rewrite_chunk_refs(js_text: str, data_uris: dict[str, str]) -> str:
    for spec, data_uri in data_uris.items():
        js_text = js_text.replace(f'"{spec}"', f'"{data_uri}"').replace(f"'{spec}'", f"'{data_uri}'")
    return js_text


def _chunk_data_uris(chunk_paths: dict[str, Path]) -> dict[str, str]:
    """data: URLs for every chunk, keyed by "./name.js" and "./assets/name.js", with chunk-to-chunk imports inlined."""
    texts = {name: p.read_text(encoding="utf-8") for name, p in chunk_paths.items()}
    done: dict[str, str] = {}
    visiting: set[str] = set()

    def deps(name: str) -> list[str]:
        t = texts[name]
        return [o for o in texts if o != name and (f'"./{o}"' in t or f"'./{o}'" in t)]

    def build(name: str) -> None:
        if name in done:
            return
        if name in visiting:
            raise HTTPException(status_code=500, detail=f"Circular chunk imports around {name}; cannot inline.")
        visiting.add(name)
        for d in deps(name):
            build(d)
        refs = {f"./{d}": done[d] for d in deps(name)}
        b64 = base64.b64encode(_rewrite_chunk_refs(texts[name], refs).encode("utf-8")).decode("ascii")
        done[name] = f"data:text/javascript;base64,{b64}"
        visiting.discard(name)

    for name in texts:
        build(name)
    out: dict[str, str] = {}
    for name, uri in done.items():
        out[f"./{name}"] = uri
        out[f"./assets/{name}"] = uri
    return out


def _inline_dist_page(entry: str, inject_head: str, title: str) -> str:
    """Inline a built dist page (its CSS and JS chunks) into one file:// HTML, injecting a script in <head>."""
    index_path = cfg.DIST_DIR / entry
    if not index_path.is_file():
        raise HTTPException(status_code=503, detail=f"dist/{entry} not found. Run npm.cmd run build first.")
    html = index_path.read_text(encoding="utf-8")

    # 1. Inline stylesheets referenced by the page
    def _inline_css(match: re.Match[str]) -> str:
        css_path = _resolve_dist_asset(match.group(1))
        css_text = css_path.read_text(encoding="utf-8").replace("</style", "<\\/style")
        return f"<style>\n{css_text}\n</style>"

    html = _STYLESHEET_RE.sub(_inline_css, html)

    # 2. Collect modulepreload dependency chunks as base64 data: URLs. Chunks can import each
    #    other, so each chunk's own imports are rewritten first (dependencies before dependants).
    chunk_paths: dict[str, Path] = {}

    def _collect_preload(match: re.Match[str]) -> str:
        js_path = _resolve_dist_asset(match.group(1))
        chunk_paths[js_path.name] = js_path
        return ""

    html = _PRELOAD_RE.sub(_collect_preload, html)
    chunk_data_uris = _chunk_data_uris(chunk_paths)

    # 3. Extract & inline entry module script, directly rewriting relative chunk imports to data: URLs
    #    (avoids file:// CORS & importmap ordering issues completely)
    entry_scripts: list[str] = []

    def _extract_entry(match: re.Match[str]) -> str:
        js_path = _resolve_dist_asset(match.group(1))
        js_text = _rewrite_chunk_refs(js_path.read_text(encoding="utf-8"), chunk_data_uris)
        js_text = js_text.replace("</script", "<\\/script")
        entry_scripts.append(f'<script type="module">\n{js_text}\n</script>')
        return ""

    html = _SCRIPT_MODULE_RE.sub(_extract_entry, html)

    # 4. Inject data in <head>, and place inline module script before </body> so the page's elements exist
    if "</head>" in html:
        html = html.replace("</head>", f"{inject_head}</head>", 1)
    else:
        html = inject_head + html

    joined_scripts = "\n".join(entry_scripts)
    if "</body>" in html:
        html = html.replace("</body>", f"{joined_scripts}\n</body>", 1)
    else:
        html = html + "\n" + joined_scripts

    safe_title = html_lib.escape(title, quote=True)
    html = re.sub(r"<title>.*?</title>", lambda _m: f"<title>{safe_title}</title>", html, count=1, flags=re.S)
    return html


def build_single_file_html(pack: dict[str, Any]) -> str:
    """Inline pure-Runtime dist/index.html + CSS + JS chunks + embedded pack into one double-clickable file:// HTML."""
    export_pack = inline_builtin_assets(_inline_local_as_audio_assets(pack))
    pack_script = f'<script>window.__BF_EMBEDDED_PACK__ = {_safe_json_for_script(export_pack)};</script>\n'
    campaigns = pack.get("campaigns") or []
    camp_title = campaigns[0].get("title") if campaigns and isinstance(campaigns[0], dict) else None
    title = str(camp_title or pack.get("rules", {}).get("title") or "Battle-Forge")
    return _inline_dist_page("index.html", pack_script, title)


# Play pages for the 三國 and 戰棋 lines, keyed by the kind a workshop exports.
GAME_PAGES = {"rtk": "campaignlab.html", "srpg": "srpg.html"}


def build_game_html(kind: str, bundle: dict[str, Any], title: str | None = None) -> str:
    """One double-clickable HTML that plays a 群雄劇本工坊 scenario (rtk) or a 戰棋工坊 work (srpg)."""
    entry = GAME_PAGES.get(kind)
    if not entry:
        raise HTTPException(status_code=400, detail=f"Unknown game kind: {kind}")
    if not isinstance(bundle, dict) or not bundle:
        raise HTTPException(status_code=400, detail="Missing game bundle.")
    game = {"kind": kind, "bundle": inline_builtin_assets(inline_local_strings(bundle))}
    script = f'<script>window.__BF_EMBEDDED_GAME__ = {_safe_json_for_script(game)};</script>\n'
    name = title or bundle.get("name") or "Battle-Forge"
    return _inline_dist_page(entry, script, str(name))


def build_offline_runtime_zip(pack: dict[str, Any]) -> bytes:
    """Bundle standalone double-clickable index.html + pack.json into an offline ZIP (no Studio code)."""
    standalone_html = build_single_file_html(pack)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("index.html", standalone_html.encode("utf-8"))
        zf.writestr("pack.json", json.dumps(pack, ensure_ascii=False, indent=2).encode("utf-8"))
        zf.writestr(
            "README-PLAY.txt",
            (
                "Battle-Forge Offline Runtime Package\n"
                "====================================\n"
                "1. This package contains only the standalone Runtime (no Studio editor or API keys).\n"
                "2. Unzip and double-click index.html to play offline directly in Chrome / Edge / Firefox.\n"
                "3. pack.json is included as a readable backup of the campaign DataPack.\n"
            ).encode("utf-8"),
        )

    return buf.getvalue()


def _sanitize_pack_for_portable_export(pack: dict[str, Any]) -> dict[str, Any]:
    """Return a shallow-copied pack with any localOnly strategic asset entries stripped."""
    cleaned = json.loads(json.dumps(pack))
    strat = cleaned.get("strategic")
    if isinstance(strat, dict) and isinstance(strat.get("assets"), list):
        strat["assets"] = [a for a in strat["assets"] if not (isinstance(a, dict) and a.get("localOnly"))]
    return cleaned


def build_portable_folder_zip(pack: dict[str, Any]) -> bytes:
    """Build a Portable Folder Runtime ZIP (啟動遊戲.bat + serve.py + www/) with no Studio code.

    Unlike single-file Base64 HTML, this preserves modular Vite JS/CSS chunks and serves
    over 127.0.0.1 so audio autoplay/streaming and large asset packs run smoothly.
    """
    index_path = cfg.DIST_DIR / "index.html"
    assets_dir = cfg.DIST_DIR / "assets"
    if not index_path.is_file() or not assets_dir.is_dir():
        raise HTTPException(
            status_code=503,
            detail="dist/index.html 尚未建置，請先執行 npm.cmd run build 後再匯出可攜版。",
        )

    # Studio-only URLs (./api/shared-assets, ./api/local-bgm, Audio Studio proxy) do not exist in
    # the portable server, so inline them like the single-file export does.
    clean_pack = _inline_local_as_audio_assets(_sanitize_pack_for_portable_export(pack))
    title = str(
        (clean_pack.get("strategic") or {}).get("title")
        or f"Battle-Forge ({(clean_pack.get('rules') or {}).get('domain', 'game')})"
    )
    pack_json_safe = json.dumps(clean_pack, ensure_ascii=False).replace("</", "<\\/")

    raw_html = index_path.read_text(encoding="utf-8")
    safe_title = html_lib.escape(title, quote=True)
    raw_html = re.sub(r"<title>.*?</title>", lambda _m: f"<title>{safe_title}</title>", raw_html, count=1, flags=re.S)
    boot_script = (
        "<script>"
        "window.__BF_RELEASE_MODE__=true;"
        f"window.__BF_EMBEDDED_PACK__={pack_json_safe};"
        "</script>\n    "
    )
    if "<script " in raw_html:
        raw_html = raw_html.replace("<script ", boot_script + "<script ", 1)
    else:
        raw_html = raw_html.replace("</head>", boot_script + "</head>", 1)

    serve_py = (
        '"""Portable Battle-Forge local loopback server (no external dependencies)."""\n'
        "from __future__ import annotations\n"
        "import functools, http.server, socketserver, sys, threading, time, webbrowser\n"
        "from pathlib import Path\n\n"
        'WWW = Path(__file__).resolve().parent / "www"\n'
        "PORT = 8792\n\n"
        "class QuietHandler(http.server.SimpleHTTPRequestHandler):\n"
        "    def log_message(self, fmt, *args):\n"
        "        pass\n\n"
        "def main() -> int:\n"
        '    handler = functools.partial(QuietHandler, directory=str(WWW))\n'
        "    port = PORT\n"
        "    httpd = None\n"
        "    for offset in range(16):\n"
        "        try:\n"
        '            httpd = socketserver.TCPServer(("127.0.0.1", port + offset), handler)\n'
        "            port = port + offset\n"
        "            break\n"
        "        except OSError:\n"
        "            continue\n"
        "    if httpd is None:\n"
        '        print("無法綁定本機連接埠 8792-8807")\n'
        "        return 1\n"
        '    url = f"http://127.0.0.1:{port}/"\n'
        '    print(f"Battle-Forge Portable Runtime -> {url}")\n'
        '    print("關閉此視窗即可結束遊戲伺服器。")\n'
        "    threading.Thread(target=lambda: (time.sleep(0.5), webbrowser.open(url)), daemon=True).start()\n"
        "    try:\n"
        "        httpd.serve_forever()\n"
        "    except KeyboardInterrupt:\n"
        "        pass\n"
        "    finally:\n"
        "        httpd.server_close()\n"
        "    return 0\n\n"
        'if __name__ == "__main__":\n'
        "    sys.exit(main())\n"
    )

    bat_text = (
        "@echo off\r\n"
        "chcp 65001 >nul\r\n"
        'cd /d "%~dp0"\r\n'
        "where python >nul 2>nul\r\n"
        "if %ERRORLEVEL%==0 (\r\n"
        "  python serve.py\r\n"
        ") else (\r\n"
        "  py -3 serve.py\r\n"
        ")\r\n"
        "pause\r\n"
    )

    readme_text = (
        f"{title} — Battle-Forge Portable Runtime\n"
        "========================================\n"
        "1. 解壓縮此資料夾至任意目錄。\n"
        "2. 雙擊「啟動遊戲.bat」即可於本機 127.0.0.1 自動開啟瀏覽器遊玩。\n"
        "3. 本套件不含工坊編輯器與 API 金鑰，且已啟用正式發行模式（含開頭頁與標題頁）。\n"
        "4. 若需替換美術或音樂，可於 www/ 目錄下調整並重新整理頁面。\n"
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("www/index.html", raw_html.encode("utf-8"))
        zf.writestr("www/pack.json", json.dumps(clean_pack, ensure_ascii=False, indent=2).encode("utf-8"))
        for f in sorted(assets_dir.iterdir()):
            if not f.is_file():
                continue
            # Exclude Studio editor bundles; keep all runtime & shared chunks
            if f.name.startswith("studio-"):
                continue
            zf.write(f, arcname=f"www/assets/{f.name}")
        # Built-in art / BGM live in dist/assets/builtin/<kind>/ sub-folders: copy only the files
        # this pack actually references (copying all of them would add ~70 MB).
        for rel, fp in sorted(collect_builtin_asset_refs(clean_pack).items()):
            zf.write(fp, arcname=f"www/assets/{rel}")
        zf.writestr("serve.py", serve_py.encode("utf-8"))
        zf.writestr("啟動遊戲.bat", bat_text.encode("utf-8"))
        zf.writestr("README.txt", readme_text.encode("utf-8"))

    return buf.getvalue()
