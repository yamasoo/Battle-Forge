"""Assembles the Studio FastAPI app from the feature routers."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from . import config as cfg
from .routes import assets, comfy, export, integrations, llm, system
from .security import install_loopback_guard


def create_app(host: str = cfg.DEFAULT_HOST, port: int = cfg.DEFAULT_PORT) -> FastAPI:
    app = FastAPI(title="Battle-Forge Studio", version=cfg.APP_VERSION)
    install_loopback_guard(app)

    for module in (system, integrations, assets, comfy, llm, export):
        app.include_router(module.build_router(host, port))

    # Static files last, so they never shadow an API route.
    public_logh3_dir = cfg.ROOT_DIR / "public" / "assets" / "logh3"
    if public_logh3_dir.is_dir():
        app.mount("/assets/logh3", StaticFiles(directory=str(public_logh3_dir)), name="public_logh3_assets")
    if cfg.DIST_DIR.is_dir():
        app.mount("/", StaticFiles(directory=str(cfg.DIST_DIR), html=True), name="dist")
    return app
