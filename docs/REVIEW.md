# Battle-Forge 全方位檢視與改善建議

> 版本：0.3.0 ｜ 檢視日期：依本次工作階段 ｜ 範圍：`src/`、`tests/`、資料包 `src/data/*.json`、README 與實際瀏覽器操作
> 本文件僅為檢視報告，未修改任何產品原始碼。

---

## 0. 摘要（TL;DR）

Battle-Forge 是一個架構乾淨、資料驅動的 2D 即時戰術模擬器：無頭引擎與 Canvas 呈現分離，三個領域（海戰／地面／宇宙）共用同一套戰鬥核心，具備分隊陣型、命中弧（正面／側面／後方）、子系統、士氣／護盾角色、決定性隨機與可匯入 JSON 的工坊，`npm test`（34 tests）與 `npm run build` 皆通過。**它的核心價值在「可觀察、可改資料的戰術模擬」，但目前更像一個好看的模擬器展示，而不是一場能讓玩家投入的會戰。**

最影響體驗的十件事（詳細見各章）：

| # | 問題 | 證據 | 優先 |
|---|------|------|------|
| 1 | 載入即開打：沒有部署／準備階段，開局第 3 秒敵方驅逐艦已發射魚雷，地面戰 5 秒已有單位潰逃 | 瀏覽器實測、`src/data/*.json` 射程 vs 初始距離 | P0 |
| 2 | 勝負條件只有「全滅」，沒有目標、時間、撤退或計分；理論上卡住就永不結束 | `src/engine/simulation.ts:278-303` | P0 |
| 3 | 開局即進入敵方射程，沒有接敵／偵察鋪陳；玩家來不及看清就先挨打 | 資料包：naval 初始距 ~14-18 km、兵器射程 29 km；space 距 ~14 km、railgun 26 km | P0 |
| 4 | 鏡像對局不平衡：space 紅方 8/8 勝，交換藍紅標籤後紅方仍 6/6 勝；land 滑鐵盧紅方 7/8 勝 | 無頭模擬 8 seeds、交換測試 | P1 |
| 5 | 「+轉折點模式」開啟時點單位不會選取、也不會鎖定目標 | `src/main.ts:310` | P1 |
| 6 | 沒有鍵盤操作、沒有音效、手機不能雙指縮放（只綁 `wheel`） | `src/main.ts:283-292`、全專案無 `keydown`／`Audio` | P1 |
| 7 | 鏡頭與 HUD 的可讀性問題：單位名牌重疊、畫面外敵情指示壓到右側鏡頭按鈕、無小地圖、無 hover 資訊 | 1280×800 實測截圖、`src/render/renderer.ts:233-326` | P1 |
| 8 | 玩家看不到「為什麼不開火」：沒有射界／最小射程／裝填／彈藥顯示 | `src/engine/combat.ts:35-46`、`src/ui/hud.ts:296-409` | P1 |
| 9 | 自訂編隊在陸戰大編制會把後排單位夾到地圖邊界堆疊 | `src/engine/forgeStore.ts:274-293` | P1 |
| 10 | 設定視窗開啟時戰鬥仍在跑；切換領域分頁會直接丟掉當前戰鬥且無確認 | `src/main.ts:78-81,117-139` | P1 |

---

## 1. 檢視方法與現況

- **原始碼**：`src` 約 7,900 行（含資料與 CSS），讀完全部引擎、UI、渲染與測試。
- **無頭模擬**：以 `vite-node` 對 3 領域 4 個內建劇本各跑 8 個 seed（最大 60 分鐘模擬時間），並做藍紅交換測試。
- **瀏覽器實測**：`npm run dev` + Chromium 1280×800，實際操作領域切換、選取、跟隨鏡頭、滾輪縮放、工坊、設定、結算面板。
- **建置與測試**：`npm test` 34 passed；`npm run build` 成功（29 modules，JS 121.20 kB／gzip 37.18 kB，CSS 11.42 kB）。

### 1.1 內建劇本自動對戰結果（AI 全自動、玩家不介入）

| 領域／劇本 | 藍勝 | 紅勝 | 時長（模擬秒） | 備註 |
|---|---|---|---|---|
| naval 主力戰列線（seed 1–8） | 5 | 3 | 275–422 s | 勝方僅剩 2–3 艘，敗方全滅 |
| land 滑鐵盧式（seed 1–8） | 1 | 7 | 46–57 s | 藍軍在 1 分鐘內被打崩 |
| land 阿金庫爾式（seed 1–8） | 8 | 0 | 97–102 s | 幾乎完全決定性，毫無變異 |
| space 小行星帶（seed 1–8） | 0 | 8 | 120–312 s | 紅方完勝 |

交換藍／紅標籤後（6 seeds）：space **紅方仍 6/6 勝**（強烈指向 `src/engine/ai.ts:136-146,157-162,198-203` 以 `faction` 決定轉向偏移的陣營不對稱 AI）；land 交換後變藍 4／紅 2（代表滑鐵盧的劣勢來自位置而非陣營，藍軍初始即站在 `hill_south` 高地附近，`src/data/land.json`）；naval 交換後紅 4／藍 2（大致平衡）。

### 1.2 架構現況（優點）

- `BattleSimulation` 無頭核心 + `TacticalRenderer` 呈現層分離（`src/engine/simulation.ts`、`src/render/renderer.ts`）。
- 決定性 `SeededRng`，同 seed 可重播（`tests/regression.test.ts:274-286`）。
- 資料驅動：`rules / formations / weapons / templates / scenarios` 全在 JSON，並有 `parseDataPack` + `validateDataPack` + 舊版補預設值（`src/engine/forgeStore.ts:63-149`）。
- 三領域以 `cohesionRole`（`crew`／`rout`／`shield`）與 `dragMode`（`directional`／`newtonian`）優雅地區分機制，而非複製三套引擎。
- 分隊旗艦繼承、命中弧、子系統、地形修正、LOD 繪製、15x 快轉、高光鏡頭都已存在。
- 測試覆蓋核心規則與資料驗證（34 tests）。

