param(
    [int]$Port = 9222,
    [switch]$SkipCollect
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Split-Path -Parent $ScriptDir
$DaemonPath = Join-Path $ScriptDir "daemon.mjs"
$ConfigPath = Join-Path $RootDir "config.json"
$SkillPath = Join-Path $RootDir ".agents\skills\update-ja-patch\SKILL.md"

$lang = "ja"
if (Test-Path $ConfigPath) {
    try {
        $cfg = Get-Content -Path $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($cfg.lang) {
            $lang = $cfg.lang.ToString()
        }
    } catch {
        # Fallback to ja
    }
}
$isJa = ($lang -eq "ja")

$collectedSection = ""
if (-not $SkipCollect -and (Get-Command node -ErrorAction SilentlyContinue)) {
    try {
        $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/json/list" -TimeoutSec 2 -UseBasicParsing
        if ($resp.StatusCode -eq 200) {
            if ($isJa) {
                Write-Host "[収集] 起動中の Antigravity (ポート $Port) から未翻訳文字列を収集しています..." -ForegroundColor Cyan
            } else {
                Write-Host "[Collect] Collecting untranslated strings from running Antigravity (port $Port)..." -ForegroundColor Cyan
            }
            $raw = & node $DaemonPath --port $Port --collect 2>&1 | Out-String
            $trimmed = $raw.Trim()
            if ($trimmed) {
                $sectionHeading = if ($isJa) {
                    "### 収集済みの未翻訳文字列 / Collected untranslated strings (``node daemon.mjs --port $Port --collect``)"
                } else {
                    "### Collected untranslated strings (``node daemon.mjs --port $Port --collect``)"
                }
                $collectedSection = @"

$sectionHeading
````text
$trimmed
````
"@
            }
        }
    } catch {
        if ($isJa) {
            Write-Host "[情報] 日本語化モードの Antigravity に接続できないため、未翻訳文字列の自動収集をスキップしました。" -ForegroundColor DarkGray
        } else {
            Write-Host "[Info] Could not connect to localized Antigravity; skipped automatic collection of untranslated strings." -ForegroundColor DarkGray
        }
    }
}

if ($isJa) {
    $prompt = @"
このプロジェクト（$RootDir）の Antigravity 日本語化パッチを調査・更新してください。
Antigravity のバージョンアップにより、未翻訳の英語UIまたは翻訳崩れが発生しています。

以下のスキル手順に従って作業してください：
- $SkillPath

行うこと：
1. 現在の状態を確認し、必要であれば ``node daemon.mjs --port $Port --collect`` や ``--once`` で原因を切り分ける。
2. ``dict/ja.json`` / ``dict/swarm-ja.json`` / ``dict/i18n-overrides.json`` または ``inject.js`` / ``daemon.mjs`` を最小限で更新する。
3. 全 ``dict/*.json`` の JSON 構文チェックと ``node --check daemon.mjs`` / ``node --check inject.js`` を実行する。
4. 変更内容と原因の概要を簡潔に報告する。

制約：
- Antigravity 本体（app.asar や実行ファイル）は一切書き換えないこと。
- コードブロック・ターミナル・入力欄の翻訳除外ルールを維持すること。

---

Please inspect and update the Antigravity localization patch in this project ($RootDir).
After an Antigravity update, some UI text is untranslated or broken.

Follow the skill instructions below:
- $SkillPath

Tasks:
1. Check the current status and isolate the cause using ``node daemon.mjs --port $Port --collect`` or ``--once`` if needed.
2. Make minimal updates to ``dict/ja.json`` / ``dict/swarm-ja.json`` / ``dict/i18n-overrides.json`` or ``inject.js`` / ``daemon.mjs``.
3. Run JSON syntax checks on all ``dict/*.json`` files and run ``node --check daemon.mjs`` / ``node --check inject.js``.
4. Briefly summarize the root cause and changes made.

Constraints:
- Never modify Antigravity itself (app.asar or executables).
- Keep translation exclusion rules for code blocks, terminals, and input fields.$collectedSection
"@
} else {
    $prompt = @"
Please inspect and update the Antigravity localization patch in this project ($RootDir) for language '$lang'.
After an Antigravity update, some UI text is untranslated or broken.

Follow the skill instructions below:
- $SkillPath

Tasks:
1. Check the current status and isolate the cause using ``node daemon.mjs --port $Port --collect`` or ``--once`` if needed.
2. Make minimal updates to the dictionary files under ``dict/`` (for '$lang') or ``inject.js`` / ``daemon.mjs``.
3. Run JSON syntax checks on all ``dict/*.json`` files and run ``node --check daemon.mjs`` / ``node --check inject.js``.
4. Briefly summarize the root cause and changes made.

Constraints:
- Never modify Antigravity itself (app.asar or executables).
- Keep translation exclusion rules for code blocks, terminals, and input fields.$collectedSection
"@
}

Set-Clipboard -Value $prompt

Write-Host ""
if ($isJa) {
    Write-Host "[完了] AI修復・更新用の指示文をクリップボードにコピーしました。" -ForegroundColor Green
    Write-Host "       Antigravity のチャット欄に [Ctrl + V] で貼り付けて送信してください。" -ForegroundColor Cyan
} else {
    Write-Host "[Done] Copied the AI repair/update prompt to the clipboard." -ForegroundColor Green
    Write-Host "       Paste it into the Antigravity chat input with [Ctrl + V] and send." -ForegroundColor Cyan
}
