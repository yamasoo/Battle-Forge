# LOGH3 → Battle-Forge 移植分析與計畫

> 分析對象：`C:\Users\mayasoo\Downloads\LOGH3-v.1.4.0-20261015-windows-amd64`（下稱 LOGH3）  
> 目標專案：`E:\dev\Battle-Forge`（下稱 BF）  
> 版本：v.1.4.0-20261015（windows/amd64）

## 0. 執行摘要

- LOGH3 **不是 DOSBox 包裝**，而是一套以 Go 1.26.7 + Ebiten v2 重寫的《銀河英雄傳說 III》相容引擎；`original/` 內的原版 DOS 資料檔是它的資料來源。`gin3.exe` 是原生 Windows 執行檔（14.5 MB），不是模擬器。
- LOGH3 是**大戰略 + 回合制戰術**：32 個星域、月結算經濟/建造、82 名提督、8 種艦種、每艦隊多個艦艇群、41 格隊形槽、8 種陣形、32 張戰術地圖、索敵/補給/修理/占領/行星要塞。
- BF 目前是**即時 2D 戰術模擬器 + 工坊**（30 Hz `BattleSimulation`、6 項將領能力、修飾型陣形、橢圓地形、章節式戰役進度）。BF 已有一個 `logh_alliance` 範例包，但它不是 LOGH3 規則：它以 1,000 艘分艦隊、土地戰物理、6 陣形重現 8 場會戰。
- **建議**：把 LOGH3 做成 BF 內的一個**獨立模式/獨立資料包**（`pack.logh3`），不要改寫既有 `BattleSimulation` 去硬吃回合制規則。先做「戰術 MVP」（艦隊、提督、編成、陣形、地圖、回合階段、戰鬥結算），再做「戰略層」（星域、月結算、建造、移動、事件、AI、存檔）。
- **授權是硬限制**：LOGH3 包自標「含原版與衍生素材，僅本機完整包」，82 張肖像、45 組艦型、音樂、戰術地圖都是原版衍生。只能做**本機匯入器 + gitignored 本機素材**；不可 commit 或打包進公開發行。公開版只能用自製/CC0 素材，或只公開引擎與格式。
- **已知不確定性**：發行包沒有源碼（只有 `VERSION.json` 的檔名/SHA-256 清單），且 `data` 註解引用 92 份 `docs/re`、`docs/internals`、`docs/spec` 文件，這些文件未隨包發行；月結算公式在 `month-rollover-796-01.json` 也明說「月底結算的算式還沒解出來」。因此本計畫把規則分成「已驗證」「可校準近似」「待逆向」三級。

---

## 1. LOGH3 是什麼

### 1.1 技術架構（由 `VERSION.json` / `MANIFEST.json` 證實）

| 項目 | 內容 |
|---|---|
| 版本 | `v.1.4.0-20261015` |
| 平台 | windows / amd64 |
| 建置 | `go build -mod=vendor -trimpath -buildvcs=false -ldflags=-X main.buildVersion=v.1.4.0-20261015 -o ... ./cmd/gin3` |
| Go | `go1.26.7 linux/amd64`（交叉編譯 Windows） |
| GUI/音訊 | Ebiten v2、gomobile、oto/v3、OggVorbis |
| 源碼清單 | 1,584 檔（含 vendor 978；非 vendor 606）：`internal/game` 185、`internal/rules` 160、`internal/screen` 90、`internal/ai` 23、`internal/asset` 28、`internal/presentation` 26 等 |
| 實際檔數 | 588 檔、438.9 MiB；`MANIFEST.json` 列 604 檔，缺 17 檔（`LICENSE`/`README.txt`/`RIGHTS.txt` + 14 個授權檔） |

`original/` 內有 `GIN3.COM`、`GIN3PS.EXE`、`ADMIRAL.DT*`、`MAP00..31.CMP`、`BGM_*.MDS`、`*.VO5` 等 DOS 原版檔；`original/.jsdos/` 則是 DOSBox 設定。`start-original.cmd` 實際是 `gin3.exe -ai -1 -scale 1.5`（原版 AI 模式），不是啟動 DOSBox。`start-enhanced.cmd` 是 `-ai 1 -scale 1.5 -music-quality hd`。

### 1.2 可用的分析素材

| 素材 | 數量/大小 | 用途 |
|---|---|---|
| `data/*.json` | 98 檔、5.81 MiB | 逆向出的規則資料、畫面版面、字串表 |
| `art/` | 218 檔、146.0 MiB | 82 肖像 + 1 空白、45 組艦型（12 張 atlas）、3 張戰略圖、字型 atlas、材質 |
| `music/` | 99 檔、125.8 MiB | 72 個 OGG：50 根目錄（16 BGM、4 END、2 OPEN、28 SFX）+ 11 HD + 11 MT32 |
| `original/` | 164 檔、5.58 MiB | 32 張 `MAP*.CMP`、50 個 `VO5`、22 個 `MDS`、4 個 EXE/COM、DT 存檔/資料 |
| `soundfont/` | 4 檔、141.5 MiB | `FluidR3_GM.sf2`（MIT） |
| `gin3.exe` | 14.5 MB | Go/Ebiten 引擎本體 |

---

## 2. LOGH3 機制分析

### 2.1 時間與流程