---

## 2. 功能面檢視

### 2.1 已有功能盤點

| 類別 | 內容 | 狀態 |
|---|---|---|
| 戰鬥核心 | 三領域、八種武器類型（shell/torpedo/volley/artillery/charge/melee/beam/plasma）、命中弧、濺射、子系統、火災、地形 | 完整 |
| 指揮 | 分隊／單一單位、四種分隊陣型（縱／橫／梯／楔）、多轉折點、AI 自動／手動、航速、停火、態勢（陣型）切換、目標鎖定 | 可用，但無鍵盤與群組 |
| 鏡頭 | 全局／跟隨／高光、滾輪縮放、拖曳平移、邊緣敵情指示 | 可用 |
| 工坊 | 內建劇本、自由編隊（pt 估算）、單位與武器 DIY 編輯 | 可用，有資料保存風險 |
| 設定 | 主題（深色／紙張）、名牌／射程圈／敵情指示開關、JSON 匯出匯入 | 部分（主題不吃 Canvas） |
| 其他 | 戰鬥事件日誌、浮動字、爆炸與塵煙、結算面板、Seed 決定性 | 可用 |

### 2.2 功能缺口與問題

#### F1（P0）沒有「部署／開局準備」階段
- **現況**：`launchScenario` 建立模擬後立刻以 `speed=1` 跑（`src/main.ts:59-76`）。實測海戰 00:03 已出現「敵 蒼霞 發射 4 枚 61cm 魚雷」，陸戰 00:05 已出現「第一近衛步兵團 士氣崩潰」。
- **為何是問題**：玩家在完全沒下過任何指令前，關鍵資源（魚雷、先手砲擊、陣型）已被消耗；也失去「我的計畫有用」的因果感。
- **建議**：引入 `deployment` 狀態：載入後 `paused=true`，相機自動框全戰場，顯示「部署階段」橫幅、可調整分隊陣型與目標、按「開始作戰」（Space）才啟動。
- **改善步驟**：
  1. `main.ts` `launchScenario` 內新增 `sim.paused = true` 與 `battlePhase: 'deployment' | 'battle' | 'ended'`。
  2. HUD 新增一顆主要按鈕「開始作戰」，並在 `BattleSimulation.advanceRealTime` 之前短路（避免只是 UI 假暫停）。
  3. 部署階段允許：移動初始位置（可選）、改分隊陣型、設定初始目標、切換陣型（不推進變陣）。
  4. 首次載入顯示 3 行操作提示（拖曳／滾輪／右鍵或空白點擊下令）。
  5. 驗收：開局 0 秒無任何事件、無砲火；按下開始後才計時與開火。

#### F2（P0）勝負條件與節奏單一，無目標、無時限、無僵局判定
- **現況**：`checkOutcome` 只在任一方 `alive === 0` 時結束（`src/engine/simulation.ts:278-303`）。`cohesionRole='rout'` 的陸軍直接 `alive=false`（`src/engine/combat.ts:639-655`），海戰 `crew` 不會崩、空戰 `shield` 只吸收。
- **風險**：若雙方都無法互相擊穿（例如自訂模板裝甲 > 穿甲、或 AI 停火／卡在無法到達處），戰鬥永不結束；也沒有「達成目標」的收尾感。
- **建議**：把勝利條件升級為資料驅動的 `objectives`：
  - `eliminate`（現況，預設）
  - `destroy_flagship`（擊沉／崩潰敵旗艦）
  - `hold_point`（佔領圓形區域 10 秒，參考 Total War 佔點／WARNO sector）
  - `protect`（掩護指定單位存活至時間結束）
  - `score`（時限內以殘存戰力／擊殺分數比大小）
- **改善步驟**：
  1. `ScenarioConfig` 新增 `objectives: Objective[]`、`timeLimitSec?: number`。
  2. `simulation.ts` 每 0.5 秒（或每步）評估目標並在 HUD 顯示進度；`checkOutcome` 同時檢查時限與僵局（例如 60 秒內雙方皆無造成傷害 → 判定撤退／平手）。
  3. 內建劇本各配一個主題目標（海戰：擊沉敵戰列線；陸戰：守住高地／渡河；空戰：殲滅敵旗艦）。
  4. 結算面板顯示「目標完成／失敗」條列，而非只有勝敗。

#### F3（P1）「+轉折點模式」破壞選取與集火流程
- **現況**：`handleMapClick` 中 `if (clicked && !appendWaypointMode)`（`src/main.ts:310`）——模式開啟時點我軍不能選取、點敵軍變成把航路點在敵人腳下。且 Shift+click 本來就能新增轉折點（`src/main.ts:322`），該模式反而多餘。
- **建議**：模式開啟時只影響「空白處 click」；或在畫面顯示明顯 banner 並提供右鍵、或 Esc 離開；更好的是直接移除模式、預設 click 取代航路、Shift+click 追加、右鍵取消。
- **改善步驟**：
  1. 把選取判斷移到 `appendWaypointMode` 之前（點單位永遠優先於路徑點）。
  2. 對敵方點擊維持「鎖定目標」，不建立航路。
  3. 新增 `Escape` 清除模式、`右鍵` 取消選取／目標。
  4. 加回歸測試：append 模式下點我軍會選取、點我軍以外空白處才新增航點。

