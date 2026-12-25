"""GitHub update check module for Battle-Forge Studio (aligned with Novel Studio self_update)."""

from __future__ import annotations

import json
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

REPO = "yamasoo/Battle-Forge"
GITHUB_API = f"https://api.github.com/repos/{REPO}"
GITHUB_URL = f"https://github.com/{REPO}"
USER_AGENT = f"Battle-Forge-Studio/0.3.0 (+{GITHUB_URL})"
CACHE_TTL_SEC = 900  # 15 minutes

ROOT_DIR = Path(__file__).resolve().parent
_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}


def _git_cmd(*args: str) -> str:
    try:
        proc = subprocess.run(
            ["git", *args],
            cwd=str(ROOT_DIR),
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        if proc.returncode == 0:
            return proc.stdout.strip()
    except Exception:
        pass
    return ""


def _parse_semver(v: str) -> tuple[int, ...]:
    nums = []
    for part in (v or "").lstrip("vV").split("."):
        digits = "".join(ch for ch in part if ch.isdigit())
        nums.append(int(digits) if digits else 0)
    return tuple(nums) if nums else (0,)


def _gh_get_json(url: str, timeout: float = 6.0) -> tuple[bool, Any, str]:
    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": USER_AGENT,
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return True, json.loads(resp.read().decode("utf-8", errors="replace")), ""
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return False, None, "HTTP 404"
        return False, None, f"HTTP {exc.code}: {exc.reason}"
    except Exception as exc:
        return False, None, str(exc)


def check_for_updates(current_version: str, channel: str = "stable", force: bool = False) -> dict[str, Any]:
    ch = "dev" if (channel or "").strip().lower() == "dev" else "stable"
    now = time.time()
    if not force and ch in _CACHE:
        ts, cached = _CACHE[ch]
        if now - ts < CACHE_TTL_SEC:
            return cached

    git_mode = (ROOT_DIR / ".git").exists()
    cur_commit = _git_cmd("rev-parse", "--short", "HEAD") if git_mode else ""
    cur_branch = _git_cmd("rev-parse", "--abbrev-ref", "HEAD") if git_mode else ""

    result: dict[str, Any] = {
        "ok": True,
        "repo": REPO,
        "repo_url": GITHUB_URL,
        "channel": ch,
        "current_version": current_version,
        "current_commit": cur_commit,
        "current_branch": cur_branch,
        "latest_version": "",
        "latest_commit": "",
        "latest_message": "",
        "has_update": False,
        "git_mode": git_mode,
        "release_url": GITHUB_URL,
        "release_notes": "",
        "checked_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "error": "",
    }

    if ch == "dev":
        ok, data, err = _gh_get_json(f"{GITHUB_API}/commits/dev")
        if ok and isinstance(data, dict):
            sha = str(data.get("sha") or "")[:7]
            msg = str(((data.get("commit") or {}).get("message") or "")).splitlines()[0]
            result["latest_commit"] = sha
            result["latest_message"] = msg
            result["release_url"] = str(data.get("html_url") or f"{GITHUB_URL}/commits/dev")
            if sha and cur_commit and not sha.startswith(cur_commit) and not cur_commit.startswith(sha):
                result["has_update"] = True
        else:
            result["error"] = f"無法檢查 dev 分支更新：{err}"
    else:
        ok, data, err = _gh_get_json(f"{GITHUB_API}/releases/latest")
        if ok and isinstance(data, dict) and data.get("tag_name"):
            tag = str(data.get("tag_name") or "").lstrip("vV")
            result["latest_version"] = tag
            result["release_url"] = str(data.get("html_url") or f"{GITHUB_URL}/releases")
            result["release_notes"] = str(data.get("body") or "")[:1200]
            if _parse_semver(tag) > _parse_semver(current_version):
                result["has_update"] = True
        else:
            # Fallback to main branch head commit when no GitHub Release has been published yet
            ok2, data2, err2 = _gh_get_json(f"{GITHUB_API}/commits/main")
            if ok2 and isinstance(data2, dict):
                sha = str(data2.get("sha") or "")[:7]
                msg = str(((data2.get("commit") or {}).get("message") or "")).splitlines()[0]
                result["latest_version"] = current_version
                result["latest_commit"] = sha
                result["latest_message"] = msg
                result["release_url"] = str(data2.get("html_url") or f"{GITHUB_URL}/commits/main")
                if sha and cur_commit and not sha.startswith(cur_commit) and not cur_commit.startswith(sha):
                    result["has_update"] = True
            else:
                result["error"] = f"無法連線至 GitHub 檢查更新：{err2 or err}"

    _CACHE[ch] = (now, result)
    return result