- **戰略層是月回合制**：日期以宇宙曆年/月表示（例：796/1），`work-796-01.json` 有 `turn`、`military`、`tax_total`；`month-rollover-796-01.json` 直接量了 796/1 與 796/2 的國庫與 32 星域狀態。
- **戰術層是回合制、分階段**：`screen-battle.json` 的狀態欄列有 `phase_input`（輸入）、`phase_movement`（移動階段）、`phase_spotting`（索敵階段）、`phase_supply`（補給階段）、`phase_repair`（修理階段）。每回合結束會開戰術選單（`battle-menu.json`）：實行、資料、撤退、取進度、存進度、設定、結束。
- **可在戰鬥中存讀檔**：原版 `SAVEDATA.IDX`、`WORK.DT*`、`ADMIRAL.DT*`、`FLEET.DT*`、`PLANET.DT*`、`STELLAR.DT*`、`SHIP.DT*` 等；`DT8/DT9/DTA/DTX` 是四個存檔槽/起始情境。

### 2.2 戰略層

#### 星域圖

- **32 個星域**（0–31），名稱齊全（`ai-advance-routes.json` → `names`）：0 瓦爾哈拉（帝國首都）、31 巴拉特（同盟首都）、13 伊謝爾倫、14 費沙、16 亞斯提、28 巴米利恩、24 馬爾・亞迪特、22 蘭提馬利歐…等。
- 星域相鄰圖 `star-graph.json`：32 節點、**65 條無向邊**；邊權 10–18（0 是對角線，255 表示不相鄰）。原版另有每陣營一張 32×32 中點矩陣，重建路徑 `path(i,j) = path(i,T)+path(T,j)`；`edge_cost_note` 說非雙方皆 own 的邊在初始距離矩陣再加 `0x400`。
- 星域狀態（`strmap-regions.json`、`region-panel.json`）：擁有者（0 帝國 / 1 同盟 / 2 中立）、星域在戰略圖的區塊座標與 1bpp 遮罩、治安、行星數、艦隊數、孤立/占領/戰鬥狀態。
- 796/1 起始：帝國 10 星域、同盟 13、中立 9（`month-rollover-796-01.json`）。

#### 行星、經濟、後勤

- 行星/星域欄位（`month-rollover-796-01.json`、`planet-info-strategic.json`、`region-ships-796-01.json`）：經濟力、成長率（千分比）、稅率（千分比）、治安（unrest）、防衛力、士氣、飛彈/戰鬥機存量、七種艦艇存量（帝國與同盟各 7 個 uint32）。
- **成長表**（`growth-table.json`）：32 列「經濟門檻 → 千分比成長率」，查法 `first i with table[i+1].threshold >= economy`；行星防衛力 < 3000 時成長率再 ×3/2。
- **月結算**：`month-rollover-796-01.json` 明說月底算式未解完；可用的校準樣本：國庫 military 45592→42339、tax_total 10341→10413；星域 0 經濟 82302→83304（+1.22%）、治安 36→36、防衛 27300；星域 31 經濟 68282→70895、治安 24→32。
- **預算/徵稅/建造**：`budget-panel`、`production-panel`、`delivery-panel`、`build-plan-panel` 顯示每月生產計劃（七種艦艇）與月底交付；`rules.BuildPlan` 負責計算（源碼未提供，公式待驗證）。
- **艦艇存量**（`region-ships-796-01.json`）：七列戰艦、高速戰艦、巡航艦、航空母艦、驅逐艦、運補艦、修護艦；開局例如瓦爾哈拉 78000/36000/108000/10000/27000/15000/5000。
- **叛亂/占領/費沙事件**：源碼檔名有 `unrest`、`rebellion`、`phezzan`、`occupationreport`、`admiralfate`；`phezzan-report-panel.json`、`flip-report-panel.json`、`admiral-promotion-spec.json` 有版面與資料。

#### 提督與人事

- **82 名提督**（`keireki.json`）：帝國 40、同盟 42；含姓名、人物傳、旗艦名（34 個名稱）與 12 階軍銜（少尉→元帥）。
- 每筆 `ADMIRAL.DT*` 28 bytes ×82 = 2296 bytes；已解出的能力位移（`admiral-detail-panel.json`）：

| 能力 | 位移 | 能力 | 位移 |
|---|---:|---|---:|
| 統率力 | +11 | 光線砲 | +15 |
| 移動 | +12 | 飛彈 | +16 |
| 回轉 | +13 | 戰鬥機 | +17 |
| 營運 | +14 | 防禦 | +18 |
| 運用 | +23 | 占領 | +19 |

- **提督 + 副官**：`fleet-org-panel.json` 明說每一格能力是 `max(提督, 副官)`，副官贏的用 alt_ink；`default-adjutants.json` 是新編艦隊時的預設副官配對（6 對）。
- **升級/晉升**（`admiral-promotion-spec.json`）：40 個經驗門檻 `need`、12 個軍銜、層級門檻 `rank_thresholds = [0,2,4,6,8,12,16,20,24,29,34,39]`；提督 fate/死亡/被俘在 `internal/rules/admiral_fate.go`。
- **艦隊狀態**：`admiral-detail-panel.json` 註解：`+0x09 bit7` 待命中、`+0x09 == 0x7F` 執勤中、其餘出擊中；`+0x07 = 0xFF` 表示沒有艦隊。

### 2.3 艦隊與編成