#### F4（P1）缺少鍵盤指令與觸控縮放
- **現況**：全專案沒有任何 `keydown` 監聽；縮放只綁 `wheel`（`src/main.ts:283-292`）；`index.html:7` 設定 `user-scalable=no`、`maximum-scale=1`。手機／平板只能拖曳，無法縮放。
- **建議**：
  - 快捷鍵（參考 Nebulous 的「選取單位／縮放／戰術視圖」鍵盤操作、WARNO 的結構化指令）：`Space` 暫停、`1–5` 速度、`Tab` 切換我軍、`F` 跟隨選中、`Home` 重置視角、`WASD/方向鍵` 平移、`+/-` 縮放、`Q/E` 切陣型、`H` 停火、`G` AI 接管、`Del` 解除目標、`Esc` 關閉彈窗。
  - 觸控：pointer 事件追蹤 `pointerId`，兩指 pinch 改 `camera.zoomByFactor`；單指拖曳平移、taps 選取；長按顯示指令環。
- **改善步驟**：
  1. 建 `src/ui/input.ts`，集中鍵盤、滑鼠、觸控（pointer map）；`main.ts` 只接 callback。
  2. 快捷鍵表顯示在設定／`?` 浮層。
  3. 移除 `index.html` 的 `user-scalable=no`，改用 `touch-action: none` 於 canvas（已存在）。

#### F5（P1）切換領域分頁＝直接丟棄當前戰鬥，無確認
- **現況**：`hud.ts:89-103` 領域按鈕呼叫 `switchDomain`，`main.ts:78-81` 立即 `launchScenario(pack, pack.scenarios[0])`。實測從海戰按「地面會戰」瞬間重置，沒有提示。
- **建議**：分離「切換領域」與「開始新戰役」；領域切換先開該領域劇本選擇（或確認對話：「目前會戰將結束」），或保留上一場戰鬥的快照可返回。
- **改善步驟**：領域分頁點擊 → 若 `sim.time > 0 && !sim.outcome` 顯示確認 modal（繼續／存檔／取消）；或把領域切換改成開啟工坊劇本頁。

#### F6（P1）設定視窗開啟時戰鬥仍在跑
- **現況**：`openForge` 會 `sim.paused = true` 並記住原狀態（`src/main.ts:83-89`），但 `openSettingsModal`（`src/main.ts:117-139`）沒有暫停。玩家改 JSON／切換選項時戰鬥會繼續（15x 下可能直接打完）。
- **改善步驟**：所有 modal 開啟皆走同一個 `withPause(sim, fn)`；關閉還原先前 paused 狀態。

#### F7（P2）結算面板無法重開；戰鬥結束後仍可下無效指令
- **現況**：`closeResult` 一旦設定就不再變回 `null`（`src/main.ts:341-348`），按「查看戰場」後再也看不到結算；結算後 HUD 指令按鈕仍在，點擊會靜默 no-op（陣亡單位）。
- **改善步驟**：HUD 加入「戰報」按鈕可重開 `openResultPanel`；`hud.update` 依 `sim.outcome` 停用／隱藏指令列並顯示「會戰已結束」。

#### F8（P2）工坊「還原預設資料」無確認、無備份；DIY 資料存檔風險
- **現況**：`forgeView.ts:148-158` 一鍵 `clearPackOverride` 直接還原；`savePackOverride` 吞掉 quota 錯誤（`src/engine/forgeStore.ts:21-28`）；匯入 JSON 直接覆寫現有 override（`settingsModal.ts:136-147`）。
- **改善步驟**：
  1. 還原前 `confirm`（或需按住 1 秒）。
  2. `savePackOverride` 回傳 `{ok, error}`，失敗時 toast 並提示「立即下載 JSON」；保留上一版備份 key（`..._v1_backup`）。
  3. 匯入前提示「將覆寫此領域的本地資料包，先下載備份？」

#### F9（P2）自訂編隊沒有戰力上限、不能選地形、沒有記憶
- **現況**：`computeTemplateCost` 只顯示總戰力（`forgeView.ts:222-227`），無上限校驗；`buildCustomScenario` 固定使用 `pack.scenarios[0].terrain`（`forgeStore.ts:308`）；離開工坊後 `blueRoster/redRoster` 仍留在記憶體但重開頁面即失。
- **改善步驟**：加入「戰力上限」欄位（預設例如 5000 pt）與超額提示；提供地形預設下拉（平原／高地／森林／河川，沿用現有 `terrainRules`）；把編隊寫入 `localStorage`。

#### F10（P3）缺少重播／種子分享／自訂劇本保存
- **現況**：模擬是決定性的（同 seed 同結果），README 卻沒有暴露 seed，玩家無法重播或挑戰同一局。
- **改善步驟**：結算面板顯示「種子：xxxx」與「複製重播連結」；URL 加入 `?seed=`；提供簡單的戰報事件匯出（JSON）。

#### F11（P3）沒有首次引導／教學
- **現況**：一開站直接進入海戰；操作說明只藏在 `☰` 設定視窗的一行文字（`settingsModal.ts:86-94`）。
- **改善步驟**：首次載入顯示 3 步卡片（選單位→點空白下令→開始作戰）；或做一個 30 秒互動教學劇本。

---

## 3. 程式面檢視

### 3.1 優點（保留，不要重寫）

- 引擎無 DOM 依賴，`BattleSimulation.step(dt)` 可在 Node 跑（實測可行）。
- `SeededRng` 與確定性測試；`advanceRealTime` 有固定步長與追趕上限。
- `parseDataPack` 對舊資料補預設、對引用錯誤回報清楚。
- `renderer.attach(sim)` 重新訂閱 visuals、`hud.patch` 保留按鈕節點避免 10Hz 刷新吞點擊（`hud.ts:39-46`），這是很好的細節。

### 3.2 問題清單

