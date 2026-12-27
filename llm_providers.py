"""Multi-provider LLM manager for Battle-Forge Studio.

Supports cloud LLM APIs (Google Gemini, OpenAI, Anthropic Claude, DeepSeek, OpenRouter, custom
OpenAI-compatible endpoints) and local loopback servers (Chat Studio / llama.cpp / Ollama).
API keys are stored ONLY in the OS Keyring under the project-scoped service namespace
`battle-forge-studio` (or read from project-scoped env `BF_LLM_<ID>_API_KEY`) and are NEVER
written in plaintext to `.studio/llm_config.json` or exported packages.
"""

from __future__ import annotations

import ipaddress
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from fastapi import HTTPException

try:
    import keyring  # type: ignore[import-untyped]
    from keyring.errors import PasswordDeleteError  # type: ignore[import-untyped]
except Exception:  # pragma: no cover - optional fallback when keyring not yet installed
    keyring = None  # type: ignore[assignment]
    PasswordDeleteError = Exception  # type: ignore[assignment,misc]

ROOT_DIR = Path(__file__).resolve().parent
STUDIO_DIR = ROOT_DIR / ".studio"
CONFIG_FILE = STUDIO_DIR / "llm_config.json"

KEYRING_SERVICE = "battle-forge-studio"
ALLOWED_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}
# Fallback env vars must look like an API-key variable, so a provider record can never be
# pointed at unrelated secrets on the machine (e.g. GITHUB_TOKEN, AWS_SECRET_ACCESS_KEY).
_KEY_ENV_RE = re.compile(r"^[A-Z][A-Z0-9_]{0,62}_API_KEY$")
_PROVIDER_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,47}$")

DEFAULT_LLM_PROVIDERS: list[dict[str, Any]] = [
    {
        "id": "gemini",
        "name": "Google Gemini API",
        "type": "gemini",
        "baseUrl": "https://generativelanguage.googleapis.com/v1beta",
        "model": "gemini-2.5-flash",
        "keyEnv": "GEMINI_API_KEY",
        "temperature": 0.4,
        "apiKey": "",
    },
    {
        "id": "openai",
        "name": "OpenAI",
        "type": "openai",
        "baseUrl": "https://api.openai.com/v1",
        "model": "gpt-4o-mini",
        "keyEnv": "OPENAI_API_KEY",
        "temperature": 0.4,
        "apiKey": "",
    },
    {
        "id": "anthropic",
        "name": "Anthropic Claude",
        "type": "anthropic",
        "baseUrl": "https://api.anthropic.com",
        "model": "claude-sonnet-4-20250514",
        "keyEnv": "ANTHROPIC_API_KEY",
        "temperature": 0.4,
        "apiKey": "",
    },
    {
        "id": "deepseek",
        "name": "DeepSeek",
        "type": "openai",
        "baseUrl": "https://api.deepseek.com/v1",
        "model": "deepseek-chat",
        "keyEnv": "DEEPSEEK_API_KEY",
        "temperature": 0.4,
        "apiKey": "",
    },
    {
        "id": "openrouter",
        "name": "OpenRouter",
        "type": "openai",
        "baseUrl": "https://openrouter.ai/api/v1",
        "model": "google/gemini-2.5-flash",
        "keyEnv": "OPENROUTER_API_KEY",
        "temperature": 0.4,
        "apiKey": "",
    },
    {
        "id": "local_cs",
        "name": "本機 Chat Studio / llama.cpp",
        "type": "openai",
        "baseUrl": "http://127.0.0.1:8020/v1",
        "model": "local-model",
        "keyEnv": "",
        "temperature": 0.4,
        "apiKey": "",
    },
    {
        "id": "local_ollama",
        "name": "本機 Ollama",
        "type": "openai",
        "baseUrl": "http://127.0.0.1:11434/v1",
        "model": "qwen2.5:14b",
        "keyEnv": "",
        "temperature": 0.4,
        "apiKey": "",
    },
]


def validate_llm_url(raw_url: str) -> str:
    """Allow loopback HTTP/HTTPS for local LLMs or public HTTPS for cloud LLM APIs."""
    cleaned = (raw_url or "").strip().rstrip("/")
    parsed = urllib.parse.urlparse(cleaned)
    host = (parsed.hostname or "").lower()
    if not host or parsed.scheme not in {"http", "https"}:
        raise HTTPException(status_code=400, detail="無效的 LLM API 位址（需為 http:// 或 https://）")
    if host in ALLOWED_LOOPBACK_HOSTS:
        return cleaned
    if parsed.scheme != "https":
        raise HTTPException(status_code=400, detail="雲端 LLM 位址必須使用 https://（本機請用 127.0.0.1 / localhost）")
    # Block private/link-local LAN IPs for SSRF hygiene
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            raise HTTPException(status_code=400, detail="基於安全邊界，禁止連線至非本機的內網 IP")
    except ValueError:
        pass
    return cleaned


