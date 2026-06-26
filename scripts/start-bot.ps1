$ProjectDir = "C:\Users\User\Desktop\ai-assistant-bot"
$DataDir = Join-Path $ProjectDir "data"
$PidFile = Join-Path $DataDir "bot.pid"
$HeartbeatFile = Join-Path $DataDir "heartbeat.json"
$SleepFile = Join-Path $DataDir "bot.sleeping"
$StartingFile = Join-Path $DataDir "bot-starting.flag"
$Pm2Path = Join-Path $ProjectDir "node_modules\pm2\bin\pm2"
$NodePath = (Get-Command node -ErrorAction SilentlyContinue).Source

. "$ProjectDir\scripts\bot-process.ps1"

if (Test-Path $StartingFile) {
    Write-Host "Another start in progress. Wait..."
    exit 0
}
New-Item -ItemType File -Path $StartingFile -Force | Out-Null

if (-not (Test-Path $DataDir)) {
    New-Item -ItemType Directory -Path $DataDir | Out-Null
}

if (Test-Path $SleepFile) {
    Remove-Item $SleepFile -Force -ErrorAction SilentlyContinue
    Write-Host "Sleep flag cleared - starting bot"
}

Stop-PythonBotProcesses

$existing = Get-AllBotProcesses | Select-Object -First 1
if ($existing -and (Test-HeartbeatHealthy $HeartbeatFile)) {
    Write-Host "Bot already running (Node). PID: $($existing.ProcessId)"
    $existing.ProcessId | Out-File -FilePath $PidFile -Encoding ascii -Force
    Remove-Item $StartingFile -Force -ErrorAction SilentlyContinue
    exit 0
}

Get-BotWorkerProcesses | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}

$lockFile = Join-Path $DataDir "bot.lock"
if (Test-Path $lockFile) { Remove-Item $lockFile -Force -ErrorAction SilentlyContinue }

if (-not (Test-Path $NodePath)) {
    Write-Host "Node.js not found. Install from https://nodejs.org/"
    Remove-Item $StartingFile -Force -ErrorAction SilentlyContinue
    exit 1
}

if (-not (Test-Path $Pm2Path)) {
    Write-Host "PM2 not found. Run: npm install"
    Remove-Item $StartingFile -Force -ErrorAction SilentlyContinue
    exit 1
}

Start-Sleep -Seconds 2

& node $Pm2Path delete ai-assistant-bot 2>$null | Out-Null
& node $Pm2Path start (Join-Path $ProjectDir "ecosystem.config.cjs") --update-env
& node $Pm2Path save 2>$null | Out-Null

Start-Sleep -Seconds 12

$heartbeatOk = Test-HeartbeatHealthy $HeartbeatFile

if ($heartbeatOk) {
    $hb = Get-Content $HeartbeatFile -Raw | ConvertFrom-Json
    [int]$hb.pid | Out-File -FilePath $PidFile -Encoding ascii -Force
    Write-Host "Bot is running (Node/PM2). PID: $($hb.pid)"
    Remove-Item $StartingFile -Force -ErrorAction SilentlyContinue
    exit 0
}

Get-BotWorkerProcesses | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}
& node $Pm2Path delete ai-assistant-bot 2>$null | Out-Null

Write-Host "--- PM2 logs (last 20 lines) ---"
& node $Pm2Path logs ai-assistant-bot --lines 20 --nostream 2>$null

Remove-Item $StartingFile -Force -ErrorAction SilentlyContinue
Write-Host "Bot failed to start. Try: npm run bg:logs"
exit 1