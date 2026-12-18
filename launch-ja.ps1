param(
    [int]$Port = 9222,
    [string]$Lang = "",
    [string]$AntigravityPath = "$env:LOCALAPPDATA\Programs\antigravity\Antigravity.exe"
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$DaemonPath = Join-Path $ScriptDir "daemon.mjs"
$ConfigPath = Join-Path $ScriptDir "config.json"
$SelectLangScript = Join-Path $ScriptDir "select-lang.ps1"
$ShortcutScript = Join-Path $ScriptDir "create-shortcut.ps1"
$ShortcutMarker = Join-Path $ScriptDir ".shortcut-created"
$SupportedLangs = @("ja", "zh-CN", "zh-TW", "ko")

if (-not (Test-Path $AntigravityPath)) {
    Write-Host "[エラー] Antigravity.exe が見つかりません: $AntigravityPath" -ForegroundColor Red
    Write-Host "引数 -AntigravityPath でパスを指定してください。"
    exit 1
}

if (-not $Lang) {
    if (Test-Path $ConfigPath) {
        try {
            $cfg = Get-Content -Path $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($cfg.lang -and ($SupportedLangs -contains $cfg.lang)) {
                $Lang = $cfg.lang
            }
        } catch {
            # Re-prompt if config.json is invalid
        }
    }
}

if (-not $Lang -and (Test-Path $SelectLangScript)) {
    Write-Host "[初回設定] 表示言語を選択してください..." -ForegroundColor Cyan
    $chosen = & $SelectLangScript -PassThru
    if ($LASTEXITCODE -ne 0 -or -not $chosen) {
        Write-Host "[情報] 言語選択がキャンセルされたため、起動を中止しました。" -ForegroundColor Yellow
        exit 0
    }
    $Lang = ($chosen | Select-Object -Last 1).ToString().Trim()
}

if (-not $Lang -or -not ($SupportedLangs -contains $Lang)) {
    $Lang = "ja"
}

if (-not (Test-Path $ShortcutMarker) -and (Test-Path $ShortcutScript)) {
    try {
        Write-Host "[初回設定] ショートカットを作成しています..." -ForegroundColor Cyan
        & $ShortcutScript -Port $Port -AntigravityPath $AntigravityPath
    } catch {
        Write-Host "[警告] ショートカットの自動作成に失敗しました: $($_.Exception.Message)" -ForegroundColor Yellow
    }
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "[エラー] Node.js (v22以上) が見つかりません。PATH を確認してください。" -ForegroundColor Red
    exit 1
}

function Test-CdpPort {
    param([int]$TargetPort)
    try {
        $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$TargetPort/json/list" -TimeoutSec 2 -UseBasicParsing
        return ($resp.StatusCode -eq 200)
    } catch {
        return $false
    }
}

$running = Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue
$cdpReady = Test-CdpPort -TargetPort $Port

if ($cdpReady) {
    Write-Host "[情報] ポート $Port で起動中の Antigravity に接続します。" -ForegroundColor Cyan
} elseif ($running) {
    Write-Host "[注意] Antigravity がすでに通常モードで起動しています。" -ForegroundColor Yellow
    Write-Host "       非侵入型日本語化を有効にするには、一度 Antigravity を完全に終了してから"
    Write-Host "       このランチャー（launch-ja.bat）から起動してください。"
    exit 1
} else {
    Write-Host "[起動] Antigravity を日本語化モード（CDP: 127.0.0.1:$Port）で起動します..." -ForegroundColor Green
    Start-Process -FilePath $AntigravityPath -ArgumentList @(
        "--remote-debugging-port=$Port",
        "--remote-debugging-address=127.0.0.1"
    )
}

Write-Host "[起動] 多言語化デーモンを起動します (lang: $Lang / Antigravity を閉じると自動終了します)..." -ForegroundColor Green
Write-Host "       アプリ内で [Alt + Shift + J] で選択言語 / 英語切替、[Alt + Shift + L] で言語ループ切替ができます。" -ForegroundColor DarkGray
Write-Host "       言語を変更したい場合は select-lang.bat を実行してください。" -ForegroundColor DarkGray
& node $DaemonPath --port $Port --lang $Lang
