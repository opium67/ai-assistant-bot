$ProjectDir = "C:\Users\User\Desktop\ai-assistant-bot"

function Get-WtExe() {
    $candidates = @(
        "$env:LOCALAPPDATA\Microsoft\WindowsApps\wt.exe",
        "$env:LOCALAPPDATA\Microsoft\WindowsApps\Microsoft.WindowsTerminal_8wekyb3d8bbwe\wt.exe"
    )
    foreach ($path in $candidates) {
        if (Test-Path $path) { return $path }
    }
    $cmd = Get-Command wt -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    return $null
}

$wt = Get-WtExe
if (-not $wt) {
    Write-Host "Windows Terminal not found. Install: winget install Microsoft.WindowsTerminal"
    exit 1
}

$grok = Get-Command grok -ErrorAction SilentlyContinue
if (-not $grok) {
    Write-Host "Grok CLI not found in PATH."
    exit 1
}

$title = "Grok CLI"
$launch = "Set-Location '$ProjectDir'; Write-Host '$title' -ForegroundColor Cyan; Write-Host 'Paste: Ctrl+V text, Alt+V screenshot' -ForegroundColor DarkGray; grok"

Start-Process $wt -ArgumentList @(
    "-d", $ProjectDir,
    "powershell", "-NoExit", "-Command", $launch
)

Write-Host "Grok opened in Windows Terminal (project: $ProjectDir)"