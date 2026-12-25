"""Battle-Forge Studio local loopback server.

Serves the built Studio (`studio.html`) and Runtime (`index.html`) bundles from `dist/`,
and exposes local Studio health/info and offline export APIs strictly on loopback (127.0.0.1).
"""

from __future__ import annotations

import argparse
import base64
import concurrent.futures
import io
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
import zipfile
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
import uvicorn

from llm_providers import (
    call_llm_provider,
    delete_llm_provider,
    get_public_llm_config,
    resolve_provider,
    set_active_llm_provider,
    test_llm_provider,
    upsert_llm_provider,
)
from update_check import check_for_updates

APP_VERSION = "0.3.0"
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8780
ALLOWED_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}
WATCHDOG_SECONDS = 180

ROOT_DIR = Path(__file__).resolve().parent
DIST_DIR = ROOT_DIR / "dist"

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


class ExportPackRequest(BaseModel):
    pack: dict[str, Any]
    filename: str | None = None


class ServiceEndpointsRequest(BaseModel):
    portalUrl: str | None = None
    nsUrl: str | None = None
    vnUrl: str | None = None
    asUrl: str | None = None
    csUrl: str | None = None


class SingleServiceRequest(BaseModel):
    baseUrl: str


class NsBookContextRequest(BaseModel):
    baseUrl: str
    bookId: str


class LocalLlmRequest(BaseModel):
    providerId: str | None = None
    baseUrl: str | None = None
    model: str | None = None
    prompt: str
    previousErrors: list[str] = []


class LlmProviderUpsertRequest(BaseModel):
    id: str
    name: str
    type: str = "openai"
    baseUrl: str
    model: str = ""
    keyEnv: str = ""
    temperature: float = 0.4
    apiKey: str | None = None
    clearKey: bool = False
    setActive: bool = False


class LlmProviderIdRequest(BaseModel):
    providerId: str


def default_suite_endpoints() -> dict[str, str]:
    return {
        "portalUrl": (os.environ.get("SUITE_URL") or "http://127.0.0.1:8700").strip().rstrip("/"),
        "nsUrl": (os.environ.get("NS_URL") or "http://127.0.0.1:8765").strip().rstrip("/"),
        "vnUrl": (os.environ.get("T2VN_URL") or "http://127.0.0.1:7866").strip().rstrip("/"),
        "asUrl": (os.environ.get("AS_URL") or "http://127.0.0.1:8030").strip().rstrip("/"),
        "csUrl": (os.environ.get("CS_URL") or "http://127.0.0.1:8020").strip().rstrip("/"),
    }


def validate_loopback_url(raw_url: str) -> str:
    cleaned = (raw_url or "").strip().rstrip("/")
    parsed = urllib.parse.urlparse(cleaned)
    if parsed.scheme not in {"http", "https"} or (parsed.hostname or "").lower() not in ALLOWED_LOOPBACK_HOSTS:
        raise HTTPException(
            status_code=400,
            detail="Only loopback service URLs (127.0.0.1 / localhost / ::1) are allowed.",
        )
    return cleaned


