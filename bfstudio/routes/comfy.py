"""ComfyUI generation: MOSS images and ACE-Step 1.5 BGM."""

from __future__ import annotations

import base64
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse

from ..models import ComfyAceStepBgmRequest, ComfyMossGenerateRequest, SingleServiceRequest
from ..security import _http_get_json_loopback, validate_loopback_url
from ..media import _detect_audio_mime, _load_shared_manifest, _safe_stem, _save_shared_asset_to_disk, _save_shared_manifest
from .. import config as cfg


def build_router(host: str = cfg.DEFAULT_HOST, port: int = cfg.DEFAULT_PORT) -> APIRouter:
    router = APIRouter()

    @router.post("/api/integrations/comfy-status")
    def api_comfy_status(req: SingleServiceRequest) -> JSONResponse:
        try:
            base = validate_loopback_url(req.baseUrl)
            ok, stats, err = _http_get_json_loopback(base, "/system_stats", timeout=3.0)
            if not ok:
                return JSONResponse({"ok": False, "detail": f"無法連線本機 ComfyUI：{err}"}, status_code=502)
            sys_info = stats.get("system", {}) if isinstance(stats, dict) else {}
            return JSONResponse(
                {
                    "ok": True,
                    "comfyUrl": base,
                    "comfyVersion": str(sys_info.get("comfyui_version") or ""),
                    "detail": "ComfyUI 本機連線正常（純官方 MOSS 節點就緒）",
                }
            )
        except Exception as exc:
            return JSONResponse({"ok": False, "detail": f"無法連線本機 ComfyUI：{exc}"}, status_code=502)

    @router.post("/api/integrations/comfy-generate")
    def api_comfy_generate(req: ComfyMossGenerateRequest) -> JSONResponse:
        import random

        started = time.time()
        try:
            base = validate_loopback_url(req.comfyUrl or "http://127.0.0.1:8188")
        except HTTPException as exc:
            return JSONResponse({"ok": False, "error": exc.detail}, status_code=400)

        w = max(256, min(2048, (int(req.width or 1024) // 16) * 16))
        h = max(256, min(2048, (int(req.height or 1024) // 16) * 16))
        seed = int(req.seed) if int(req.seed or 0) > 0 else random.randint(1, 2_147_483_647)
        is_turbo = (req.quality or "turbo").strip().lower() != "final"
        prefix = _safe_stem(req.savePrefix, "studio_gen")

        api_prompt: dict[str, Any] = {
            "1": {
                "class_type": "UNETLoader",
                "inputs": {"unet_name": req.unet, "weight_dtype": "default"},
            },
            "3": {
                "class_type": "CLIPLoader",
                "inputs": {"clip_name": req.clip, "type": "moss_image", "device": "default"},
            },
            "4": {
                "class_type": "VAELoader",
                "inputs": {"vae_name": req.vae},
            },
            "5": {
                "class_type": "EmptyFlux2LatentImage",
                "inputs": {"width": w, "height": h, "batch_size": 1},
            },
            "6": {
                "class_type": "CLIPTextEncode",
                "inputs": {"text": req.prompt, "clip": ["3", 0]},
            },
            "7": {
                "class_type": "CLIPTextEncode",
                "inputs": {"text": req.negative or "", "clip": ["3", 0]},
            },
        }

        if is_turbo and (req.lora or "").strip():
            api_prompt["2"] = {
                "class_type": "LoraLoaderModelOnly",
                "inputs": {
                    "model": ["1", 0],
                    "lora_name": req.lora.strip(),
                    "strength_model": 1.0,
                },
            }
            model_ref = ["2", 0]
            steps, cfg, sampler_name = 4, 1.0, "euler"
        else:
            model_ref = ["1", 0]
            steps, cfg, sampler_name = 25, 2.5, "er_sde"

        api_prompt["8"] = {
            "class_type": "KSampler",
            "inputs": {
                "model": model_ref,
                "seed": seed,
                "steps": steps,
                "cfg": cfg,
                "sampler_name": sampler_name,
                "scheduler": "simple",
                "positive": ["6", 0],
                "negative": ["7", 0],
                "latent_image": ["5", 0],
                "denoise": 1.0,
            },
        }
        api_prompt["9"] = {
            "class_type": "VAEDecode",
            "inputs": {"samples": ["8", 0], "vae": ["4", 0]},
        }
        api_prompt["10"] = {
            "class_type": "SaveImage",
            "inputs": {"images": ["9", 0], "filename_prefix": f"BattleForge/{prefix}"},
        }

        # 1. Submit workflow to ComfyUI /prompt
        try:
            submit_body = json.dumps(
                {"prompt": api_prompt, "client_id": "battle-forge-studio"}
            ).encode("utf-8")
            submit_req = urllib.request.Request(
                f"{base}/prompt",
                data=submit_body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(submit_req, timeout=15.0) as resp:
                submit_res = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="replace")[:400]
            except Exception:
                pass
            return JSONResponse(
                {"ok": False, "error": f"ComfyUI 拒絕排程 (HTTP {exc.code})：{err_body}"},
                status_code=502,
            )
        except Exception as exc:
            return JSONResponse({"ok": False, "error": f"無法送出 ComfyUI 任務：{exc}"}, status_code=502)

        prompt_id = str(submit_res.get("prompt_id") or "")
        if not prompt_id:
            return JSONResponse({"ok": False, "error": f"ComfyUI 未回傳 prompt_id：{submit_res}"}, status_code=502)

        # 2. Poll /history/{prompt_id} until output image is ready
        deadline = time.time() + 240.0
        img_meta: dict[str, Any] | None = None
        while time.time() < deadline:
            time.sleep(0.8)
            ok_hist, hist, _ = _http_get_json_loopback(
                base,
                f"/history/{urllib.parse.quote(prompt_id, safe='')}",
                timeout=5.0,
            )
            if not ok_hist or not isinstance(hist, dict):
                continue
            entry = hist.get(prompt_id)
            if not isinstance(entry, dict):
                continue
            status = entry.get("status") if isinstance(entry.get("status"), dict) else {}
            if status.get("status_str") == "error":
                return JSONResponse(
                    {"ok": False, "error": f"ComfyUI 執行失敗：{status.get('messages') or '未知錯誤'}"},
                    status_code=502,
                )
            outputs = entry.get("outputs") if isinstance(entry.get("outputs"), dict) else {}
            save_out = outputs.get("10") if isinstance(outputs.get("10"), dict) else {}
            imgs = save_out.get("images") if isinstance(save_out.get("images"), list) else []
            if not imgs:
                for node_out in outputs.values():
                    if isinstance(node_out, dict) and isinstance(node_out.get("images"), list) and node_out["images"]:
                        imgs = node_out["images"]
                        break
            if imgs and isinstance(imgs[0], dict):
                img_meta = imgs[0]
                break

        if not img_meta:
            return JSONResponse({"ok": False, "error": "ComfyUI 生圖逾時（超過 240 秒），請檢查本機顯存或模型載入狀態"}, status_code=504)

        # 3. Fetch generated image bytes from /view
        qs = urllib.parse.urlencode(
            {
                "filename": str(img_meta.get("filename") or ""),
                "subfolder": str(img_meta.get("subfolder") or ""),
                "type": str(img_meta.get("type") or "output"),
            }
        )
        try:
            with urllib.request.urlopen(f"{base}/view?{qs}", timeout=20.0) as resp:
                raw_img = resp.read()
                ctype = (resp.headers.get("Content-Type") or "image/png").split(";")[0].strip()
        except Exception as exc:
            return JSONResponse({"ok": False, "error": f"讀取 ComfyUI 產出圖檔失敗：{exc}"}, status_code=502)

        b64 = base64.b64encode(raw_img).decode("ascii")
        return JSONResponse(
            {
                "ok": True,
                "dataUri": f"data:{ctype};base64,{b64}",
                "filename": str(img_meta.get("filename") or f"{prefix}.png"),
                "width": w,
                "height": h,
                "seed": seed,
                "quality": "turbo" if is_turbo else "final",
                "elapsedSec": round(time.time() - started, 1),
                "promptId": prompt_id,
            }
        )

    @router.post("/api/integrations/comfy-bgm-generate")
    def api_comfy_bgm_generate(req: ComfyAceStepBgmRequest) -> JSONResponse:
        import random

        started = time.time()
        try:
            base = validate_loopback_url(req.comfyUrl or "http://127.0.0.1:8188")
        except HTTPException as exc:
            return JSONResponse({"ok": False, "error": exc.detail}, status_code=400)

        bpm = max(40, min(220, int(req.bpm or 116)))
        duration = max(15.0, min(180.0, float(req.duration or 60.0)))
        seed = int(req.seed) if int(req.seed or 0) > 0 else random.randint(1, 2_147_483_647)
        prefix = _safe_stem(req.savePrefix, "bgm_acestep")
        tsig = req.timesignature if req.timesignature in {"2", "3", "4", "6"} else "4"

        # 100% official ComfyUI ACE-Step 1.5 Turbo workflow
        api_prompt: dict[str, Any] = {
            "1": {
                "class_type": "UNETLoader",
                "inputs": {"unet_name": req.unet, "weight_dtype": "default"},
            },
            "2": {
                "class_type": "ModelSamplingAuraFlow",
                "inputs": {"model": ["1", 0], "shift": 3.0},
            },
            "3": {
                "class_type": "DualCLIPLoader",
                "inputs": {
                    "clip_name1": req.clip1,
                    "clip_name2": req.clip2,
                    "type": "ace",
                    "device": "default",
                },
            },
            "4": {
                "class_type": "VAELoader",
                "inputs": {"vae_name": req.vae},
            },
            "5": {
                "class_type": "EmptyAceStep1.5LatentAudio",
                "inputs": {"seconds": duration, "batch_size": 1},
            },
            "6": {
                "class_type": "TextEncodeAceStepAudio1.5",
                "inputs": {
                    "clip": ["3", 0],
                    "tags": req.tags,
                    "lyrics": req.lyrics or "[Instrumental]",
                    "seed": seed,
                    "bpm": bpm,
                    "duration": duration,
                    "timesignature": tsig,
                    "language": "en",
                    "keyscale": req.keyscale or "D minor",
                    "generate_audio_codes": True,
                    "cfg_scale": 2.0,
                    "temperature": 0.85,
                    "top_p": 0.9,
                    "top_k": 0,
                    "min_p": 0.0,
                },
            },
            "7": {
                "class_type": "ConditioningZeroOut",
                "inputs": {"conditioning": ["6", 0]},
            },
            "8": {
                "class_type": "KSampler",
                "inputs": {
                    "model": ["2", 0],
                    "seed": seed,
                    "steps": 8,
                    "cfg": 1.0,
                    "sampler_name": "euler",
                    "scheduler": "simple",
                    "positive": ["6", 0],
                    "negative": ["7", 0],
                    "latent_image": ["5", 0],
                    "denoise": 1.0,
                },
            },
            "9": {
                "class_type": "VAEDecodeAudio",
                "inputs": {"samples": ["8", 0], "vae": ["4", 0]},
            },
            "10": {
                "class_type": "SaveAudioMP3",
                "inputs": {
                    "audio": ["9", 0],
                    "filename_prefix": f"BattleForge/{prefix}",
                    "quality": "V0",
                },
            },
        }

        try:
            submit_body = json.dumps(
                {"prompt": api_prompt, "client_id": "battle-forge-studio"}
            ).encode("utf-8")
            submit_req = urllib.request.Request(
                f"{base}/prompt",
                data=submit_body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(submit_req, timeout=15.0) as resp:
                submit_res = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="replace")[:400]
            except Exception:
                pass
            return JSONResponse(
                {"ok": False, "error": f"ComfyUI 拒絕 ACE-Step 1.5 排程 (HTTP {exc.code})：{err_body}"},
                status_code=502,
            )
        except Exception as exc:
            return JSONResponse({"ok": False, "error": f"無法送出 ACE-Step 1.5 任務：{exc}"}, status_code=502)

        prompt_id = str(submit_res.get("prompt_id") or "")
        if not prompt_id:
            return JSONResponse({"ok": False, "error": f"ComfyUI 未回傳 prompt_id：{submit_res}"}, status_code=502)

        deadline = time.time() + 240.0
        audio_meta: dict[str, Any] | None = None
        while time.time() < deadline:
            time.sleep(0.9)
            ok_hist, hist, _ = _http_get_json_loopback(
                base,
                f"/history/{urllib.parse.quote(prompt_id, safe='')}",
                timeout=5.0,
            )
            if not ok_hist or not isinstance(hist, dict):
                continue
            entry = hist.get(prompt_id)
            if not isinstance(entry, dict):
                continue
            status = entry.get("status") if isinstance(entry.get("status"), dict) else {}
            if status.get("status_str") == "error":
                return JSONResponse(
                    {"ok": False, "error": f"ACE-Step 1.5 執行失敗：{status.get('messages') or '未知錯誤'}"},
                    status_code=502,
                )
            outputs = entry.get("outputs") if isinstance(entry.get("outputs"), dict) else {}
            save_out = outputs.get("10") if isinstance(outputs.get("10"), dict) else {}
            auds = save_out.get("audio") if isinstance(save_out.get("audio"), list) else []
            if not auds:
                for node_out in outputs.values():
                    if isinstance(node_out, dict) and isinstance(node_out.get("audio"), list) and node_out["audio"]:
                        auds = node_out["audio"]
                        break
            if auds and isinstance(auds[0], dict):
                audio_meta = auds[0]
                break

        if not audio_meta:
            return JSONResponse({"ok": False, "error": "ACE-Step 1.5 產曲逾時（超過 240 秒）"}, status_code=504)

        qs = urllib.parse.urlencode(
            {
                "filename": str(audio_meta.get("filename") or ""),
                "subfolder": str(audio_meta.get("subfolder") or ""),
                "type": str(audio_meta.get("type") or "output"),
            }
        )
        try:
            with urllib.request.urlopen(f"{base}/view?{qs}", timeout=25.0) as resp:
                raw_audio = resp.read()
                ctype = _detect_audio_mime(raw_audio, str(audio_meta.get("filename") or ""), resp.headers.get("Content-Type"))
        except Exception as exc:
            return JSONResponse({"ok": False, "error": f"讀取 ACE-Step 1.5 音檔失敗：{exc}"}, status_code=502)

        b64 = base64.b64encode(raw_audio).decode("ascii")
        data_uri = f"data:{ctype};base64,{b64}"
        shared_item: dict[str, Any] | None = None
        if req.saveToShared:
            try:
                label = (req.sharedLabel or prefix).strip()
                shared_item = _save_shared_asset_to_disk(
                    "bgm",
                    label,
                    data_uri,
                    tags=list(req.sharedTags or ["ace-step-1.5"]),
                )
                manifest_items = _load_shared_manifest()
                manifest_items.insert(0, shared_item)
                _save_shared_manifest(manifest_items)
            except Exception as exc:
                print(f"[comfy-bgm-generate] saveToShared failed: {exc}")
                shared_item = None

        return JSONResponse(
            {
                "ok": True,
                "dataUri": data_uri,
                "audioUrl": shared_item["uri"] if shared_item else data_uri,
                "sharedItem": shared_item,
                "filename": str(audio_meta.get("filename") or f"{prefix}.mp3"),
                "duration": duration,
                "bpm": bpm,
                "seed": seed,
                "elapsedSec": round(time.time() - started, 1),
                "promptId": prompt_id,
            }
        )

    return router
