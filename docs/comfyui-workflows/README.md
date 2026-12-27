# Battle-Forge MOSS ComfyUI 示範工作流（純官方核心節點）

本目錄提供可直接拖曳匯入 ComfyUI 的 **MOSS-Image** 示範工作流 JSON，**100% 僅使用 ComfyUI 官方核心節點（零第三方自訂節點）**，並已針對 Battle-Forge 四種核心遊戲素材配置對應的標準長寬比。

## 工作流清單與建議長寬比

| 檔案 | 素材用途 | 預設解析度（長寬比） | 備選高解析度 | 說明 |
| :--- | :--- | :---: | :---: | :--- |
| `00_all_in_one_battle_forge_pack.json` | **四合一總包**（一次載入模型產 4 張） | 各群組獨立比例 | — | 省 VRAM 與重載時間；不需要的群組可右鍵 **Bypass Group** |
| `01_portrait_grid_4x4_1024x1024.json` | 武將頭像 4×4 網格（16 位不撞臉） | `1024 × 1024`（**1:1**） | `1536 × 1536` | 產出後直接進工坊「全區共用素材庫 → ✂ 網格切圖匯入 (4×4)」 |
| `02_strategic_map_16x9_1344x768.json` | 大戰略全域輿圖底圖 | `1344 × 768`（**16:9**） | `1536 × 864` | 深色低對比無文字古輿圖，疊上城池圓點與路線最清晰 |
| `03_tactical_battlefield_16x9_1344x768.json` | 即時會戰戰場底圖 | `1344 × 768`（**16:9**） | `1536 × 864` | 高空俯視暗色地表、中央無士兵干擾，利於辨識方陣與射界 |
| `04_battle_cutin_21x9_1536x640.json` | 會戰演出 Cut-in 橫幅 | `1536 × 640`（**21:9**） | `1344 × 768`（16:9 滿版） | 超寬電影橫幅＋左右暗角漸隱，適合疊在戰場中央橫切演出 |

> 所有解析度皆為 **16 的倍數**，完全符合官方 `EmptyFlux2LatentImage` 節點要求。

## 使用的官方核心節點（零自訂節點）

- `UNETLoader`：`hassakuMoss2_int8_convrot.safetensors`（`weight_dtype = default`）
- `LoraLoaderModelOnly`：`moss_image_sft_4step_v2.0.safetensors`（`strength_model = 1.0`）
- `CLIPLoader`：`qwen3.5_9b_w4a8_gptq.safetensors`（`type = moss_image`）
- `VAELoader`：`flux2-vae_small.safetensors`
- `EmptyFlux2LatentImage`：依場景設定寬高（`1024×1024` / `1344×768` / `1536×640`）
- `CLIPTextEncode`（正向 MOSS JSON ＋ 負向提示詞）
- `KSampler`、`VAEDecode`、`SaveImage`、`Note`

## 快速切換「4-step Turbo」與「25-step 精修」

- **預設（4-step Turbo 速出）**：`LoraLoaderModelOnly` 開啟，`KSampler` 設為 `steps = 4`、`cfg = 1.0`、`sampler = euler`、`scheduler = simple`。
- **切換為 25-step 精修（Final）**：點選 `LoraLoaderModelOnly` 按 `Ctrl+B` 繞過（Bypass），並將 `KSampler` 改為 `steps = 25`、`cfg = 2.5`、`sampler = er_sde`、`scheduler = simple`（此時負向提示詞會自動生效）。