def _http_get_json_loopback(base_url: str, path: str, timeout: float = 2.0) -> tuple[bool, Any, str]:
    try:
        clean_base = validate_loopback_url(base_url)
    except HTTPException as exc:
        return False, None, str(exc.detail)
    target = f"{clean_base}/{path.lstrip('/')}"
    req = urllib.request.Request(target, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status != 200:
                return False, None, f"HTTP {resp.status}"
            raw = resp.read().decode("utf-8", errors="replace")
            return True, json.loads(raw), ""
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as exc:
        return False, None, str(exc)


def normalize_as_songs(raw_data: Any, base_url: str) -> list[dict[str, Any]]:
    songs_raw = raw_data.get("songs") if isinstance(raw_data, dict) else raw_data
    if not isinstance(songs_raw, list):
        return []
    out: list[dict[str, Any]] = []
    for idx, item in enumerate(songs_raw):
        if not isinstance(item, dict):
            continue
        song_id = str(item.get("id") or item.get("song_id") or item.get("filename") or f"song_{idx + 1}")
        title = str(item.get("title") or item.get("name") or song_id)
        tags_raw = item.get("tags") or item.get("genre") or item.get("style") or []
        tags = (
            [str(t) for t in tags_raw if str(t).strip()]
            if isinstance(tags_raw, list)
            else [t.strip() for t in str(tags_raw).split(",") if t.strip()]
        )
        audio_path = str(
            item.get("audio_url")
            or item.get("url")
            or item.get("stream_url")
            or item.get("file_url")
            or (f"/api/songs/{urllib.parse.quote(song_id)}/audio" if song_id else "")
        )
        duration = item.get("duration") or item.get("duration_sec") or 0
        out.append(
            {
                "id": song_id,
                "title": title,
                "duration": float(duration) if isinstance(duration, (int, float)) else 0.0,
                "tags": tags,
                "audioPath": audio_path,
                "proxyAudioUrl": (
                    f"./api/integrations/as-audio?base={urllib.parse.quote(base_url, safe='')}"
                    f"&path={urllib.parse.quote(audio_path, safe='')}"
                    if audio_path
                    else ""
                ),
            }
        )
    return out


def resolve_loopback_host(raw_host: str | None) -> str:
    host = (raw_host or DEFAULT_HOST).strip()
    if host not in ALLOWED_LOOPBACK_HOSTS:
        print(
            f"[security] Non-loopback host '{host}' is not allowed; falling back to {DEFAULT_HOST}.",
            file=sys.stderr,
        )
        return DEFAULT_HOST
    return host


def _safe_stem(name: str | None, fallback: str) -> str:
    raw = (name or fallback).strip()
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "-", raw).strip("-.")
    return cleaned or fallback


def _safe_json_for_script(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False).replace("</", "<\\/")


def _resolve_dist_asset(rel_ref: str) -> Path:
    rel = rel_ref.lstrip("./")
    if "studio" in Path(rel).name.lower():
        raise HTTPException(status_code=500, detail="Refused to bundle Studio asset into Runtime export.")
    path = (DIST_DIR / rel).resolve()
    if not str(path).startswith(str(DIST_DIR.resolve())) or not path.is_file():
        raise HTTPException(status_code=503, detail=f"Missing built Runtime asset: {rel}")
    return path


