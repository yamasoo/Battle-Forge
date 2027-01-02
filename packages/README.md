# Battle-Forge 共用套件

三國線（`rtk_field`）與戰棋線（`grid_srpg`）共用的底層與規則。所有套件都不依賴 Battle-Forge 的畫面或工坊，只吃 JSON，可以單獨拿去其他專案。`hexgrid`、`turnkit`、`eventkit` 三個底層套件彼此獨立；`rtk-rules` 建在 `hexgrid` 與 `turnkit` 上。

| 套件 | 用途 |
|---|---|
| [`hexgrid`](hexgrid) | 六角格座標、地形、移動範圍、攻擊與危險範圍、視線、像素換算 |
| [`turnkit`](turnkit) | 固定種子亂數與 2RN、陣營回合引擎、可重播的指令紀錄 |
| [`eventkit`](eventkit) | 觸發條件 + 動作的事件系統與匯出前檢查 |
| [`rtk-rules`](rtk-rules) | 三國野戰規則（兵種相剋、兵力即血量、計策、天候與火、攻城、一騎討、野戰 AI），以及 `campaign/` 戰役規則（每月流程、五類指令、武將生態、出征自動結算） |
| [`srpg-rules`](srpg-rules) | 戰棋線（英傑傳式）：等級與經驗、兵種三階升級、策略點、寶物三格、休閒／鐵人陣亡、關卡目標、援軍、村莊、名冊跨關、商店與裝備；戰鬥直接用 `rtk-rules`（關掉兵力加成） |

## 座標慣例

- 尖頂六角格，軸座標 `[q, r]`；字串鍵為 `"q,r"`。
- 矩形地圖的 `tiles` 依列存放，採 odd-r 位移排列（奇數列向右半格）。
- 六個方向依序為 東、東北、西北、西、西南、東南；地圖小人只需畫右側三向，左側三向鏡像。

## 在 Battle-Forge 內使用

```ts
import { HexGrid, movementRange } from '@battle-forge/hexgrid';
import { TurnEngine } from '@battle-forge/turnkit';
import { EventRunner } from '@battle-forge/eventkit';
import { createFieldBattle, runAiPhase } from '@battle-forge/rtk-rules';
import { createSrpgBattle, finishChapter, newSave } from '@battle-forge/srpg-rules';
```

## 給其他語言的專案（SLG Studio）

資料格式以 JSON Schema 描述，放在各套件的 `schema/` 資料夾：

- `hexgrid/schema/hex-terrain.schema.json`、`hex-map.schema.json`
- `eventkit/schema/event.schema.json`
- `turnkit/schema/command.schema.json`（戰鬥指令紀錄，配合種子可重播）

亂數採 mulberry32：同一個 32 位元種子在任何語言實作都會得到相同序列，重播結果才會一致。

## 測試

```
npx vitest run packages
```
