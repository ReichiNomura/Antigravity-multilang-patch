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
$LauncherPath = Join-Path $ScriptDir "launch-ja.bat"
$MarkerPath = Join-Path $ScriptDir ".shortcut-created"
$ShortcutName = "Antigravity (日本語).lnk"

if (-not (Test-Path $LauncherPath)) {
    Write-Host "[エラー] launch-ja.bat が見つかりません: $LauncherPath" -ForegroundColor Red
    exit 1
}

if (-not (Test-Path $AntigravityPath)) {
    Write-Host "[エラー] Antigravity.exe が見つかりません: $AntigravityPath" -ForegroundColor Red
    Write-Host "引数 -AntigravityPath でパスを指定してください。"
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
        Label = "指定フォルダ"
        Path  = (Join-Path $OutputDir $ShortcutName)
    }
} else {
    if (-not $StartMenuOnly) {
        $desktopDir = [Environment]::GetFolderPath("Desktop")
        if ($desktopDir -and (Test-Path $desktopDir)) {
            $targets += [PSCustomObject]@{
                Label = "デスクトップ"
                Path  = (Join-Path $desktopDir $ShortcutName)
            }
        }
    }
    if (-not $DesktopOnly) {
        $programsDir = [Environment]::GetFolderPath("Programs")
        if ($programsDir -and (Test-Path $programsDir)) {
            $targets += [PSCustomObject]@{
                Label = "スタートメニュー"
                Path  = (Join-Path $programsDir $ShortcutName)
            }
        }
    }
}

if ($targets.Count -eq 0) {
    Write-Host "[エラー] ショートカットの作成先フォルダが見つかりません。" -ForegroundColor Red
    exit 1
}

$wsh = New-Object -ComObject WScript.Shell
$created = @()

foreach ($t in $targets) {
    $shortcut = $wsh.CreateShortcut($t.Path)
    $shortcut.TargetPath = $LauncherPath
    $shortcut.Arguments = $shortcutArgs
    $shortcut.WorkingDirectory = $ScriptDir
    $shortcut.IconLocation = "$AntigravityPath,0"
    $shortcut.WindowStyle = 7
    $shortcut.Description = "Antigravity (日本語化モード)"
    $shortcut.Save()
    $created += $t
    if (-not $Quiet) {
        Write-Host "[作成] $($t.Label): $($t.Path)" -ForegroundColor Green
    }
}

if (-not $OutputDir) {
    Set-Content -Path $MarkerPath -Value (Get-Date -Format "o") -Encoding UTF8
}

if (-not $Quiet) {
    Write-Host "[完了] Antigravity.exe のアイコンを設定したショートカットを作成しました。" -ForegroundColor Cyan
}
