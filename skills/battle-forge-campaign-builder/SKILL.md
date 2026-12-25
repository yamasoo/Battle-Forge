---
name: battle-forge-campaign-builder
description: End-to-end engineering and design skill for building standalone multi-battle tactical campaign games on the Battle-Forge engine (data-driven 2D canvas simulation, dual-tier commanders, shell-over-physics reskinning, balanced AI pacing, and double-clickable offline HTML/ZIP packaging). Use in any AI LLM Harness (Antigravity, Claude Code, Codex, Cursor, or local LLM) when creating a new historical, sci-fi, or fantasy campaign DataPack for Battle-Forge.
---

# Battle-Forge 戰役遊戲建置規範（AI LLM Harness Skill）

本 Skill 總結在 Battle-Forge 引擎上從零建置、除錯、平衡到離線打包「多場連續戰役獨立遊戲」（如《銀河英雄傳說：自由行星同盟軍戰役集》）的完整標準流程與避坑清單。

---

## 一、架構與「套殼設計」原則

1. **物理底座 vs 視覺外殼分離**：
   - 若要製作「套著宇宙戰殼子的陸戰陣列遊戲」（如銀英傳千艘分艦隊會戰），物理層固定使用 `domain: 'land'`（方陣轉向、陣型變換、正面/側翼/背面裝甲、士氣凝聚力），再用 `presentation` + `termPacks` + `rules` 完整包好外殼：
     - `presentation.skin: 'space-opera'`（啟用星海星雲圖背景、視差星點、離子尾跡與光束艦隊渲染）。
     - `presentation.termPackId`: 綁定陣營與戰場用語（如 `blue: '自由行星同盟軍'`、`red: '銀河帝國軍'`）。
     - `rules.distanceUnit: 'ls'`（光秒）與 `rules.distanceScale`（如 `0.002`），確保比例尺與目標距離不露出「公里／公尺」破綻。
   - 若製作海戰或純陸戰，則對應使用 `naval` / `land` 原生皮膚與距離單位。

2. **標準化介面與安全規範**：
   - 使用者可見文字一律使用**繁體中文**；內部 ID、enum、規則參數維持標準英文小寫蛇形命名（`snake_case`）。
   - 前端 DOM 嚴禁字串拼接 HTML 或 `innerHTML`，一律使用 `src/ui/dom.ts` 的 `h()`。
   - 嚴格去識別化：程式碼、設定與文件中不可寫入本機絕對路徑或個人資訊。

---

## 二、世界座標與初始佈陣紅線（最常見踩坑）

1. **正座標世界中心（嚴禁負座標）**：
   - Battle-Forge 世界座標系為 **`[0, worldWidth] × [0, worldHeight]`**，戰場正中央為 **`(worldWidth / 2, worldHeight / 2)`**（例如 `6400 × 4200` 的中心為 `(3200, 2100)`）。
   - **絕對不可**以 `(0, 0)` 為中心放置單位或目標區，否則部署區會被 `deploymentZoneBounds()` 裁切並全部擠在左上角。
2. **初始佈陣最小間距**：
   - 單一單位邊長為 `UNIT_LEN`（例如 `baseWidth: 120, baseLength: 120`）。
   - 同陣營相鄰分隊的中心距離**必須 ≥ `2.5 × UNIT_LEN`**（即單位間淨空至少 `1.5 × UNIT_LEN`，例如 `UNIT_LEN = 120` 時相鄰中心距 ≥ `300`～`340`），避免開局黏在一起看不清或剛開打就互撞。
   - `rules.divisionSpacing` 同步設為 ≥ `2.5 × UNIT_LEN`（例如 `340`），確保分艦隊整隊移動時保持清楚展開隊形。
3. **兩軍起始距離**：
   - 藍紅兩軍前鋒起始距離建議落在 **`1.3x–1.8x` 主砲最大射程**，讓玩家在部署階段有空間調整陣型與規劃轉折點，不會開戰第 1 秒就被集火。

---

## 三、交戰距離、命中衰減、貼身亂戰與將領數值平衡

1. **嚴格限制接戰距離（10–15 倍單位長度）**：
   - 遠程主砲 `range` 嚴格控制在 **`10.5 × UNIT_LEN` 至 `14.5 × UNIT_LEN`**（例如 `UNIT_LEN = 120` → `1260–1740`）。
   - 近戰／艦載機武器 `range` 控制在 **`2.5 × UNIT_LEN` 至 `5.5 × UNIT_LEN`**。
2. **指數級距離命中衰減 ＋ 貼身重疊亂戰**：
   - `rules.combat.exponentialHitFalloff`: 設為 `1.65–1.85`（公式 `exp(-k * d / range)`），越遠命中越低、貼近命中越高。
   - `rules.combat.overlapBrawlEnabled: true`：兩軍重疊貼身時，重型長距離主砲火力受懲罰，改由近戰火砲與艦載機造成高烈度雙方互損。
