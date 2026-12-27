"""Battle-Forge Studio local loopback server.

Serves the built Studio (`studio.html`) and Runtime (`index.html`) bundles from `dist/`,
and exposes local Studio health/info and offline export APIs strictly on loopback (127.0.0.1).
"""

from __future__ import annotations

import argparse
import base64
import html as html_lib
import concurrent.futures
import io
import json
import os
import re
import sys
import threading
import time
import uuid
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
import zipfile
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query, Request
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

APP_VERSION = "0.3.3"
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8780
ALLOWED_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}
WATCHDOG_SECONDS = 180
_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
MAX_UPLOAD_BYTES = 35 * 1024 * 1024

ROOT_DIR = Path(__file__).resolve().parent
DIST_DIR = ROOT_DIR / "dist"
LOCAL_BGM_DIR = ROOT_DIR / "assets" / "bgm"
SHARED_ASSETS_DIR = ROOT_DIR / "local" / "shared-assets"
_LOCAL_BGM_EXTS = {".mp3", ".ogg", ".wav", ".flac", ".m4a"}
_SHARED_ALLOWED_CATS = {"backgrounds", "portraits", "bgm", "sprites"}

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


class CsContextRequest(BaseModel):
    baseUrl: str
    query: str = ""
    kbId: str = ""
    collection: str = ""
    limit: int = 16


class LocalLlmRequest(BaseModel):
    providerId: str | None = None
    baseUrl: str | None = None
    model: str | None = None
    prompt: str
    systemPrompt: str | None = None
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


class SharedAssetUploadItem(BaseModel):
    label: str
    dataUri: str
    tags: list[str] = []


class ComfyMossGenerateRequest(BaseModel):
    comfyUrl: str = "http://127.0.0.1:8188"
    prompt: str
    negative: str = ""
    width: int = 1024
    height: int = 1024
    seed: int = 0
    quality: str = "turbo"  # "turbo" (4-step) | "final" (25-step)
    unet: str = "hassakuMoss2_int8_convrot.safetensors"
    clip: str = "qwen3.5_9b_w4a8_gptq.safetensors"
    vae: str = "flux2-vae_small.safetensors"
    lora: str = "moss_image_sft_4step_v2.0.safetensors"
    savePrefix: str = "studio_gen"


class ComfyAceStepBgmRequest(BaseModel):
    comfyUrl: str = "http://127.0.0.1:8188"
    tags: str
    lyrics: str = "[Instrumental]"
    bpm: int = 116
    duration: float = 60.0
    keyscale: str = "D minor"
    timesignature: str = "4"
    seed: int = 0
    unet: str = "acestep_v1.5_xl_turbo_bf16.safetensors"
    clip1: str = "qwen_0.6b_ace15.safetensors"
    clip2: str = "qwen_1.7b_ace15.safetensors"
    vae: str = "ace_1.5_vae.safetensors"
    savePrefix: str = "bgm_acestep"
    saveToShared: bool = True
    sharedLabel: str = ""
    sharedTags: list[str] = []


class SharedAssetUploadRequest(BaseModel):
    category: str
    label: str
    dataUri: str
    tags: list[str] = []


class SharedAssetBatchUploadRequest(BaseModel):
    category: str
    items: list[SharedAssetUploadItem]


