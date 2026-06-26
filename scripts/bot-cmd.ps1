param(
    [Parameter(Position = 0)]
    [ValidateSet("report", "status", "logs", "start", "stop", "repair", "grok")]
    [string]$Action = "report"
)

$ProjectDir = "C:\Users\User\Desktop\ai-assistant-bot"

if (-not (Test-Path (Join-Path $ProjectDir "package.json"))) {
    Write-Host "ERROR: project not found at $ProjectDir" -ForegroundColor Red
    exit 1
}

Set-Location $ProjectDir

switch ($Action) {
    "report" { & "$ProjectDir\scripts\report.ps1" }
    "status" { & "$ProjectDir\scripts\status.ps1" }
    "logs"   { & "$ProjectDir\scripts\logs.ps1" }
    "start"  { & "$ProjectDir\scripts\start-bot.ps1" }
    "stop"   { & "$ProjectDir\scripts\stop-bot.ps1" }
    "repair" { & "$ProjectDir\scripts\repair-bot.ps1" }
    "grok"   { & "$ProjectDir\scripts\start-grok-wt.ps1" }
}