def _mask_key(key: str) -> str:
    k = (key or "").strip()
    if not k:
        return ""
    if len(k) <= 8:
        return "••••"
    return f"{k[:4]}••••{k[-4:]}"


def _project_env_name(provider_id: str) -> str:
    clean = re.sub(r"[^A-Za-z0-9]+", "_", (provider_id or "").strip()).strip("_").upper() or "CUSTOM"
    return f"BF_LLM_{clean}_API_KEY"


def _keyring_account(provider_id: str) -> str:
    return f"llm:{(provider_id or '').strip()}"


def is_keyring_available() -> bool:
    if keyring is None:
        return False
    try:
        kr = keyring.get_keyring()
        return kr is not None and "fail" not in kr.__class__.__name__.lower()
    except Exception:
        return False


def _keyring_get(provider_id: str) -> str:
    if not is_keyring_available():
        return ""
    try:
        val = keyring.get_password(KEYRING_SERVICE, _keyring_account(provider_id))
        return (val or "").strip()
    except Exception:
        return ""


def _keyring_set(provider_id: str, secret: str) -> None:
    if not is_keyring_available():
        env_var = _project_env_name(provider_id)
        raise HTTPException(
            status_code=503,
            detail=f"系統 Keyring 尚未就緒（請重啟 start-studio.bat 安裝 keyring，或改用專案專用環境變數 {env_var}）",
        )
    try:
        keyring.set_password(KEYRING_SERVICE, _keyring_account(provider_id), secret)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"寫入系統 Keyring 失敗：{exc}") from exc


def _keyring_delete(provider_id: str) -> None:
    if not is_keyring_available():
        return
    try:
        keyring.delete_password(KEYRING_SERVICE, _keyring_account(provider_id))
    except PasswordDeleteError:
        pass
    except Exception:
        pass


def _resolve_effective_key(provider: dict[str, Any]) -> tuple[str, str]:
    if provider.get("adHoc"):
        return "", "none"
    pid = str(provider.get("id") or "").strip()
    # 1. Project-scoped OS Keyring (highest priority, isolated to battle-forge-studio)
    if pid:
        kr_val = _keyring_get(pid)
        if kr_val:
            return kr_val, f"keyring:{KEYRING_SERVICE}"
    # 2. Project-scoped environment variable (e.g. BF_LLM_GEMINI_API_KEY)
    proj_env = _project_env_name(pid)
    proj_val = (os.environ.get(proj_env) or "").strip() if pid else ""
    if proj_val:
        return proj_val, f"env:{proj_env}"
    # 3. Optional generic fallback env (e.g. GEMINI_API_KEY) if configured
    env_name = str(provider.get("keyEnv") or "").strip()
    if env_name and _KEY_ENV_RE.match(env_name):
        env_val = (os.environ.get(env_name) or "").strip()
        if env_val:
            return env_val, f"env:{env_name}"
    return "", "none"


def load_llm_config() -> dict[str, Any]:
    if CONFIG_FILE.is_file():
        try:
            data = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("providers"), list) and data["providers"]:
                return {
                    "activeId": str(data.get("activeId") or data["providers"][0].get("id") or "gemini"),
                    "providers": data["providers"],
                }
        except Exception:
            pass
    return {
        "activeId": "gemini",
        "providers": [dict(p) for p in DEFAULT_LLM_PROVIDERS],
    }


def save_llm_config(cfg: dict[str, Any]) -> None:
    STUDIO_DIR.mkdir(parents=True, exist_ok=True)
    tmp = CONFIG_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(CONFIG_FILE)


def get_public_llm_config() -> dict[str, Any]:
    cfg = load_llm_config()
    kr_ok = is_keyring_available()
    public_providers = []
    for p in cfg["providers"]:
        pid = str(p.get("id") or "")
        eff_key, key_source = _resolve_effective_key(p)
        public_providers.append(
            {
                "id": pid,
                "name": str(p.get("name") or pid),
                "type": str(p.get("type") or "openai"),
                "baseUrl": str(p.get("baseUrl") or ""),
                "model": str(p.get("model") or ""),
                "keyEnv": str(p.get("keyEnv") or ""),
                "projectEnv": _project_env_name(pid),
                "temperature": float(p.get("temperature") if p.get("temperature") is not None else 0.4),
                "hasKey": bool(eff_key),
                "keySource": key_source,
                "keyPreview": _mask_key(eff_key),
            }
        )
    return {
        "activeId": cfg["activeId"],
        "keyringAvailable": kr_ok,
        "keyringService": KEYRING_SERVICE,
        "providers": public_providers,
    }