#### 艦種表（`ship-kind-table.json`、`faction-and-kind-names.json`）

| 代號 | 艦種 | 滿編艘數 | 攻擊橢圓 a/b（帝國） | 攻擊橢圓 a/b（同盟） |
|---|---|---:|---|---|
| B | 戰艦 | 3000 | 100 / 95 | 100 / 95 |
| H | 高速戰艦 | 3000 | 95 / 85 | 95 / 85 |
| C | 巡航艦 | 4000 | 85 / 80 | 85 / 80 |
| A | 航空母艦 | 2000 | 240 / 180 | 240 / 180 |
| D | 驅逐艦 | 3000 | 80 / 75 | 78 / 73 |
| T | 運補艦 | 3000 | 60 / 57 | 60 / 57 |
| E | 修護艦 | 1000 | 60 / 58 | 60 / 58 |
| P | 偵察艦 | 1 | 50 / 50 | 60 / 60 |

- 戰鬥力權重（`ship-strength-weights.json`）：`ds:6032[艦種] × 現有艘數 × 1000 ÷ 滿編艘數`，權重 `[4,3,3,3,2,1,3,0]`。
- **攻擊橢圓**（`ship-kind-table.json` 註解）：`e = sqrt(1 − b²/a²)`；單擊公式分母 `K = (b²/a) ÷ (1 − e·cosθ) × 艦隊能力 ÷ 100`。`θ` 是相對艦隊/艦艇朝向的方位角。
- **艦隊組成**：`fleet-composition-templates.json` 有 16 組（key 0–15），每組 10 個 `(艦種, 隊形槽)`；第 0 組固定 `(0,20)` 是旗艦，旗艦若為高速戰艦（1）則樣板 0 改成 1。`fleet-standby-panel` / `fleet-composition-panel` 的編制容量 `+0x0E` 不是固定 8，會隨提督等級變動（資料只給觀測值，公式待確認）。
- **替換規則**：新編艦隊用 `ship-kind-fallback.json`（`ds:295C`，含 `0xFE`）；編隊時用 `fleet-editor.substitute`（`ds:2986`，不含 `0xFE`）；存量 ÷ 滿編 ≥ 1 才能編成一組。
- **艦隊移動力**（`fleet-editor.mobility`）：`100 − (270 − 2 × max(提督+23 運用, 副官+23 運用)) × table[組數] ÷ 100`，table `[0,0,7,14,21,28,35,42,49,56,63,0]`。文件驗證：萊因哈特（運用 115）2 組 98%、3 組 95%、8 組 81%。
- **行動選單**（`fleet-command-menu.json`、`unit-panel.json`）：艦隊戰術行動 移動/戰鬥/防禦/占領/待命；分隊 移動/編隊/索敵/歸隊；運補艦另有補給；修護艦另有修理；偵察分遣隊可歸隊；行星有情報/補給/補充/要塞砲。

### 2.4 戰術層

#### 戰場與地形

- **32 張戰術地圖**對應 32 星域：`screen-battle.json` 給出戰場 128×102 格、每格 16×20 → **2048×2040**；可視窗 28×18 格（448×360）；小地圖 128×128；世界格線每 240 px。
- **入口點**（`battle-entry-points.json`）：每張地圖的入口依「從哪個相鄰星域來」而不同，座標 = 欄×16、列×20。例：星域 0 從星域 0 來的入口 (21,14)→(336,280)，從星域 4 來的入口 (115,56)→(1840,1120)。
- **集結點**（`battle-terrain.json`）：每張地圖掃描 `MAP<nn>.CMP` 的圖塊 1 得到一組 rally points（座標在世界像素）。
- **通行規則**：`ATTR.DAT` 128 bytes 的 `block_mask`（0/15 等四位元遮罩）+ `quadrant_bits [0,2,4,8]`；格半寬 8、半高 10，艦隊 footprint 16，步進 8 → 以半格/象限判斷 16×16 足跡能否通過。

#### 隊形

- **41 個隊形槽**（`battle-formation-slots.json`）：中心槽 index 20 = (0,0)，其餘偏移為 −64..64、步進 16（x/y 為 4 位元組記錄的一對）。
- 分隊目的地 = `艦隊位置 + 槽位偏移（依艦隊朝向旋轉）`；艦艇記錄 `+0x05` 就是槽索引。
- **8 種陣形**（`fleet-editor.json`）：圓錐、紡錘、半月、V 字、M 字、T 字、分散、密集；每種有 10 組 `(艦種, 槽)` 樣板。
- 例：圓錐 `[(0,20),(0,24),(0,25),(5,29),(4,28),(4,30),(2,32),(2,35),(2,33),(2,34)]`。

#### 戰鬥流程與資源

- 每回合階段：輸入 → 移動 → 索敵 → 補給 → 修理（見 `screen-battle.json` 標籤；精確順序/交戰插入點需再以執行期或原始碼確認）。
- 分隊面板（`unit-panel.json`）：艦隊番號、提督、艦種、艘數、士氣（<50 用警示色）、艦隊/部隊行動、光線砲/飛彈/戰鬥機彈藥、補給物資、最高修理數、剩餘燃料回合。
- 索敵：資訊收集畫面分頁「治安/勢力/敵艦」（`info-panel.json`）；敵艦隊視窗需索敵等級 3（`enemy-fleet-window.json`）。
- 戰場命令選單（`battle-command-menus.json`）依對象切換：旗艦（移動/戰鬥/索敵）、一般分隊（移動/編隊）、運補（+補給）、修護（+修理）、偵察（+歸隊）、行星（情報/補給/補充）、要塞（+要塞砲）。
- 行星/要塞：行星有經濟力、防衛力、補給存量、飛彈/戰鬥機、七艦種存量；要塞有要塞砲；可占領。
- 勝負：`victory-report-panel.json`（確認、雙方、奪取星域數、勝利點）；`screen-battle.json` 狀態列有勝利點。

