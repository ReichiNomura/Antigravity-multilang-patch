param(
    [int]$Port = 9222,
    [string]$Lang = "",
    [string]$AntigravityPath = "$env:LOCALAPPDATA\Programs\antigravity\Antigravity.exe"
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Split-Path -Parent $ScriptDir
$DaemonPath = Join-Path $ScriptDir "daemon.mjs"
$ConfigPath = Join-Path $RootDir "config.json"
$SelectLangScript = Join-Path $ScriptDir "select-lang.ps1"
$ShortcutScript = Join-Path $ScriptDir "create-shortcut.ps1"
$ShortcutMarker = Join-Path $ScriptDir ".shortcut-created"
$SupportedLangs = @("ja", "zh-CN", "zh-TW", "ko")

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

$hasInitialLang = [bool]$Lang -and ($SupportedLangs -contains $Lang)

if (-not (Test-Path $AntigravityPath)) {
    if (-not $hasInitialLang) {
        Write-Host "[エラー / Error] Antigravity.exe が見つかりません / Antigravity.exe not found: $AntigravityPath" -ForegroundColor Red
        Write-Host "引数 -AntigravityPath でパスを指定してください。 / Specify the path using -AntigravityPath."
    } elseif ($Lang -eq "ja") {
        Write-Host "[エラー] Antigravity.exe が見つかりません: $AntigravityPath" -ForegroundColor Red
        Write-Host "引数 -AntigravityPath でパスを指定してください。"
    } else {
        Write-Host "[Error] Antigravity.exe not found: $AntigravityPath" -ForegroundColor Red
        Write-Host "Please specify the path with -AntigravityPath."
    }
    exit 1
}

if (-not $Lang -and (Test-Path $SelectLangScript)) {
    Write-Host "[初回設定 / Setup] 表示言語を選択してください... / Please select display language..." -ForegroundColor Cyan
    $chosen = & $SelectLangScript -PassThru
    if ($LASTEXITCODE -ne 0 -or -not $chosen) {
        Write-Host "[情報 / Info] 言語選択がキャンセルされたため、起動を中止しました。 / Language selection was canceled. Launch aborted." -ForegroundColor Yellow
        exit 0
    }
    $Lang = ($chosen | Select-Object -Last 1).ToString().Trim()
}

if (-not $Lang -or -not ($SupportedLangs -contains $Lang)) {
    $Lang = "ja"
}
$isJa = ($Lang -eq "ja")

if (-not (Test-Path $ShortcutMarker) -and (Test-Path $ShortcutScript)) {
    try {
        if ($isJa) {
            Write-Host "[初回設定] ショートカットを作成しています..." -ForegroundColor Cyan
        } else {
            Write-Host "[Setup] Creating shortcuts..." -ForegroundColor Cyan
        }
        & $ShortcutScript -Port $Port -AntigravityPath $AntigravityPath
    } catch {
        if ($isJa) {
            Write-Host "[警告] ショートカットの自動作成に失敗しました: $($_.Exception.Message)" -ForegroundColor Yellow
        } else {
            Write-Host "[Warning] Failed to create shortcuts automatically: $($_.Exception.Message)" -ForegroundColor Yellow
        }
    }
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    if ($isJa) {
        Write-Host "[エラー] Node.js (v22以上) が見つかりません。PATH を確認してください。" -ForegroundColor Red
    } else {
        Write-Host "[Error] Node.js (v22+) not found. Please check your PATH." -ForegroundColor Red
    }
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
    if ($isJa) {
        Write-Host "[情報] ポート $Port で起動中の Antigravity に接続します。" -ForegroundColor Cyan
    } else {
        Write-Host "[Info] Connecting to running Antigravity on port $Port." -ForegroundColor Cyan
    }
} elseif ($running) {
    if ($isJa) {
        Write-Host "[注意] Antigravity のプロセスが残っています（CDP 非応答）。" -ForegroundColor Yellow
        $answer = Read-Host "       既存プロセスを終了して日本語化モードで起動しますか？ [Y/N] (Enter=N)"
    } else {
        Write-Host "[Warning] Existing Antigravity process detected (CDP not responding)." -ForegroundColor Yellow
        $answer = Read-Host "          Close the existing process and restart in localized mode? [Y/N] (Enter=N)"
    }
    if ($answer -match "^[Yy]$") {
        if ($isJa) {
            Write-Host "[終了] 既存 Antigravity プロセスに終了を要求しています..." -ForegroundColor Cyan
        } else {
            Write-Host "[Stop] Requesting existing Antigravity processes to close..." -ForegroundColor Cyan
        }
        foreach ($proc in $running) {
            if ($proc.MainWindowHandle -ne 0) {
                try { [void]$proc.CloseMainWindow() } catch {}
            }
        }
        $waited = 0
        while ($waited -lt 3000 -and (Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue)) {
            Start-Sleep -Milliseconds 500
            $waited += 500
        }
        if (Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue) {
            if ($isJa) {
                Write-Host "[終了] 残存プロセスツリーを強制終了しています..." -ForegroundColor Yellow
            } else {
                Write-Host "[Stop] Force-terminating remaining process tree..." -ForegroundColor Yellow
            }
            try {
                & taskkill /F /T /IM Antigravity.exe *> $null
            } catch {
                Stop-Process -Name "Antigravity" -Force -ErrorAction SilentlyContinue
            }
            Start-Sleep -Milliseconds 800
        }
        if (Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue) {
            if ($isJa) {
                Write-Host "[エラー] 一部の Antigravity プロセスを終了できませんでした。タスクマネージャーで確認してください。" -ForegroundColor Red
            } else {
                Write-Host "[Error] Could not terminate some Antigravity processes. Please check Task Manager." -ForegroundColor Red
            }
            exit 1
        }
        if ($isJa) {
            Write-Host "[起動] Antigravity を日本語化モード（CDP: 127.0.0.1:$Port）で起動します..." -ForegroundColor Green
        } else {
            Write-Host "[Start] Launching Antigravity in localized mode (CDP: 127.0.0.1:$Port)..." -ForegroundColor Green
        }
        Start-Process -FilePath $AntigravityPath -ArgumentList @(
            "--remote-debugging-port=$Port",
            "--remote-debugging-address=127.0.0.1"
        )
    } else {
        if ($isJa) {
            Write-Host "[中止] 起動を中止しました。" -ForegroundColor DarkGray
        } else {
            Write-Host "[Abort] Launch canceled." -ForegroundColor DarkGray
        }
        exit 1
    }
} else {
    if ($isJa) {
        Write-Host "[起動] Antigravity を日本語化モード（CDP: 127.0.0.1:$Port）で起動します..." -ForegroundColor Green
    } else {
        Write-Host "[Start] Launching Antigravity in localized mode (CDP: 127.0.0.1:$Port)..." -ForegroundColor Green
    }
    Start-Process -FilePath $AntigravityPath -ArgumentList @(
        "--remote-debugging-port=$Port",
        "--remote-debugging-address=127.0.0.1"
    )
}

if ($isJa) {
    Write-Host "[起動] 多言語化デーモンを起動します (lang: $Lang / Antigravity を閉じると自動終了します)..." -ForegroundColor Green
    Write-Host "       アプリ内で [Alt + Shift + J] で選択言語 / 英語切替ができます。" -ForegroundColor DarkGray
    Write-Host "       このウィンドウで [Q] / [Ctrl+C] を押すと、残存プロセスごとクリーン終了できます。" -ForegroundColor DarkGray
    Write-Host "       言語を変更したい場合は select-lang.bat を実行してください。" -ForegroundColor DarkGray
} else {
    Write-Host "[Start] Launching localization daemon (lang: $Lang / exits automatically when Antigravity closes)..." -ForegroundColor Green
    Write-Host "        Press [Alt + Shift + J] in the app to toggle localized / English display." -ForegroundColor DarkGray
    Write-Host "        Press [Q] / [Ctrl+C] in this window to cleanly stop Antigravity and remaining processes." -ForegroundColor DarkGray
    Write-Host "        Run select-lang.bat to change the display language." -ForegroundColor DarkGray
}
& node $DaemonPath --port $Port --lang $Lang