def upsert_llm_provider(payload: dict[str, Any], set_active: bool = False) -> dict[str, Any]:
    cfg = load_llm_config()
    pid = str(payload.get("id") or "").strip()
    if not pid:
        raise HTTPException(status_code=400, detail="缺少供應商 id")
    if not _PROVIDER_ID_RE.match(pid):
        raise HTTPException(status_code=400, detail="供應商 id 只能使用英數字、底線、點與連字號（最多 48 字）")
    key_env = str(payload.get("keyEnv") or "").strip()
    if key_env and not _KEY_ENV_RE.match(key_env):
        raise HTTPException(
            status_code=400,
            detail="備援環境變數名稱必須是大寫並以 _API_KEY 結尾（例如 OPENAI_API_KEY）",
        )
    ptype = str(payload.get("type") or "openai").strip().lower()
    if ptype not in {"openai", "gemini", "anthropic"}:
        raise HTTPException(status_code=400, detail=f"不支援的協定類型：{ptype}")
    base_url = validate_llm_url(str(payload.get("baseUrl") or ""))

    existing = next((p for p in cfg["providers"] if p.get("id") == pid), None)
    new_key_input = payload.get("apiKey")
    clear_key = bool(payload.get("clearKey"))
    if clear_key:
        _keyring_delete(pid)
    elif isinstance(new_key_input, str) and new_key_input.strip():
        _keyring_set(pid, new_key_input.strip())

    # Never store plaintext apiKey in .studio/llm_config.json
    record = {
        "id": pid,
        "name": str(payload.get("name") or pid).strip(),
        "type": ptype,
        "baseUrl": base_url,
        "model": str(payload.get("model") or "").strip(),
        "keyEnv": key_env,
        "temperature": float(payload.get("temperature") if payload.get("temperature") is not None else 0.4),
    }
    if existing is not None:
        idx = cfg["providers"].index(existing)
        cfg["providers"][idx] = record
    else:
        cfg["providers"].append(record)

    if set_active:
        cfg["activeId"] = pid
    save_llm_config(cfg)
    return get_public_llm_config()


def set_active_llm_provider(provider_id: str) -> dict[str, Any]:
    cfg = load_llm_config()
    if not any(p.get("id") == provider_id for p in cfg["providers"]):
        raise HTTPException(status_code=404, detail=f"找不到供應商：{provider_id}")
    cfg["activeId"] = provider_id
    save_llm_config(cfg)
    return get_public_llm_config()


def delete_llm_provider(provider_id: str) -> dict[str, Any]:
    cfg = load_llm_config()
    remaining = [p for p in cfg["providers"] if p.get("id") != provider_id]
    if not remaining:
        raise HTTPException(status_code=400, detail="至少須保留一個 LLM 供應商")
    _keyring_delete(provider_id)
    cfg["providers"] = remaining
    if cfg["activeId"] == provider_id:
        cfg["activeId"] = remaining[0]["id"]
    save_llm_config(cfg)
    return get_public_llm_config()


def resolve_provider(provider_id: str | None = None, base_url_override: str | None = None, model_override: str | None = None) -> dict[str, Any]:
    """Return the provider record to call.

    A saved provider always keeps its own baseUrl: its API key must only ever travel to the
    endpoint the user configured in Settings. A request-level `baseUrl` is honoured only for an
    ad-hoc endpoint (no saved record), and such endpoints never receive a stored key.
    """
    cfg = load_llm_config()
    override = (base_url_override or "").strip()
    target_id = (provider_id or "").strip()
    if not target_id and not override:
        target_id = cfg["activeId"]
    found = next((p for p in cfg["providers"] if p.get("id") == target_id), None) if target_id else None
    if found:
        prov = dict(found)
        if override and override.rstrip("/") != str(prov.get("baseUrl") or "").rstrip("/"):
            raise HTTPException(
                status_code=400,
                detail="已儲存的 LLM 供應商不可在請求中改寫 API 位址；請到設定頁修改，或改用臨時端點",
            )
    else:
        prov = {
            "id": "",  # empty id => no keyring / project env lookup
            "name": "臨時端點",
            "type": "openai",
            "baseUrl": override or "http://127.0.0.1:8020/v1",
            "model": model_override or "local-model",
            "keyEnv": "",
            "temperature": 0.4,
            "apiKey": "",
            "adHoc": True,
        }
    if model_override and model_override.strip():
        prov["model"] = model_override.strip()
    return prov