def build_single_file_html(pack: dict[str, Any]) -> str:
    """Inline pure-Runtime dist/index.html + CSS + JS chunks + embedded pack into one double-clickable file:// HTML."""
    index_path = DIST_DIR / "index.html"
    if not index_path.is_file():
        raise HTTPException(status_code=503, detail="dist/index.html not found. Run npm.cmd run build first.")

    html = index_path.read_text(encoding="utf-8")

    # 1. Inline stylesheets referenced by index.html
    def _inline_css(match: re.Match[str]) -> str:
        css_path = _resolve_dist_asset(match.group(1))
        css_text = css_path.read_text(encoding="utf-8").replace("</style", "<\\/style")
        return f"<style>\n{css_text}\n</style>"

    html = _STYLESHEET_RE.sub(_inline_css, html)

    # 2. Collect modulepreload dependency chunks as base64 data: URLs
    chunk_data_uris: dict[str, str] = {}

    def _collect_preload(match: re.Match[str]) -> str:
        js_rel = match.group(1)
        js_path = _resolve_dist_asset(js_rel)
        b64 = base64.b64encode(js_path.read_bytes()).decode("ascii")
        data_uri = f"data:text/javascript;base64,{b64}"
        chunk_data_uris[f"./{js_path.name}"] = data_uri
        chunk_data_uris[js_rel] = data_uri
        return ""

    html = _PRELOAD_RE.sub(_collect_preload, html)

    # 3. Extract & inline entry module script, directly rewriting relative chunk imports to data: URLs
    #    (avoids file:// CORS & importmap ordering issues completely)
    entry_scripts: list[str] = []

    def _extract_entry(match: re.Match[str]) -> str:
        js_path = _resolve_dist_asset(match.group(1))
        js_text = js_path.read_text(encoding="utf-8")
        for spec, data_uri in chunk_data_uris.items():
            js_text = js_text.replace(f'"{spec}"', f'"{data_uri}"').replace(f"'{spec}'", f"'{data_uri}'")
        js_text = js_text.replace("</script", "<\\/script")
        entry_scripts.append(f'<script type="module">\n{js_text}\n</script>')
        return ""

    html = _SCRIPT_MODULE_RE.sub(_extract_entry, html)

    # 4. Inject embedded DataPack in <head>, and place inline module script before </body> so #app exists
    pack_script = f'<script>window.__BF_EMBEDDED_PACK__ = {_safe_json_for_script(pack)};</script>\n'
    if "</head>" in html:
        html = html.replace("</head>", f"{pack_script}</head>", 1)
    else:
        html = pack_script + html

    joined_scripts = "\n".join(entry_scripts)
    if "</body>" in html:
        html = html.replace("</body>", f"{joined_scripts}\n</body>", 1)
    else:
        html = html + "\n" + joined_scripts

    campaigns = pack.get("campaigns") or []
    camp_title = campaigns[0].get("title") if campaigns and isinstance(campaigns[0], dict) else None
    title = str(camp_title or pack.get("rules", {}).get("title") or "Battle-Forge")
    html = re.sub(r"<title>.*?</title>", f"<title>{title}</title>", html, count=1, flags=re.S)
    return html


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


