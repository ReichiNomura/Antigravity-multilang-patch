param(
    [switch]$PassThru
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Split-Path -Parent $ScriptDir
$ConfigPath = Join-Path $RootDir "config.json"

$languages = @(
    [PSCustomObject]@{ Code = "ja";    Label = "日本語 (Japanese)" },
    [PSCustomObject]@{ Code = "zh-CN"; Label = "简体中文 (Simplified Chinese)" },
    [PSCustomObject]@{ Code = "zh-TW"; Label = "繁體中文 (Traditional Chinese)" },
    [PSCustomObject]@{ Code = "ko";    Label = "한국어 (Korean)" }
)

$defaultCode = "ja"
if (Test-Path $ConfigPath) {
    try {
        $existing = Get-Content -Path $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($existing.lang -and ($languages.Code -contains $existing.lang)) {
            $defaultCode = $existing.lang
        }
    } catch {
        # Ignore malformed config.json
    }
} else {
    $uiName = [System.Globalization.CultureInfo]::CurrentUICulture.Name
    if ($uiName -match "^zh-(TW|HK|MO|Hant)") {
        $defaultCode = "zh-TW"
    } elseif ($uiName -match "^zh") {
        $defaultCode = "zh-CN"
    } elseif ($uiName -match "^ko") {
        $defaultCode = "ko"
    } else {
        $defaultCode = "ja"
    }
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$form = New-Object System.Windows.Forms.Form
$form.Text = "Antigravity Localization - Select Language"
$form.Size = New-Object System.Drawing.Size(380, 290)
$form.StartPosition = "CenterScreen"
$form.FormBorderStyle = "FixedDialog"
$form.MaximizeBox = $false
$form.MinimizeBox = $false
$form.TopMost = $true
$form.Font = New-Object System.Drawing.Font("Segoe UI", 10)

$label = New-Object System.Windows.Forms.Label
$label.Text = "表示言語を選択してください / Select language`n选择语言 / 選擇語言 / 언어 선택"
$label.Location = New-Object System.Drawing.Point(20, 16)
$label.Size = New-Object System.Drawing.Size(330, 44)
$form.Controls.Add($label)

$radioButtons = @()
$y = 68
foreach ($lang in $languages) {
    $rb = New-Object System.Windows.Forms.RadioButton
    $rb.Text = $lang.Label
    $rb.Tag = $lang.Code
    $rb.Location = New-Object System.Drawing.Point(32, $y)
    $rb.Size = New-Object System.Drawing.Size(310, 28)
    if ($lang.Code -eq $defaultCode) {
        $rb.Checked = $true
    }
    $form.Controls.Add($rb)
    $radioButtons += $rb
    $y += 32
}

$okButton = New-Object System.Windows.Forms.Button
$okButton.Text = "OK"
$okButton.DialogResult = [System.Windows.Forms.DialogResult]::OK
$okButton.Location = New-Object System.Drawing.Point(175, 206)
$okButton.Size = New-Object System.Drawing.Size(80, 30)
$form.AcceptButton = $okButton
$form.Controls.Add($okButton)

$cancelButton = New-Object System.Windows.Forms.Button
$cancelButton.Text = "Cancel"
$cancelButton.DialogResult = [System.Windows.Forms.DialogResult]::Cancel
$cancelButton.Location = New-Object System.Drawing.Point(265, 206)
$cancelButton.Size = New-Object System.Drawing.Size(80, 30)
$form.CancelButton = $cancelButton
$form.Controls.Add($cancelButton)

$result = $form.ShowDialog()
if ($result -ne [System.Windows.Forms.DialogResult]::OK) {
    if (-not $PassThru) {
        if ($defaultCode -eq "ja") {
            Write-Host "[情報] 言語選択がキャンセルされました。" -ForegroundColor DarkGray
        } else {
            Write-Host "[Info] Language selection was canceled." -ForegroundColor DarkGray
        }
    }
    exit 1
}

$selected = ($radioButtons | Where-Object { $_.Checked } | Select-Object -First 1).Tag
if (-not $selected) {
    $selected = $defaultCode
}

$configObj = [ordered]@{ lang = $selected }
$json = $configObj | ConvertTo-Json -Depth 2
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($ConfigPath, $json + "`n", $utf8NoBom)

if ($PassThru) {
    Write-Output $selected
} elseif ($selected -eq "ja") {
    Write-Host "[設定] デフォルト言語を $selected に保存しました ($ConfigPath)。" -ForegroundColor Green
    Write-Host "       次回からこの言語で自動起動します。変更したい場合は select-lang.bat を実行してください。" -ForegroundColor Cyan
} else {
    Write-Host "[Config] Saved default language '$selected' to $ConfigPath." -ForegroundColor Green
    Write-Host "         It will be used automatically next time. Run select-lang.bat to change it." -ForegroundColor Cyan
}
