# Battle-Forge Studio（工坊）UI 架構移植與遊戲 HUD 瘦身規劃報告

- **文件編號**：01
- **日期**：2026-12-25
- **適用範圍**：`Battle-Forge`（工坊 Studio 獨立化、移植 NS／VN `fekit` 網頁架構、遊戲 Runtime 指揮區塊可收縮改造）
- **參考基線**：現況程式碼（commit `fd3d76f`、`docs/REVIEW.md` Phase 0–3 已合入）與工作室化整合建議包

---

## 一、專案現況盤點

截至目前，`Battle-Forge` 已完成無頭模擬引擎與多數戰術可玩性補強：

| 層級 | 現況摘要 | 優勢 | 現存結構瓶頸 |
| :--- | :--- | :--- | :--- |
| **模擬核心（`src/engine/`）** | 固定步長無頭引擎、海／陸／空三領域、部署階段、多目標勝利條件、分隊陣型、命中弧、子系統、地形、決定性 RNG | 零 DOM 依賴、已具 20 支測試檔（含回歸／平衡／輸入／目標） | 尚未納入 `Campaign / Chapter / Presentation / TermPack` 擴充欄位 |
| **遊戲表現層（`src/render/`、`src/ui/hud.ts`）** | Canvas 2D 動態 LOD、小地圖、迷霧／偵察視圖、名牌防重疊、音效、重播與戰報 | 戰場視覺與操作完整度高 | **下半部 `.bf-dock` 資訊層層疊加（單位列＋狀態＋士氣條＋地形徽章＋武器列＋三組 9 鈕指令列），高度過大且無法收縮，嚴重遮擋戰場視野** |
| **工坊（`src/ui/forgeView.ts`）** | 劇本與自由編隊、DIY 單位編輯、武器圖鑑、JSON 匯入匯出 | 與 `DataPack` 驗證器直接連動 | **被困在遊戲 Canvas 上方的單一 Modal 彈窗內**，無法承載多專案管理、Wiki 資料庫、AI 編劇、素材預覽與背景生成任務 |

---

## 二、對既有工作室整合建議包的補缺分析

既有的《Battle-Forge 工作室化與內容擴充：整合建議包》已清楚定義了 **Forge／Runtime 分離**、**Pack／Campaign／AssetRef／TermPack 資料模型**、**NS（:8765）／VN（:7866）／AS（:8030）服務邊界** 與 **`.bfpack`／靜態 zip／單檔 HTML 打包方向**；但以下三項實務關鍵未充分展開，必須作為本計畫的首要設計軸線：

### 1. 工坊 UI 與網頁架構必須直接對準／移植 NS 與 VN 的 `fekit` 工作台架構
- 原建議包僅寫「新做 UI，重用現有 `ForgeView`」，若沿著遊戲內的暗色半透明彈窗繼續疊功能，工坊很快會變成難以維護的巨型浮層。
- **正確做法**：讓 **Battle-Forge Studio（工坊）徹底跳脫遊戲全螢幕 Canvas 架構**，直接移植／共用 `novel-studio`（NS）與 `t2vn`（VN）同一套 **`fekit` 三欄網頁工作台架構**：
  - 相同的視覺語言（`tokens.css` 紙張／深色雙主題、`base.css`、`components.css`）。
  - 相同的外殼骨架（`FE.shell`：頂部列＋左側可拖曳收合導覽樹＋中央 Hash Router 主視圖＋右側可收合任務／面板 `FE.jobs.panel`）。
  - 相同的工程紀律（`FE.h` 安全 DOM 建構、**零 `innerHTML`**、`FE.modal`、`FE.toast`、`FE.api`、Suite 跨站深連結 `NS ↔ VN ↔ AS ↔ BF Studio`）。
- 如此一來，作者在 NS 寫世界觀與抓 Wiki、切到 VN 出圖配音、切到 BF Studio 編劇本與打包遊戲時，**操作手感、導覽位置、任務佇列與快捷鍵完全一致**，學習成本趨近於零。