| ID | 優先 | 位置 | 問題 | 建議 |
|---|---|---|---|---|
| C1 | P1 | `src/engine/ai.ts:136-146,157-162,198-203` | AI 轉向偏移用 `entity.faction === 'blue' ? +x : -x`，鏡像對局天生不對稱 | 改為依幾何（左右舷、目標方位）決定，不由陣營決定；或由 seed/角色決定。加「交換陣營後勝率應一致」測試 |
| C2 | P1 | `src/engine/ai.ts:36-40` | `getEngageRange` 只看 `weapons[0]`；但 `tryFireWeapons` 所有掛載各自判斷射程 → 開局魚雷／主砲先射 | 交戰距離改取所有武器中「可交戰者」；或加入 `weapon.holdUntilOrder`；配合 F1 部署階段 |
| C3 | P1 | `src/engine/simulation.ts:162-176` | `maxStepsPerFrame = 30`；低 FPS 時追不上即丟 backlog → 15x 在慢機器上靜默變慢 | 回傳實際模擬步數供 HUD 顯示「效能不足」；或提升上限並加入時間膨脹提示 |
| C4 | P1 | `src/engine/forgeStore.ts:274-293` | 自訂編隊只以 `Math.max/Min` 夾住 x/y；陸戰 8 單位縱隊 (`spacing 190`) 後排 y 超出 2800 → 多單位堆疊在 `y=2600` | 依 `forward` 一併納入總長度計算縮放（squeeze 2D），或改用「部署區」自動排布並驗證不重疊 |
| C5 | P1 | `src/engine/forgeStore.ts:63-149` | 驗證不完整：未檢查 `minRange <= range`、地形 kind/座標、scenario.domain 與 pack.domain 一致、unit 是否在地圖內、負值/超大值（如 ammo、salvo） | 補驗證規則與測試；顯示所有錯誤（目前只顯示前 3 項） |
| C6 | P1 | `src/engine/physics.ts:207,286-289`；`forgeStore.ts:289-290` | 世界邊界邊距固定 120 m，但戰艦長 248 m、半長 124 m → 艦艏可穿出邊界；`buildCustomScenario` 用 200、separateUnits 用 120，不一致 | 邊距改成 `max(120, currentLength)` 或由 rules 提供；統一由常數檔管理 |
| C7 | P1 | `tests/` | 無 UI／輸入測試（append mode、pick、結果面板）、無平衡測試（勝率矩陣）、無 renderer/camera 測試 | 加 jsdom 或 Playwright E2E；把 1.1 的模擬矩陣寫成平衡測試門檻（鏡像對局 50%±10） |
| C8 | P2 | `src/ui/hud.ts:358-377` | 以 `clearChildren` 每 100 ms 重建 `unitInfoEl` → DOM churn、hover 狀態遺失、文字不可選取 | 比照按鈕使用 `patch()` 逐一更新；只在結構改變時重建 |
| C9 | P2 | `src/engine/ai.ts:6-16` | `pickBestTarget` 在「查詢」函式內修改 `entity.orders.targetEntityId = null` | 行為改放到 `step` 的失效清理函式；`pickBestTarget` 保持純函式 |
| C10 | P2 | `src/engine/combat.ts:527` | `isFlankOrRear` 僅限 `domain === 'land'`，但 naval 的 `labels.flankHit` 是「T字側射」→ 這個標籤永遠不會出現 | 海戰側／後方命中改用 `labels.flankHit`；補測試 |
| C11 | P2 | `src/engine/combat.ts:607-656` | 陣亡／潰逃單位：`resolveUnitState` 早退 → `troopCount` 不再更新（實測潰逃單位仍顯示「兵力 380」）；`routing` 佈林只設旗標，無撤退行為 | 潰逃改為「向後方脫離並可被追擊」，或最少把 HUD 的兵力／狀態改成 `潰逃` 一致；陣亡後更新最後兵力為 0 或保留「殘兵」語意 |
| C12 | P2 | `src/main.ts`（365 行 bootstrap） | 模擬、選取、模式、鏡頭、HUD、工坊全以閉包變數串在單一函式；無法單元測試 | 抽出 `BattleSession`（持有 sim / selectedId / divisionMode / camera）與 `InputController` |
| C13 | P2 | `src/ui/forgeView.ts` | `numField` 複製兩份；draft 每次 render 重新 clone，切換模板即丟未儲存編輯且無 dirty 標示；ID 用 `Date.now().toString().slice(-3)`（`forgeView.ts:429,556`），1 秒內重複會覆寫既有模板 | 共用 helper；改 dirty 追蹤＋離開確認；ID 用單調計數或 `crypto.randomUUID()` |
| C14 | P2 | `src/engine/eventBus.ts:11,47`；`hud.ts:229` | 日誌上限 160、HUD 只看 5 條；開局魚雷齊射就洗版（實測 5 條全是「敵 XX 發射魚雷」） | 日誌分級／分頁、合併同類事件（「敵水雷戰隊 4 艦發射魚雷」）、保留可展開完整紀錄 |
| C15 | P2 | `src/engine/simulation.ts:233-268` | 每步走訪全部 entity 計算旗艦；旗艦繼承邏輯與註解意圖有小落差（原旗艦 manual 且航點用完時，新旗艦變 manual 空航點→原地不動） | 快取旗艦、僅在失去時重算；明確定義繼承規則並寫測試 |
| C16 | P3 | 多處 | 魔術數字散落（命中弧 55°／130° 同時存在於 `math.ts:55-56` 與 `combat.ts:43-45`；HUD 速度陣列、`120` 邊距等） | 收到 `engine/constants.ts` 或 `rules` |
| C17 | P3 | 專案 | 無 lint／format／CI 設定；`README` 未有快捷鍵、無限制說明 | 加 `eslint`/`prettier` 與 CI（test+build）；README 增「快捷鍵」與「已知限制」 |
| C18 | P3 | `src/main.ts:330-360` | 暫停或結算後仍以 60fps 全量重繪（含背景海浪、網格、trail） | 只在 dirty（相機、模擬步、選取變更）時重繪；暫停時節流 |

