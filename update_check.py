"""GitHub update check module for Battle-Forge Studio (aligned with Novel Studio self_update).

Supports optional `GITHUB_TOKEN` / `GH_TOKEN` for higher API rate limits, and
automatically falls back to `git ls-remote` (rate-limit-free) when GitHub REST API
is rate-limited (HTTP 403/429) or unreachable.
"""

from __future__ import annotations

import json
import os
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

REPO = "yamasoo/Battle-Forge"
GITHUB_API = f"https://api.github.com/repos/{REPO}"
GITHUB_URL = f"https://github.com/{REPO}"
GITHUB_GIT_URL = f"https://github.com/{REPO}.git"
USER_AGENT = f"Battle-Forge-Studio/0.3.0 (+{GITHUB_URL})"
CACHE_TTL_SEC = 900  # 15 minutes

ROOT_DIR = Path(__file__).resolve().parent
_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}


def _git_cmd(*args: str, timeout: float = 5.0) -> str:
    try:
        proc = subprocess.run(
            ["git", *args],
            cwd=str(ROOT_DIR),
            capture_output=True,
            text=True,
            timeout=timeout,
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


def _resolve_github_token() -> str:
    return (os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or "").strip()


def _gh_get_json(url: str, timeout: float = 6.0) -> tuple[bool, Any, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": USER_AGENT,
    }
    token = _resolve_github_token()
    if token:
        headers["Authorization"] = f"Bearer {token}"

    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return True, json.loads(resp.read().decode("utf-8", errors="replace")), ""
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return False, None, "HTTP 404"
        if exc.code in {403, 429}:
            return False, None, f"HTTP {exc.code}: GitHub API rate limit"
        return False, None, f"HTTP {exc.code}: {exc.reason}"
    except Exception as exc:
        return False, None, str(exc)


def _git_ls_remote_head(branch: str) -> str:
    """Rate-limit-free fallback using `git ls-remote` to fetch remote branch HEAD short SHA."""
    out = _git_cmd("ls-remote", GITHUB_GIT_URL, f"refs/heads/{branch}", timeout=8.0)
    if not out:
        return ""
    first_line = out.splitlines()[0].strip()
    sha = first_line.split()[0] if first_line else ""
    return sha[:7] if len(sha) >= 7 else ""


def _git_ls_remote_latest_tag() -> str:
    """Rate-limit-free fallback using `git ls-remote --tags` to find the highest semver tag."""
    out = _git_cmd("ls-remote", "--tags", "--refs", GITHUB_GIT_URL, timeout=8.0)
    if not out:
        return ""
    tags: list[str] = []
    for line in out.splitlines():
        parts = line.strip().split()
        if len(parts) >= 2 and parts[1].startswith("refs/tags/"):
            tag = parts[1][len("refs/tags/") :].strip()
            if any(ch.isdigit() for ch in tag):
                tags.append(tag)
    if not tags:
        return ""
    tags.sort(key=_parse_semver, reverse=True)
    return tags[0].lstrip("vV")


def _commit_differs(latest_sha: str, cur_sha: str) -> bool:
    if not latest_sha or not cur_sha:
        return False
    return not latest_sha.startswith(cur_sha) and not cur_sha.startswith(latest_sha)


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
        "source": "github_api",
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
            result["has_update"] = _commit_differs(sha, cur_commit)
        else:
            # Rate-limit-free fallback via git ls-remote
            sha = _git_ls_remote_head("dev")
            if sha:
                result["source"] = "git_ls_remote"
                result["latest_commit"] = sha
                result["latest_message"] = "透過 git ls-remote 取得最新 dev 提交（免 API 限流）"
                result["release_url"] = f"{GITHUB_URL}/commits/dev"
                result["has_update"] = _commit_differs(sha, cur_commit)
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
            # Fallback 1: GitHub API main branch commit
            ok2, data2, err2 = _gh_get_json(f"{GITHUB_API}/commits/main")
            if ok2 and isinstance(data2, dict):
                sha = str(data2.get("sha") or "")[:7]
                msg = str(((data2.get("commit") or {}).get("message") or "")).splitlines()[0]
                result["latest_version"] = current_version
                result["latest_commit"] = sha
                result["latest_message"] = msg
                result["release_url"] = str(data2.get("html_url") or f"{GITHUB_URL}/commits/main")
                result["has_update"] = _commit_differs(sha, cur_commit)
            else:
                # Fallback 2: Rate-limit-free git ls-remote (tags first, then main HEAD)
                tag = _git_ls_remote_latest_tag()
                sha = _git_ls_remote_head("main")
                if tag or sha:
                    result["source"] = "git_ls_remote"
                    result["latest_version"] = tag or current_version
                    result["latest_commit"] = sha
                    result["latest_message"] = "透過 git ls-remote 取得最新狀態（免 API 限流）"
                    result["release_url"] = f"{GITHUB_URL}/releases" if tag else f"{GITHUB_URL}/commits/main"
                    if tag and _parse_semver(tag) > _parse_semver(current_version):
                        result["has_update"] = True
                    elif not tag and _commit_differs(sha, cur_commit):
                        result["has_update"] = True
                else:
                    result["error"] = f"無法連線至 GitHub 檢查更新：{err2 or err}"

    _CACHE[ch] = (now, result)
    return result