### 2. 遊戲 Runtime 下半部指揮區塊（`.bf-dock`）過大，必須改為可收縮設計
- `REVIEW.md` Phase 2–3 在 `.bf-dock` 中加入了士氣條（`.bf-cohesion-row`）、地形徽章（`.bf-unit-meta-row`）、武器狀態列（`.bf-weapon-row`）與三組分類指令（`.bf-cmd-group`），導致桌面與行動裝置底部區塊高度大幅膨脹，直接吃掉 25%～35% 的戰場可視高度，也常與比例尺（`.bf-scale-bar`）、小地圖（`minimap`）和敵情指示互相擠壓。
- **正確做法**：在進入工坊重構前（或同步於第一階段），先為 `.bf-dock` 實作 **三段式可收縮抽屜（展開／精簡／收合）**，並透過動態 CSS 變數 `--bf-dock-h` 讓比例尺、小地圖與敵情指示自動貼合最新底部高度。

### 3. 長時檢測與背景作業需建立「180 秒基準 Timer」巡檢規範
- 無論是開發期的測試／平衡矩陣／瀏覽器驗證，還是工坊內的 AI 編劇、ComfyUI 出圖／出歌、大批次打包，只要屬非同步或耗時檢測，皆須以 **180 秒（3 分鐘）為基本 Timer 檢查週期**，定期回報進度、防止無聲掛死，並在逾時時提供安全中止與降級路徑。

---

## 三、Battle-Forge 雙入口架構總覽（跳脫單一遊戲殼）

將現有單體前端拆分為兩個完全獨立的網頁入口，彼此只透過 **標準化 `DataPack / .bfpack` 契約** 與 **內嵌預覽介面** 溝通：

```mermaid
flowchart LR
    subgraph Studio["Battle-Forge Studio 工坊（移植 NS / VN fekit 架構）"]
        Top["shell-top：套件切換 NS / VN / AS / BF・專案切換・主題"]
        Nav["shell-nav：左欄分組導覽（可收合／拖曳寬度）"]
        Main["shell-main：中央 Hash Router 頁面（#/p/:id/...）"]
        Panel["shell-panel：右欄任務佇列 FE.jobs.panel（AI 編劇／出圖／出歌／打包）"]
    end

    subgraph Services["本機既有服務（Sidecar → 後期收斂）"]
        NS["NS :8765（Wiki KB / LLM / Sandbox）"]
        VN["VN :7866（素材清單 / 出圖 / SFX / TTS）"]
        AS["AS :8030（曲庫 / OST / 出歌）"]
    end

    subgraph Runtime["Battle-Forge Runtime 純遊戲包（零工坊／零金鑰）"]
        Lobby["遊戲大廳：戰役章節／自由對戰／匯入 .bfpack"]
        Canvas["全螢幕戰術畫布＋可收縮精簡 HUD"]
        Engine["src/engine/* 無頭模擬核心（共用）"]
    end

    Studio <--> Services
    Main -- "內嵌試玩（iframe / 掛載點）" --> Runtime
    Studio -- "validateDataPack → 打包 zip / 單檔 HTML / .bfpack" --> Runtime
```

### 入口與目錄規劃

| 入口 | 建議位置 | 技術骨架 | 職責與邊界 |
| :--- | :--- | :--- | :--- |
| **工坊（Studio）** | `studio.html` + `src/studio/`（並引入 `vendor/fekit` 規範樣式與 Shell 設計） | 三欄工作台（`FE.shell` 移植版或直連 `vendor/fekit`）＋ Hash Router | 專案管理、資料庫、單位 DIY、武器圖鑑、AI 編劇、BGM 綁定、打包下載、內嵌試玩；**僅本機 loopback 使用** |
| **遊戲（Runtime）** | `index.html`（或 `play.html`）+ `src/runtime/` + `src/engine/` + `src/render/` | 輕量純靜態 TypeScript + Vite（`base: './'`） | 遊戲大廳、部署、戰鬥、可收縮 HUD、結算、重播、`.bfpack` 匯入；**嚴禁 import 任何工坊、LLM 或金鑰程式** |

