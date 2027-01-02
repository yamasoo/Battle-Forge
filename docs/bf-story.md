# bf-story：故事劇本交換格式

寫作工具（Novel Studio 等）和 Battle Forge 工坊之間交換「故事層」用的 JSON 格式。

- **寫作工具負責**：故事前提、人物、章節大綱、每章戰況簡報（用文字和幾個欄位描述）、對話、分支與結局。
- **工坊負責**：地圖、部隊配置、數值、AI 行為、平衡。

所以格式裡**沒有**格子座標、兵種數值或 AI 設定。工坊讀進來後依簡報展開，之後都可以再改；改完也能匯出回 bf-story，讓寫作工具接著寫。

- JSON Schema：`packages/storykit/schema/bf-story.schema.json`
- 範例：`packages/storykit/schema/example.bf-story.json`
- 讀取與檢查：`parseStory` / `parseStoryText`（`@battle-forge/storykit`）
- 副檔名建議：`.bf-story.json`

## 結構

```text
BfStory
├─ format: "bf-story"、version: 1
├─ title、premise（一句話前提）、tone（調性）
├─ setting: { theme: romance|history|original, era, period }
├─ characters[]
│   ├─ id（小寫英文）、name、side: player|enemy|ally|neutral
│   ├─ role: lord|companion|advisor|rival|boss|other
│   ├─ joins：從哪一章起成為我方（章節 id；一開始就在就省略）
│   ├─ stats: { lead, war, int, pol, cha }（1～100，可省略，工坊依定位估）
│   └─ looks、bio、deathQuote
├─ chapters[]
│   ├─ id、title、summary、tension（1～5）
│   ├─ battle（戰況簡報）
│   │   ├─ objective: rout|defeat|reach|survive、objectiveText、turns
│   │   ├─ enemyLeaders[]（第一位是擊破目標）、allies[]
│   │   ├─ terrain[]: plain grass forest mountain river village castle pass
│   │   └─ terrainNote、difficulty（1～5）、ambush、goal（reach 的目的地）
│   ├─ before[] / after[]：{ speaker: 人物 id 或 ""（旁白）, text, mood? }
│   ├─ talks[]：{ turn, lines[] }（戰鬥中某回合開始時）
│   ├─ flags[]：{ flag, withinTurns?, survives?, when? }（打贏時依條件記下）
│   ├─ next[]：{ chapter, ifFlag?, unlessFlag? }（第一個符合的就是下一章）
│   └─ ending：打贏這章故事就結束
└─ source：{ tool, book, … }（哪個工具寫的）
```

## 讀取規則（parseStory）

能修的就修，修不了才算錯誤：

- **id**：轉成小寫英文加底線；重複的自動加編號；中文 id 會換成 `char3`、`ch2` 這類。
- **說話者、敵將、友軍**：寫人物 id 或名字都可以；找不到的說話者改成旁白，找不到的敵將略過，兩者都會提醒。
- **地形**：可以寫中文，例如「河川、森林、關隘」。
- **主角**：沒有標 `role: "lord"` 時，用第一位一開始就在隊上的我方人物。
- **錯誤**：以下情況算錯誤，不會建立作品：
  - 沒有我方人物
  - 沒有章節
  - 分支指向不存在的章節
- **提醒**：以下情況只提醒：
  - `joins` 指向不存在的章節（改成一開始就在）
  - 分支用的旗標沒有任何章節會設定
  - 檔案版本比工坊新