### 2.5 AI

- **戰略 AI**：`ai-advance-routes.json` 以 12 種戰略態勢（伊謝爾倫所有權 × `ds:8F48` × 費沙所有權）查表；帝國路線終止於星域 31，同盟終止於星域 0；另有伊謝爾倫/費沙單格路線。
- **戰術 AI**：源碼檔名顯示 `internal/ai` 有 `ai.go`、`focused.go`、`hero.go`、`original_board.go`、`original_build.go`、`original_decision.go`、`original_score.go`、`original_turn.go`、`tactical.go`；`gin3.exe` 可用 `-ai -1/1` 切換原版/增強 AI。

---

## 3. 資源清單與可用性

### 3.1 美術

| 目錄 | 內容 | 備註 |
|---|---|---|
| `art/face/` | 82 肖像 PNG + 1 空白 + 82 prompt；約 105 MiB | 1122×1402；`art/MANIFEST.json` 有名字、SHA-256、原圖 SHA-256 |
| `art/animation/` | 12 張 atlas PNG + 12 prompt + manifest | 45 組艦型；logical cell 256×102；atlas 約 1986×792 |
| `art/strategy/` | `empire.png`、`alliance.png`、`planets.png` + manifest | 戰略星圖/星球/徽章；local-only-original-derived |
| `art/material/` | `nebula-01.png`、`hull-01.png` + manifest | 生成材質，未用原圖作輸入 |
| `art/font/`、`font-sans/` | Noto Serif/Sans CJK TC atlas + manifest | SIL OFL 1.1；各約 9–10 MiB |

### 3.2 音樂/音效

- `music/`：16 首 BGM（`BGM_0F..7F` / `BGM_0M..7M`）、4 首 END、2 首 OPEN、28 個 SFX；皆 OGG。
- `music/hd/`：11 首 HD 重混（GeneralUser GS 2.0.3 音色）；`music/mt32/`：11 首 MT-32 音色（Munt 2.8.2，需玩家自備 ROM）。
- `soundfont/FluidR3_GM.sf2` 142 MB（MIT）。
- `original/BGM_*.MDS` 22 個 FM 音源序列、`ENDING/OPEN_*.MDS` 等。

### 3.3 原始資料/格式

- `original/MAP00..31.CMP`：32 張戰術地圖。`original/ATTR.DAT`：通行遮罩。`original/STRMAP.BIT`（48,000 B）、`STRMAP.RGN`（25,232 B）：戰略圖。
- `original/ADMIRAL.DT8/DT9/DTA/DTX`（2296 B）、`FLEET.*`（3904 B）、`PLANET.*`（6642 B）、`STELLAR.*`（4032 B）、`SHIP.*`（27456 B）、`WORK.*`、`KEIREKI.DAT`。
- `original/COMANI.BMG`（1,036,159 B）：交戰演出動畫；`GRAPH.IMG`、`FACE.AMG`、`IBM16.350` 字型、`*.VO5` 50 個語音/結局動畫。
- `original/.jsdos/`：`dosbox.conf`、`jsdos.json`（可供對照原版 DOS 行為，不是 gin3.exe 的執行路徑）。

### 3.4 授權/散布限制（必須遵守）

| 類別 | 標示 | 處置 |
|---|---|---|
| 整包 | `MANIFEST.json`: `含原版與衍生素材，僅本機完整包` | 不公開發布 |
| 肖像/艦型/戰略圖 | `art/README.md`、各 manifest：原版衍生，僅合法持有人本機使用 | 不放 repo、不進公開 release |
| 音樂 | `LIBRARY-SOURCES.json`: 玩家自備原版的真實衍生音訊，只留本機；`HD` manifest：不公開散布 | 不 commit；公開版用 CC0/自製 |
| 字型 | Noto Serif/Sans CJK TC，SIL OFL 1.1 | 可依 OFL 使用（保留授權） |
| 音色庫 | FluidR3 MIT；GeneralUser GS 自訂免費授權 | 可依授權使用，但 LOGH3 曲目本身仍是原版衍生 |
| 原始 DOS 檔 | 原版遊戲資料 | 只在本機讀取，不再散布 |

---

## 4. Battle-Forge 現況與落差

### 4.1 BF 已有能力