### 3.3 建議的程式結構調整（小步、可驗收）

1. **先修 bug**：C4、C10、C11、C13 的 ID 碰撞、F3 append mode。每個都附一個測試。
2. **抽 Session/Input**：`src/app/session.ts`、`src/ui/input.ts`，`main.ts` 只做組裝。
3. **資料驗證補齊**：`forgeStore` 的 validate 系列加測試，錯誤訊息改為可點擊跳欄位。
4. **平衡測試**：新增 `tests/balance.test.ts`，對 4 個內建劇本跑固定 seed 清單，斷言藍紅勝率差 ≤ 20%（鏡像劇本），避免之後改 AI 又失衡。

---

## 4. 操作與 UI 檢視

### 4.1 實測畫面觀察（1280×800）

1. **海戰全局視圖**：8 艘軍艦在 16 km 視野下只有約 6–10 px，名牌全部疊在一起（DD 群「翠凪／星澄／千旋／高峙」互壓，紅方同名群亦同）。開局 00:03 日誌已被魚雷發射洗版。
2. **陸戰開局**：6 vs 6，名牌在中央交疊（「第一近衛步兵團」壓住「第二線列步兵團」）；00:05 已出現破陣與潰逃；00:46 即跳出「我方敗北」模態。
3. **畫面外敵情指示**：縮放後右側「敵 龍潮 15.8 公里」直接畫在「跟隨／高光」按鈕下方重疊（`renderer.ts:285-287` 只保留 56 px，未扣掉右側鏡頭列 10+58 px 與 72–216 px 高度）。
4. **底部指令列**：9 顆同權重按鈕（分隊指揮、分隊陣型、+轉折點、AI 接管、航速、停止射擊、態勢、清除航路、解除目標）擠在一排，無分組、無圖示、僅轉折點有 tooltip；文字長度變化會造成 dock 高度跳動。
5. **單位資訊列**：只有文字與極細橫條；敵方單位完全無法查看詳細資訊（點敵軍只鎖定目標）；沒有彈藥、裝填、射界、最小射程、體力（stamina）、衝鋒動能（chargeMomentum）等引擎其實已計算的值。
6. **選取光環**：近距離看主力艦時，金色虛線選取圈半徑為艦長的 0.62 倍（實測約 265 px），容易誤認為射程圈。
7. **海戰近景**：艦體、甲板、上層建築、煙囪、三座砲塔與砲管朝向都畫得不錯，這是視覺上最亮眼的部分，值得延伸（尾流、命中水柱、火災黑煙已有）。
8. **紙張主題**：只改 CSS 變數，Canvas 的深海底色／橄欖綠地圖硬編碼（`navalSkin.ts:16-17`、`landSkin.ts:14-15`、`spaceSkin.ts:13`）→ 主題與戰場風格不一致。
9. **彈窗**：無 ESC 關閉、無焦點鎖定；點 backdrop 會直接關閉工坊（可能誤觸丟失未儲存編輯）。
10. **Toast**：多個 toast 疊在同一座標（top:64px, 中上），快速點擊時互相覆蓋。

### 4.2 UI/UX 問題與改善步驟

| ID | 優先 | 問題 | 建議（參考） | 改善步驟 |
|---|---|---|---|---|
| U1 | P1 | 名牌重疊無法閱讀 | 參考 Total War／Ultimate General 的圖示與文字去重：遠景只顯示圖示與選中／旗艦名字，近景才顯示全名；或做簡單的垂直錯位 | `renderer.ts` 名牌繪製前收集螢幕座標，按 y 排序錯開或隱藏重疊者；hover 才顯示完整資訊 |
| U2 | P1 | 敵情指示與鏡頭列重疊 | 以 safe-area 內縮 | `drawOffscreenIndicators` 的 padX/padTop/padBottom 改讀 `camera.viewport` 與 UI 保留區；右側保留 76 px、上 72 px、下 dock 高度 |
| U3 | P1 | 沒有小地圖／總覽 | 參考 Nebulous／Total War minimap | Canvas 右下（dock 上方）新增 160×160 迷你地圖：陣營點、地形橢圓、視口矩形；點擊跳轉、拖曳平移 |
| U4 | P1 | 看不到敵方資訊 | 參考 Sea Power 的反面教材：map icons 必須傳達資訊；WARNO 的 hover 資訊卡 | 新增 hover tooltip（名稱、陣營、血量條、距離、目前目標）；點敵軍在右側資訊欄顯示其狀態（或按住 Alt 檢視） |
| U5 | P1 | 看不到「為什麼不開火」 | 參考 Ultimate Admiral／Sea Power 的武器狀態 | 選中時顯示每座武器：裝填進度條、彈藥、射程（含最小射程）、射界扇形（broadside 28°–152°）、當前是否在射界內 |
| U6 | P1 | 指令列無層級、無分組、無快捷鍵提示 | 參考 WARNO／Steel Division 的 order panel | 分三組：①移動（航速／轉折點／清除）②交戰（目標／停火／AI）③編隊（分隊／陣型／態勢）；每顆按鈕顯示快捷鍵與 tooltip；主要行動（開始作戰）獨立凸顯 |
| U7 | P1 | 無群組選取與編組 | RTS 標準 | 拖曳框選、Shift 加選、Ctrl+1–9 編組、雙擊選同分隊；`selectedId` 改 `selectedIds: string[]`（影響 renderer 高亮與指令套用） |
| U8 | P2 | 相機行為搶鏡／卡住 | — | 跟隨：選取死亡自動切下一個存活同分隊；高光：只在玩家 2 秒未操作且 focusWeight ≥ 80 時切換，並可於設定關閉；拖曳切 overview 時 toast 提示；縮放錨點改用當前相機位置（`camera.ts:104-114`） |
| U9 | P2 | 鏡頭列／領域分頁誤觸 | — | 領域切換加確認（與 F5 同）；鏡頭按鈕改小圖示＋文字或加鍵盤提示 |
| U10 | P2 | 10 Hz 重建單位資訊 DOM | — | 改用 `patch()`；把「目標」「態勢」等變動欄位獨立更新 |
| U11 | P2 | 紙張主題不吃 Canvas | — | 從 CSS 變數在啟動時讀取主題色表（或 TS `THEMES` 物件）傳入 renderer／skins，取代硬編碼色 |
| U12 | P2 | 無障礙與可讀性 | WCAG 基本 | 11–12px 字級提高至 13px；按鈕加 `aria-label`；modal 加 Escape 與 focus trap；色盲友善（海戰用形狀＋色，不只靠顏色）；日誌可選取複製 |
| U13 | P3 | Toast 疊字 | — | 建立 toast 佇列容器（直向堆疊，最多 3 則） |
| U14 | P3 | 手機版面 | — | 640px 以下把 dock 改成可收合抽屜；模式列移到 dock；加 pinch zoom（F4） |