---

## 四、工坊（Studio）對準 NS / VN 的 `fekit` UI 移植規格

### 4.1 三欄外殼（`FE.shell`）配置

完全比照 `novel-studio` 的版面結構與拖曳記憶（`shell.w.nav`、`shell.w.panel`、`shell.off.*`）：

1. **頂部列（`.shell-top`，高度 `2.75rem`）**
   - 左側：`☰` 導覽收合鈕、品牌印記（`BF Studio`）、麵包屑（`專案清單 / 同盟戰役 / 第 1 章`）。
   - 右側：目前領域標籤、**「試玩目前專案」**快捷鈕、主題切換（紙張淺色／深色）、右側任務面板收合鈕（附執行中綠／橘點 `shell-dot`）。
2. **左側導覽（`.shell-nav`，預設 `220px`，可調 `140–360px`）**
   - 上方固定槽（`nav_head`）：**專案切換下拉選單**（對應 NS 的 `#book-switch`）＋ **快速搜尋框**（`Ctrl+K` 搜模板／武器／Wiki 條目）。
   - 分組選單（`.nav-group` + `.nav-item`，選中帶左側強調條 `box-shadow: inset 3px 0 0 var(--accent)`）：
     - **專案**：`專案書架（#/）`、`專案總覽（#/p/:id/overview）`
     - **戰役與劇本**：`戰役章節（#/p/:id/campaigns）`、`會戰劇本（#/p/:id/scenarios）`、`自由編隊（#/p/:id/skirmish）`
     - **鍛造與設定**：`單位設計 DIY（#/p/:id/units）`、`武器圖鑑（#/p/:id/weapons）`、`表現層與術語 TermPack（#/p/:id/presentation）`
     - **跨站資源庫**：`Wiki 知識庫（NS）`、`美術與立繪（VN）`、`音樂與 OST（AS）`、`AI 編劇工坊`
     - **發布與系統**：`驗證與打包（#/p/:id/export）`、`連線與服務設定（#/settings）`
   - 底部固定槽（`nav_foot`）：跨站深連結（`前往 NS`、`前往 VN`、`前往 AS`）與版本號。
3. **中央主視圖（`.shell-main > #view`）**
   - 採用 `novel-studio` 單頁模組化慣例（`page_shelf.ts`、`page_overview.ts`、`page_units.ts`、`page_weapons.ts`、`page_scenarios.ts`、`page_assets.ts`、`page_ai_writer.ts`、`page_export.ts`、`page_settings.ts`）。
   - 試玩預覽頁直接掛載 `Runtime`（同源 build 或內嵌容器），改完數值按一鍵熱重載進部署階段驗證，不需離開工坊。
4. **右側面板（`.shell-panel`，預設 `360px`，可收合）**
   - 上半部：**快速動作與即時檢查**（如「執行 `validateDataPack`」、「跑 8-seed 平衡快測」、「一鍵匯出 `.bfpack`」）。
   - 下半部：**任務佇列面板（對齊 `FE.jobs.panel`）**，集中顯示 AI 編劇草稿進度、Wiki 擷取、ComfyUI 出圖／AS 出歌、打包與回歸檢測紀錄，**非阻塞、可中斷、自動依 180 秒 Timer 巡檢心跳**。

### 4.2 與 NS／VN 共用的設計 Token 與元件規範

- **色彩與排版**：直接承襲 `fekit/css/tokens.css`（紙張暖白 `#f6f2ea`／深炭 `#1c1915`、朱紅強調色 `#8a3b2e`／`#d9826f`、狀態色 `ok / warn / err / info`、4px 間距基準），讓工坊閱讀大量表格、Wiki 條目與 JSON Diff 時舒適不刺眼；只有進入 **遊戲 Runtime 畫布** 時才切換為戰術深海／戰圖風格。
- **DOM 安全**：工坊所有頁面一律沿用 `h()` / `FE.h`，**嚴禁字串拼接 HTML 或 `innerHTML`**。
- **候選與原子保護**：AI 編劇與外部生成的素材先落於候選區（`candidates/`），比對 Diff 後由使用者按下「套用」才寫入正式 `pack.json`，套用前自動留存備份供回滾。

