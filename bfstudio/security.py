"""Loopback-only network boundary: URL checks, Host/Origin guard."""

from __future__ import annotations

import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

from .config import ALLOWED_LOOPBACK_HOSTS, DEFAULT_HOST, _SAFE_METHODS


def validate_loopback_url(raw_url: str) -> str:
    cleaned = (raw_url or "").strip().rstrip("/")
    parsed = urllib.parse.urlparse(cleaned)
    if parsed.scheme not in {"http", "https"} or (parsed.hostname or "").lower() not in ALLOWED_LOOPBACK_HOSTS:
        raise HTTPException(
            status_code=400,
            detail="Only loopback service URLs (127.0.0.1 / localhost / ::1) are allowed.",
        )
    return cleaned


def _http_get_json_loopback(base_url: str, path: str, timeout: float = 2.0) -> tuple[bool, Any, str]:
    try:
        clean_base = validate_loopback_url(base_url)
    except HTTPException as exc:
        return False, None, str(exc.detail)
    target = f"{clean_base}/{path.lstrip('/')}"
    req = urllib.request.Request(target, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status != 200:
                return False, None, f"HTTP {resp.status}"
            raw = resp.read().decode("utf-8", errors="replace")
            return True, json.loads(raw), ""
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as exc:
        return False, None, str(exc)


def resolve_loopback_host(raw_host: str | None) -> str:
    host = (raw_host or DEFAULT_HOST).strip()
    if host not in ALLOWED_LOOPBACK_HOSTS:
        print(
            f"[security] Non-loopback host '{host}' is not allowed; falling back to {DEFAULT_HOST}.",
            file=sys.stderr,
        )
        return DEFAULT_HOST
    return host


def _is_within(target: Path, root: Path) -> bool:
    """True when `target` (already resolved) sits inside `root`.

    Uses Path.is_relative_to instead of a string prefix test, which would wrongly accept a
    sibling folder such as `shared-assets-evil/` for the root `shared-assets/`.
    """
    try:
        return target.is_relative_to(root.resolve())
    except (OSError, ValueError):
        return False


def _host_without_port(raw: str) -> str:
    raw = (raw or "").strip().lower()
    if raw.startswith("["):
        end = raw.find("]")
        return raw[1:end] if end > 0 else raw
    return raw.rsplit(":", 1)[0] if raw.count(":") == 1 else raw


def _is_loopback_origin(origin: str) -> bool:
    if not origin or origin == "null":
        # `null` comes from file:// pages and sandboxed frames; treat it as foreign.
        return False
    parsed = urllib.parse.urlparse(origin)
    return parsed.scheme in {"http", "https"} and (parsed.hostname or "").lower() in ALLOWED_LOOPBACK_HOSTS


def install_loopback_guard(app: FastAPI) -> None:
    @app.middleware("http")
    async def loopback_guard(request: Request, call_next):
        """Block DNS-rebinding and cross-site requests.

        Binding to 127.0.0.1 is not enough: a malicious page can re-point its own domain at
        127.0.0.1, after which the browser treats it as same-origin. Checking the Host header
        defeats that, and checking Origin / Sec-Fetch-Site on state-changing requests stops
        other sites from driving the API (e.g. spending or leaking stored LLM keys).
        """
        host_hdr = _host_without_port(request.headers.get("host", ""))
        if host_hdr not in ALLOWED_LOOPBACK_HOSTS:
            return JSONResponse({"ok": False, "detail": "Invalid Host header (loopback only)."}, status_code=400)
        if request.method.upper() not in _SAFE_METHODS:
            origin = request.headers.get("origin")
            if origin is not None and not _is_loopback_origin(origin):
                return JSONResponse({"ok": False, "detail": "Cross-origin request refused."}, status_code=403)
            if request.headers.get("sec-fetch-site", "").lower() == "cross-site":
                return JSONResponse({"ok": False, "detail": "Cross-site request refused."}, status_code=403)
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        return response
