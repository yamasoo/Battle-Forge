"""LLM provider settings and completions (keys stay in the OS keyring)."""

from __future__ import annotations


from fastapi import APIRouter
from fastapi.responses import JSONResponse

from ..models import LlmProviderIdRequest, LlmProviderUpsertRequest, LocalLlmRequest
from .. import config as cfg
from llm_providers import call_llm_provider, delete_llm_provider, get_public_llm_config, resolve_provider, set_active_llm_provider, test_llm_provider, upsert_llm_provider


def build_router(host: str = cfg.DEFAULT_HOST, port: int = cfg.DEFAULT_PORT) -> APIRouter:
    router = APIRouter()

    @router.get("/api/llm/providers")
    def api_llm_providers_get() -> JSONResponse:
        return JSONResponse({"ok": True, **get_public_llm_config()})

    @router.post("/api/llm/providers")
    def api_llm_providers_upsert(req: LlmProviderUpsertRequest) -> JSONResponse:
        cfg = upsert_llm_provider(req.model_dump(), set_active=req.setActive)
        return JSONResponse({"ok": True, **cfg})

    @router.post("/api/llm/active")
    def api_llm_active(req: LlmProviderIdRequest) -> JSONResponse:
        cfg = set_active_llm_provider(req.providerId)
        return JSONResponse({"ok": True, **cfg})

    @router.post("/api/llm/delete")
    def api_llm_delete(req: LlmProviderIdRequest) -> JSONResponse:
        cfg = delete_llm_provider(req.providerId)
        return JSONResponse({"ok": True, **cfg})

    @router.post("/api/llm/test")
    def api_llm_test(req: LlmProviderIdRequest) -> JSONResponse:
        prov = resolve_provider(req.providerId)
        res = test_llm_provider(prov)
        return JSONResponse(res, status_code=200 if res["ok"] else 502)

    @router.post("/api/ai/llm-complete")
    def api_ai_llm_complete(req: LocalLlmRequest) -> JSONResponse:
        prov = resolve_provider(req.providerId, req.baseUrl, req.model)
        user_msg = req.prompt
        if req.previousErrors:
            user_msg += "\n\n上一輪驗證發現以下錯誤，請修正後只輸出完整合法 JSON：\n- " + "\n- ".join(
                req.previousErrors[:8]
            )
        try:
            sys_prompt = (req.systemPrompt or "").strip() or (
                "You output strictly valid JSON for Battle-Forge DataPack scenarios."
            )
            content = call_llm_provider(
                prov,
                sys_prompt,
                user_msg,
                json_mode=True,
                timeout=60.0,
            )
            return JSONResponse({"ok": True, "content": content, "providerId": prov.get("id")})
        except Exception as exc:
            return JSONResponse({"ok": False, "content": "", "error": str(exc)}, status_code=502)

    return router