- **資料包**：`DataPack` 有 `rules / formations / weapons / templates / scenarios / campaigns / assets / termPacks / presentation / commanders`（`src/types/index.ts:505-523`）。
- **戰術模擬**：`BattleSimulation` 固定 30 Hz，連續即時（`src/engine/simulation.ts:81`），`advanceRealTime`、`step`、`pickBestTarget`/`computeSteeringIntent`、士氣/潰逃、目標/增援/護航/迷霧。
- **將領**：`CommanderSpec` 6 項（leadership/command/attack/defense/mobility/melee）+ 技能（`src/types/index.ts:309-324`）；`resolveCommanderModifiers` 用艦隊 45% + 分隊 55% 混合（`src/engine/commanders.ts:127-163`）。
- **陣形/地形**：`FormationPreset` 只是一個修飾器集合，換陣是幾何縮放與速度/火力/防禦倍率；`TerrainPatch` 是橢圓區域，沒有 128×102 tile grid 或遮擋路徑。
- **戰役**：`CampaignSpec.chapters` 只有章節串接、解鎖與 localStorage 勝利進度（`src/app/campaignProgress.ts`），沒有月回合、經濟、存量、艦隊位置。
- **素材**：`AssetKind` 有 `portrait`，但 runtime 沒有將領肖像的正式綁定/渲染；`BgmPlayer`/`SfxEngine` 可用；`studio_server.py` 匯出單檔 HTML 會把 pack 內嵌成 `window.__BF_EMBEDDED_PACK__`。
- **既有 LOGH**：`src/data/loghAlliance.ts` 是 8 場戰術會戰的「土地戰物理 + 宇宙皮」包，**不是** LOGH3 的 32 星域/回合制/8 艦種/41 槽規則。

### 4.2 落差矩陣

| LOGH3 需求 | BF 現況 | 影響 |
|---|---|---|
| 32 星域 + 月回合 + 經濟/建造 | 無 | 需要新戰略模組 |
| 82 提督 10 能力 + 副官 max | 6 能力、45/55 blend | 需要新將領資料與 resolver |
| 8 艦種、艦艇群、存量/補給/燃料 | 1 模板 = 1 分艦隊 | 需要新編成/群組模型 |
| 41 槽 + 8 陣形模板 | 6 個修飾型陣形 + 4 個分隊陣形 | 需要槽位/旋轉/模板 |
| 回合階段（輸入/移動/索敵/補給/修理） | 30Hz 連續 | 需要獨立戰術引擎或模式 |
| 32 張 tile 地圖 + 入口/集結/遮擋 | 橢圓地形 + 自由座標 | 需要 tile map/路徑 |
| 攻擊橢圓、彈藥/補給/修理/偵察 | 武器/彈藥/射程衰減 | 需要新戰鬥計算 |
| 肖像、45 艦型、BGM/SFX | 可綁 asset，但無肖像 UI | 需要 asset pipeline + UI |
| 公開散布原版衍生資源 | BF 匯出會內嵌 asset | 需要 local-only 閘門 |

---

## 5. 移植策略（建議）

### 5.1 推薦路線：獨立 `logh3` 模式，先戰術後戰略

1. **不要改寫既有 BF 即時引擎**。LOGH3 的回合階段、艦艇群、tile 地圖與 BF 的連續物理差異太大；硬塞會讓既有 25 個測試檔與 4 個內建專案風險升高。
2. 以 `DataPack.logh3`（optional）作為模式開關。BF 現有 `logh_alliance` 已用 `domain: 'land'` 當載體，建議沿用 `domain: 'land'` 或 `'space'` 作相容外殼，**不新增 `DomainId`**，避免 `getDataPack`、skins、驗證、匯出等全鏈改動。
3. 在 `src/main.ts` 開頭加入：若 `activePack.logh3` 存在，就 `bootstrapLogh3Runtime(...)`；否則跑既有 BF runtime。戰術與戰略 UI 都放在 `src/logh3/`。
4. **MVP 先做戰術**：先把「一場 LOGH3 會戰」跑通（32 張地圖任選、艦隊編成、8 陣形、回合階段、AI、結算），這已可作為 BF 的高品質新內容；之後再把戰略層接上。
5. 不追求第一篇就 100% 複刻未解公式；以 data JSON 的已驗證規則 + 可校準近似 + `approx` 標記。

### 5.2 目標模組邊界

```
src/types/logh3.ts              // Logh3Pack、Region、Admiral、Fleet、BattleMap、...
src/data/logh3.ts               // buildLogh3Pack()：從生成 JSON 組 DataPack
src/logh3/pack.ts               // 載入/驗證/版本遷移
src/logh3/campaign/
  state.ts                      // Logh3StrategicState
  reducer.ts                    // 命令：move/occupy/garrison/transport/standby/tax/build
  monthly.ts                    // 月結算、經濟、治安、防禦、生產交付
  ai.ts                         // 12 種態勢 → 路線表 + 艦隊評分
  events.ts                     // 費沙、占領、叛亂、提督 fate/晉升
  save.ts                       // 版本化存檔（localStorage/IndexedDB）
src/logh3/tactical/
  phaseEngine.ts                // input/movement/spotting/supply/repair/round end
  fleetOrg.ts                   // 群組、存量、替換、移動力
  formation.ts                  // 41 槽、8 陣形、旋轉、座標換算
  map.ts                        // 128×102 tile、遮擋、入口、集結點
  combat.ts                     // 攻擊橢圓、B/M/F、士氣、艦數、修理/補給
  ai.ts                         // 敵方戰術 AI
src/logh3/ui/                   // 戰略地圖、艦隊/行星/提督面板、戰術 HUD、結算
src/logh3/render/               // tile map、艦隊 sprite、mini-map、overlay
src/logh3/assets.ts             // local-only asset manifest / 縮圖 / 保護
scripts/import_logh3.py         // 本機匯入器（LOGH3 → local/logh3；不 commit 原素材）
```

