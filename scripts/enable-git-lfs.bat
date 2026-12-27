@echo off
chcp 65001 >nul
cd /d "%~dp0.."
title Battle-Forge: move built-in assets to Git LFS

rem Moves public\assets\builtin\*.png / *.mp3 to Git LFS on the CURRENT branch, then
rem commits and pushes. Old history is NOT rewritten (no force push needed).
rem Run it once, on the "advanced" branch, from a clone that has the real asset files.
rem ASCII-only comments on purpose (cmd splits non-ASCII remarks in some code pages).

where git >nul 2>nul
if errorlevel 1 (
  echo [error] git not found. Install Git for Windows first.
  pause
  exit /b 1
)
git lfs version >nul 2>nul
if errorlevel 1 (
  echo [error] Git LFS is not installed. Install it from https://git-lfs.com and run this again.
  pause
  exit /b 1
)

for /f "delims=" %%b in ('git branch --show-current') do set "BR=%%b"
echo Current branch: %BR%
if /I not "%BR%"=="advanced" (
  echo [warn] This is meant for the "advanced" branch. Close this window to stop,
  echo        or press any key to continue on "%BR%".
  pause >nul
)

rem Line-ending-only differences (CRLF vs LF) are not real changes; let git ignore them.
git config core.autocrlf true

rem Only tracked files matter: your own new files (untracked) are left alone.
git status --porcelain --untracked-files=no | findstr . >nul
if not errorlevel 1 (
  echo [error] You have uncommitted changes to tracked files:
  git status --short --untracked-files=no
  echo Commit or stash them first, then run this again.
  pause
  exit /b 1
)

findstr /b /c:"version https://git-lfs" "public\assets\builtin\backgrounds\naval_cutin.png" >nul 2>nul
if not errorlevel 1 (
  echo [error] The asset files here are LFS pointers, not real files. Run: git lfs pull
  pause
  exit /b 1
)

git lfs install --local
git lfs track "public/assets/builtin/**/*.png" "public/assets/builtin/**/*.mp3"
git add .gitattributes
git add --renormalize public/assets/builtin
git commit -m "build(assets): store built-in PNG/MP3 with Git LFS (no history rewrite)"
if errorlevel 1 (
  echo [error] Nothing was committed.
  pause
  exit /b 1
)
git lfs ls-files | find /c /v ""
git push -u origin %BR%
if errorlevel 1 (
  echo [error] Push failed. Check your network / GitHub login and run: git push
  pause
  exit /b 1
)
echo.
echo [done] Built-in assets are now stored with Git LFS on branch %BR%.
pause
