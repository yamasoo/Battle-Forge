@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Battle-Forge Studio
set PYTHONIOENCODING=utf-8
set PYTHONUTF8=1

rem NOTE: keep this file UTF-8 (no BOM) with CRLF line endings.
rem ASCII-only comments: non-ASCII remarks get split by cmd in some code pages.
rem
rem Options:
rem   BF_VENV      = override virtualenv path (default: .venv inside project folder)
rem   BF_PORT      = override local Studio port (default: 8780)
rem   --setup-only = create venv and install Python deps, then exit
rem   --build      = force frontend rebuild via npm.cmd run build before launch
rem   --no-open    = do not auto-open browser window

set "SETUP_ONLY=0"
set "FORCE_BUILD=0"
for %%A in (%*) do (
  if /I "%%~A"=="--setup-only" set "SETUP_ONLY=1"
  if /I "%%~A"=="--build" set "FORCE_BUILD=1"
)

if defined BF_VENV (
  set "VENV=%BF_VENV%"
) else (
  set "VENV=%~dp0.venv"
)

rem 1. Detect or create Python virtualenv
if not exist "%VENV%\Scripts\python.exe" (
  echo [setup] Virtualenv not found. Creating: %VENV%
  where py >nul 2>nul && (py -3 -m venv "%VENV%") || (python -m venv "%VENV%")
  if not exist "%VENV%\Scripts\python.exe" (
    echo [error] Python 3.10+ not found. Please install Python first: https://www.python.org/downloads/
    if "%SETUP_ONLY%"=="0" pause
    exit /b 1
  )
  echo [setup] Upgrading pip...
  "%VENV%\Scripts\python.exe" -m pip install --upgrade pip >nul
)

rem 2. Install or update Python dependencies when requirements.txt changes
set "STAMP=%VENV%\requirements.installed"
fc /b requirements.txt "%STAMP%" >nul 2>nul
if errorlevel 1 (
  echo [setup] Installing Python dependencies from requirements.txt...
  "%VENV%\Scripts\python.exe" -m pip install -r requirements.txt
  if errorlevel 1 (
    echo [error] Python package install failed. Check your network and try again.
    if "%SETUP_ONLY%"=="0" pause
    exit /b 1
  )
  copy /y requirements.txt "%STAMP%" >nul
)

if "%SETUP_ONLY%"=="1" (
  echo [setup] Virtualenv is ready: %VENV%
  exit /b 0
)

rem 2b. Built-in art and BGM are stored with Git LFS. If git-lfs was not installed when the
rem     repo was cloned, the files are tiny pointer stubs: try to download them now.
findstr /b /c:"version https://git-lfs" "public\assets\builtin\backgrounds\naval_cutin.png" >nul 2>nul
if not errorlevel 1 (
  echo [assets] Built-in art/BGM are Git LFS pointers. Trying: git lfs install / git lfs pull
  where git >nul 2>nul && (git lfs install --local >nul 2>nul & git lfs pull)
  findstr /b /c:"version https://git-lfs" "public\assets\builtin\backgrounds\naval_cutin.png" >nul 2>nul
  if not errorlevel 1 (
    echo [warn] Could not download built-in assets. Install Git LFS from https://git-lfs.com
    echo [warn] then run:  git lfs install  and  git lfs pull   in this folder.
  ) else (
    set "FORCE_BUILD=1"
  )
)

rem 3. Ensure frontend dist bundle exists (build if missing or --build requested)
set "NEED_BUILD=0"
if not exist "dist\studio.html" set "NEED_BUILD=1"
if not exist "dist\index.html" set "NEED_BUILD=1"
if "%FORCE_BUILD%"=="1" set "NEED_BUILD=1"

if "%NEED_BUILD%"=="1" (
  echo [build] Building Battle-Forge Studio and Runtime frontend...
  where npm.cmd >nul 2>nul
  if errorlevel 1 (
    echo [error] npm.cmd not found. Install Node.js 18+ to build frontend assets.
    pause
    exit /b 1
  )
  set "NEED_INSTALL="
  if not exist "node_modules" set "NEED_INSTALL=1"
  rem a new package under packages\ needs npm install to be linked into node_modules\@battle-forge
  for /d %%P in (packages\*) do if not exist "node_modules\@battle-forge\%%~nxP" set "NEED_INSTALL=1"
  if defined NEED_INSTALL (
    echo [build] Installing Node packages...
    call npm.cmd install
    if errorlevel 1 (
      echo [error] npm install failed.
      pause
      exit /b 1
    )
  )
  call npm.cmd run build
  if errorlevel 1 (
    echo [error] Frontend build failed.
    pause
    exit /b 1
  )
)

rem 4. Launch local loopback Studio server
echo [run] venv: %VENV%
"%VENV%\Scripts\python.exe" studio_server.py %*
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" (
  echo [exit] Studio exited with code %EXIT_CODE%
  pause
)
exit /b %EXIT_CODE%