### 5.3 建議的資料結構（草案）

```ts
interface Logh3Pack {
  schema: 'bf-logh3-1';
  mode: 'tactical-only' | 'grand-campaign';
  startDate: { year: 796; month: 1; day: 1 };
  regions: Logh3Region[];              // 32
  links: Array<{ a: number; b: number; cost: number }>; // 65
  shipKinds: Logh3ShipKind[];          // 8：B H C A D T E P
  admirals: Logh3Admiral[];            // 82
  fleets: Logh3Fleet[];                // 開局艦隊
  planets: Logh3Planet[];
  battleMaps: Logh3BattleMap[];        // 32
  aiRoutes: Logh3AiRoutes;
  events: Logh3Event[];
  source: { packVersion: string; localOnly: true; importedAt: string };
}

interface Logh3Region {
  id: number; name: string; bx: number; by: number; bw: number; bh: number;
  owner: 0 | 1 | 2;
  capital?: boolean; special?: 'iserlohn' | 'phezzan';
  economy: number; growthPerMille: number; taxPerMille: number;
  unrest: number; defence: number; morale: number;
  shipPools: { empire: number[]; alliance: number[] }; // 7 種
  missiles: number; fighters: number; supply: number;
  planets: number[];
}

interface Logh3Admiral {
  id: number; name: string; side: 0 | 1;
  level: number; exp: number; rank: number;
  fleetId?: string; flagship?: string; adjutantId?: number;
  stats: { leadership: number; mobility: number; turn: number; operations: number;
    admin: number; beam: number; missile: number; fighter: number; defense: number; occupation: number };
  portraitAssetId?: string; bio?: string;
}
```

### 5.4 與 BF 型別的接法

- `DataPack` 增加 optional `logh3?: Logh3Pack`；`parseDataPack`/`cloneDataPack`/驗證器保留該欄位。
- `CommanderSpec` 增加 optional `logh3?: { ...10 stats..., level, exp, rank, flagship, adjutantId, portraitAssetId }`；BF 原有的 6 項能力由 10 項映射/正規化（例如 leadership←統率力、attack←光線砲、defense←防禦、mobility←移動、command←運用、melee←戰鬥機），僅供 BF 既有 UI/技能使用；LOGH3 模式一律讀 `logh3` 原始值。
- 既有 `resolveCommanderModifiers` 的 45/55 blend **不套用到 LOGH3**；LOGH3 用新的 `resolveLogh3Effective(admiral, adjutant) = per-stat max`，以及 `fleetMobility` 公式。
- `FormationPreset` 不改；LOGH3 的 8 陣形放 `logh3.formations[]`（含 `slotsForKind` 模板與 41 槽座標），在建立艦隊群組時展開成 BF 實體或 LOGH3 自己的 tactical entity。
- 地圖：LOGH3 tile map 存成 `Logh3BattleMap { width:128, height:102, tileW:16, tileH:20, terrain: Uint8Array, blockMask, entryPoints, rallyPoints, backgroundAssetId }`；不要硬轉成 BF `TerrainPatch`。
- 既有 `TacticalRenderer`/`TacticalHud` 可重用 camera/input/audio/particles 等低階原語；LOGH3 的地圖/艦隊面板建議獨立 `Logh3BattleRenderer`/`Logh3BattleHud`，避免條件污染。

### 5.5 資源管線（本機優先）

1. `scripts/import_logh3.py --source <LOGH3 路徑> --out local/logh3 --profile tactical`：
   - 驗證 `MANIFEST.json`/`VERSION.json`/實際檔數，列缺檔警告；
   - 讀 `data/*.json`、`ADMIRAL.DT*`、`STRMAP.RGN`、`MAP*.CMP`，輸出 `local/logh3/normalized.json` 與 `source-hashes.json`；
   - 產生縮圖：肖像 240×300 WebP（82 張，約 2–3 MiB）；艦型 sprite 128×52/256×104 WebP；戰略 map 640×480 PNG/WebP；
   - 音樂只轉/選實際使用的 6–10 首（96–128 kbps OGG），不要搬 141 MB soundfont；
   - 用 `source-hashes.json` 記錄每個輸出對應的來源 SHA-256。
2. `local/` 加入 `.gitignore`；`logh3` 的 `assets` 用 `local:` 前綴/marker。
3. 匯出閘門：若 `pack.logh3.source.localOnly` 或 asset 有 `localOnly: true`，`build_single_file_html`/`downloadBfPack` 要顯示警告（或要求明確 `allowLocalOnly` 才允許本機輸出）；公開發行檢查必須拒絕。
4. 若要公開，建立 `logh3-public` clean-room 包：只保留規則/資料結構，使用自製/CC0 肖像、艦型、音樂與星域名；不搬 `keireki.json` 的人物傳文字。

---

## 6. 分階段工作計畫

估時以 1 名工程師 + AI 協助、含測試，不含未知公式的逆向。

### Phase 0：規格凍結與授權閘門（0.5–1 天）

- 決定：本機私有模式 vs 公開發行模式（建議先本機私有，mvp 後再做 clean-room）。
- 決定：戰術先行的 MVP 範圍（建議 32 張地圖 + 艦隊編成 + 8 陣形 + 回合階段 + 結算，不含月經濟）。
- 建立 `local/`、`.gitignore`、`docs/LOGH3_PORTING_PLAN.md`（本文件）。
- 驗收：所有參與者同意「不 commit LOGH3 原版衍生檔」；有一份 `localOnly` 清單。