3. **雙層將領系統（艦隊司令 45% ＋ 分艦隊司令 55%）**：
   - 在 `pack.commanders` 定義六圍（`leadership`, `command`, `attack`, `defense`, `mobility`, `melee`，基準 `70 = 1.00x`）。
   - 原著／歷史有記載的艦隊總司令必須填入 `scenario.fleetCommanders`；未提及的分艦隊將領統一填入全 `70` 的「平均型將領」模板，避免數值空洞或膨脹失衡。
4. **防止前 15 秒過早潰散（關鍵平衡調校）**：
   - 多發齊射武器（`salvoCount >= 4`）的**單發** `cohesionDamage` 不可設太高，建議壓在 **`1.8–3.2`** 之間。
   - 分隊 `maxIntegrity` 與 `maxCohesion` 須配合齊射 DPS 放大（例如 `integrity × 1.3`、`cohesion × 1.45`），確保雙邊交火至少能支撐數十秒的戰術變陣與側翼迂迴，而非接觸即潰。
   - 弱勢方（如歷史上兵力劣勢的同盟軍）的穿甲（`penetration`）須能有效擊穿敵方正面裝甲（避免大量跳彈），保留戰術翻盤與達成戰略目標的實質空間。

---

## 四、戰役關卡與目標區設計原則

1. **多樣化戰略勝負條件（不可全都是殲滅戰）**：
   - 5 章標準戰役建議混合設計：
     - **突圍／撤退護送（`escort`）**：將核心單位帶入指定安全撤退區。
     - **殿後堅守（`hold_point`）**：在敵軍猛攻下守住戰略要點達指定秒數（如 45–50 秒）。
     - **敵軍增援計時戰**：透過 `reinforcements` 在中盤觸發側翼奇襲或援軍合圍。
     - **斬首突擊（`destroy_flagship`）**：趁敵援軍未到前集火擊破敵軍總旗艦。
     - **地形峽口防禦**：善用不可通行或減速地形製造交叉火網。
2. **撤退／突圍目標區「3/4 距離」法則**：
   - 撤退目標區**絕不可**放在我方開局正後方（毫無挑戰性），也不宜貼死地圖最遠端角落（跑太久拖沓）。
   - 應放在**敵方側翼外緣約 3/4 突破距離處**，迫使玩家正面牽制或從側翼撕開缺口護送主力通過。
3. **完整戰役串聯結構（`pack.campaigns`）**：
   - 每個章節必須包含 `id`, `title`, `scenarioId`, `unlockAfter`（串起破關順序）, `briefing`（戰前簡報）, `debriefWin` / `debriefLose`（戰後講評）, `seed`（固定可重現種子）。

---

## 五、操作手感、節奏與獨立匯出檢查

1. **人類遊玩節奏與操作**：
   - 速度檔位維持 `0.5x / 1x / 2x / 5x`，即時循環套用舒適時間縮放（不影響無頭模擬測試）。
   - 多單位分隊必須**整隊同步移動**（以分隊最慢成員配速並分配偏移航點），且急轉彎自動降速、航點到達半徑隨單位尺寸放大（防原地轉圈圈）。
   - 戰場必須繪製明顯的**目標區域高亮圈**與**畫面外目標方向箭頭＋距離**。
2. **獨立匯出純淨化與 `file://` 雙擊規範**：
   - 匯出獨立遊戲（`window.__BF_EMBEDDED_PACK__`）時，自動隱藏 `Studio`、`⚒ 編隊`、`海戰/陸戰/宇宙戰` 切換列，改顯示 **開始畫面（破關模式 ＋ 單一戰役模式）** 與頂部 `🏠 戰役選單`。
   - 單檔 HTML 與離線 ZIP 的 JS 模組 chunk 必須轉為 `data:text/javascript;base64,...` 並直接重寫入口 `import`，將內嵌 `<script type="module">` 置於 `</body>` 前，確保使用者雙擊 `index.html`（`file://` 協定）**零 CORS 錯誤、絕不空白**。

---

## 六、自動化回歸與交付前驗證清單（180 秒計時器規範）

完成任何新戰役 DataPack 後，**必須**執行以下驗證（所有建置、測試與匯出檢查命令皆須搭配 **180 秒基準計時器**）：

1. **單元與戰役回歸測試（參考 `tests/logh-alliance.test.ts`）**：
   - [ ] `parseDataPack(pack)` 通過，0 錯誤。
   - [ ] 所有章節座標皆在世界安全範圍內（無負座標或左上角擠壓），且同陣營任意兩分隊初始距離 `≥ 2.5 × UNIT_LEN`。
   - [ ] 所有遠程主砲射程皆在 `10×–15× UNIT_LEN` 之間。
   - [ ] 每場戰役模擬前 15 秒內「無過早潰散」（`routing` 數為 0）。
   - [ ] 戰略評分系統（S/A/B/C/D：目標 50% + 殺傷比 25% + 生存率 25%）正常產出。
2. **建置與離線雙擊驗證**：
   - [ ] `npm.cmd run build` 0 TypeScript / Vite 錯誤。
   - [ ] 匯出單檔 HTML 與離線 ZIP 中不含任何 `./assets/` 相對路徑引用，且完整包含所有章節與 `campaigns` 定義。
