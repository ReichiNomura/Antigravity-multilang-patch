# Antigravity Desktop App 本地化补丁（非侵入式 CDP 方式）

[日本語](../README.md) | **简体中文** | [繁體中文](README.zh-TW.md) | [한국어](README.ko.md)

无需修改应用本体文件，即可为 Google Antigravity 桌面端（Electron 版）提供多语言 UI 翻译的轻量级补丁。

## 特性

- **多语言支持**：支持日语（`ja`）、简体中文（`zh-CN`）、繁体中文（`zh-TW`）、韩语（`ko`）。首次启动时会弹出语言选择界面，所选语言将作为后续启动的默认语言。
- **混合翻译引擎**：自动探测并加载 Antigravity 内置的官方 i18n 目录（如存在），并通过本地词典（`dict/<lang>.json` 等）补全未翻译或硬编码的 UI 文本。
- **零侵入设计**：不修改 `app.asar` 或可执行文件，Antigravity 自动更新后补丁不会失效。
- **零外部依赖**：仅使用 Node.js（v22+）内置的 `WebSocket` / `fetch`。
- **安全排除过滤**：代码块（`pre`、`code`、Monaco 编辑器）、终端（xterm）和输入框不会被翻译。
- **即时切换**：在应用内按 **`Alt + Shift + J`** 即可在 **当前所选语言／英文** 之间切换。
- **语言循环切换**：在应用内按 **`Alt + Shift + L`** 可按顺序循环切换支持语言（`ja` → `zh-CN` → `zh-TW` → `ko`），并自动保存至 `config.json` 作为下次启动的默认语言。
- **词典热重载**：编辑并保存 `dict/<lang>.json` 或覆盖词典后，会自动同步到运行中的 Antigravity。
- **自动退出**：关闭 Antigravity 后，后台守护进程会自动退出。

## 使用方法

1. 如果 Antigravity 已在运行，请先完全退出（包括系统托盘中的进程）。
2. 双击 **`launch.bat`** 启动。
3. **仅在首次启动时会显示语言选择界面**（`ja` / `zh-CN` / `zh-TW` / `ko`）。选择后会保存至 `config.json`，下次启动将自动沿用。
4. Antigravity 启动后将自动应用翻译。

※ 后续如需更改默认语言，请运行 **`select-lang.bat`**。也可通过启动参数临时指定（如 `launch.bat -Lang zh-CN` / `node daemon.mjs --lang ko`）。
※ 首次启动时，会自动在桌面和开始菜单创建使用 `Antigravity.exe` 图标的快捷方式（`Antigravity (Localized).lnk`，默认最小化控制台启动）。
※ 如需手动创建或重建快捷方式，请运行 **`scripts\create-shortcut.bat`**（自动创建一次后，即使删除也不会重复创建）。

## 自定义词典（补充未翻译文本）

1. 在本地化模式下启动 Antigravity，并打开需要翻译的界面（如设置弹窗）。
2. 运行 **`scripts\collect-strings.bat`**，以 JSON 形式列出当前画面中尚未翻译的英文 UI 文本。
3. 将需要补充的条目添加到 `dict/zh-CN.json` 的 `"exact"`（精确匹配）或 `"patterns"`（正则表达式）中并保存，界面将实时更新。

## 使用 AI 自动排查与更新翻译（版本升级适配）

当 Antigravity 版本更新导致新增未翻译文本或翻译异常时，无需重新下载补丁，可让自己的 AI（Antigravity）直接排查并更新：

### 方式 A：通过批处理复制提示词（推荐）
1. 尽量在本地化模式下启动 Antigravity，并打开包含未翻译文本的画面。
2. 双击 **`scripts\ai-repair.bat`**（若检测到正在运行，会自动收集未翻译文本）。
3. 排查与更新用的提示词会自动复制到剪贴板，在 Antigravity 聊天框按 **`Ctrl + V`** 粘贴并发送即可。

### 方式 B：直接使用内置技能
将此文件夹作为工作区在 Antigravity 中打开，让 AI 参考以下技能文档执行更新：
* [.agents/skills/update-ja-patch/SKILL.md](.agents/skills/update-ja-patch/SKILL.md)

※ 新增未翻译文本或轻微 UI 结构变化通常可由 AI 自动处理；若涉及 CDP 机制或启动方式的根本性变更，则可能无法仅靠 AI 解决。

## 安全设计

- CDP（Chrome DevTools Protocol）端口仅监听 `127.0.0.1`（本地回环地址）。
- 不进行任何外部网络通信。

## 卸载

由于未对应用本体做任何修改，只需删除本文件夹（`Antigravity-multilang-patch`）即可完全还原。
