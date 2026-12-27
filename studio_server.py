"""Battle-Forge Studio local loopback server: command-line entry point.

The server itself lives in the `bfstudio` package (one module per feature, routers under
`bfstudio/routes/`). This file starts it and re-exports the most used helpers so existing
imports such as `from studio_server import create_app` keep working.
"""

from __future__ import annotations

import argparse
import os
import threading
import time
import urllib.request
import webbrowser

import uvicorn

from bfstudio import config as cfg
from bfstudio.app import create_app
from bfstudio.config import APP_VERSION, DEFAULT_HOST, DEFAULT_PORT
from bfstudio.exporting import (
    build_offline_runtime_zip,
    build_portable_folder_zip,
    build_single_file_html,
    collect_builtin_asset_refs,
    export_preflight,
    inline_builtin_assets,
)
from bfstudio.security import resolve_loopback_host

__all__ = [
    "APP_VERSION",
    "build_offline_runtime_zip",
    "build_portable_folder_zip",
    "build_single_file_html",
    "cfg",
    "collect_builtin_asset_refs",
    "create_app",
    "export_preflight",
    "inline_builtin_assets",
    "main",
]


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
