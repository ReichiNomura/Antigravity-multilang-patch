param(
    [int]$Port = 9222,
    [string]$AntigravityPath = "$env:LOCALAPPDATA\Programs\antigravity\Antigravity.exe",
    [switch]$DesktopOnly,
    [switch]$StartMenuOnly,
    [switch]$Quiet,
    [string]$OutputDir = ""
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Split-Path -Parent $ScriptDir
$LauncherPath = Join-Path $RootDir "launch.bat"
$ConfigPath = Join-Path $RootDir "config.json"
$MarkerPath = Join-Path $ScriptDir ".shortcut-created"
$ShortcutName = "Antigravity (Localized).lnk"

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

if (-not (Test-Path $LauncherPath)) {
    if ($isJa) {
        Write-Host "[エラー] launch.bat が見つかりません: $LauncherPath" -ForegroundColor Red
    } else {
        Write-Host "[Error] launch.bat not found: $LauncherPath" -ForegroundColor Red
    }
    exit 1
}

if (-not (Test-Path $AntigravityPath)) {
    if ($isJa) {
        Write-Host "[エラー] Antigravity.exe が見つかりません: $AntigravityPath" -ForegroundColor Red
        Write-Host "引数 -AntigravityPath でパスを指定してください。"
    } else {
        Write-Host "[Error] Antigravity.exe not found: $AntigravityPath" -ForegroundColor Red
        Write-Host "Please specify the path with -AntigravityPath."
    }
    exit 1
}

$argParts = @()
if ($Port -ne 9222) {
    $argParts += "-Port $Port"
}
$defaultExePath = "$env:LOCALAPPDATA\Programs\antigravity\Antigravity.exe"
if ($AntigravityPath -ne $defaultExePath) {
    $argParts += "-AntigravityPath `"$AntigravityPath`""
}
$shortcutArgs = $argParts -join " "

$targets = @()
if ($OutputDir) {
    if (-not (Test-Path $OutputDir)) {
        New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
    }
    $targets += [PSCustomObject]@{
        Label = if ($isJa) { "指定フォルダ" } else { "Custom folder" }
        Path  = (Join-Path $OutputDir $ShortcutName)
    }
} else {
    if (-not $StartMenuOnly) {
        $desktopDir = [Environment]::GetFolderPath("Desktop")
        if ($desktopDir -and (Test-Path $desktopDir)) {
            $targets += [PSCustomObject]@{
                Label = if ($isJa) { "デスクトップ" } else { "Desktop" }
                Path  = (Join-Path $desktopDir $ShortcutName)
            }
        }
    }
    if (-not $DesktopOnly) {
        $programsDir = [Environment]::GetFolderPath("Programs")
        if ($programsDir -and (Test-Path $programsDir)) {
            $targets += [PSCustomObject]@{
                Label = if ($isJa) { "スタートメニュー" } else { "Start Menu" }
                Path  = (Join-Path $programsDir $ShortcutName)
            }
        }
    }
}

if ($targets.Count -eq 0) {
    if ($isJa) {
        Write-Host "[エラー] ショートカットの作成先フォルダが見つかりません。" -ForegroundColor Red
    } else {
        Write-Host "[Error] Destination folder for shortcuts not found." -ForegroundColor Red
    }
    exit 1
}

$wsh = New-Object -ComObject WScript.Shell
$created = @()

foreach ($t in $targets) {
    $shortcut = $wsh.CreateShortcut($t.Path)
    $shortcut.TargetPath = $LauncherPath
    $shortcut.Arguments = $shortcutArgs
    $shortcut.WorkingDirectory = $RootDir
    $shortcut.IconLocation = "$AntigravityPath,0"
    $shortcut.WindowStyle = 7
    $shortcut.Description = if ($isJa) { "Antigravity (日本語化モード)" } else { "Antigravity (Localized mode)" }
    $shortcut.Save()
    $created += $t
    if (-not $Quiet) {
        if ($isJa) {
            Write-Host "[作成] $($t.Label): $($t.Path)" -ForegroundColor Green
        } else {
            Write-Host "[Created] $($t.Label): $($t.Path)" -ForegroundColor Green
        }
    }
}

if (-not $OutputDir) {
    Set-Content -Path $MarkerPath -Value (Get-Date -Format "o") -Encoding UTF8
}

if (-not $Quiet) {
    if ($isJa) {
        Write-Host "[完了] Antigravity.exe のアイコンを設定したショートカットを作成しました。" -ForegroundColor Cyan
    } else {
        Write-Host "[Done] Created shortcuts with the Antigravity.exe icon." -ForegroundColor Cyan
    }
}