### Phase 1：匯入器與正規化資料（2–3 天）

- 實作 `scripts/import_logh3.py`：解析 `data/*.json`、`ADMIRAL.DT*`（82×28）、`ship-kind-table`、`star-graph`、`strmap-regions`、`battle-entry-points`、`battle-terrain`、`fleet-editor`、`ai-advance-routes`、`month-rollover`。
- `MAP*.CMP` 解碼：先做「存在/尺寸/圖塊 1 集結點」驗證；若 CMP 解碼成本高，Phase 1 只輸出 original CMP 給前端 canvas 解，或先以 gin3.exe 截圖做背景（本機用）。
- 新增 `src/types/logh3.ts`、`src/data/logh3.ts`、`src/engine/forgeStore.ts` 的 `logh3` 保留與基本驗證。
- 驗收測試：32 星域、65 邊、82 提督（40/42）、8 艦種、32 地圖、41 槽、8 陣形、16 艦隊組成模板、12 AI 態勢；所有輸出有來源 SHA-256。

### Phase 2：艦隊/提督/編成核心規則（2 天）

- `resolveLogh3Effective(admiral, adjutant)`：逐項 max；`fleetMobility(groups)` 公式；`strengthWeight`；艦種滿編/替換表；旗艦與副官預設。
- 艦隊展開：`Logh3Fleet` → N 個群組；每群 `kind/slot/ships/current/morale/ammo/supply/fuel`；capacity 先讀資料，未解公式用 config。
- 陣形槽旋轉：`slotWorld = fleet.pos + rotate(slotOffset, heading)`；8 陣形模板套用；旗艦 slot 20。
- 驗收：Reinhard 移動力 2/3/8 組 = 98/95/81；槽位/旋轉單元測試；副官 max 測試。

### Phase 3：回合制戰術引擎 MVP（4–5 天）

- `phaseEngine`：input（下命令）→ movement（依移動力/地形）→ spotting（索敵等級/視野）→ supply（運補）→ repair（修護）→ combat resolution → round end（戰術選單/存讀檔/撤退）。
- `map`：128×102 tile、遮擋（block_mask/quadrant）、footprint、step、入口點（依來源星域）、集結點。
- `combat`：攻擊橢圓、B/M/F 三類武器、艦艇群傷害/士氣、彈藥消耗、補給/修理/燃料、旗艦/分隊狀態；先以文件公式與可調係數實作，對未解係數標 `approx`。
- `ai`：目標選擇、接戰、移動、編隊、撤退；先用簡單評分，保留替換介面。
- 驗收：可從 32 張地圖任一入口生成雙方艦隊，完整跑 3 回合，能結算勝負；所有公式測試通過。

### Phase 4：戰術 UI/渲染（3–5 天）

- tile map 渲染 + 28×18 視窗相機/縮放/小地圖/240px 格線；艦隊群 sprite（先 1 艘/群組代表，再換 45 組 atlas）。
- HUD：我方/敵方艦隊清單、分隊面板、狀態欄（宇宙曆/回合/階段/勝利點）、命令選單、行星/要塞情報、索敵切換。
- 本機肖像（司令/副官卡）與結算畫面；音樂/音效綁定（只綁實際選用曲目）。
- 驗收：與 BF 現有 UI 不互相 regression；`npm run build` + `vitest` 全綠；可操作一場完整戰術會戰。

### Phase 5：戰略層 MVP（4–5 天）

- `Logh3StrategicState`：32 星域、月回合、國庫、艦艇存量、行星、艦隊位置、提督位置/狀態、事件旗標。
- 月結算：依 `growth-table` 更新經濟/防禦成長（標已驗證）；稅收/預算/治安/叛亂/生產交付先以 796/1→796/2 樣本校準，公式標 `approx`；把未知公式集中成 config。
- 命令：艦隊移動（最短路徑、非 own 邊 +0x400）、占領、駐留、輸送、待命；行星情報/補給/補充；建造計劃/稅率。
- 戰鬥交接：戰略艦隊 → `Logh3BattleSetup`（地圖、入口、艦隊、行星）；戰鬥結果回寫損失、艦艇存量、占領、士氣、經驗/晉升。
- AI：12 態勢路線表 + 艦隊評分/攻擊目標；費沙/伊謝爾倫事件。
- 存檔：版本化 localStorage/IndexedDB，含 seed。
- 驗收：能從 796/1 起始跑 3 個月；占領/移動/建造/交戰/回寫可用；存讀檔一致；月結算與樣本誤差在約定容差內（經濟樣本 ±5% 起，公式可調）。

### Phase 6：戰略 UI/內容/發佈（3–4 天）

- 戰略地圖（32 星域、航線、勢力色、星系/行星/艦隊/提督面板、月結算報告）。
- 32 個星域的可玩劇本（依 `keireki`/歷史事件做章節；不直接搬人物傳文字到公開版）。
- `projectStore` 加 `builtin_logh3`（比照 `builtin_logh_alliance`）；Studio 顯示為第五個內建專案。
- 本機匯出流程（允許 local-only 的警告 + 檔名標記）；公開版 clean-room 清單。
- 驗收：完整 campaign 一輪、存讀檔、匯出/匯入、README/操作說明、測試與 build。

