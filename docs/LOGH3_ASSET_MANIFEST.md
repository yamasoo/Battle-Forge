# LOGH3 模式待產生／可替換資源清單（Asset Manifest）

本清單列出 Battle-Forge LOGH3 模式目前使用「文字徽章／Canvas 程序特效／CC0 BGM」暫代的音樂與圖像資源。
只要將自行產生（原創或 AI 生成／CC0）的檔案依下方**精確路徑與檔名**放入 `public/assets/logh3/` 目錄，即可對應替換（路徑定義同步於 `src/logh3/assets/manifest.ts`）。

> **版權原則**：請勿放入原作《銀河英雄傳說 III SP》受版權保護之原圖或原曲；本清單專供原創／CC0 替換資源使用。

---

## 一、背景音樂（BGM）— `public/assets/logh3/audio/`

目前預設已自動串接工坊內已下載的 **CC0 1.0 BGM**（`assets/bgm/`），若想替換為自製交響曲，請放以下檔名：

| 檔名 | 建議規格 | 用途 | 目前預設替代（CC0） |
|---|---|---|---|
| `public/assets/logh3/audio/bgm_title.mp3` | MP3/OGG 128–192kbps | 標題／開局劇本選擇 | `assets/bgm/space_scifi/dark-intro - Dark Intro_0.ogg` |
| `public/assets/logh3/audio/bgm_strategy_empire.mp3` | MP3/OGG 128–192kbps | 帝國軍戰略星圖／內政 | `assets/bgm/strategy_deploy/covert-operations - covert_operations.mp3` |
| `public/assets/logh3/audio/bgm_strategy_alliance.mp3` | MP3/OGG 128–192kbps | 同盟軍戰略星圖／內政 | `assets/bgm/strategy_deploy/covert-operations - covert_operations.mp3` |
| `public/assets/logh3/audio/bgm_battle_normal.mp3` | MP3/OGG 128–192kbps | 艦隊會戰一般交戰 | `assets/bgm/naval_march/battle-theme-0 - Battle.mp3` |
| `public/assets/logh3/audio/bgm_battle_climax.mp3` | MP3/OGG 128–192kbps | 要塞攻防／決戰高潮 | `assets/bgm/naval_march/doom-in-the-morning - MorningAttack.mp3` |
| `public/assets/logh3/audio/bgm_victory.mp3` | MP3/OGG 128–192kbps | 會戰／戰役勝利號角 | `assets/bgm/land_medieval/medieval-victory-theme - victory_0.mp3` |
| `public/assets/logh3/audio/bgm_defeat.mp3` | MP3/OGG 128–192kbps | 會戰／戰役敗北挽歌 | `assets/bgm/space_scifi/dark-intro - Dark Intro_0.ogg` |

## 二、戰鬥與介面音效（SFX）— `public/assets/logh3/audio/`

| 檔名 | 建議規格 | 用途 | 目前狀態 |
|---|---|---|---|
| `public/assets/logh3/audio/sfx_beam_volley.ogg` | OGG/WAV <1.5s | 光線砲齊射音效 | 待補（靜音） |
| `public/assets/logh3/audio/sfx_fortress_gun.ogg` | OGG/WAV <2.5s | 要塞主砲（雷神之鎚）發射音效 | 待補（靜音） |
| `public/assets/logh3/audio/sfx_explosion.ogg` | OGG/WAV <1.5s | 艦隊擊沉／旗艦爆破音效 | 待補（靜音） |
| `public/assets/logh3/audio/sfx_ui_confirm.ogg` | OGG/WAV <0.3s | 指令下達／回合推進確認音 | 待補（靜音） |

---

## 三、提督頭像（82 位＋2 張通用）— `public/assets/logh3/portraits/`

目前使用「提督姓氏首字」文字徽章暫代。編號 `00`～`81` 直接對應 `local/logh3/pack.json` 的 `admirals[id]`：

| 檔名規則 | 數量 | 建議規格 | 說明 |
|---|---|---|---|
| `public/assets/logh3/portraits/admiral_00.png` ～ `admiral_39.png` | 40 張 | `128×128` PNG | 帝國軍 40 位提督頭像（ID 0～39） |
| `public/assets/logh3/portraits/admiral_40.png` ～ `admiral_81.png` | 42 張 | `128×128` PNG | 同盟軍 42 位提督頭像（ID 40～81） |
| `public/assets/logh3/portraits/admiral_default_empire.png` | 1 張 | `128×128` PNG | 帝國軍通用／未知提督頭像 |
| `public/assets/logh3/portraits/admiral_default_alliance.png` | 1 張 | `128×128` PNG | 同盟軍通用／未知提督頭像 |

---

## 四、艦艇圖示（雙陣營 × 8 艦種 = 16 張）— `public/assets/logh3/ships/`

目前使用幾何箭頭＋單字母代號（`B/H/C/A/D/T/E/P`）暫代。所有艦艇圖請**艦首朝右（0°）**、透明背景：

