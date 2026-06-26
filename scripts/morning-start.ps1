$ProjectDir = "C:\Users\User\Desktop\ai-assistant-bot"
$DataDir = Join-Path $ProjectDir "data"
$SleepFile = Join-Path $DataDir "bot.sleeping"
$LogFile = Join-Path $DataDir "watchdog.log"

function Write-Log([string]$Message) {
    if (-not (Test-Path $DataDir)) {
        New-Item -ItemType Directory -Path $DataDir | Out-Null
    }
    Add-Content -Path $LogFile -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') MORNING $Message"
}

if (Test-Path $SleepFile) {
    Remove-Item $SleepFile -Force
    Write-Log "Sleep flag cleared on PC login"
}

& "$ProjectDir\scripts\start-bot.ps1"
Write-Log "start-bot exit=$LASTEXITCODE"