def default_suite_endpoints() -> dict[str, str]:
    return {
        "portalUrl": (os.environ.get("SUITE_URL") or "http://127.0.0.1:8700").strip().rstrip("/"),
        "nsUrl": (os.environ.get("NS_URL") or "http://127.0.0.1:8765").strip().rstrip("/"),
        "vnUrl": (os.environ.get("T2VN_URL") or "http://127.0.0.1:7866").strip().rstrip("/"),
        "asUrl": (os.environ.get("AS_URL") or "http://127.0.0.1:8030").strip().rstrip("/"),
        "csUrl": (os.environ.get("CS_URL") or "http://127.0.0.1:8020").strip().rstrip("/"),
        "comfyUrl": (os.environ.get("COMFY_URL") or "http://127.0.0.1:8188").strip().rstrip("/"),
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
        tags_raw = item.get("tags") or item.get("genre") or item.get("style") or item.get("style_ids") or []
        tags = (
            [str(t) for t in tags_raw if str(t).strip()]
            if isinstance(tags_raw, list)
            else [t.strip() for t in str(tags_raw).split(",") if t.strip()]
        )
        has_final = bool(item.get("has_final"))
        adopted_cand = str(item.get("adopted_candidate") or "").strip()
        locked_draft = str(item.get("locked_draft_id") or "").strip()
        explicit_url = str(
            item.get("audio_url")
            or item.get("url")
            or item.get("stream_url")
            or item.get("file_url")
            or ""
        ).strip()

        encoded_id = urllib.parse.quote(song_id, safe="")
        audio_path = ""
        audio_status = "none"
        if explicit_url:
            audio_path = explicit_url
            audio_status = "final" if has_final else "draft"
        elif has_final and song_id:
            audio_path = f"/api/songs/{encoded_id}/final/audio"
            audio_status = "final"
        elif adopted_cand and song_id:
            audio_path = f"/api/songs/{encoded_id}/candidates/{urllib.parse.quote(adopted_cand, safe='')}/audio"
            audio_status = "final"
        elif locked_draft and song_id:
            audio_path = f"/api/songs/{encoded_id}/candidates/{urllib.parse.quote(locked_draft, safe='')}/audio"
            audio_status = "draft"

        duration = item.get("duration") or item.get("duration_sec") or 0
        display_title = (
            f"{title}（定稿）"
            if audio_status == "final"
            else f"{title}（草稿試聽）"
            if audio_status == "draft"
            else f"{title}（尚無音檔）"
        )
        out.append(
            {
                "id": song_id,
                "title": display_title,
                "rawTitle": title,
                "duration": float(duration) if isinstance(duration, (int, float)) else 0.0,
                "tags": tags,
                "hasFinal": has_final,
                "playable": bool(audio_path),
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


def _is_within(target: Path, root: Path) -> bool:
    """True when `target` (already resolved) sits inside `root`.

    Uses Path.is_relative_to instead of a string prefix test, which would wrongly accept a
    sibling folder such as `shared-assets-evil/` for the root `shared-assets/`.
    """
    try:
        return target.is_relative_to(root.resolve())
    except (OSError, ValueError):
        return False


def _host_without_port(raw: str) -> str:
    raw = (raw or "").strip().lower()
    if raw.startswith("["):
        end = raw.find("]")
        return raw[1:end] if end > 0 else raw
    return raw.rsplit(":", 1)[0] if raw.count(":") == 1 else raw


def _is_loopback_origin(origin: str) -> bool:
    if not origin or origin == "null":
        # `null` comes from file:// pages and sandboxed frames; treat it as foreign.
        return False
    parsed = urllib.parse.urlparse(origin)
    return parsed.scheme in {"http", "https"} and (parsed.hostname or "").lower() in ALLOWED_LOOPBACK_HOSTS


def _range_response(request: Request, content: bytes, ctype: str, extra_headers: dict[str, str] | None = None) -> Response:
    """Serve `content` honouring a single `bytes=start-end` Range header (needed for audio seeking)."""
    out_headers = {"Accept-Ranges": "bytes", **(extra_headers or {})}
    range_hdr = request.headers.get("range")
    total = len(content)
    if range_hdr and range_hdr.startswith("bytes=") and total > 0:
        m = re.match(r"^bytes=(\d*)-(\d*)$", range_hdr.strip())
        if m:
            start_s, end_s = m.group(1), m.group(2)
            if not start_s and end_s:
                # Suffix range: last N bytes
                start = max(0, total - int(end_s))
                end = total - 1
            else:
                start = max(0, min(int(start_s) if start_s else 0, total - 1))
                end = max(start, min(int(end_s) if end_s else total - 1, total - 1))
            out_headers["Content-Range"] = f"bytes {start}-{end}/{total}"
            return Response(content=content[start : end + 1], status_code=206, media_type=ctype, headers=out_headers)
    return Response(content=content, status_code=200, media_type=ctype, headers=out_headers)


def _resolve_dist_asset(rel_ref: str) -> Path:
    rel = rel_ref.lstrip("./")
    if "studio" in Path(rel).name.lower():
        raise HTTPException(status_code=500, detail="Refused to bundle Studio asset into Runtime export.")
    path = (DIST_DIR / rel).resolve()
    if not _is_within(path, DIST_DIR) or not path.is_file():
        raise HTTPException(status_code=503, detail=f"Missing built Runtime asset: {rel}")
    return path


def _detect_audio_mime(content: bytes, url_hint: str = "", upstream_ctype: str | None = None) -> str:
    """Detect accurate browser-playable audio MIME type (including FLAC via magic bytes)."""
    cleaned = (upstream_ctype or "").split(";")[0].strip().lower()
    if cleaned.startswith("audio/") and cleaned not in {"audio/octet-stream", "audio/unknown"}:
        return cleaned
    head = content[:16]
    if head.startswith(b"fLaC"):
        return "audio/flac"
    if head.startswith(b"OggS"):
        return "audio/ogg"
    if head.startswith(b"RIFF") and head[8:12] == b"WAVE":
        return "audio/wav"
    if head.startswith(b"ID3") or (len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0):
        return "audio/mpeg"
    if len(head) >= 8 and head[4:8] == b"ftyp":
        return "audio/mp4"
    lower_hint = url_hint.lower().split("?", 1)[0]
    if lower_hint.endswith(".flac"):
        return "audio/flac"
    if lower_hint.endswith(".wav"):
        return "audio/wav"
    if lower_hint.endswith(".ogg") or lower_hint.endswith(".oga"):
        return "audio/ogg"
    if lower_hint.endswith(".m4a") or lower_hint.endswith(".mp4"):
        return "audio/mp4"
    return "audio/mpeg"


def _resolve_as_target_url(base: str, path: str) -> str:
    clean_base = validate_loopback_url(base)
    # Auto-upgrade legacy bound Audio Studio path `/api/songs/<id>/audio` -> `/api/songs/<id>/final/audio`
    normalized_path = re.sub(r"^(/api/songs/[^/]+)/audio$", r"\1/final/audio", path.strip())
    if normalized_path.startswith("http://") or normalized_path.startswith("https://"):
        raw_target = validate_loopback_url(normalized_path)
    else:
        raw_target = f"{clean_base}/{normalized_path.lstrip('/')}"
    parsed = urllib.parse.urlsplit(raw_target)
    safe_path = urllib.parse.quote(parsed.path, safe="/:@!$&'()*+,;=-._~%")
    return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, safe_path, parsed.query, parsed.fragment))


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


def _resolve_local_bgm_file(rel_path: str) -> Path:
    root = LOCAL_BGM_DIR.resolve()
    target = (root / rel_path.lstrip("/\\")).resolve()
    if not _is_within(target, root) or not target.is_file():
        raise HTTPException(status_code=404, detail="Local BGM file not found")
    return target


def _detect_shared_mime(content: bytes, filename: str = "", hint: str | None = None) -> str:
    if hint and "/" in hint:
        return hint.split(";", 1)[0].strip().lower()
    lower = filename.lower()
    if lower.endswith(".png") or content[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if lower.endswith((".jpg", ".jpeg")) or content[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if lower.endswith(".webp") or (content[:4] == b"RIFF" and content[8:12] == b"WEBP"):
        return "image/webp"
    if lower.endswith(".svg"):
        return "image/svg+xml"
    return _detect_audio_mime(content, filename, hint)


def _ext_for_mime(mime: str, label: str) -> str:
    m = (mime or "").lower()
    if "png" in m:
        return ".png"
    if "jpeg" in m or "jpg" in m:
        return ".jpg"
    if "webp" in m:
        return ".webp"
    if "flac" in m:
        return ".flac"
    if "ogg" in m:
        return ".ogg"
    if "wav" in m:
        return ".wav"
    if "mp4" in m or "m4a" in m:
        return ".m4a"
    if "mpeg" in m or "mp3" in m:
        return ".mp3"
    ext = Path(label).suffix.lower()
    return ext if ext in {".png", ".jpg", ".jpeg", ".webp", ".mp3", ".ogg", ".wav", ".flac", ".m4a"} else ".bin"


def _resolve_shared_asset_file(rel_path: str) -> Path:
    root = SHARED_ASSETS_DIR.resolve()
    target = (root / rel_path.lstrip("/\\")).resolve()
    if not _is_within(target, root) or not target.is_file():
        raise HTTPException(status_code=404, detail="Shared asset file not found")
    return target


def _load_shared_manifest() -> list[dict[str, Any]]:
    idx_file = SHARED_ASSETS_DIR / "index.json"
    if not idx_file.is_file():
        return []
    try:
        raw = json.loads(idx_file.read_text(encoding="utf-8"))
        items = raw.get("items") if isinstance(raw, dict) else raw
        if not isinstance(items, list):
            return []
        alive: list[dict[str, Any]] = []
        for it in items:
            if not isinstance(it, dict):
                continue
            rel = str(it.get("relativePath") or "")
            if rel and (SHARED_ASSETS_DIR / rel).is_file():
                alive.append(it)
        return alive
    except Exception:
        return []


def _save_shared_manifest(items: list[dict[str, Any]]) -> None:
    SHARED_ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    idx_file = SHARED_ASSETS_DIR / "index.json"
    tmp = idx_file.with_suffix(".json.tmp")
    tmp.write_text(json.dumps({"version": 1, "items": items}, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(idx_file)


def _save_shared_asset_to_disk(category: str, label: str, data_uri: str, tags: list[str] | None = None) -> dict[str, Any]:
    if category not in _SHARED_ALLOWED_CATS:
        raise HTTPException(status_code=400, detail=f"Unsupported shared asset category: {category}")
    if not data_uri.startswith("data:") or "," not in data_uri:
        raise HTTPException(status_code=400, detail="Expected base64 data: URI")
    header, b64_part = data_uri.split(",", 1)
    # Reject oversized payloads before decoding (base64 inflates by ~4/3).
    if len(b64_part) * 3 // 4 > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Asset exceeds 35 MB limit")
    try:
        raw = base64.b64decode(b64_part, validate=False)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid base64 payload: {exc}") from exc
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Asset exceeds 35 MB limit")

    # Detect type from the bytes and file name only; the client-supplied data: URI type is not trusted.
    mime = _detect_shared_mime(raw, label, None)
    ext = _ext_for_mime(mime, label)
    item_id = f"disk_{category[:3]}_{int(time.time() * 1000)}_{uuid.uuid4().hex[:8]}"
    cat_dir = SHARED_ASSETS_DIR / category
    cat_dir.mkdir(parents=True, exist_ok=True)
    rel = f"{category}/{item_id}{ext}"
    out_path = SHARED_ASSETS_DIR / rel
    out_path.write_bytes(raw)
    return {
        "id": item_id,
        "category": category,
        "label": (label or item_id).strip(),
        "relativePath": rel,
        "uri": f"./api/shared-assets/file?path={urllib.parse.quote(rel, safe='')}",
        "mimeType": mime,
        "sizeBytes": len(raw),
        "tags": [str(t).strip() for t in (tags or []) if str(t).strip()],
        "savedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "diskStored": True,
    }


def list_local_bgm_tracks() -> list[dict[str, Any]]:
    if not LOCAL_BGM_DIR.is_dir():
        return []
    meta_by_rel: dict[str, dict[str, Any]] = {}
    manifest_file = LOCAL_BGM_DIR / "manifest.json"
    if manifest_file.is_file():
        try:
            data = json.loads(manifest_file.read_text(encoding="utf-8"))
            for item in data.get("tracks") or []:
                if isinstance(item, dict) and item.get("relativePath"):
                    meta_by_rel[str(item["relativePath"])] = item
        except Exception:
            pass

    tracks: list[dict[str, Any]] = []
    for fp in sorted(LOCAL_BGM_DIR.rglob("*")):
        if not fp.is_file() or fp.suffix.lower() not in _LOCAL_BGM_EXTS:
            continue
        rel = fp.relative_to(LOCAL_BGM_DIR).as_posix()
        meta = meta_by_rel.get(rel) or {}
        cat_label = str(meta.get("categoryLabel") or fp.parent.name)
        title = str(meta.get("title") or fp.stem)
        author = str(meta.get("author") or "Local Library")
        tracks.append(
            {
                "id": f"local_{re.sub(r'[^a-zA-Z0-9_-]+', '_', rel)}",
                "title": f"[{cat_label}] {title}",
                "rawTitle": title,
                "category": str(meta.get("category") or fp.parent.name),
                "categoryLabel": cat_label,
                "author": author,
                "license": str(meta.get("license") or "CC0 / Local"),
                "relativePath": rel,
                "sizeBytes": fp.stat().st_size,
                "url": f"./api/local-bgm/file?path={urllib.parse.quote(rel, safe='')}",
            }
        )
    return tracks


_BUILTIN_PREFIXES = ("./assets/builtin/", "assets/builtin/", "/assets/builtin/")
PUBLIC_DIR = ROOT_DIR / "public"


def _builtin_rel(uri: str) -> str | None:
    """Return `builtin/...` sub-path for a bundled built-in asset URI, else None."""
    clean = uri.split("?", 1)[0].split("#", 1)[0]
    for prefix in _BUILTIN_PREFIXES:
        if clean.startswith(prefix):
            return "builtin/" + urllib.parse.unquote(clean[len(prefix):])
    return None


def _resolve_builtin_file(rel: str) -> Path | None:
    """Find a built-in asset in dist/assets (after build) or public/assets (source)."""
    for base in (DIST_DIR / "assets", PUBLIC_DIR / "assets"):
        target = (base / rel).resolve()
        if _is_within(target, base) and target.is_file():
            return target
    return None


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


def build_single_file_html(pack: dict[str, Any]) -> str:
    """Inline pure-Runtime dist/index.html + CSS + JS chunks + embedded pack into one double-clickable file:// HTML."""
    index_path = DIST_DIR / "index.html"
    if not index_path.is_file():
        raise HTTPException(status_code=503, detail="dist/index.html not found. Run npm.cmd run build first.")

    export_pack = inline_builtin_assets(_inline_local_as_audio_assets(pack))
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
    pack_script = f'<script>window.__BF_EMBEDDED_PACK__ = {_safe_json_for_script(export_pack)};</script>\n'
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
    safe_title = html_lib.escape(title, quote=True)
    html = re.sub(r"<title>.*?</title>", lambda _m: f"<title>{safe_title}</title>", html, count=1, flags=re.S)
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
    index_path = DIST_DIR / "index.html"
    assets_dir = DIST_DIR / "assets"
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


def create_app(host: str = DEFAULT_HOST, port: int = DEFAULT_PORT) -> FastAPI:
    app = FastAPI(title="Battle-Forge Studio", version=APP_VERSION)

    @app.middleware("http")
    async def loopback_guard(request: Request, call_next):
        """Block DNS-rebinding and cross-site requests.

        Binding to 127.0.0.1 is not enough: a malicious page can re-point its own domain at
        127.0.0.1, after which the browser treats it as same-origin. Checking the Host header
        defeats that, and checking Origin / Sec-Fetch-Site on state-changing requests stops
        other sites from driving the API (e.g. spending or leaking stored LLM keys).
        """
        host_hdr = _host_without_port(request.headers.get("host", ""))
        if host_hdr not in ALLOWED_LOOPBACK_HOSTS:
            return JSONResponse({"ok": False, "detail": "Invalid Host header (loopback only)."}, status_code=400)
        if request.method.upper() not in _SAFE_METHODS:
            origin = request.headers.get("origin")
            if origin is not None and not _is_loopback_origin(origin):
                return JSONResponse({"ok": False, "detail": "Cross-origin request refused."}, status_code=403)
            if request.headers.get("sec-fetch-site", "").lower() == "cross-site":
                return JSONResponse({"ok": False, "detail": "Cross-site request refused."}, status_code=403)
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        return response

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
                    "portableZip": "/api/export/portable-zip",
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

    @app.post("/api/integrations/cs-kbs")
    def api_integrations_cs_kbs(req: SingleServiceRequest) -> JSONResponse:
        ok, data, err = _http_get_json_loopback(req.baseUrl, "/api/kb", 3.0)
        if not ok:
            return JSONResponse({"ok": False, "online": False, "kbs": [], "error": err})
        raw_items = data.get("items") if isinstance(data, dict) else data
        if not isinstance(raw_items, list):
            raw_items = []
        kbs: list[dict[str, Any]] = []
        for item in raw_items:
            if not isinstance(item, dict):
                continue
            kb_id = str(item.get("id") or "").strip()
            if not kb_id:
                continue
            stats = item.get("stats") if isinstance(item.get("stats"), dict) else {}
            files = item.get("files") if isinstance(item.get("files"), list) else []
            kbs.append(
                {
                    "id": kb_id,
                    "name": str(item.get("name") or kb_id),
                    "description": str(item.get("description") or ""),
                    "filesCount": int(stats.get("files") or len(files) or 0),
                    "chunksCount": int(stats.get("chunks") or 0),
                }
            )
        return JSONResponse({"ok": True, "online": True, "kbs": kbs, "error": ""})

    @app.post("/api/integrations/cs-context")
    def api_integrations_cs_context(req: CsContextRequest) -> JSONResponse:
        clean_base = validate_loopback_url(req.baseUrl)
        query = req.query.strip()
        kb_id = (req.kbId or req.collection or "").strip()
        limit = max(4, min(40, int(req.limit or 16)))

        sections: list[str] = []
        sources: list[str] = []
        seen_texts: set[str] = set()

        def _is_substantial_chunk(text: str) -> bool:
            s = text.strip()
            if len(s) < 28:
                return False
            # Skip pure markdown headings like "## 歷史記載" or "## 参考文献"
            non_heading = [ln for ln in s.splitlines() if ln.strip() and not ln.strip().startswith("#")]
            return len("".join(non_heading)) >= 20

        def _append_entries(label: str, entries: list[dict[str, Any]], max_items: int = 16) -> int:
            added: list[str] = []
            fallback: list[str] = []
            # Diversify across source files when loading chunks
            per_file: dict[str, int] = {}
            for entry in entries:
                if not isinstance(entry, dict):
                    continue
                text = str(entry.get("text") or entry.get("content") or entry.get("snippet") or "").strip()
                if not text:
                    continue
                sig = text[:120]
                if sig in seen_texts:
                    continue
                title = str(entry.get("title") or entry.get("source") or entry.get("kb_name") or "").strip()
                kb_name = str(entry.get("kb_name") or "").strip()
                head = f"[{kb_name} / {title}]" if kb_name and title else (f"[{title}]" if title else "")
                formatted = f"{head}\n{text}" if head else text
                file_key = title.split("›")[0].strip() if "›" in title else title
                if _is_substantial_chunk(text):
                    if file_key and per_file.get(file_key, 0) >= 4:
                        fallback.append(formatted)
                        continue
                    seen_texts.add(sig)
                    if file_key:
                        per_file[file_key] = per_file.get(file_key, 0) + 1
                    added.append(formatted)
                    if len(added) >= max_items:
                        break
                elif len(text) >= 8:
                    fallback.append(formatted)

            if len(added) < 3 and fallback:
                for fb in fallback:
                    if len(added) >= max_items:
                        break
                    added.append(fb)

            if added:
                sources.append(label)
                sections.append(f"### {label}\n" + "\n\n".join(added))
            return len(added)

        # Fetch KB list once so we can resolve KB names (e.g. user typed "明末" without picking dropdown)
        kb_items: list[dict[str, Any]] = []
        kb_ok, kb_data, _ = _http_get_json_loopback(clean_base, "/api/kb", 2.5)
        if kb_ok and isinstance(kb_data, dict) and isinstance(kb_data.get("items"), list):
            kb_items = [x for x in kb_data["items"] if isinstance(x, dict)]

        matched_kb: dict[str, Any] | None = None
        if kb_id:
            matched_kb = next((k for k in kb_items if str(k.get("id") or "") == kb_id), None)
        elif query and kb_items:
            q_lower = query.lower()
            matched_kb = next(
                (k for k in kb_items if str(k.get("name") or "").strip().lower() == q_lower),
                None,
            ) or next(
                (
                    k
                    for k in kb_items
                    if q_lower in str(k.get("name") or "").strip().lower()
                    and int((k.get("stats") or {}).get("chunks") or 0) > 0
                ),
                None,
            )
            if matched_kb:
                kb_id = str(matched_kb.get("id") or "")

        kb_label = str(matched_kb.get("name") or kb_id) if matched_kb else (kb_id or "全部知識庫")
        q_enc = urllib.parse.quote(query, safe="")
        id_enc = urllib.parse.quote(kb_id, safe="")

        if kb_id:
            # 1. If user gave a keyword different from just the KB name, run targeted search first
            is_just_kb_name = bool(
                matched_kb and query and query.lower() == str(matched_kb.get("name") or "").strip().lower()
            )
            if query and not is_just_kb_name:
                ok_s, data_s, _ = _http_get_json_loopback(
                    clean_base, f"/api/kb/search?q={q_enc}&ids={id_enc}&k={limit}", 3.0
                )
                if ok_s and isinstance(data_s, dict) and isinstance(data_s.get("hits"), list):
                    _append_entries(f"CS 知識庫「{kb_label}」檢索：{query}", data_s["hits"], max_items=limit)

            # 2. Load representative chunks directly from the selected KB (especially when query is empty or matched KB name)
            if len("\n\n".join(sections)) < 3500:
                chunk_path = f"/api/kb/{id_enc}/chunks?limit=40"
                if query and not is_just_kb_name:
                    chunk_path += f"&q={q_enc}"
                ok_c, data_c, _ = _http_get_json_loopback(clean_base, chunk_path, 3.0)
                items_c = data_c.get("items") if isinstance(data_c, dict) else []
                if ok_c and isinstance(items_c, list) and items_c:
                    _append_entries(f"CS 知識庫「{kb_label}」段落內容", items_c, max_items=limit)
                elif query and not is_just_kb_name:
                    # Fallback to general chunks of this KB if keyword substring didn't match chunk filter
                    ok_c2, data_c2, _ = _http_get_json_loopback(
                        clean_base, f"/api/kb/{id_enc}/chunks?limit=30", 3.0
                    )
                    items_c2 = data_c2.get("items") if isinstance(data_c2, dict) else []
                    if ok_c2 and isinstance(items_c2, list) and items_c2:
                        _append_entries(f"CS 知識庫「{kb_label}」精選段落", items_c2, max_items=12)
        elif query:
            # Cross-KB full-text / vector search
            ok_s, data_s, _ = _http_get_json_loopback(
                clean_base, f"/api/kb/search?q={q_enc}&k={limit}", 3.0
            )
            if ok_s and isinstance(data_s, dict) and isinstance(data_s.get("hits"), list):
                _append_entries(f"CS 跨知識庫檢索：{query}", data_s["hits"], max_items=limit)
        else:
            if not kb_ok:
                return JSONResponse(
                    {
                        "ok": False,
                        "context": "",
                        "sources": [],
                        "error": "無法連線至 CS 服務（請確認 Chat Studio 已啟動於 :8020）。",
                    }
                )
            return JSONResponse(
                {
                    "ok": False,
                    "context": "",
                    "sources": [],
                    "error": "請先從下拉選單選擇一個 CS 知識庫（如「明末」），或輸入檢索關鍵字。",
                }
            )

        combined = "\n\n".join(sections)[:6500]
        if not combined:
            return JSONResponse(
                {
                    "ok": False,
                    "context": "",
                    "sources": [],
                    "error": (
                        f"在 CS 知識庫「{kb_label}」中未找到已索引內容（請確認該知識庫在 CS 中已完成建立索引）。"
                        if kb_ok
                        else "未從 CS 服務讀取到知識庫內容（請確認 CS 已啟動於 :8020 或改掛載 NS 書庫／貼入本地知識庫）。"
                    ),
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

    @app.get("/api/local-bgm")
    def api_local_bgm_list() -> JSONResponse:
        return JSONResponse({"ok": True, "tracks": list_local_bgm_tracks()})

    @app.get("/api/shared-assets")
    def api_shared_assets_list() -> JSONResponse:
        return JSONResponse({"ok": True, "items": _load_shared_manifest()})

    @app.post("/api/shared-assets/upload")
    def api_shared_assets_upload(req: SharedAssetUploadRequest) -> JSONResponse:
        item = _save_shared_asset_to_disk(req.category, req.label, req.dataUri, req.tags)
        items = _load_shared_manifest()
        items.insert(0, item)
        _save_shared_manifest(items)
        return JSONResponse({"ok": True, "item": item})

    @app.post("/api/shared-assets/batch-upload")
    def api_shared_assets_batch_upload(req: SharedAssetBatchUploadRequest) -> JSONResponse:
        if req.category not in _SHARED_ALLOWED_CATS:
            raise HTTPException(status_code=400, detail=f"Unsupported category: {req.category}")
        if not req.items or len(req.items) > 36:
            raise HTTPException(status_code=400, detail="Batch size must be between 1 and 36 items")
        created: list[dict[str, Any]] = []
        items = _load_shared_manifest()
        for idx, entry in enumerate(req.items):
            item = _save_shared_asset_to_disk(req.category, entry.label, entry.dataUri, entry.tags)
            # Ensure unique id when multiple items land in same millisecond
            if any(x.get("id") == item["id"] for x in created):
                old_path = SHARED_ASSETS_DIR / item["relativePath"]
                ext = old_path.suffix
                item["id"] = f"{item['id']}_{idx}"
                item["relativePath"] = f"{req.category}/{item['id']}{ext}"
                item["uri"] = f"./api/shared-assets/file?path={urllib.parse.quote(item['relativePath'], safe='')}"
                old_path.replace(SHARED_ASSETS_DIR / item["relativePath"])
            created.append(item)
        items = list(reversed(created)) + items
        _save_shared_manifest(items)
        return JSONResponse({"ok": True, "items": created})

    @app.delete("/api/shared-assets/{item_id}")
    def api_shared_assets_delete(item_id: str) -> JSONResponse:
        items = _load_shared_manifest()
        kept: list[dict[str, Any]] = []
        removed = False
        for it in items:
            if it.get("id") == item_id:
                removed = True
                rel = str(it.get("relativePath") or "")
                if rel:
                    fp = (SHARED_ASSETS_DIR / rel).resolve()
                    if _is_within(fp, SHARED_ASSETS_DIR) and fp.is_file():
                        try:
                            fp.unlink()
                        except OSError:
                            pass
            else:
                kept.append(it)
        if removed:
            _save_shared_manifest(kept)
        return JSONResponse({"ok": True, "removed": removed})

    @app.get("/api/shared-assets/file")
    def api_shared_assets_file(request: Request, path: str = Query(...)) -> Response:
        fp = _resolve_shared_asset_file(path)
        content = fp.read_bytes()
        ctype = _detect_shared_mime(content, fp.name)
        return _range_response(
            request,
            content,
            ctype,
            {"Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff"},
        )

    @app.get("/api/local-bgm/file")
    def api_local_bgm_file(request: Request, path: str = Query(...)) -> Response:
        fp = _resolve_local_bgm_file(path)
        content = fp.read_bytes()
        ctype = _detect_audio_mime(content, fp.name, None)
        return _range_response(request, content, ctype, {"X-Content-Type-Options": "nosniff"})

    @app.get("/api/integrations/as-audio")
    def api_integrations_as_audio(
        request: Request,
        base: str = Query(...),
        path: str = Query(...),
    ) -> Response:
        target = _resolve_as_target_url(base, path)
        range_hdr = request.headers.get("range")
        req_headers = {"Range": range_hdr} if range_hdr else {}
        upstream_req = urllib.request.Request(target, headers=req_headers)
        try:
            with urllib.request.urlopen(upstream_req, timeout=20.0) as resp:
                content = resp.read()
                upstream_status = getattr(resp, "status", 200) or 200
                ctype = _detect_audio_mime(content, target, resp.headers.get("Content-Type"))
                out_headers = {"Accept-Ranges": "bytes"}
                if upstream_status == 206:
                    cr = resp.headers.get("Content-Range")
                    if cr:
                        out_headers["Content-Range"] = cr
                    return Response(content=content, status_code=206, media_type=ctype, headers=out_headers)

                # Upstream returned the full file: slice locally so HTMLAudioElement can seek.
                return _range_response(request, content, ctype)
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Audio Studio stream unavailable: {exc}") from exc

    @app.post("/api/integrations/comfy-status")
    def api_comfy_status(req: SingleServiceRequest) -> JSONResponse:
        try:
            base = validate_loopback_url(req.baseUrl)
            ok, stats, err = _http_get_json_loopback(base, "/system_stats", timeout=3.0)
            if not ok:
                return JSONResponse({"ok": False, "detail": f"無法連線本機 ComfyUI：{err}"}, status_code=502)
            sys_info = stats.get("system", {}) if isinstance(stats, dict) else {}
            return JSONResponse(
                {
                    "ok": True,
                    "comfyUrl": base,
                    "comfyVersion": str(sys_info.get("comfyui_version") or ""),
                    "detail": "ComfyUI 本機連線正常（純官方 MOSS 節點就緒）",
                }
            )
        except Exception as exc:
            return JSONResponse({"ok": False, "detail": f"無法連線本機 ComfyUI：{exc}"}, status_code=502)

    @app.post("/api/integrations/comfy-generate")
    def api_comfy_generate(req: ComfyMossGenerateRequest) -> JSONResponse:
        import random

        started = time.time()
        try:
            base = validate_loopback_url(req.comfyUrl or "http://127.0.0.1:8188")
        except HTTPException as exc:
            return JSONResponse({"ok": False, "error": exc.detail}, status_code=400)

        w = max(256, min(2048, (int(req.width or 1024) // 16) * 16))
        h = max(256, min(2048, (int(req.height or 1024) // 16) * 16))
        seed = int(req.seed) if int(req.seed or 0) > 0 else random.randint(1, 2_147_483_647)
        is_turbo = (req.quality or "turbo").strip().lower() != "final"
        prefix = _safe_stem(req.savePrefix, "studio_gen")

        api_prompt: dict[str, Any] = {
            "1": {
                "class_type": "UNETLoader",
                "inputs": {"unet_name": req.unet, "weight_dtype": "default"},
            },
            "3": {
                "class_type": "CLIPLoader",
                "inputs": {"clip_name": req.clip, "type": "moss_image", "device": "default"},
            },
            "4": {
                "class_type": "VAELoader",
                "inputs": {"vae_name": req.vae},
            },
            "5": {
                "class_type": "EmptyFlux2LatentImage",
                "inputs": {"width": w, "height": h, "batch_size": 1},
            },
            "6": {
                "class_type": "CLIPTextEncode",
                "inputs": {"text": req.prompt, "clip": ["3", 0]},
            },
            "7": {
                "class_type": "CLIPTextEncode",
                "inputs": {"text": req.negative or "", "clip": ["3", 0]},
            },
        }

        if is_turbo and (req.lora or "").strip():
            api_prompt["2"] = {
                "class_type": "LoraLoaderModelOnly",
                "inputs": {
                    "model": ["1", 0],
                    "lora_name": req.lora.strip(),
                    "strength_model": 1.0,
                },
            }
            model_ref = ["2", 0]
            steps, cfg, sampler_name = 4, 1.0, "euler"
        else:
            model_ref = ["1", 0]
            steps, cfg, sampler_name = 25, 2.5, "er_sde"

        api_prompt["8"] = {
            "class_type": "KSampler",
            "inputs": {
                "model": model_ref,
                "seed": seed,
                "steps": steps,
                "cfg": cfg,
                "sampler_name": sampler_name,
                "scheduler": "simple",
                "positive": ["6", 0],
                "negative": ["7", 0],
                "latent_image": ["5", 0],
                "denoise": 1.0,
            },
        }
        api_prompt["9"] = {
            "class_type": "VAEDecode",
            "inputs": {"samples": ["8", 0], "vae": ["4", 0]},
        }
        api_prompt["10"] = {
            "class_type": "SaveImage",
            "inputs": {"images": ["9", 0], "filename_prefix": f"BattleForge/{prefix}"},
        }

        # 1. Submit workflow to ComfyUI /prompt
        try:
            submit_body = json.dumps(
                {"prompt": api_prompt, "client_id": "battle-forge-studio"}
            ).encode("utf-8")
            submit_req = urllib.request.Request(
                f"{base}/prompt",
                data=submit_body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(submit_req, timeout=15.0) as resp:
                submit_res = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="replace")[:400]
            except Exception:
                pass
            return JSONResponse(
                {"ok": False, "error": f"ComfyUI 拒絕排程 (HTTP {exc.code})：{err_body}"},
                status_code=502,
            )
        except Exception as exc:
            return JSONResponse({"ok": False, "error": f"無法送出 ComfyUI 任務：{exc}"}, status_code=502)

        prompt_id = str(submit_res.get("prompt_id") or "")
        if not prompt_id:
            return JSONResponse({"ok": False, "error": f"ComfyUI 未回傳 prompt_id：{submit_res}"}, status_code=502)

        # 2. Poll /history/{prompt_id} until output image is ready
        deadline = time.time() + 240.0
        img_meta: dict[str, Any] | None = None
        while time.time() < deadline:
            time.sleep(0.8)
            ok_hist, hist, _ = _http_get_json_loopback(
                base,
                f"/history/{urllib.parse.quote(prompt_id, safe='')}",
                timeout=5.0,
            )
            if not ok_hist or not isinstance(hist, dict):
                continue
            entry = hist.get(prompt_id)
            if not isinstance(entry, dict):
                continue
            status = entry.get("status") if isinstance(entry.get("status"), dict) else {}
            if status.get("status_str") == "error":
                return JSONResponse(
                    {"ok": False, "error": f"ComfyUI 執行失敗：{status.get('messages') or '未知錯誤'}"},
                    status_code=502,
                )
            outputs = entry.get("outputs") if isinstance(entry.get("outputs"), dict) else {}
            save_out = outputs.get("10") if isinstance(outputs.get("10"), dict) else {}
            imgs = save_out.get("images") if isinstance(save_out.get("images"), list) else []
            if not imgs:
                for node_out in outputs.values():
                    if isinstance(node_out, dict) and isinstance(node_out.get("images"), list) and node_out["images"]:
                        imgs = node_out["images"]
                        break
            if imgs and isinstance(imgs[0], dict):
                img_meta = imgs[0]
                break

        if not img_meta:
            return JSONResponse({"ok": False, "error": "ComfyUI 生圖逾時（超過 240 秒），請檢查本機顯存或模型載入狀態"}, status_code=504)

        # 3. Fetch generated image bytes from /view
        qs = urllib.parse.urlencode(
            {
                "filename": str(img_meta.get("filename") or ""),
                "subfolder": str(img_meta.get("subfolder") or ""),
                "type": str(img_meta.get("type") or "output"),
            }
        )
        try:
            with urllib.request.urlopen(f"{base}/view?{qs}", timeout=20.0) as resp:
                raw_img = resp.read()
                ctype = (resp.headers.get("Content-Type") or "image/png").split(";")[0].strip()
        except Exception as exc:
            return JSONResponse({"ok": False, "error": f"讀取 ComfyUI 產出圖檔失敗：{exc}"}, status_code=502)

        b64 = base64.b64encode(raw_img).decode("ascii")
        return JSONResponse(
            {
                "ok": True,
                "dataUri": f"data:{ctype};base64,{b64}",
                "filename": str(img_meta.get("filename") or f"{prefix}.png"),
                "width": w,
                "height": h,
                "seed": seed,
                "quality": "turbo" if is_turbo else "final",
                "elapsedSec": round(time.time() - started, 1),
                "promptId": prompt_id,
            }
        )

    @app.post("/api/integrations/comfy-bgm-generate")
    def api_comfy_bgm_generate(req: ComfyAceStepBgmRequest) -> JSONResponse:
        import random

        started = time.time()
        try:
            base = validate_loopback_url(req.comfyUrl or "http://127.0.0.1:8188")
        except HTTPException as exc:
            return JSONResponse({"ok": False, "error": exc.detail}, status_code=400)

        bpm = max(40, min(220, int(req.bpm or 116)))
        duration = max(15.0, min(180.0, float(req.duration or 60.0)))
        seed = int(req.seed) if int(req.seed or 0) > 0 else random.randint(1, 2_147_483_647)
        prefix = _safe_stem(req.savePrefix, "bgm_acestep")
        tsig = req.timesignature if req.timesignature in {"2", "3", "4", "6"} else "4"

        # 100% official ComfyUI ACE-Step 1.5 Turbo workflow
        api_prompt: dict[str, Any] = {
            "1": {
                "class_type": "UNETLoader",
                "inputs": {"unet_name": req.unet, "weight_dtype": "default"},
            },
            "2": {
                "class_type": "ModelSamplingAuraFlow",
                "inputs": {"model": ["1", 0], "shift": 3.0},
            },
            "3": {
                "class_type": "DualCLIPLoader",
                "inputs": {
                    "clip_name1": req.clip1,
                    "clip_name2": req.clip2,
                    "type": "ace",
                    "device": "default",
                },
            },
            "4": {
                "class_type": "VAELoader",
                "inputs": {"vae_name": req.vae},
            },
            "5": {
                "class_type": "EmptyAceStep1.5LatentAudio",
                "inputs": {"seconds": duration, "batch_size": 1},
            },
            "6": {
                "class_type": "TextEncodeAceStepAudio1.5",
                "inputs": {
                    "clip": ["3", 0],
                    "tags": req.tags,
                    "lyrics": req.lyrics or "[Instrumental]",
                    "seed": seed,
                    "bpm": bpm,
                    "duration": duration,
                    "timesignature": tsig,
                    "language": "en",
                    "keyscale": req.keyscale or "D minor",
                    "generate_audio_codes": True,
                    "cfg_scale": 2.0,
                    "temperature": 0.85,
                    "top_p": 0.9,
                    "top_k": 0,
                    "min_p": 0.0,
                },
            },
            "7": {
                "class_type": "ConditioningZeroOut",
                "inputs": {"conditioning": ["6", 0]},
            },
            "8": {
                "class_type": "KSampler",
                "inputs": {
                    "model": ["2", 0],
                    "seed": seed,
                    "steps": 8,
                    "cfg": 1.0,
                    "sampler_name": "euler",
                    "scheduler": "simple",
                    "positive": ["6", 0],
                    "negative": ["7", 0],
                    "latent_image": ["5", 0],
                    "denoise": 1.0,
                },
            },
            "9": {
                "class_type": "VAEDecodeAudio",
                "inputs": {"samples": ["8", 0], "vae": ["4", 0]},
            },
            "10": {
                "class_type": "SaveAudioMP3",
                "inputs": {
                    "audio": ["9", 0],
                    "filename_prefix": f"BattleForge/{prefix}",
                    "quality": "V0",
                },
            },
        }

        try:
            submit_body = json.dumps(
                {"prompt": api_prompt, "client_id": "battle-forge-studio"}
            ).encode("utf-8")
            submit_req = urllib.request.Request(
                f"{base}/prompt",
                data=submit_body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(submit_req, timeout=15.0) as resp:
                submit_res = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="replace")[:400]
            except Exception:
                pass
            return JSONResponse(
                {"ok": False, "error": f"ComfyUI 拒絕 ACE-Step 1.5 排程 (HTTP {exc.code})：{err_body}"},
                status_code=502,
            )
        except Exception as exc:
            return JSONResponse({"ok": False, "error": f"無法送出 ACE-Step 1.5 任務：{exc}"}, status_code=502)

        prompt_id = str(submit_res.get("prompt_id") or "")
        if not prompt_id:
            return JSONResponse({"ok": False, "error": f"ComfyUI 未回傳 prompt_id：{submit_res}"}, status_code=502)

        deadline = time.time() + 240.0
        audio_meta: dict[str, Any] | None = None
        while time.time() < deadline:
            time.sleep(0.9)
            ok_hist, hist, _ = _http_get_json_loopback(
                base,
                f"/history/{urllib.parse.quote(prompt_id, safe='')}",
                timeout=5.0,
            )
            if not ok_hist or not isinstance(hist, dict):
                continue
            entry = hist.get(prompt_id)
            if not isinstance(entry, dict):
                continue
            status = entry.get("status") if isinstance(entry.get("status"), dict) else {}
            if status.get("status_str") == "error":
                return JSONResponse(
                    {"ok": False, "error": f"ACE-Step 1.5 執行失敗：{status.get('messages') or '未知錯誤'}"},
                    status_code=502,
                )
            outputs = entry.get("outputs") if isinstance(entry.get("outputs"), dict) else {}
            save_out = outputs.get("10") if isinstance(outputs.get("10"), dict) else {}
            auds = save_out.get("audio") if isinstance(save_out.get("audio"), list) else []
            if not auds:
                for node_out in outputs.values():
                    if isinstance(node_out, dict) and isinstance(node_out.get("audio"), list) and node_out["audio"]:
                        auds = node_out["audio"]
                        break
            if auds and isinstance(auds[0], dict):
                audio_meta = auds[0]
                break

        if not audio_meta:
            return JSONResponse({"ok": False, "error": "ACE-Step 1.5 產曲逾時（超過 240 秒）"}, status_code=504)

        qs = urllib.parse.urlencode(
            {
                "filename": str(audio_meta.get("filename") or ""),
                "subfolder": str(audio_meta.get("subfolder") or ""),
                "type": str(audio_meta.get("type") or "output"),
            }
        )
        try:
            with urllib.request.urlopen(f"{base}/view?{qs}", timeout=25.0) as resp:
                raw_audio = resp.read()
                ctype = _detect_audio_mime(raw_audio, str(audio_meta.get("filename") or ""), resp.headers.get("Content-Type"))
        except Exception as exc:
            return JSONResponse({"ok": False, "error": f"讀取 ACE-Step 1.5 音檔失敗：{exc}"}, status_code=502)

        b64 = base64.b64encode(raw_audio).decode("ascii")
        data_uri = f"data:{ctype};base64,{b64}"
        shared_item: dict[str, Any] | None = None
        if req.saveToShared:
            try:
                label = (req.sharedLabel or prefix).strip()
                shared_item = _save_shared_asset_to_disk(
                    "bgm",
                    label,
                    data_uri,
                    tags=list(req.sharedTags or ["ace-step-1.5"]),
                )
                manifest_items = _load_shared_manifest()
                manifest_items.insert(0, shared_item)
                _save_shared_manifest(manifest_items)
            except Exception as exc:
                print(f"[comfy-bgm-generate] saveToShared failed: {exc}")
                shared_item = None

        return JSONResponse(
            {
                "ok": True,
                "dataUri": data_uri,
                "audioUrl": shared_item["uri"] if shared_item else data_uri,
                "sharedItem": shared_item,
                "filename": str(audio_meta.get("filename") or f"{prefix}.mp3"),
                "duration": duration,
                "bpm": bpm,
                "seed": seed,
                "elapsedSec": round(time.time() - started, 1),
                "promptId": prompt_id,
            }
        )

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
            sys_prompt = (req.systemPrompt or "").strip() or (
                "You output strictly valid JSON for Battle-Forge DataPack scenarios."
            )
            content = call_llm_provider(
                prov,
                sys_prompt,
                user_msg,
                json_mode=True,
                timeout=60.0,
            )
            return JSONResponse({"ok": True, "content": content, "providerId": prov.get("id")})
        except Exception as exc:
            return JSONResponse({"ok": False, "content": "", "error": str(exc)}, status_code=502)

    @app.post("/api/export/preflight")
    def api_export_preflight(req: ExportPackRequest) -> JSONResponse:
        return JSONResponse({"ok": True, **export_preflight(req.pack)})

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

    @app.post("/api/export/portable-zip")
    def api_export_portable_zip(req: ExportPackRequest) -> Response:
        domain = str(req.pack.get("rules", {}).get("domain") or "pack")
        stem = _safe_stem(req.filename, f"battle-forge-{domain}-portable")
        zip_bytes = build_portable_folder_zip(req.pack)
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

    public_logh3_dir = ROOT_DIR / "public" / "assets" / "logh3"
    if public_logh3_dir.is_dir():
        app.mount(
            "/assets/logh3",
            StaticFiles(directory=str(public_logh3_dir)),
            name="public_logh3_assets",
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
    show_access = os.environ.get("BF_ACCESS_LOG", "").strip().lower() in {"1", "true", "yes"}
    uvicorn.run(
        app,
        host=host,
        port=port,
        log_level="info" if show_access else "warning",
        access_log=show_access,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