---

## 5. 舞台／劇本設計面

### 5.1 現況

- 只有 3 個領域、4 個劇本（naval 1、land 2、space 1），全部是「兩軍對撞、殲滅者勝」。
- 地形是橢圓 patch 疊加（後者優先），有明確的數值修正（`src/data/*.json` 的 `terrainRules`）；視覺上海戰的淺灘／礁石／海霧、陸戰的高地／樹林／河川都畫得不錯，但沒有圖例、沒有 hover 說明、沒有影響半徑提示。
- 沒有部署區、戰場邊界顯示（`clamp` 到 120 m 但畫面上看不到邊界）、沒有增援／撤退／隱蔽／偵察。
- **初始距離 vs 射程**（`src/data`）：

| 領域 | 雙方初始距離 | 最長射程 | 結果 |
|---|---|---|---|
| naval | 約 14–18 km（藍 y≈29.5k、紅 y≈11.6k） | 40.6cm 砲 29 km、魚雷 18.5 km | 開局即全線交火，DD 立即射魚雷 |
| land 滑鐵盧 | 約 0.8–1.1 km | 野砲 1.25 km | 開局砲兵即互轟，藍軍部分在 hill_south 高地 |
| land 阿金庫爾 | 約 0.7–0.9 km | 長弓 250 m、騎兵衝鋒 88 m | 需要接近，但仍僅約 100 秒結束 |
| space | 約 14–16 km | railgun 26 km、torpedo 19 km | 開局即互射，紅方 8/8 勝 |

### 5.2 舞台設計建議與步驟

| ID | 優先 | 建議 | 參考 | 改善步驟 |
|---|---|---|---|---|
| S1 | P0 | 每劇本加入主題目標與勝利條件（見 F2） | Total War 佔點、WARNO sector、Ultimate General 戰役目標 | 資料包加 `objectives`；地圖上畫目標圈（虛線圓＋佔領進度）；HUD 顯示目標列；結算列完成與否 |
| S2 | P1 | 拉開接敵階段：調整初始距離或加入「偵察接觸」 | Sea Power／Rule the Waves 的接敵 | naval/space 起始距離拉大 1.5–2×，或將長程武器改為需「偵察到目標（視距內或指定區）」才可射擊；配合 F1 部署 |
| S3 | P1 | 地形可讀性與回饋 | Total War／Field of Glory 地形提示 | hover 地形顯示名稱與修正（「高地：射程 +18%、防禦 +14%」）；選中單位腳下顯示所在 terrain 徽章；河流／礁石畫邊界 |
| S4 | P1 | 戰場邊界與部署區可視化 | WARNO | 繪製地圖邊界（含 120 m 安全邊距）與雙方部署區；相機 overview 框選範圍限地圖 |
| S5 | P1 | 修正鏡像不平衡與位置偏差（與 C1 同步） | — | 用平衡測試驅動：每次改動後重跑 8 seeds × 4 劇本；naval 劇本讓雙方初始到地形距離對稱；land 把高地從藍軍腳下移到中間 |
| S6 | P2 | 多階段／不對稱劇本 | Ultimate General 戰役、Nebulous 護航 | 新增：海戰「護航船團（保護 3 艘運輸船到北方）」「夜戰（視距減半）」「增援（第二波 120 秒後自東側進入）」；陸戰「渡河攻擊（橋樑為唯一淺灘）」；空戰「守住跳躍點」 |
| S7 | P2 | 自訂編隊支援地形與戰力預算（與 F9） | Ultimate Admiral 建造回饋 | `buildCustomScenario` 接 `terrain` 參數；工坊加地形選擇與部署方向（北／南）；加 pt 上限 |
| S8 | P2 | 加入迷霧／偵察半徑 | Sea Power、Nebulous sensors | 每個單位 `visionRange`（可由資料設定）；敵軍在迷霧中只顯示最後已知位置；邊緣指示顯示「最後接觸」 |
| S9 | P3 | 劇本標籤與成就 | Steam 生態 | 劇本卡加難度、預估時長、星等與「通關紀錄」；用 localStorage 保存 |

---

## 6. 遊玩者感受（Player Feel）

### 6.1 目前體驗曲線（實測）

