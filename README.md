# ⚔️ Battle-Forge｜資料驅動 2D 戰術／大戰略模擬引擎與戰役鍛造工坊

![甲午黃海海戰戰術沙盤示意圖](docs/images/hero-yalu-naval.svg)

## 這個專案到底在做什麼？

**Battle-Forge** 是一套 **「戰役編輯工坊（Studio）」與「純前端離線遊戲（Runtime）」分離** 的 2D 戰術與大戰略模擬系統（TypeScript + Vite + HTML5 Canvas 2D + FastAPI 本機工坊）：

- **對玩家來說**：你不需要安裝任何軟體或啟動伺服器，只要從 [GitHub Releases](https://github.com/yamasoo/Battle-Forge/releases) 下載打包好的 **單檔離線 HTML 或可攜式離線 ZIP**，用瀏覽器雙擊打開，就能直接指揮艦隊或軍團進行即停即時（Real-time with Pause）歷史／科幻會戰，或是遊玩內政、徵兵、將領調度與會戰無縫銜接的 **大戰略戰役**。
- **對創作者來說**：打開本機 **Battle-Forge Studio**，你可以用 AI 訪談與知識庫規劃劇本、在畫布上拖曳佈陣與畫史實路線、設計各時代兵種／艦艇與雙層將領技能、**直連本機 ComfyUI（MOSS 生圖 + ACE-Step 1.5 作曲）一鍵產出全套美術與配樂**，最後加上開頭畫面與標題頁，**一鍵匯出成獨立離線 HTML / ZIP 分享給朋友玩**！

![四大戰場領域一覽](docs/images/domains-overview.svg)

---

## ✨ 最新大更新亮點（大戰略引擎・AI 美術工作站・AI 配樂直出・98 份內建素材）

### 1. 🗺️ 通用大戰略引擎與雙軌工坊
- **戰術／大戰略雙軌入口**：左側專案欄分為「即時戰術專案（4 套內建）」與「大戰略專案（2 套內建）」，內建範本皆受唯讀保護，支援一鍵「參照此範本新建」衍生自己的改版。
- **大戰略完整循環**：涵蓋城池／星域內政、徵兵造艦、將領任免與移防、出兵行軍、遭遇敵軍自動銜接會戰（支援即時戰術會戰或 41 槽位回合制艦隊會戰），並依題材自動切換 **東方古輿圖** 或 **深空星海** 主題介面。
- **AI 大戰略建置與互動預覽**：支援掛載知識庫、常用增量提示卡（一鍵擴充武將／史實部隊）與定稿前互動預覽。
- **獨立遊戲門面包裝**：匯出時可啟用「Press Any Key」開頭畫面（自動解鎖瀏覽器音樂）、勢力／劇本標題頁、電影寬景會戰 Cut-in 演出、多格存檔與鐵人模式（Ironman）。

### 2. 🎨 AI 美術直出工作站（ComfyUI MOSS 直連・自動切圖去背）
工坊 **「🎨 美術與音樂（`#/media`）」** 內建開箱即用的結構化 MOSS JSON 產出器與 ComfyUI 直連工作站，免手寫英文提示詞，依專案時代與領域自動切換提示詞，提供 **10 種美術畫風**、明暗色調選擇與 **5 種標準比例**（官方純節點 Workflow 附於 [`docs/comfyui-workflows/`](docs/comfyui-workflows/README.md)）：

- **將領頭像 4×4（16 位不撞臉）／ 3×3（9 位）網格**：一鍵產圖 → 自動切圖 → 依序綁定給專案內缺頭像的將領，並同步存入本機 **全區共用素材庫** 跨專案共用。
- **單位／艦艇精靈圖 3×3 / 2×2 網格**：內建「綠幕 + 純色底自適應 Flood-Fill 去背與柔邊羽化」，自動切出 128×128 透明去背精靈圖直接上戰場（歷史戰役艦艇亦支援智慧近似回退）。
- **大戰略全域輿圖（16:9）、即時會戰底圖（16:9）、電影寬景 Cut-in（21:9）**：產出即預覽、一鍵套用。

#### 📸 內建 AI 美術範例一覽（專案已直接內建 98 份完整圖音素材，開盒即享）

| 大戰略全域輿圖底圖（東方古戰場 · 16:9） | 大戰略星圖底圖（深空星海 · 16:9） |
| :---: | :---: |
| ![三國大戰略輿圖底圖](public/assets/builtin/backgrounds/tk_strategic_map.png) | ![星海大戰略星圖底圖](public/assets/builtin/backgrounds/logh_strategic_map.png) |

| 電影寬景 Cut-in：大艦巨砲齊射（21:9） | 電影寬景 Cut-in：星海艦隊交火（21:9） |
| :---: | :---: |
| ![海戰 Cut-in 橫幅](public/assets/builtin/backgrounds/naval_cutin.png) | ![星海 Cut-in 橫幅](public/assets/builtin/backgrounds/logh_cutin.png) |

| 電影寬景 Cut-in：鐵騎突擊（21:9） | 自動切圖將領頭像範例（4×4 / 3×3 網格直出） |
| :---: | :---: |
| ![古戰場 Cut-in 橫幅](public/assets/builtin/backgrounds/tk_cutin.png) | <img src="public/assets/builtin/portraits/tk_01.png" width="96" alt="三國武將" /> <img src="public/assets/builtin/portraits/logh_alliance_01.png" width="96" alt="同盟提督" /> <img src="public/assets/builtin/portraits/logh_empire_01.png" width="96" alt="帝國提督" /> |

| 自動去背單位精靈圖範例（128×128 透明 PNG） |
| :---: |
| <img src="public/assets/builtin/sprites/naval_bb.png" width="88" alt="主力戰艦" /> <img src="public/assets/builtin/sprites/naval_ca.png" width="88" alt="裝甲巡洋艦" /> <img src="public/assets/builtin/sprites/land_cavalry.png" width="88" alt="重裝騎兵" /> <img src="public/assets/builtin/sprites/tk_cavalry.png" width="88" alt="東方騎兵" /> <img src="public/assets/builtin/sprites/space_dreadnought.png" width="88" alt="深空無畏艦" /> |

### 3. 🎵 AI 配樂直出（ComfyUI ACE-Step 1.5 Turbo）＋ 內建 30 首原創 MP3
- **內建 5 大曲風 × 6 大戰場情境＝30 首完整 MP3 配樂**（位於 `public/assets/builtin/bgm/`），涵蓋 **主選單、佈陣準備、常態交戰、高潮決戰、勝利凱旋、敗北撤退**，不接任何外部服務即可離線暢聽完整交響與軍樂！
  1. **古典交響・星海史詩**（馬勒／德弗札克風）
  2. **大艦巨砲・海上軍樂進行曲**
  3. **東方戰鼓・五聲古戰場史詩**
  4. **歐陸線列・軍笛與小軍鼓進行曲**
  5. **深空星海・太空脈衝交響**
- **一鍵連出全情境新曲**：在工坊「美術與音樂」頁面，可直接呼叫本機 **ComfyUI ACE-Step 1.5 Turbo**，一鍵連續生成某一曲風的全部 6 個戰場情境 MP3，自動收錄進全區共用 BGM 庫並一鍵綁定套用（同時完整保留 5 套 WebAudio 即時合成器與自訂 CC0 曲庫匯入）。

### 4. ⚔️ 陸戰火力平衡與潰散重組機制
- 修正早期陸戰遠程火砲與弓箭過度秒殺的問題，強化 **指數級距離命中衰減** 並重調野戰砲／霰彈殺傷與衝擊值。
- 新增 **潰散部隊重組（Rally）機制**：部隊潰散後不再永久蒸發，過一段時間會隨組織度與兵力折損重新集結，**將領的指揮／統率能力越高，重組越快、損失越少**。

---

## 🎯 零安裝搶先試玩：推薦先玩「1894 甲午黃海海戰」！

我們已經在 **[GitHub Releases](https://github.com/yamasoo/Battle-Forge/releases)** 放上了打包好的 **「大艦巨砲海戰」範例離線檔**，不用裝 Python、也不用裝 Node.js，**下載就能直接玩**：

1. 前往 **[GitHub Releases](https://github.com/yamasoo/Battle-Forge/releases)** 下載最新版的離線包（單檔 `.html` 或 `.zip` 解壓後的 `index.html`）。
2. 直接雙擊以 Chrome／Edge／Firefox 開啟，進入後挑選 **「甲午黃海海戰（1894 · 北洋水師十艦人字陣 vs 聯合艦隊十艦）」**。
3. **開戰前先看看戰場**：
   - 你會直接看到北洋水師 **定遠、鎮遠** 居中的史實 **人字橫陣** 預設航路箭頭，以及對面聯合艦隊 **吉野號第一遊擊隊** 高速北翼繞襲的動向。
   - **推薦操作**：
     - **點擊我方單位**選取分艦隊 → **點地圖空白處**改航路（按住 `Shift` 可畫多段轉折點）→ **點敵艦**鎖定集火目標。
     - **善用時間齒輪**：海戰預設提供 **`1x / 3x / 6x / 12x`** 四段速度（快捷鍵 `1–4`，`Space` 暫停）。
     - **施放將領主動戰術技能**：底部指揮列可直接觸發 **丁汝昌「鐵壁防禦」**、**鄧世昌「疾風突擊」** 等戰術技能！
     - **保護側背**：被敵艦從側翼／後方砲擊會觸發「側翼重創／背後奇襲」高倍傷害與士氣衝擊，試著搶佔 T 字橫頭或用快艦包抄！

---

## 🗺️ 系統架構與製作一款遊戲的完整流程

### 1. 從零打造並發布一款戰術／大戰略遊戲（流程圖）

```mermaid
flowchart LR
    A["1. 開啟 Studio<br/>建立戰術或大戰略專案"] --> B["2. 開戰引導精靈<br/>AI 一問一答訪談<br/>或掛載本機知識庫"]
    B --> C["3. 戰役佈陣 / 大戰略地圖<br/>拖曳佈陣・城池星域<br/>與史實預設路線"]
    C --> D["4. 兵種・武器・雙層將領<br/>匯入 16 時代兵種<br/>設定將領主動技能"]
    D --> E["5. 美術與音樂 (#/media)<br/>ComfyUI MOSS 直出生圖切圖<br/>ACE-Step 1.5 生曲 / CC0 曲庫"]
    E --> F["6. 內嵌 Runtime 試玩<br/>即時測試會戰與內政<br/>微調時間齒輪與物理規則"]
    F --> G["7. 門面包裝與一鍵打包<br/>匯出單檔離線 HTML / ZIP<br/>雙擊即可分享給朋友玩！"]
```

### 2. 工坊與離線遊戲分離架構

```mermaid
flowchart TD
    subgraph Studio["Battle-Forge Studio（本機工坊 127.0.0.1:8780）"]
        W["AI 訪談精靈 / 戰術佈陣 / 大戰略編輯器"]
        M["美術與音樂（98 份內建素材 + 全區共用庫 + 自動切圖去背）"]
        L["LLM 金鑰走 OS Keyring（絕不寫進匯出檔）"]
    end

    subgraph External["選用本機整合服務／素材來源"]
        CF["ComfyUI（MOSS 畫圖 + ACE-Step 1.5 作曲）"]
        CC0["assets/bgm/ 公用 CC0 曲庫"]
        TX["本機知識庫 / Audio Studio"]
    end

    CF -.選用直連.-> M
    CC0 --> M
    TX -.選用連線.-> Studio
    Studio -->|"DataPack 驗證 + 打包"| EXP["單檔離線 HTML / 可攜式離線 ZIP"]
    EXP -->|"純前端零伺服器・雙擊即玩"| RT["Battle-Forge Runtime（HTML5 Canvas 2D）"]
```

---

## 🚀 本機啟動工坊（製作你自己的戰役遊戲）

### Windows 一鍵啟動（最簡單）

需要先安裝 **Python 3.10+** 與 **Node.js 18+**。

如果這個分支的內建素材已經改用 **[Git LFS](https://git-lfs.com)** 存放（`.gitattributes` 裡有 `filter=lfs`），也要安裝 Git LFS，並在 clone 之前執行一次 `git lfs install`。如果 clone 時還沒裝，事後在專案資料夾執行 `git lfs install` 和 `git lfs pull` 補下載即可；`start-studio.bat` 偵測到素材沒下載時也會自動嘗試。

準備好後，在專案資料夾雙擊：

```powershell
.\start-studio.bat
```

第一次執行會自動建立 Python `.venv`、安裝套件、建置前端，最後開啟 `http://127.0.0.1:8780/studio.html`。之後再執行就會直接啟動。

- 改了前端程式碼想強制重新建置：`.\start-studio.bat --build`
- 只想安裝環境不啟動：`.\start-studio.bat --setup-only`

> **純前端開發模式**（只改遊戲引擎或快速看畫面）：`npm.cmd run dev` 後開 `http://127.0.0.1:5173/studio.html` 或 `/index.html`。此模式沒有本機 API（AI、ComfyUI、匯出不可用）。

### 編輯內建範本

內建的 6 套專案是唯讀範本。第一次修改時，工坊會**先跳出提示**，請你替副本取名；按「建立副本並開始編輯」後，剛才的修改會存進副本並切換過去，按「取消」則放棄這次修改，原本的範本不受影響。頂列的「↶ 復原／↷ 重做」（或 `Ctrl+Z`／`Ctrl+Y`）可以回到之前的版本。

### 自己建一款遊戲的 6 個步驟

1. **建立獨立專案**：在工坊左側欄點 **`+ 新增獨立專案`**，選擇「即時戰術專案」或「大戰略專案」，也可直接對任一內建專案按 **「參照此範本新建」**。
2. **開戰引導精靈（`#/wizard`）**：選擇「**AI 一問一答訪談**」（可掛載本機知識庫，API Key 僅存於系統 Keyring）或「**離線引導模式**」，自動產生符合佈陣間距與結構規範的劇本底稿。
3. **單場微調、視覺化佈陣與大戰略地圖（`#/scenarios`、`#/deploy`、`#/strategic`）**：在可自由縮放拖曳的畫布上擺陣、設計城池／星域節點與連線、配置將領與初始部隊。
4. **擴充時代兵種與將領技能（`#/units`、`#/commanders`）**：可 **一鍵匯入 6 大海戰時代（1850–1940）與 10 大陸戰時期（春秋戰國至一戰）** 完整兵種武器庫，並替將領配置主動戰術技能。
5. **美術與配樂直出（`#/media`）**：直接使用內建的 98 份素材，或連上本機 ComfyUI 一鍵產出 4×4 將領頭像、透明去背單位精靈圖、16:9 輿圖／戰場底圖、21:9 Cut-in 與 ACE-Step 1.5 六情境 MP3 配樂。
6. **內嵌試玩與打包發布（`#/preview`、`#/export`）**：即時進遊戲試玩確認手感，最後匯出成 **單檔離線 HTML** 或 **可攜式離線 ZIP** 即可分享！

---

## 🎨🎵 外部免費美術／音樂素材與 ComfyUI 整合

除了專案直接附帶的 **98 份內建 AI 圖音素材** 與 **5 套 WebAudio 即時合成器**，你也可以透過以下三種方式擴充：

1. **本機 ComfyUI 直連（最省事）**：在「系統設定」填寫本機 ComfyUI 位址（預設 `http://127.0.0.1:8188`），即可在工坊內一鍵呼叫 **MOSS** 生圖（頭像網格／精靈圖／輿圖／戰場／Cut-in）與 **ACE-Step 1.5 Turbo** 作曲；示範 Workflow 請參考 [`docs/comfyui-workflows/README.md`](docs/comfyui-workflows/README.md)。
2. **放進本機公用 CC0 曲庫**：把 `.mp3 / .ogg / .wav / .flac` 丟進 `assets/bgm/`，重整工坊後即可在「美術與音樂」下拉選單一鍵試聽並套用。
3. **網頁直接上傳**：支援直接上傳本機圖片（PNG/JPG/WebP）或音檔，並存入全區共用素材庫供多專案重複使用。

### 推薦免費／CC0 公共音樂與音效來源

| 類型 | 推薦來源 | 授權 | 特色與適用戰場 |
|---|---|---|---|
| **綜合 CC0 曲庫** | **[OpenGameArt.org (Audio)](https://opengameart.org/art-search-advanced?field_art_type_tid[]=12&field_art_licenses_tid[]=4)** | **CC0**（免署名可商用） | 勾選 `CC0` + `Music`，搜 `orchestral battle`、`medieval`、`space` 有大量現成循環曲 |
| **千首 CC0 BGM** | **[3D Valley – Free Game Music](https://3dvalley.com/music)** | **CC0** | 收錄超過 1,000 首免費公眾領域遊戲配樂、主選單與勝敗短曲 |
| **CC0 戰鬥音效** | **[Kenney Game Audio](https://kenney.nl/assets/category:Audio)** | **CC0** | 免註冊整包下載，介面點擊、雷射、爆炸與行軍音效非常齊全 |
| **中世紀／科幻包** | **[itch.io 免費音樂專區](https://itch.io/game-assets/free/tag-music)** | 依頁面標示（多為 CC0 / CC-BY） | 推薦搜尋 *AssetSmithy Medieval Battle*、*David KBD*、*GameBGM Lab Cosmic War* |

---

## 📚 內建六大專案一覽（4 套戰術會戰 + 2 套大戰略）

在工坊左側欄即可直接切換以下 6 套內建範本（全數皆已綁定專屬 AI 美術、精靈圖／頭像與 6 情境 MP3 配樂）：

### ⚔️ 即時戰術專案（共 32 場經典戰役）
- **⚓ 大艦巨砲海戰（8 戰）**：涵蓋 **1850–1940 六大時期**，收錄 1866 利薩海戰、**1894 甲午黃海海戰（10 vs 10）**、**1905 日俄對馬海戰（10 vs 10）**、**1916 日德蘭大海戰（10 vs 10）**、1941 丹麥海峽、1942 中途島航母決戰（含史實預設路線與透明去背艦艇精靈圖）。
- **⚔️ 地面會戰（12 戰）**：涵蓋 **10 大歷史時期**，收錄長平之戰、唐初虎牢關、百年戰爭阿金庫爾、日本戰國長篠、明末寧遠大捷、拿破崙奧斯特利茨、日本幕末鳥羽伏見、普法色當、英國祖魯羅克渡口、一戰康布雷坦克突破戰。
- **🚀 星海艦隊戰（4 戰）**：牛頓慣性漂移與能量護盾，含無畏艦、戰列巡洋艦、無人機航母與木衛三／柯伊伯帶會戰。
- **🌌 銀河英雄傳說：自由行星同盟軍戰役集（8 章完整版）**：1,000 艘混編分艦隊、宇宙戰殼×陣列戰物理、指數級距離命中衰減與經典向量艦隊圖標，收錄亞斯提、第 7/8 次伊謝爾倫、亞姆立札、蘭提馬里歐、巴米利恩、馬爾・亞迪特與迴廊會戰。

### 🗺️ 大戰略專案（2 套開箱示範）
- **🏯 三國群雄・十城大戰略**：10 座經典城池（許昌、洛陽、成都、建業、襄陽等）、魏蜀吳三方勢力、12 位史實武將頭像、城池內政徵兵、調兵遣將與即時會戰無縫銜接。
- **🌌 星海雙迴廊・大戰略示範範本**：6 座星域節點（含雙迴廊咽喉要塞）、4 位示範提督、深空藍戰略介面與 41 槽位回合制艦隊會戰體驗範本。

---

## 🧪 開發驗證與自動更新檢查

```powershell
npm.cmd run build    # TypeScript 嚴格檢查 + Vite 正式建置
npx.cmd vitest run   # 完整單元與回歸測試（引擎、公平性矩陣、確定性、工坊）

# 伺服器安全與匯出測試（Python；伺服器程式在 bfstudio/，studio_server.py 只是啟動入口）
.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.venv\Scripts\python.exe -m pytest -q tests/python
```

每次 push 到 `main`／`dev` 或開 PR，GitHub Actions（`.github/workflows/ci.yml`）都會自動跑上面全部檢查。

- **更新檢查**：工坊「系統設定」支援檢查 `stable`（GitHub Release）與 `dev` 分支更新；若遇匿名 API 限流也會自動切換為 **`git ls-remote` 免限流備援**。
- **本機網路邊界**：工坊伺服器僅綁定本機 loopback（`127.0.0.1`），並檢查 `Host` 與 `Origin` 標頭，擋下 DNS rebinding 與其他網站對工坊 API 的跨站請求。所有 LLM API Key 僅存於作業系統 Keyring 或本機環境變數，**絕不會寫入任何匯出包**；已儲存的 LLM 供應商只會把金鑰送往你在設定頁填的位址。