def create_app(host: str = DEFAULT_HOST, port: int = DEFAULT_PORT) -> FastAPI:
    app = FastAPI(title="Battle-Forge Studio", version=APP_VERSION)

    @app.get("/api/health")
    def api_health() -> JSONResponse:
        dist_ready = (DIST_DIR / "studio.html").is_file() and (DIST_DIR / "index.html").is_file()
        base = f"http://{host}:{port}"
        return JSONResponse(
            {
                "ok": True,
                "service": "battle-forge-studio",
                "version": APP_VERSION,
                "host": host,
                "port": port,
                "distReady": dist_ready,
                "studioUrl": f"{base}/studio.html",
                "runtimeUrl": f"{base}/index.html",
                "watchdogSeconds": WATCHDOG_SECONDS,
                "suiteEndpoints": default_suite_endpoints(),
                "exports": {
                    "singleHtml": "/api/export/single-html",
                    "offlineZip": "/api/export/offline-zip",
                },
            }
        )

    @app.post("/api/integrations/status")
    def api_integrations_status(req: ServiceEndpointsRequest) -> JSONResponse:
        defaults = default_suite_endpoints()
        urls = {
            "portal": (req.portalUrl or defaults["portalUrl"]).strip().rstrip("/"),
            "ns": (req.nsUrl or defaults["nsUrl"]).strip().rstrip("/"),
            "vn": (req.vnUrl or defaults["vnUrl"]).strip().rstrip("/"),
            "as": (req.asUrl or defaults["asUrl"]).strip().rstrip("/"),
            "cs": (req.csUrl or defaults["csUrl"]).strip().rstrip("/"),
        }
        probes = {
            "portal": (urls["portal"], "/api/overview"),
            "ns": (urls["ns"], "/api/books"),
            "vn": (urls["vn"], "/api/books"),
            "as": (urls["as"], "/api/songs"),
            "cs": (urls["cs"], "/api/system"),
        }
        results: dict[str, Any] = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
            futs = {
                key: pool.submit(_http_get_json_loopback, base, path, 1.8)
                for key, (base, path) in probes.items()
            }
            for key, fut in futs.items():
                ok, data, err = fut.result()
                count = 0
                if ok and isinstance(data, dict):
                    if key == "ns":
                        count = len(data.get("books") or [])
                    elif key == "vn":
                        count = len(data.get("books") or [])
                    elif key == "as":
                        count = len(data.get("songs") or [])
                    elif key == "portal":
                        count = len(data.get("works") or data.get("books") or [])
                results[key] = {
                    "online": ok,
                    "url": urls[key],
                    "count": count,
                    "error": "" if ok else err,
                }
        return JSONResponse({"ok": True, "services": results})

    @app.post("/api/integrations/ns-books")
    def api_integrations_ns_books(req: SingleServiceRequest) -> JSONResponse:
        ok, data, err = _http_get_json_loopback(req.baseUrl, "/api/books", 2.5)
        if not ok:
            return JSONResponse({"ok": False, "online": False, "books": [], "error": err})
        books = list((data or {}).get("books") or []) if isinstance(data, dict) else []
        brief = [
            {
                "id": str(b.get("id") or ""),
                "name": str(b.get("name") or b.get("id") or ""),
                "lang": str(b.get("lang") or "zh-TW"),
                "chaptersWritten": int(b.get("chapters_written") or 0),
                "chaptersPlanned": int(b.get("chapters_planned") or 0),
                "chars": int(b.get("chars") or 0),
                "isBook": bool(b.get("is_book", True)),
            }
            for b in books
            if isinstance(b, dict)
        ]
        return JSONResponse({"ok": True, "online": True, "books": brief})

    @app.post("/api/integrations/ns-book-context")
    def api_integrations_ns_book_context(req: NsBookContextRequest) -> JSONResponse:
        clean_base = validate_loopback_url(req.baseUrl)
        book_id = urllib.parse.quote(req.bookId.strip(), safe="")
        if not book_id:
            return JSONResponse({"ok": False, "error": "缺少 bookId"}, status_code=400)

        sections: list[str] = []
        sources: list[str] = []

        def _collect_text(obj: Any, depth: int = 0) -> list[str]:
            if depth > 4 or obj is None:
                return []
            if isinstance(obj, str):
                s = obj.strip()
                return [s] if len(s) >= 8 else []
            if isinstance(obj, list):
                out: list[str] = []
                for item in obj[:25]:
                    out.extend(_collect_text(item, depth + 1))
                return out
            if isinstance(obj, dict):
                out: list[str] = []
                for k, v in obj.items():
                    if k in {"content", "text", "body", "summary", "markdown", "story_core", "world", "factions", "characters", "outline", "book", "title", "name", "items", "files", "tabs"}:
                        if isinstance(v, str) and v.strip():
                            out.append(f"[{k}] {v.strip()}")
                        else:
                            out.extend(_collect_text(v, depth + 1))
                return out
            return []

        for label, path in [
            ("書籍總覽", f"/api/books/{book_id}/overview"),
            ("設定集（Bible）", f"/api/books/{book_id}/bible"),
            ("故事大綱（Outline）", f"/api/books/{book_id}/outline"),
        ]:
            ok, data, _ = _http_get_json_loopback(clean_base, path, 3.0)
            if ok and data is not None:
                chunks = _collect_text(data)
                if chunks:
                    sources.append(label)
                    sections.append(f"### {label}\n" + "\n".join(chunks[:30]))

        combined = "\n\n".join(sections)[:6000]
        if not combined:
            return JSONResponse(
                {
                    "ok": False,
                    "context": "",
                    "sources": [],
                    "error": "已連線至 NS，但未能讀取到該書的 bible/outline 文字內容（請確認書籍已建立設定或大綱）。",
                }
            )
        return JSONResponse({"ok": True, "context": combined, "sources": sources, "error": ""})

    @app.post("/api/integrations/vn-books")
    def api_integrations_vn_books(req: SingleServiceRequest) -> JSONResponse:
        ok, data, err = _http_get_json_loopback(req.baseUrl, "/api/books", 2.5)
        if not ok:
            return JSONResponse({"ok": False, "online": False, "books": [], "library": [], "error": err})
        books_raw = list((data or {}).get("books") or []) if isinstance(data, dict) else []
        lib_raw = list((data or {}).get("library") or []) if isinstance(data, dict) else []
        books = [
            {
                "bookId": str(b.get("book_id") or ""),
                "displayName": str(b.get("display_name") or b.get("book_id") or ""),
                "sourceDir": str(b.get("source_dir") or ""),
                "chapters": int(b.get("chapters") or 0),
                "reviewed": int(b.get("reviewed") or 0),
            }
            for b in books_raw
            if isinstance(b, dict)
        ]
        library = [
            {
                "dirName": str(l.get("dir_name") or ""),
                "visualCards": int(l.get("visual_cards") or 0),
            }
            for l in lib_raw
            if isinstance(l, dict)
        ]
        return JSONResponse({"ok": True, "online": True, "books": books, "library": library})

    @app.post("/api/integrations/as-songs")
    def api_integrations_as_songs(req: SingleServiceRequest) -> JSONResponse:
        clean_base = validate_loopback_url(req.baseUrl)
        ok, data, err = _http_get_json_loopback(clean_base, "/api/songs", 2.5)
        if not ok:
            return JSONResponse({"ok": False, "online": False, "songs": [], "error": err})
        songs = normalize_as_songs(data, clean_base)
        return JSONResponse({"ok": True, "online": True, "songs": songs})

    @app.get("/api/integrations/as-audio")
    def api_integrations_as_audio(base: str = Query(...), path: str = Query(...)) -> Response:
        clean_base = validate_loopback_url(base)
        if path.startswith("http://") or path.startswith("https://"):
            target = validate_loopback_url(path)
        else:
            target = f"{clean_base}/{path.lstrip('/')}"
        try:
            with urllib.request.urlopen(target, timeout=5.0) as resp:
                content = resp.read()
                ctype = resp.headers.get("Content-Type") or "audio/mpeg"
                return Response(content=content, media_type=ctype)
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Audio Studio stream unavailable: {exc}") from exc

    @app.get("/api/system/check-update")
    def api_system_check_update(
        channel: str = Query("stable"),
        force: int = Query(0),
    ) -> JSONResponse:
        res = check_for_updates(APP_VERSION, channel=channel, force=bool(force))
        return JSONResponse(res)

    @app.get("/api/llm/providers")
    def api_llm_providers_get() -> JSONResponse:
        return JSONResponse({"ok": True, **get_public_llm_config()})

    @app.post("/api/llm/providers")
    def api_llm_providers_upsert(req: LlmProviderUpsertRequest) -> JSONResponse:
        cfg = upsert_llm_provider(req.model_dump(), set_active=req.setActive)
        return JSONResponse({"ok": True, **cfg})

    @app.post("/api/llm/active")
    def api_llm_active(req: LlmProviderIdRequest) -> JSONResponse:
        cfg = set_active_llm_provider(req.providerId)
        return JSONResponse({"ok": True, **cfg})

    @app.post("/api/llm/delete")
    def api_llm_delete(req: LlmProviderIdRequest) -> JSONResponse:
        cfg = delete_llm_provider(req.providerId)
        return JSONResponse({"ok": True, **cfg})

    @app.post("/api/llm/test")
    def api_llm_test(req: LlmProviderIdRequest) -> JSONResponse:
        prov = resolve_provider(req.providerId)
        res = test_llm_provider(prov)
        return JSONResponse(res, status_code=200 if res["ok"] else 502)

    @app.post("/api/ai/llm-complete")
    def api_ai_llm_complete(req: LocalLlmRequest) -> JSONResponse:
        prov = resolve_provider(req.providerId, req.baseUrl, req.model)
        user_msg = req.prompt
        if req.previousErrors:
            user_msg += "\n\n上一輪驗證發現以下錯誤，請修正後只輸出完整合法 JSON：\n- " + "\n- ".join(
                req.previousErrors[:8]
            )
        try:
            content = call_llm_provider(
                prov,
                "You output strictly valid JSON for Battle-Forge DataPack scenarios.",
                user_msg,
                json_mode=True,
                timeout=60.0,
            )
            return JSONResponse({"ok": True, "content": content, "providerId": prov.get("id")})
        except Exception as exc:
            return JSONResponse({"ok": False, "content": "", "error": str(exc)}, status_code=502)

    @app.post("/api/export/single-html")
    def api_export_single_html(req: ExportPackRequest) -> Response:
        domain = str(req.pack.get("rules", {}).get("domain") or "pack")
        stem = _safe_stem(req.filename, f"battle-forge-{domain}-offline")
        html = build_single_file_html(req.pack)
        return Response(
            content=html.encode("utf-8"),
            media_type="text/html; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{stem}.html"'},
        )

    @app.post("/api/export/offline-zip")
    def api_export_offline_zip(req: ExportPackRequest) -> Response:
        domain = str(req.pack.get("rules", {}).get("domain") or "pack")
        stem = _safe_stem(req.filename, f"battle-forge-{domain}-runtime")
        zip_bytes = build_offline_runtime_zip(req.pack)
        return Response(
            content=zip_bytes,
            media_type="application/zip",
            headers={"Content-Disposition": f'attachment; filename="{stem}.zip"'},
        )

    @app.get("/")
    def root_redirect():
        if (DIST_DIR / "studio.html").is_file():
            return RedirectResponse(url="/studio.html", status_code=302)
        return HTMLResponse(
            "<!doctype html><html lang='zh-Hant'><meta charset='utf-8'>"
            "<title>Battle-Forge Studio</title>"
            "<body style='font-family:sans-serif;padding:32px;background:#f6f2ea;color:#231f1b'>"
            "<h1>Battle-Forge Studio 尚未建置前端</h1>"
            "<p>請在專案根目錄執行 <code>npm.cmd run build</code>，或使用 <code>start-studio.bat --build</code> 啟動。</p>"
            "</body></html>",
            status_code=503,
        )

    if DIST_DIR.is_dir():
        app.mount("/", StaticFiles(directory=str(DIST_DIR), html=True), name="dist")

    return app