- **0–5 秒**：畫面漂亮、HUD 資訊豐富，但戰鬥已經開始，敵方魚雷／砲彈已在飛。
- **5–60 秒（陸戰）**：日誌狂刷「破陣／潰逃」，地圖上出現大量重疊名牌，玩家尚未建立任何計畫，戰鬥已結束（46–57 秒）。
- **3–7 分鐘（海戰）**：能看到戰列線砲戰與魚雷煙跡，15x 快轉可快速看完；是全作體驗最好的部分。
- **結束**：模態彈出「我方勝利／敗北」＋一行統計，無音樂、無慢動作、無戰報重點，滑鼠點掉後只剩靜態畫面。
- **整體印象**：像「好看的兵棋模擬器」而不是「一場會戰」——因為沒有目標、沒有聲音、沒有開局準備、沒有可操作的關鍵時刻。

### 6.2 感受面建議與步驟

| ID | 優先 | 建議 | 參考 | 改善步驟 |
|---|---|---|---|---|
| P1 | P0 | 開局準備 → 玩家計畫先於交火 | Total War 部署、WARNO pre-battle | 同 F1：暫停＋部署＋「開始作戰」；首批 10 秒給玩家看地圖與下令 |
| P2 | P1 | 讓決策有因果：目標與評分 | Ultimate General 的戰役評分、Into the Breach 的明確預告 | 目標進度條、每場結算給「目標完成／損失比／用時」星等；重玩動機 |
| P3 | P1 | 音效（最大缺口） | Ultimate Admiral／Highfleet 的砲擊低頻與氛圍 | 先以 WebAudio 合成 5 個音：砲擊（低頻＋延遲）、魚雷發射、爆炸、跳彈、UI click；設定加音量與靜音；音效跟隨鏡頭位置與事件 `focusWeight` |
| P4 | P1 | 命中與擊沉回饋 | Ultimate Admiral / Sea Power 的擊沉演出 | 擊沉時短暫 0.4 秒 slow-mo 與鏡頭輕推（可關）；浮動字加方向（裝甲角、跳彈火花）；擊沉事件在結算列出 |
| P5 | P1 | 讓玩家預測士氣崩潰 | Total War 的 wavering 狀態、Into the Breach 的「預告」 | 陸戰 cohesion 低於 35% 顯示「動搖」與 2 秒倒數／撤退箭頭，不直接消失；HUD 士氣條加上崩潰門檻刻度（`rules.cohesionRouteThreshold`） |
| P6 | P1 | 自動暫停於重大事件 | — | 設定選項：「旗艦沉沒／目標達成／士氣崩潰時自動切回 1x 並暫停 2 秒」；配合高光鏡頭 |
| P7 | P2 | 節奏曲線（對應 S2/S6） | Rule the Waves／Sea Power 的接敵→決戰 | 一局設計為三段：偵察接觸（20%）→兵力交鋒（50%）→追擊／收尾（30%）；以初始距離與增援腳本控制 |
| P8 | P2 | 可讀的戰場敘事 | Ultimate General 的戰報、Scourge of War 的傷亡報告 | 結算面板加「關鍵時刻」時間軸（旗艦擊沉、首次魚雷命中、勝負轉折）與 MVP 單位；可點擊事件跳鏡頭 |
| P9 | P2 | 陣營與單位辨識度 | Total War 旗幟、Ultimate General 旗幟 | 藍紅用形狀＋色＋旗幟標記；海戰艦體用艦級輪廓（BB／CA／DD 已有砲塔差異，加桅杆／艦艏浪花）；名牌加艦級圖示 |
| P10 | P2 | 讓自動接管成為「輔助」而非「預設遊玩」 | Ultimate General 的「Innovative command system: You decide which level of control you want」 | 新戰鬥預設 `mode='manual'`＋提示「可用 G 讓 AI 接管」；或至少首局顯示一次 |
| P11 | P3 | 進度與蒐集 | Steam 成就系統 | 劇本通關星等、單位擊沉數、DIY 模板分享（JSON 匯出即分享） |

---

## 7. 可借鏡的遊戲（附來源）

| 遊戲 | 可借鏡點 | 來源 |
|---|---|---|
| **Ultimate General: Civil War** | 「決定你想要的控制層級」的指揮系統、士氣／疲勞／地形／補給的系統化、戰後報告；指揮官等級與控制範圍 | Steam 商店頁（Innovative command system）https://store.steampowered.com/app/502520/ ；RPS 評測 https://www.rockpapershotgun.com/ultimate-general-civil-war-review-early-access |
| **Total War 系列** | 士氣／側翼／疲勞的直觀回饋、部署階段、據點佔領、minimap 與 hover 資訊；官方社群也強調「flanking, fatigue, morale more important」 | 官方論壇 https://community.creative-assembly.com/total-war/total-war/forums/110-mars/threads/13997-mars-planned-changes ；UI https://totalwar.fandom.com/wiki/User_interface |
| **Nebulous: Fleet Command** | 艦隊指揮的完整指令面板與鍵盤操作（單選快捷、相機縮放、戰術視圖切換），與本作海戰／空戰方向最接近 | Game*Spark 試玩 https://www.gamespark.jp/article/2026/06/01/167231.html |
| **Ultimate Admiral: Dreadnoughts** | 艦艇設計器是玩家最稱讚的部分：從船體逐步挑選砲塔、煙囪、裝甲；本作 DIY 目前只有數字欄位，可借鏡其即時可視化與回饋 | Steam 評論 https://steamcommunity.com/id/xxadonisxx/recommended/1069660/ |
| **Sea Power: Naval Combat in the Missile Age** | 正面：主題氛圍與規模；反面教材：負評集中在「介面混亂、地圖圖示傳達的資訊太少」→ 本作應先做清淅的資訊層，再加真實度 | Game8 評測 https://game8.co/reviews/sea-power/sea-power-naval-combat-in-the-missile-age-game-review-early-access ；Steam 負評 https://steamcommunity.com/app/1286220/negativereviews/ |
| **Highfleet** | 氛圍與風格強烈；但「cryptic UI hides simple gameplay」是常見批評 → 本作目前也是「按鈕多但無說明」，應加 tooltip 與快捷鍵 | Metacritic 評論 https://www.metacritic.com/game/highfleet/user-reviews/ |
| **Into the Breach** | 敵人行動「預告」與資訊透明：作戰前讓玩家看懂將發生什麼，是本作最缺的「決定感」 | 設計分析（預告攻擊）https://www.gameres.com/forum/t/905495 |
| **WARNO** | 結構化指令、沒有基地建設的純戰術、map control／補給；指令面板已成「最終形態」可參考 | Steam 評論摘錄 https://steamcommunity.com/profiles/76561197971724802/recommended/1611600/ |
| **Starsector / Sins of a Solar Empire** | 太空艦隊的編隊與艦隊組成／改裝迴圈 | — |