def _post_json(url: str, payload: dict[str, Any], headers: dict[str, str], timeout: float) -> dict[str, Any]:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json", "Accept": "application/json", **headers},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except urllib.error.HTTPError as exc:
        body = ""
        try:
            body = exc.read().decode("utf-8", errors="replace")[:320]
        except Exception:
            pass
        raise RuntimeError(f"HTTP {exc.code}: {body or exc.reason}") from exc
    except Exception as exc:
        raise RuntimeError(str(exc)) from exc


def call_llm_provider(
    provider: dict[str, Any],
    system_prompt: str,
    user_prompt: str,
    *,
    json_mode: bool = True,
    timeout: float = 60.0,
) -> str:
    ptype = str(provider.get("type") or "openai").lower()
    base = validate_llm_url(str(provider.get("baseUrl") or ""))
    model = str(provider.get("model") or "").strip() or "local-model"
    temp = float(provider.get("temperature") if provider.get("temperature") is not None else 0.4)
    api_key, _ = _resolve_effective_key(provider)

    if ptype == "gemini":
        if not api_key:
            raise RuntimeError("Google Gemini API 缺少 API Key（請於設定頁填入或設定環境變數 GEMINI_API_KEY）")
        model_path = model if model.startswith("models/") else f"models/{model}"
        # Send the key as a header (not ?key=) so it never lands in URLs, logs or error text.
        url = f"{base}/{model_path}:generateContent"
        gen_cfg: dict[str, Any] = {"temperature": temp}
        if json_mode:
            gen_cfg["responseMimeType"] = "application/json"
        payload = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": gen_cfg,
        }
        raw = _post_json(url, payload, {"x-goog-api-key": api_key}, timeout)
        candidates = raw.get("candidates") or []
        parts = (((candidates[0] or {}).get("content") or {}).get("parts") or []) if candidates else []
        text = "".join(str(p.get("text") or "") for p in parts if isinstance(p, dict))
        if not text:
            raise RuntimeError("Gemini 回傳空白內容")
        return text

    if ptype == "anthropic":
        if not api_key:
            raise RuntimeError("Anthropic Claude 缺少 API Key（請於設定頁填入或設定環境變數 ANTHROPIC_API_KEY）")
        url = base if base.endswith("/v1/messages") else f"{base}/v1/messages"
        payload = {
            "model": model,
            "max_tokens": 4096,
            "temperature": temp,
            "system": system_prompt,
            "messages": [{"role": "user", "content": user_prompt}],
        }
        headers = {
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
        }
        raw = _post_json(url, payload, headers, timeout)
        blocks = raw.get("content") or []
        text = "".join(str(b.get("text") or "") for b in blocks if isinstance(b, dict) and b.get("type") == "text")
        if not text:
            raise RuntimeError("Anthropic 回傳空白內容")
        return text

    # Default: OpenAI-compatible Chat Completions (OpenAI, DeepSeek, OpenRouter, Chat Studio, llama.cpp, Ollama)
    parsed_host = (urllib.parse.urlparse(base).hostname or "").lower()
    if parsed_host not in ALLOWED_LOOPBACK_HOSTS and not api_key:
        pname = str(provider.get("name") or provider.get("id") or "雲端 LLM")
        proj_env = _project_env_name(str(provider.get("id") or ""))
        raise RuntimeError(
            f"「{pname}」尚未設定 API Key（請先輸入金鑰儲存至 Keyring，或設定環境變數 {proj_env}）"
        )

    if base.endswith("/chat/completions"):
        url = base
    elif base.endswith("/v1"):
        url = f"{base}/chat/completions"
    else:
        url = f"{base}/v1/chat/completions"

    headers = {}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    payload = {
        "model": model,
        "temperature": temp,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }
    raw = _post_json(url, payload, headers, timeout)
    content = str(((raw.get("choices") or [{}])[0].get("message") or {}).get("content") or "")
    if not content:
        raise RuntimeError("OpenAI 相容端點回傳空白內容")
    return content


def test_llm_provider(provider: dict[str, Any]) -> dict[str, Any]:
    t0 = time.perf_counter()
    eff_key, key_source = _resolve_effective_key(provider)
    key_preview = _mask_key(eff_key)
    try:
        reply = call_llm_provider(
            provider,
            "You are a concise connection check assistant.",
            "Reply with exactly: OK",
            json_mode=False,
            timeout=20.0,
        )
        ms = int((time.perf_counter() - t0) * 1000)
        return {
            "ok": True,
            "latencyMs": ms,
            "model": provider.get("model") or "",
            "reply": reply.strip()[:120],
            "keySource": key_source,
            "keyPreview": key_preview,
            "error": "",
        }
    except Exception as exc:
        ms = int((time.perf_counter() - t0) * 1000)
        return {
            "ok": False,
            "latencyMs": ms,
            "model": provider.get("model") or "",
            "reply": "",
            "keySource": key_source,
            "keyPreview": key_preview,
            "error": str(exc),
        }