### 估時總覽

| 里程碑 | 範圍 | 估時 |
|---|---|---|
| M0 資料+Skeleton | Phase 0–1 | 3–4 天 |
| M1 戰術 MVP | Phase 2–4 | 9–12 天 |
| M2 完整戰略 | Phase 5–6 | 7–9 天 |
| 合計 | 完整 | 約 4–5 週（1 人 + AI） |

若只做「LOGH3 風格戰術包」可停在 M1（約 2 週）；若要 100% 復刻未解公式，另加逆向/校準時間。

---

## 7. 風險與待決策

| 風險 | 等級 | 對策 |
|---|---|---|
| 原版衍生素材不可散布 | 高 | local-only importer + gitignore + 匯出閘門 + clean-room 公開版 |
| 月結算/生產/部分戰鬥公式未解 | 高 | 分級（已驗證/近似/待逆向）；config 化；用 796/1→796/2 樣本校準；不接受「假精確」 |
| 發行包沒有源碼，92 份 docs 未附 | 高 | 以 data JSON + 樣本為準；必要時用 gin3.exe oracle/記憶體 dump 反推（限本機）；不要猜公式後宣稱原版 |
| 範圍膨脹成大戰略遊戲 | 高 | 先 M1 戰術 MVP 可獨立交付；戰略層後接；不改 BF 既有即時引擎 |
| 單檔 HTML 被 50–140 MB 音訊/肖像撐爆 | 中 | WebP 縮圖、只選用曲目、local-only 用 offline-zip/外部資產；不要匯入 soundfont |
| Big5/CMP/DT* 解碼錯誤 | 中 | 匯入器加 fixture/雜湊/抽樣驗證；先讀 `_note` 的已驗證欄位 |
| 與既有 `logh_alliance` 混淆 | 中 | 新 ID `builtin_logh3`、新資料包、UI 標題「LOGH3 模式」；不覆寫舊包 |
| BF 測試回歸 | 中 | LOGH3 走獨立分支；`DataPack.logh3` optional；新增測試，不改既有規則預設值 |

### 需要你拍板的 5 件事（本計畫的預設假設）

1. **目標**：完整 LOGH3 復刻，還是 BF 上的 LOGH3 風格模式？→ 預設：機制優先的 BF 模式，未解公式用近似。
2. **素材**：只做本機私有，還是要公開發行？→ 預設：本機私有 + 準備 clean-room 公開路徑。
3. **範圍**：先戰術 MVP 或直接全戰略？→ 預設：先戰術 MVP（M1），再做戰略。
4. **回合制**：LOGH3 模式用回合階段，還是改成 BF 即時？→ 預設：回合階段；既有 BF 包維持即時。
5. **資料外殼**：新增 `DomainId` 還是搭 `land`+`pack.logh3`？→ 預設：搭 `land`+`pack.logh3`，風險最小。

---

## 8. 驗收清單（Definition of Done）

- [ ] 匯入器可在乾淨機器上從 LOGH3 路徑重建 `local/logh3`，並輸出 SHA-256 清單。
- [ ] 資料驗證：32 星域 / 65 邊 / 82 提督 / 8 艦種 / 32 地圖 / 41 槽 / 8 陣形 / 16 組成模板 / 12 AI 態勢。
- [ ] 規則測試：fleetMobility 98/95/81；副官 max；攻擊橢圓；權重公式；替換規則。
- [ ] 戰術 E2E：任選地圖 → 入口進場 → 編隊 → 移動 → 索敵 → 補給 → 修理 → 結算 → 結果回寫。
- [ ] 戰略 E2E：796/1 開始 → 3 個月 → 移動/占領/建造/交戰 → 存檔 → 重載一致。
- [ ] 無回歸：`npm.cmd run build`、`npx.cmd vitest run` 全綠；既有 4 個內建專案不受影響。
- [ ] 公開發行檢查：不含 `localOnly` 素材；`git ls-files` 無 LOGH3 原版衍生檔。
- [ ] 文件：README 模式的啟動、匯入、存檔、限制與授權說明。

---

## 附錄：本分析的主要證據來源

- `MANIFEST.json`、`VERSION.json`、`art/MANIFEST.json`、`music/LIBRARY-SOURCES.json`、`music/hd/MANIFEST.json`、`music/mt32/SOURCES.json`
- `data/battle-formation-slots.json`、`data/fleet-editor.json`、`data/ship-kind-table.json`、`data/ship-strength-weights.json`、`data/fleet-composition-templates.json`
- `data/admiral-detail-panel.json`、`data/fleet-org-panel.json`、`data/admiral-promotion-spec.json`、`data/keireki.json`、`data/default-adjutants.json`
- `data/battle-terrain.json`、`data/battle-entry-points.json`、`data/screen-battle.json`、`data/unit-panel.json`、`data/battle-command-menus.json`、`data/battle-menu.json`
- `data/star-graph.json`、`data/strmap-regions.json`、`data/ai-advance-routes.json`、`data/month-rollover-796-01.json`、`data/region-ships-796-01.json`、`data/growth-table.json`
- BF：`README.md`、`src/types/index.ts`、`src/engine/simulation.ts`、`src/engine/commanders.ts`、`src/engine/forgeStore.ts`、`src/data/loghAlliance.ts`、`src/app/campaignProgress.ts`、`studio_server.py`
