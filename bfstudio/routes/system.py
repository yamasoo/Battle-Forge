"""Health, update check and the Studio front page."""

from __future__ import annotations


from fastapi import APIRouter, Query
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse

from ..exporting import count_lfs_pointers
from ..suite import default_suite_endpoints
from ..config import APP_VERSION, WATCHDOG_SECONDS
from .. import config as cfg
from update_check import check_for_updates


def build_router(host: str = cfg.DEFAULT_HOST, port: int = cfg.DEFAULT_PORT) -> APIRouter:
    router = APIRouter()

    @router.get("/api/health")
    def api_health() -> JSONResponse:
        dist_ready = (cfg.DIST_DIR / "studio.html").is_file() and (cfg.DIST_DIR / "index.html").is_file()
        lfs_missing = count_lfs_pointers()
        base = f"http://{host}:{port}"
        return JSONResponse(
            {
                "ok": True,
                "service": "battle-forge-studio",
                "version": APP_VERSION,
                "host": host,
                "port": port,
                "distReady": dist_ready,
                # Built-in art/BGM still as Git LFS pointers (repo cloned without git-lfs).
                "builtinAssetsMissing": lfs_missing,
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

    @router.get("/api/system/check-update")
    def api_system_check_update(
        channel: str = Query("stable"),
        force: int = Query(0),
    ) -> JSONResponse:
        res = check_for_updates(APP_VERSION, channel=channel, force=bool(force))
        return JSONResponse(res)

    @router.get("/")
    def root_redirect():
        if (cfg.DIST_DIR / "studio.html").is_file():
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

    return router
