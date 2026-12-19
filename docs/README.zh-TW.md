# Antigravity Desktop App 在地化修補程式（非侵入式 CDP 方式）

[日本語](../README.md) | [简体中文](README.zh-CN.md) | **繁體中文** | [한국어](README.ko.md)

無需修改應用程式本體檔案，即可為 Google Antigravity 桌面版（Electron 版）提供多語言 UI 翻譯的輕量級修補程式。

## 特色

- **多語言支援**：支援日文（`ja`）、簡體中文（`zh-CN`）、繁體中文（`zh-TW`）、韓文（`ko`）。首次啟動時會顯示語言選擇視窗，所選語言會作為之後啟動的預設語言。
- **混合翻譯引擎**：自動偵測並套用 Antigravity 內建的官方 i18n 目錄（若存在），並以本機字典（`dict/<lang>.json` 等）補齊未翻譯或硬編碼的 UI 文字。
- **零侵入設計**：不修改 `app.asar` 或執行檔，Antigravity 自動更新後也不會失效。
- **零外部相依**：僅使用 Node.js（v22+）內建的 `WebSocket` / `fetch`。
- **安全排除過濾**：程式碼區塊（`pre`、`code`、Monaco 編輯器）、終端機（xterm）與輸入欄不會被翻譯。
- **即時切換**：在應用程式內按下 **`Alt + Shift + J`** 即可在 **目前所選語言／英文** 之間切換。
- **語言循環切換**：在應用程式內按下 **`Alt + Shift + L`** 可依序循環切換支援語言（`ja` → `zh-CN` → `zh-TW` → `ko`），並自動儲存至 `config.json` 作為下次啟動的預設語言。
- **字典熱重載**：編輯並儲存 `dict/<lang>.json` 或覆寫字典後，會立即套用至執行中的 Antigravity。
- **自動結束**：關閉 Antigravity 後，背景常駐程式也會自動結束。

## 使用方式

1. 若 Antigravity 已在執行中，請先完全結束（包含系統匣中的處理程序）。
2. 連按兩下 **`launch.bat`** 啟動。
3. **僅在首次啟動時會顯示語言選擇視窗**（`ja` / `zh-CN` / `zh-TW` / `ko`）。選擇後會儲存至 `config.json`，下次啟動即自動沿用。
4. Antigravity 啟動後會自動套用翻譯。

※ 日後若要變更預設語言，請執行 **`select-lang.bat`**。也可透過啟動參數暫時指定（例如 `launch.bat -Lang zh-TW` / `node daemon.mjs --lang ko`）。
※ 首次啟動時，會自動在桌面與開始功能表建立使用 `Antigravity.exe` 圖示的捷徑（`Antigravity (Localized).lnk`，預設最小化主控台啟動）。
※ 若要手動建立或重建捷徑，請執行 **`scripts\create-shortcut.bat`**（自動建立一次後，即使刪除也不會再次自動建立）。

## 自訂字典（新增未翻譯文字）

1. 在在地化模式下啟動 Antigravity，並開啟想要翻譯的畫面（例如設定視窗）。
2. 執行 **`scripts\collect-strings.bat`**，會以 JSON 格式列出目前畫面上尚未翻譯的英文 UI 文字。
3. 將需要的項目加入 `dict/zh-TW.json` 的 `"exact"`（完全符合）或 `"patterns"`（正規表達式）後儲存，介面會即時更新。

## 使用 AI 自動排查與更新翻譯（版本升級對應）

當 Antigravity 版本更新導致新增未翻譯文字或翻譯異常時，無需重新下載修補程式，可交由自己的 AI（Antigravity）自動排查與更新：

### 方法 A：透過批次檔複製提示詞（推薦）
1. 盡可能在在地化模式下啟動 Antigravity，並開啟含有未翻譯文字的畫面。
2. 連按兩下 **`scripts\ai-repair.bat`**（若正在執行中，會自動收集未翻譯文字）。
3. 排查與更新用的提示詞會複製到剪貼簿，在 Antigravity 對話框按 **`Ctrl + V`** 貼上並送出即可。

### 方法 B：直接使用內建技能
將此資料夾作為工作區在 Antigravity 中開啟，並指示 AI 參考以下技能文件進行更新：
* [.agents/skills/update-ja-patch/SKILL.md](.agents/skills/update-ja-patch/SKILL.md)

※ 新增未翻譯文字或輕微的 UI 結構變更通常可由 AI 自動處理；但若涉及 CDP 規格或啟動方式的根本變更，則可能無法僅靠 AI 解決。

## 安全設計

- CDP（Chrome DevTools Protocol）連接埠僅監聽 `127.0.0.1`（本機限定）。
- 不進行任何外部網路連線。

## 解除安裝

由於完全沒有修改應用程式本體，只要刪除此資料夾（`Antigravity-multilang-patch`）即可完整還原。
