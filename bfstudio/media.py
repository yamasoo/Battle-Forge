"""Shared asset library, local BGM library, MIME sniffing and HTTP range responses."""

from __future__ import annotations

import base64
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import Any

from fastapi import HTTPException, Request
from fastapi.responses import Response

from .security import _is_within, validate_loopback_url
from .config import MAX_UPLOAD_BYTES, _LOCAL_BGM_EXTS, _SHARED_ALLOWED_CATS
from . import config as cfg


def _safe_stem(name: str | None, fallback: str) -> str:
    raw = (name or fallback).strip()
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "-", raw).strip("-.")
    return cleaned or fallback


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


def _resolve_local_bgm_file(rel_path: str) -> Path:
    root = cfg.LOCAL_BGM_DIR.resolve()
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
    root = cfg.SHARED_ASSETS_DIR.resolve()
    target = (root / rel_path.lstrip("/\\")).resolve()
    if not _is_within(target, root) or not target.is_file():
        raise HTTPException(status_code=404, detail="Shared asset file not found")
    return target


def _load_shared_manifest() -> list[dict[str, Any]]:
    idx_file = cfg.SHARED_ASSETS_DIR / "index.json"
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
            if rel and (cfg.SHARED_ASSETS_DIR / rel).is_file():
                alive.append(it)
        return alive
    except Exception:
        return []


def _save_shared_manifest(items: list[dict[str, Any]]) -> None:
    cfg.SHARED_ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    idx_file = cfg.SHARED_ASSETS_DIR / "index.json"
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
    cat_dir = cfg.SHARED_ASSETS_DIR / category
    cat_dir.mkdir(parents=True, exist_ok=True)
    rel = f"{category}/{item_id}{ext}"
    out_path = cfg.SHARED_ASSETS_DIR / rel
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
    if not cfg.LOCAL_BGM_DIR.is_dir():
        return []
    meta_by_rel: dict[str, dict[str, Any]] = {}
    manifest_file = cfg.LOCAL_BGM_DIR / "manifest.json"
    if manifest_file.is_file():
        try:
            data = json.loads(manifest_file.read_text(encoding="utf-8"))
            for item in data.get("tracks") or []:
                if isinstance(item, dict) and item.get("relativePath"):
                    meta_by_rel[str(item["relativePath"])] = item
        except Exception:
            pass

    tracks: list[dict[str, Any]] = []
    for fp in sorted(cfg.LOCAL_BGM_DIR.rglob("*")):
        if not fp.is_file() or fp.suffix.lower() not in _LOCAL_BGM_EXTS:
            continue
        rel = fp.relative_to(cfg.LOCAL_BGM_DIR).as_posix()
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
