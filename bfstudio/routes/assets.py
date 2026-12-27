"""Shared asset library and local CC0 BGM library."""

from __future__ import annotations

import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse, Response

from ..models import SharedAssetBatchUploadRequest, SharedAssetUploadRequest
from ..security import _is_within
from ..media import _detect_audio_mime, _detect_shared_mime, _load_shared_manifest, _range_response, _resolve_local_bgm_file, _resolve_shared_asset_file, _save_shared_asset_to_disk, _save_shared_manifest, list_local_bgm_tracks
from ..config import _SHARED_ALLOWED_CATS
from .. import config as cfg


def build_router(host: str = cfg.DEFAULT_HOST, port: int = cfg.DEFAULT_PORT) -> APIRouter:
    router = APIRouter()

    @router.get("/api/local-bgm")
    def api_local_bgm_list() -> JSONResponse:
        return JSONResponse({"ok": True, "tracks": list_local_bgm_tracks()})

    @router.get("/api/shared-assets")
    def api_shared_assets_list() -> JSONResponse:
        return JSONResponse({"ok": True, "items": _load_shared_manifest()})

    @router.post("/api/shared-assets/upload")
    def api_shared_assets_upload(req: SharedAssetUploadRequest) -> JSONResponse:
        item = _save_shared_asset_to_disk(req.category, req.label, req.dataUri, req.tags)
        items = _load_shared_manifest()
        items.insert(0, item)
        _save_shared_manifest(items)
        return JSONResponse({"ok": True, "item": item})

    @router.post("/api/shared-assets/batch-upload")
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
                old_path = cfg.SHARED_ASSETS_DIR / item["relativePath"]
                ext = old_path.suffix
                item["id"] = f"{item['id']}_{idx}"
                item["relativePath"] = f"{req.category}/{item['id']}{ext}"
                item["uri"] = f"./api/shared-assets/file?path={urllib.parse.quote(item['relativePath'], safe='')}"
                old_path.replace(cfg.SHARED_ASSETS_DIR / item["relativePath"])
            created.append(item)
        items = list(reversed(created)) + items
        _save_shared_manifest(items)
        return JSONResponse({"ok": True, "items": created})

    @router.delete("/api/shared-assets/{item_id}")
    def api_shared_assets_delete(item_id: str) -> JSONResponse:
        items = _load_shared_manifest()
        kept: list[dict[str, Any]] = []
        removed = False
        for it in items:
            if it.get("id") == item_id:
                removed = True
                rel = str(it.get("relativePath") or "")
                if rel:
                    fp = (cfg.SHARED_ASSETS_DIR / rel).resolve()
                    if _is_within(fp, cfg.SHARED_ASSETS_DIR) and fp.is_file():
                        try:
                            fp.unlink()
                        except OSError:
                            pass
            else:
                kept.append(it)
        if removed:
            _save_shared_manifest(kept)
        return JSONResponse({"ok": True, "removed": removed})

    @router.get("/api/shared-assets/file")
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

    @router.get("/api/local-bgm/file")
    def api_local_bgm_file(request: Request, path: str = Query(...)) -> Response:
        fp = _resolve_local_bgm_file(path)
        content = fp.read_bytes()
        ctype = _detect_audio_mime(content, fp.name, None)
        return _range_response(request, content, ctype, {"X-Content-Type-Options": "nosniff"})

    return router
