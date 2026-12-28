"""Offline export endpoints."""

from __future__ import annotations


from fastapi import APIRouter
from fastapi.responses import JSONResponse, Response

from ..models import ExportGameRequest, ExportPackRequest
from ..media import _safe_stem
from ..exporting import build_game_html, build_offline_runtime_zip, build_portable_folder_zip, build_single_file_html, export_preflight
from .. import config as cfg


def build_router(host: str = cfg.DEFAULT_HOST, port: int = cfg.DEFAULT_PORT) -> APIRouter:
    router = APIRouter()

    @router.post("/api/export/preflight")
    def api_export_preflight(req: ExportPackRequest) -> JSONResponse:
        return JSONResponse({"ok": True, **export_preflight(req.pack)})

    @router.post("/api/export/single-html")
    def api_export_single_html(req: ExportPackRequest) -> Response:
        domain = str(req.pack.get("rules", {}).get("domain") or "pack")
        stem = _safe_stem(req.filename, f"battle-forge-{domain}-offline")
        html = build_single_file_html(req.pack)
        return Response(
            content=html.encode("utf-8"),
            media_type="text/html; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{stem}.html"'},
        )

    @router.post("/api/export/game-html")
    def api_export_game_html(req: ExportGameRequest) -> Response:
        stem = _safe_stem(req.filename, f"battle-forge-{req.kind}-game")
        html = build_game_html(req.kind, req.bundle)
        return Response(
            content=html.encode("utf-8"),
            media_type="text/html; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{stem}.html"'},
        )

    @router.post("/api/export/offline-zip")
    def api_export_offline_zip(req: ExportPackRequest) -> Response:
        domain = str(req.pack.get("rules", {}).get("domain") or "pack")
        stem = _safe_stem(req.filename, f"battle-forge-{domain}-runtime")
        zip_bytes = build_offline_runtime_zip(req.pack)
        return Response(
            content=zip_bytes,
            media_type="application/zip",
            headers={"Content-Disposition": f'attachment; filename="{stem}.zip"'},
        )

    @router.post("/api/export/portable-zip")
    def api_export_portable_zip(req: ExportPackRequest) -> Response:
        domain = str(req.pack.get("rules", {}).get("domain") or "pack")
        stem = _safe_stem(req.filename, f"battle-forge-{domain}-portable")
        zip_bytes = build_portable_folder_zip(req.pack)
        return Response(
            content=zip_bytes,
            media_type="application/zip",
            headers={"Content-Disposition": f'attachment; filename="{stem}.zip"'},
        )

    return router