---

## 五、遊戲 Runtime 下半部指揮區塊（`.bf-dock`）可收縮改造規格

針對目前遊戲下半部 `.bf-dock` 過大、壓迫戰場視野的問題，設計 **三段式可收縮指揮抽屜**：

### 5.1 三段式狀態定義

| 模式 | 狀態值 | 視覺高度（預估） | 顯示內容 | 適用情境 |
| :--- | :--- | :--- | :--- | :--- |
| **完整展開** | `full` | ~185–220 px（較現行壓縮 padding） | 單位分頁列＋單位狀態／士氣／地形／武器摘要＋三組分類指令列 | 部署階段、細部檢視武器射界與子系統、下達複合命令 |
| **精簡指揮（預設建議）** | `compact` | ~84–96 px | 精簡把手列（選中單位名稱＋血量／士氣小條＋切換鈕）＋ **單位分頁列** ＋ **常用 4 顆核心指令**（AI／航速／停火／陣型） | 一般交戰期，兼顧 85% 以上戰場視野與即時指揮 |
| **最小收合** | `collapsed` | ~38–42 px | 單行薄條：選中單位名稱、狀態徽章、目標距離、展開鈕（`▲ 展開指揮`） | 純觀戰、高光鏡頭、拉遠看全戰場包抄、手機直式畫面 |

### 5.2 關鍵互動與版面連動

1. **把手列與快捷鍵**：
   - `.bf-dock` 最頂端放一條低調置中／靠右的收合控制列（`▾ 收合` / `▴ 展開` / `精簡`），同時支援快捷鍵 **`C`**（循環 `compact → collapsed → full`）與 **`Esc`**（無彈窗時從 `full` 退回 `compact`）。
   - 狀態持久化至 `localStorage`（`bf_dock_mode`），重新開局不重置使用者偏好。
2. **資訊折疊減肥（`full` 模式內同步優化）**：
   - 將目前各佔一整行的「士氣條」、「地形徽章」、「武器詳細列」整併為緊湊的單行雙欄晶片列，減少 30%～40% 垂直浪費；滑鼠懸停或點擊「詳情」再展開完整武器參數。
3. **動態 Safe-Area 連動（`ResizeObserver`）**：
   - 監聽 `.bf-dock` 實際渲染高度並寫入根元素 `--bf-dock-h`（單位 `px`）。
   - `.bf-scale-bar`（左下比例尺）、右下小地圖（`minimap`）與 `renderer.ts` 的 `drawOffscreenIndicators` 底部安全邊距全面讀取 `--bf-dock-h + 12px`；當指揮列收合時，比例尺與小地圖平滑下移，立刻釋放下方戰場空間。

---

## 六、180 秒基準 Timer 檢測與巡檢規範

為確保後續所有開發驗證、批次模擬與工坊背景任務皆可控、不卡死，訂定統一的 **180 秒基準 Timer 規範**：

| 適用對象 | Timer 基準 | 行為規範 |
| :--- | :--- | :--- |
| **開發期指令檢測**（`npm test`、平衡矩陣、E2E、打包腳本） | **180 秒**（`NotificationTimeoutSeconds: 180`） | 任何可能長於數秒的檢測指令，統一以 180 秒為基本巡檢心跳；若 180 秒仍在執行，立刻檢查任務日誌判定是「正常進度推進」或「環境阻塞／死鎖」，再決定續等下一個 180 秒或中止修復。 |
| **工坊背景任務**（AI 編劇、ComfyUI 出圖／AS 出歌、批次驗證） | **180 秒 Watchdog** | 任務執行期於右側 `FE.jobs.panel` 顯示已耗時與階段心跳；單一階段超過 180 秒無新事件即標記 `stalled` 警告並提供「重試／取消」按鈕，避免佔住佇列。 |
| **多輪自動驗證**（如 8-seed／32-seed 平衡回歸） | **每 180 秒切片回報** | 長批次跑測輸出即時階段進度（已完成 seed 數／總數），確保每次 180 秒檢查點都能看到明確進度。 |