| 帝國軍檔名 | 同盟軍檔名 | 建議規格 | 艦種 |
|---|---|---|---|
| `public/assets/logh3/ships/ship_emp_B.png` | `public/assets/logh3/ships/ship_all_B.png` | `64×64` 透明 PNG | 戰艦（B） |
| `public/assets/logh3/ships/ship_emp_H.png` | `public/assets/logh3/ships/ship_all_H.png` | `64×64` 透明 PNG | 高速戰艦（H） |
| `public/assets/logh3/ships/ship_emp_C.png` | `public/assets/logh3/ships/ship_all_C.png` | `64×64` 透明 PNG | 巡航艦（C） |
| `public/assets/logh3/ships/ship_emp_A.png` | `public/assets/logh3/ships/ship_all_A.png` | `64×64` 透明 PNG | 航空母艦（A） |
| `public/assets/logh3/ships/ship_emp_D.png` | `public/assets/logh3/ships/ship_all_D.png` | `64×64` 透明 PNG | 驅逐艦（D） |
| `public/assets/logh3/ships/ship_emp_T.png` | `public/assets/logh3/ships/ship_all_T.png` | `64×64` 透明 PNG | 運補艦（T） |
| `public/assets/logh3/ships/ship_emp_E.png` | `public/assets/logh3/ships/ship_all_E.png` | `64×64` 透明 PNG | 修護艦（E） |
| `public/assets/logh3/ships/ship_emp_P.png` | `public/assets/logh3/ships/ship_all_P.png` | `64×64` 透明 PNG | 偵察艦（P） |

---

## 五、行星、要塞與戰場特效 — `public/assets/logh3/battle/` & `vfx/`

| 檔名 | 建議規格 | 用途 | 目前替代 |
|---|---|---|---|
| `public/assets/logh3/battle/planet_empire.png` | `96×96` 透明 PNG | 帝國領行星 | 藍圈＋`●行星`文字 |
| `public/assets/logh3/battle/planet_alliance.png` | `96×96` 透明 PNG | 同盟領行星 | 橘圈＋`●行星`文字 |
| `public/assets/logh3/battle/planet_neutral.png` | `96×96` 透明 PNG | 中立行星 | 灰圈＋`●行星`文字 |
| `public/assets/logh3/battle/fortress_iserlohn.png` | `128×128` 透明 PNG | 伊謝爾倫要塞 | 粗框圓＋射程虛線環＋`◆要塞`文字 |
| `public/assets/logh3/battle/fortress_geiersburg.png` | `128×128` 透明 PNG | 禿鷹之城要塞 | 粗框圓＋射程虛線環＋`◆要塞`文字 |
| `public/assets/logh3/vfx/vfx_beam.png` | `256×32` 透明 PNG | 光線砲齊射光束 | Canvas 雙層光束線＋`[光線齊射]`徽章 |
| `public/assets/logh3/vfx/vfx_missile.png` | `64×32` 透明 PNG | 飛彈齊射彈群 | Canvas 能量光束＋文字徽章 |
| `public/assets/logh3/vfx/vfx_fighter.png` | `64×64` 透明 PNG | 艦載機中隊 | Canvas 軌跡＋`[艦載機]`徽章 |
| `public/assets/logh3/vfx/vfx_fortress_beam.png` | `512×96` 透明 PNG | 要塞主砲超巨型光束 | Canvas 寬幅能量柱＋衝擊波＋`[◆要塞主砲]` |
| `public/assets/logh3/vfx/vfx_shield.png` | `128×128` 透明 PNG | 防禦陣勢護盾光環 | Canvas 六邊形護盾＋`[防禦 SHIELD +25%]` |
| `public/assets/logh3/vfx/vfx_explosion.png` | `256×256` 4×4 序列幀 PNG | 艦隊受創／擊沉爆破 | Canvas 衝擊波環＋`[-XXX 艘]`飄浮戰損 |

---

## 六、戰鬥特寫橫幅與背景 — `public/assets/logh3/cutin/` & `bg/`

| 檔名 | 建議規格 | 用途 | 目前替代 |
|---|---|---|---|
| `public/assets/logh3/cutin/cutin_attack_empire.png` | `640×160` PNG | 帝國軍齊射特寫底圖 | 頂部文字徽章戰術特寫橫幅 |
| `public/assets/logh3/cutin/cutin_attack_alliance.png` | `640×160` PNG | 同盟軍齊射特寫底圖 | 頂部文字徽章戰術特寫橫幅 |
| `public/assets/logh3/cutin/cutin_defend_empire.png` | `640×160` PNG | 帝國軍防禦陣勢特寫底圖 | 頂部文字徽章防禦橫幅 |
| `public/assets/logh3/cutin/cutin_defend_alliance.png` | `640×160` PNG | 同盟軍防禦陣勢特寫底圖 | 頂部文字徽章防禦橫幅 |
| `public/assets/logh3/cutin/cutin_fortress_gun.png` | `640×160` PNG | 要塞主砲發射特寫底圖 | 紅金警示文字特寫橫幅 |
| `public/assets/logh3/bg/bg_strategy_galaxy.jpg` | `1920×1080` JPG/WEBP | 銀河戰略星圖深空底圖 | 深空純色＋星圖格線 |
| `public/assets/logh3/bg/bg_tactical_space.jpg` | `2048×2040` JPG/WEBP | 會戰戰場深空星雲底圖 | 深空純色＋240px 戰術格線 |