---

## 8. 優先級路線圖與驗收

### Phase 0 — 立即修（1–2 天）

1. F1 開局暫停／部署階段（`main.ts`、`hud.ts`）。
2. F3 修正 append 模式擋住選取（`main.ts:310`）。
3. F7 結算面板可重開、戰鬥後停用指令。
4. F6 設定 modal 開啟時暫停。
5. C4 自訂編隊邊界堆疊、C13 DIY ID 碰撞。
6. U2 敵情指示重疊鏡頭列。
- **驗收**：`npm test`、`npm run build` 通過；新增 4 個回歸測試；手動驗證開局 0 秒無砲火與計時，按下「開始作戰」後才出現首次射擊事件。

### Phase 1 — 可玩性核心（1 週）

1. U3 小地圖；U4 hover／敵方資訊；U5 武器狀態（裝填／彈藥／射界）。
2. U1 名牌去重疊；U6 指令列分組＋tooltip＋快捷鍵。
3. F4 鍵盤快捷鍵＋觸控 pinch。
4. C1/C2/S5 平衡修正：AI 不再依陣營偏移、交戰距離改全武器、加平衡測試（`tests/balance.test.ts`）。
5. S1 目標／勝利條件（先做 `eliminate + destroy_flagship + hold_point + timeLimit`）。
- **驗收**：鏡像劇本藍紅勝率在 50%±10%；無鍵盤操作可完成一場海戰；小地圖與 hover 資訊可用。

### Phase 2 — 感受與內容（2 週）

1. P3 音效（先 5 個合成音＋音量設定）；P4 擊沉回饋；P6 重大事件自動暫停。
2. P5 士氣預警（動搖／崩潰倒數）；C11 潰逃行為。
3. S2 拉開接敵、S3 地形提示、S4 邊界可視化。
4. P8 戰報／關鍵時刻時間軸；F10 種子分享。
5. U11 紙張主題支援 Canvas；U12 無障礙（aria、字級、ESC、focus trap）。
- **驗收**：無聲不再；一場海戰有接敵→交鋒→收尾的節奏；結算有可讀的關鍵事件。

### Phase 3 — 深度內容（後續）

1. S6 多階段／不對稱劇本（護航、夜戰、增援、渡河）。
2. S8 迷霧／偵察半徑；S7 自訂編隊地形與戰力預算。
3. F9 工坊資料備份與雲端／分享；F11 新手教學；P11 成就與紀錄。

---

## 9. 附錄：重現方式與原始數據

### 9.1 重現本報告的模擬

```bash
# 1) 單元測試與建置
npm test        # 34 passed
npm run build   # tsc --noEmit && vite build → 成功

# 2) 平衡／節奏測試（概念）
#   對每個 domain 的每個 scenario 跑 seed 1..8，計時至 sim.outcome，
#   並做一次「藍紅標籤交換」重跑。
```

### 9.2 自動對戰原始結果（節錄）

```
naval   seed1..8: blue@342s, red@394s, blue@422s, blue@340s, blue@310s, red@337s, blue@276s, red@275s
land    滑鐵盧 seed1..8: red@46s, red@46s, red@48s, red@47s, red@47s, red@56s, red@57s, blue@57s
land    阿金庫爾 seed1..8: blue@102s ×6, blue@97s, blue@100s
space   seed1..8: red@127s, red@312s, red@159s, red@123s, red@179s, red@152s, red@120s, red@307s
交換標籤後 space seed1..6: red 6/6（非位置、傾向陣營相關 AI）
```

### 9.3 瀏覽器實測記錄（1280×800，Chromium）

- 海戰初始：00:03 日誌 5 則全為魚雷發射；8 單位名牌重疊；右側敵情指示與鏡頭按鈕重疊。
- 陸戰初始：00:05 已有「遭 12 磅砲彈破陣」「士氣崩潰」；00:46 結算「我方敗北」（1/6 存活）。
- 遠景縮放：相機以地圖中心為錨，中央為空海面；只有邊緣敵情指示。
- 近景主力艦：艦體／甲板／上層建築／煙囪／砲塔與砲管朝向清晰；選取虛線圈偏大易與射程圈混淆。
- 結算後：HUD 仍顯示指令列；已潰逃單位仍可在 dock 選取並顯示「兵力 380」。

---

## 10. 一句話結論

Battle-Forge 的引擎與資料驅動架構已經足夠好，下一步的投資報酬率最高的是 **「開局節奏（部署／開始）＋目標與勝負條件＋可讀的戰場資訊（小地圖／敵情／武器狀態）＋聲音」**，而不是再增加領域或武器；先把這四件事做好，它就會從「模擬器展示」變成「一場讓人想再打一次的會戰」。