---

## 七、分階段執行路線圖與驗收標準

將原建議包與本報告的 UI 架構目標整併為五個可獨立交付的階段：

| 階段 | 主題 | 核心交付物 | 驗收標準 |
| :--- | :--- | :--- | :--- |
| **階段 A** | **Runtime 下半部指揮列可收縮改造**（立即見效） | `.bf-dock` 三段式收合（`full / compact / collapsed`）、快捷鍵 `C`、`--bf-dock-h` 連動比例尺／小地圖／敵情 safe-area、單位資訊列垂直瘦身 | 桌面與手機畫面皆可一鍵收縮至 ≤42px；收合後比例尺與小地圖自動貼底、無重疊；現有全部測試維持通過 |
| **階段 B** | **Studio 獨立入口與 `fekit` 三欄外殼移植** | 拆出 `studio.html`（工坊）與 `index.html`（純 Runtime）；移植 NS/VN `fekit` 三欄外殼（`shell-top`、`shell-nav`、`shell-main`、`shell-panel`）與紙張／深色雙主題；將現有 `forgeView.ts` 拆為獨立頁面（專案總覽、劇本／自由編隊、DIY 單位、武器圖鑑） | Runtime 建置產物完全不含工坊程式碼；工坊具備與 NS/VN 一致的三欄導覽、Hash Router、拖曳分欄與右側任務面板；可內嵌試玩 |
| **階段 C** | **資料模型擴充與打包下載** | `Pack` 補齊 `formatVersion / campaigns / assets / termPacks / presentation`（向下相容）；支援匯出 `.bfpack`、靜態 zip（`base: './'`）與單檔離線 HTML | 舊版 DataPack 無縫載入；匯出的靜態 zip／單檔 HTML 雙擊即可離線遊玩，且不含工坊與金鑰 |
| **階段 D** | **NS／VN／AS 跨站整合與資料庫頁** | Vite proxy / 本機服務設定頁；Wiki 條目擷取與 Catalog 瀏覽（NS）、美術與 SFX 清單（VN）、BGM／OST 曲庫試聽與情境綁定（AS） | 可在工坊直接檢索 Wiki 條目、試聽 AS 曲目並指定給劇本；服務離線時優雅降級不影響既有專案 |
| **階段 E** | **AI 編劇工作流與連續戰役示範** | AI 編劇（需求→Context→草稿→`validateDataPack` 3 輪修復→Diff 預覽→套用）、`TermPack`＋自訂背景／立繪／BGM 播放、同盟戰役 2–3 章連續劇本 Demo | AI 草稿必經驗證器與人工套用；連續章節可解鎖並寫入戰役紀錄；全套回歸與平衡測試通過 |

---

## 八、建議立即行動順序

1. **先執行階段 A（Runtime 指揮列可收縮）**：改動集中在 `src/ui/hud.ts`、`src/styles/app.css`、`src/styles/phase2-hud.css` 與 `src/render/renderer.ts`，風險最低、立刻解決目前試玩最痛的視野遮擋問題。
2. **緊接著執行階段 B（移植 NS／VN `fekit` 三欄外殼至 `studio.html`）**：把 `forgeView.ts` 從遊戲彈窗解放出來，確立工坊與遊戲 Runtime 的雙入口邊界，為後續 Wiki／AI 編劇／AS 曲庫鋪好穩固舞台。
3. 所有實作後的測試與建置檢測，一律套用 **180 秒基準 Timer** 巡檢回報。
