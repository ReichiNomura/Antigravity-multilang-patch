param(
    [int]$Port = 9222,
    [switch]$SkipCollect
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$DaemonPath = Join-Path $ScriptDir "daemon.mjs"
$SkillPath = Join-Path $ScriptDir ".agents\skills\update-ja-patch\SKILL.md"

$collectedSection = ""
if (-not $SkipCollect -and (Get-Command node -ErrorAction SilentlyContinue)) {
    try {
        $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/json/list" -TimeoutSec 2 -UseBasicParsing
        if ($resp.StatusCode -eq 200) {
            Write-Host "[収集] 起動中の Antigravity (ポート $Port) から未翻訳文字列を収集しています..." -ForegroundColor Cyan
            $raw = & node $DaemonPath --port $Port --collect 2>&1 | Out-String
            $trimmed = $raw.Trim()
            if ($trimmed) {
                $collectedSection = @"

### 収集済みの未翻訳文字列（`node daemon.mjs --port $Port --collect`）
````text
$trimmed
````
"@
            }
        }
    } catch {
        Write-Host "[情報] 日本語化モードの Antigravity に接続できないため、未翻訳文字列の自動収集をスキップしました。" -ForegroundColor DarkGray
    }
}

$prompt = @"
このプロジェクト（$ScriptDir）の Antigravity 日本語化パッチを調査・更新してください。
Antigravity のバージョンアップにより、未翻訳の英語UIまたは翻訳崩れが発生しています。

以下のスキル手順に従って作業してください：
- $SkillPath

行うこと：
1. 現在の状態を確認し、必要であれば `node daemon.mjs --port $Port --collect` や `--once` で原因を切り分ける。
2. `dict/ja.json` / `dict/swarm-ja.json` / `dict/i18n-overrides.json` または `inject.js` / `daemon.mjs` を最小限で更新する。
3. 全 `dict/*.json` の JSON 構文チェックと `node --check daemon.mjs` / `node --check inject.js` を実行する。
4. 変更内容と原因の概要を簡潔に報告する。

制約：
- Antigravity 本体（app.asar や実行ファイル）は一切書き換えないこと。
- コードブロック・ターミナル・入力欄の翻訳除外ルールを維持すること。$collectedSection
"@

Set-Clipboard -Value $prompt

Write-Host ""
Write-Host "[完了] AI修復・更新用の指示文をクリップボードにコピーしました。" -ForegroundColor Green
Write-Host "       Antigravity のチャット欄に [Ctrl + V] で貼り付けて送信してください。" -ForegroundColor Cyan
