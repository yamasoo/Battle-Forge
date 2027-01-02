"""Request bodies accepted by the Studio API."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel



class ExportPackRequest(BaseModel):
    pack: dict[str, Any]
    filename: str | None = None


class ExportGameRequest(BaseModel):
    kind: str
    bundle: dict[str, Any]
    filename: str | None = None


class ServiceEndpointsRequest(BaseModel):
    portalUrl: str | None = None
    nsUrl: str | None = None
    vnUrl: str | None = None
    asUrl: str | None = None
    csUrl: str | None = None


class SingleServiceRequest(BaseModel):
    baseUrl: str


class NsBookContextRequest(BaseModel):
    baseUrl: str
    bookId: str


class CsContextRequest(BaseModel):
    baseUrl: str
    query: str = ""
    kbId: str = ""
    collection: str = ""
    limit: int = 16


class LocalLlmRequest(BaseModel):
    providerId: str | None = None
    baseUrl: str | None = None
    model: str | None = None
    prompt: str
    systemPrompt: str | None = None
    previousErrors: list[str] = []


class LlmProviderUpsertRequest(BaseModel):
    id: str
    name: str
    type: str = "openai"
    baseUrl: str
    model: str = ""
    keyEnv: str = ""
    temperature: float = 0.4
    apiKey: str | None = None
    clearKey: bool = False
    setActive: bool = False


class LlmProviderIdRequest(BaseModel):
    providerId: str


class SharedAssetUploadItem(BaseModel):
    label: str
    dataUri: str
    tags: list[str] = []


class ComfyMossGenerateRequest(BaseModel):
    comfyUrl: str = "http://127.0.0.1:8188"
    prompt: str
    negative: str = ""
    width: int = 1024
    height: int = 1024
    seed: int = 0
    quality: str = "turbo"  # "turbo" (4-step) | "final" (25-step)
    unet: str = "hassakuMoss2_int8_convrot.safetensors"
    clip: str = "qwen3.5_9b_w4a8_gptq.safetensors"
    vae: str = "flux2-vae_small.safetensors"
    lora: str = "moss_image_sft_4step_v2.0.safetensors"
    savePrefix: str = "studio_gen"


class ComfyAceStepBgmRequest(BaseModel):
    comfyUrl: str = "http://127.0.0.1:8188"
    tags: str
    lyrics: str = "[Instrumental]"
    bpm: int = 116
    duration: float = 60.0
    keyscale: str = "D minor"
    timesignature: str = "4"
    seed: int = 0
    unet: str = "acestep_v1.5_xl_turbo_bf16.safetensors"
    clip1: str = "qwen_0.6b_ace15.safetensors"
    clip2: str = "qwen_1.7b_ace15.safetensors"
    vae: str = "ace_1.5_vae.safetensors"
    savePrefix: str = "bgm_acestep"
    saveToShared: bool = True
    sharedLabel: str = ""
    sharedTags: list[str] = []


class SharedAssetUploadRequest(BaseModel):
    category: str
    label: str
    dataUri: str
    tags: list[str] = []


class SharedAssetBatchUploadRequest(BaseModel):
    category: str
    items: list[SharedAssetUploadItem]
