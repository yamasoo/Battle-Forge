"""Constants and folder locations.

Folder paths are always read as `cfg.X` (module attribute) by the rest of the package, so tests
and tools can repoint them with `monkeypatch.setattr(bfstudio.config, "DIST_DIR", ...)`.
"""

from __future__ import annotations

from pathlib import Path

APP_VERSION = "0.3.3"
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8780
ALLOWED_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}
WATCHDOG_SECONDS = 180
_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
MAX_UPLOAD_BYTES = 35 * 1024 * 1024

ROOT_DIR = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT_DIR / "dist"
PUBLIC_DIR = ROOT_DIR / "public"
LOCAL_BGM_DIR = ROOT_DIR / "assets" / "bgm"
SHARED_ASSETS_DIR = ROOT_DIR / "local" / "shared-assets"

_LOCAL_BGM_EXTS = {".mp3", ".ogg", ".wav", ".flac", ".m4a"}
_SHARED_ALLOWED_CATS = {"backgrounds", "portraits", "bgm", "sprites"}
_BUILTIN_PREFIXES = ("./assets/builtin/", "assets/builtin/", "/assets/builtin/")
