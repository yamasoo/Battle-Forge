#!/usr/bin/env python3
"""
Build a standalone, portable LOGH3 Remake folder under `local/logh3-remake/`.

Why a portable folder instead of a single mega-HTML file?
- `local/logh3/pack.json` (~4.3 MB) + 130 portraits/sprites/backgrounds/cut-ins
  + 11 BGM/SFX tracks total ~35 MB.
- Base64-inlining 35 MB into one HTML file bloats it to ~48 MB, stalls browser
  parsing, and hits `file://` audio/fetch quirks.
- A portable folder served over 127.0.0.1 via a 1-click launcher `.bat` boots
  instantly, streams MP3/OGG cleanly, and stays strictly inside `local/`
  (gitignored).
"""

from __future__ import annotations

import pathlib
import re
import shutil
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST_DIR = ROOT / "dist"
PUBLIC_LOGH3 = ROOT / "public" / "assets" / "logh3"
LOCAL_PACK = ROOT / "local" / "logh3" / "pack.json"
OUT_DIR = ROOT / "local" / "logh3-remake"

ASSET_SUBDIRS = ("portraits", "ships", "battle", "vfx", "cutin", "bg", "audio")

LAUNCHER_BAT = """@echo off
chcp 65001 >nul
title 銀河英雄傳說 III · REMAKE
cd /d "%~dp0"

set "PY="
where py >nul 2>nul && set "PY=py -3"
if "%PY%"=="" (
  where python >nul 2>nul && set "PY=python"
)
if "%PY%"=="" (
  echo [錯誤] 找不到 Python 3。請先安裝 Python 3，或將此資料夾透過任何本機靜態伺服器開啟。
  pause
  exit /b 1
)

echo ==================================================
echo   銀河英雄傳說 III · REMAKE 啟動中...
echo   關閉此視窗即可停止遊戲伺服器
echo ==================================================
%PY% serve.py
"""

SERVE_PY = """#!/usr/bin/env python3
import functools
import http.server
import socket
import threading
import webbrowser


def find_free_port(start: int = 8790, end: int = 8890) -> int:
    for port in range(start, end + 1):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    return 0


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        pass


def main() -> None:
    port = find_free_port()
    handler = functools.partial(QuietHandler, directory="www")
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    actual_port = server.server_address[1]
    url = f"http://127.0.0.1:{actual_port}/"
    print(f"已啟動本機伺服器：{url}")
    threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
"""

README_TXT = """銀河英雄傳說 III · REMAKE（獨立綠色免安裝版）
==============================================

【如何遊玩】
1. 雙擊「啟動銀英三REMAKE.bat」即可自動開啟瀏覽器開始遊戲。
2. 進度會保存在瀏覽器本機存檔槽（localStorage）。
3. 遊玩結束後直接關閉黑色命令提示字元視窗即可。

【資料夾結構】
- 啟動銀英三REMAKE.bat : 一鍵啟動本機伺服器並開啟遊戲
- serve.py             : 輕量本機靜態伺服器（只綁定 127.0.0.1）
- www/                 : 遊戲前端、完整星域資料包與全部頭像/艦艇/特效/背景/音樂

【注意事項】
- 本資料夾包含個人自製／本機匯入素材，請僅供個人本機遊玩與備份，勿上傳公開儲存庫。
"""


def copy_if_exists(src: pathlib.Path, dst: pathlib.Path) -> int:
    if not src.exists():
        return 0
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)
    return 1


def build() -> int:
    if not (DIST_DIR / "index.html").exists():
        print("ERROR: dist/index.html not found. Run `vite build` first.", file=sys.stderr)
        return 1

    www_dir = OUT_DIR / "www"
    if www_dir.exists():
        shutil.rmtree(www_dir, ignore_errors=True)
    www_dir.mkdir(parents=True, exist_ok=True)

    # 1. Copy and patch index.html to boot directly into LOGH3 Remake standalone mode
    raw_html = (DIST_DIR / "index.html").read_text(encoding="utf-8")
    patched_html = re.sub(
        r"<title>.*?</title>",
        "<title>銀河英雄傳說 III · REMAKE</title>",
        raw_html,
        count=1,
        flags=re.DOTALL,
    )
    standalone_hook = "<script>window.__LOGH3_STANDALONE__ = true;</script>\n  <script type=\"module\""
    if '<script type="module"' in patched_html:
        patched_html = patched_html.replace('<script type="module"', standalone_hook, 1)
    else:
        patched_html = patched_html.replace("</head>", "<script>window.__LOGH3_STANDALONE__ = true;</script>\n  </head>", 1)
    (www_dir / "index.html").write_text(patched_html, encoding="utf-8")

    # 2. Copy Vite-built JS/CSS assets referenced by dist/assets/
    dist_assets = DIST_DIR / "assets"
    www_assets = www_dir / "assets"
    www_assets.mkdir(parents=True, exist_ok=True)
    bundle_count = 0
    for item in dist_assets.iterdir():
        if item.is_file():
            # Skip studio-only bundles (referenced only by studio.html)
            if item.name.startswith("studio-"):
                continue
            shutil.copy2(item, www_assets / item.name)
            bundle_count += 1

    # 3. Copy drop-in LOGH3 assets (portraits, ships, battle, vfx, cutin, bg, audio)
    asset_files = 0
    for sub in ASSET_SUBDIRS:
        src_sub = PUBLIC_LOGH3 / sub
        if not src_sub.is_dir():
            continue
        dst_sub = www_assets / "logh3" / sub
        dst_sub.mkdir(parents=True, exist_ok=True)
        for f in src_sub.iterdir():
            if f.is_file():
                shutil.copy2(f, dst_sub / f.name)
                asset_files += 1

    # 4. Copy local/logh3/pack.json (32 regions, 82 admirals, 81 planets, 4 scenarios)
    pack_copied = copy_if_exists(LOCAL_PACK, www_dir / "local" / "logh3" / "pack.json")

    # 5. Write launcher + server + README
    (OUT_DIR / "啟動銀英三REMAKE.bat").write_text(LAUNCHER_BAT, encoding="utf-8")
    (OUT_DIR / "serve.py").write_text(SERVE_PY, encoding="utf-8")
    (OUT_DIR / "README.txt").write_text(README_TXT, encoding="utf-8")

    total_bytes = sum(p.stat().st_size for p in OUT_DIR.rglob("*") if p.is_file())
    print(f"Built standalone LOGH3 Remake at: {OUT_DIR}")
    print(f"  JS/CSS bundles : {bundle_count}")
    print(f"  LOGH3 assets   : {asset_files}")
    print(f"  Local pack.json: {'YES' if pack_copied else 'MISSING (clean-room fallback)'}")
    print(f"  Total size     : {total_bytes / (1024 * 1024):.2f} MB")
    return 0


if __name__ == "__main__":
    raise SystemExit(build())