def _open_browser_when_ready(url: str, health_url: str, timeout_s: float = 15.0) -> None:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(health_url, timeout=1.0) as resp:
                if resp.status == 200:
                    webbrowser.open(url)
                    return
        except Exception:
            time.sleep(0.25)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Battle-Forge Studio local server")
    parser.add_argument("--host", default=os.environ.get("BF_HOST", DEFAULT_HOST))
    parser.add_argument("--port", type=int, default=int(os.environ.get("BF_PORT", str(DEFAULT_PORT))))
    parser.add_argument("--no-open", action="store_true", help="Do not open browser automatically")
    parser.add_argument("--setup-only", action="store_true", help="Ignored by server (handled by launcher)")
    parser.add_argument("--build", action="store_true", help="Ignored by server (handled by launcher)")
    args = parser.parse_args(argv)

    host = resolve_loopback_host(args.host)
    port = args.port
    studio_url = f"http://{host}:{port}/studio.html"
    health_url = f"http://{host}:{port}/api/health"

    no_open = args.no_open or os.environ.get("BF_NO_OPEN", "").strip() in {"1", "true", "yes"}
    if not no_open:
        threading.Thread(
            target=_open_browser_when_ready,
            args=(studio_url, health_url),
            daemon=True,
        ).start()

    print(f"[Battle-Forge Studio] Listening on {studio_url} (loopback only)")
    app = create_app(host=host, port=port)
    uvicorn.run(app, host=host, port=port, log_level="info")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
