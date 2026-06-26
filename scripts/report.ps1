$ProjectDir = "C:\Users\User\Desktop\ai-assistant-bot"
$DataDir = Join-Path $ProjectDir "data"
$HeartbeatFile = Join-Path $DataDir "heartbeat.json"
$PidFile = Join-Path $DataDir "bot.pid"
$LogFile = Join-Path $DataDir "bot.log"
$ErrFile = Join-Path $DataDir "bot-err.log"
$DbFile = Join-Path $DataDir "assistant.db"
$EnvFile = Join-Path $ProjectDir ".env"

function Get-AllBotProcesses() {
    @(Get-CimInstance Win32_Process -Filter "name='node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like "*src/index.ts*" })
}

function Read-EnvValue([string]$Name) {
    if (-not (Test-Path $EnvFile)) { return $null }
    $line = Get-Content $EnvFile | Where-Object { $_ -match "^\s*$Name\s*=" } | Select-Object -First 1
    if (-not $line) { return $null }
    return ($line -split "=", 2)[1].Trim()
}

function Get-GrokAuthStatus() {
    $auth = Join-Path $env:USERPROFILE ".grok\auth.json"
    if (Test-Path $auth) { return "OK (grok login)" }
    return "MISSING - run: grok login"
}

function Get-LastLogLines([string]$Path, [int]$Count = 5) {
    if (-not (Test-Path $Path)) { return @() }
    return @(Get-Content $Path -Tail $Count -ErrorAction SilentlyContinue)
}

$now = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
$procs = Get-AllBotProcesses
$proc = $procs | Select-Object -First 1

Write-Host ""
Write-Host "========================================"
Write-Host "  BOT REPORT - $now"
Write-Host "========================================"
Write-Host ""

Write-Host "--- Process ---"
if ($procs.Count -gt 1) {
    Write-Host "Status:   DUPLICATE ($($procs.Count) instances!)"
    $procs | ForEach-Object { Write-Host "  PID $($_.ProcessId)" }
} elseif ($proc) {
    Write-Host "Status:   RUNNING"
    Write-Host "PID:      $($proc.ProcessId)"
} else {
    Write-Host "Status:   STOPPED"
}

if (Test-Path $PidFile) {
    Write-Host "bot.pid:  $((Get-Content $PidFile -Raw).Trim())"
}

Write-Host ""
Write-Host "--- Heartbeat ---"
if (Test-Path $HeartbeatFile) {
    $hb = Get-Content $HeartbeatFile -Raw | ConvertFrom-Json
    $ageSec = if ($hb.at) { [int](((Get-Date) - [DateTime]::Parse($hb.at)).TotalSeconds) } else { 999 }
    $healthy = $proc -and $proc.ProcessId -eq [int]$hb.pid -and $ageSec -le 45
    Write-Host "Time:     $($hb.at)"
    Write-Host "PID:      $($hb.pid)"
    Write-Host "Age:      ${ageSec}s"
    Write-Host "Healthy:  $healthy"
} else {
    Write-Host "Heartbeat: missing"
}

Write-Host ""
Write-Host "--- Telegram ---"
$botLine = (Get-LastLogLines $LogFile 50 | Where-Object { $_ -match "Bot username:" } | Select-Object -Last 1)
if ($botLine) {
    Write-Host ($botLine -replace "Bot username: ", "Bot:      ")
} else {
    Write-Host "Bot:      (not found in logs)"
}
$token = Read-EnvValue "TELEGRAM_BOT_TOKEN"
Write-Host "Token:    $(if ($token) { 'set' } else { 'NOT SET' })"

Write-Host ""
Write-Host "--- Grok AI ---"
Write-Host "Backend:  $(Read-EnvValue 'GROK_BACKEND')"
Write-Host "Model:    $(Read-EnvValue 'GROK_MODEL')"
Write-Host "Auth:     $(Get-GrokAuthStatus)"
$grokVer = & grok --version 2>$null
if ($grokVer) { Write-Host "CLI:      $grokVer" }

Write-Host ""
Write-Host "--- Settings ---"
Write-Host "Timezone: $(Read-EnvValue 'TZ')"
Write-Host "Triggers: $(Read-EnvValue 'GROUP_TRIGGER_WORDS')"
Write-Host "Project:  $ProjectDir"

Write-Host ""
Write-Host "--- Database ---"
if (Test-Path $DbFile) {
    $dbSize = [math]::Round((Get-Item $DbFile).Length / 1KB, 1)
    Write-Host "File:     assistant.db (${dbSize} KB)"
} else {
    Write-Host "File:     missing"
}

Write-Host ""
Write-Host "--- Autostart tasks ---"
Get-ScheduledTask -TaskName "AI-Assistant-Bot-*" -ErrorAction SilentlyContinue |
    ForEach-Object { Write-Host "$($_.TaskName): $($_.State)" }

Write-Host ""
Write-Host "--- Last log lines ---"
Get-LastLogLines $LogFile 3 | ForEach-Object { Write-Host "  $_" }

$errLines = Get-LastLogLines $ErrFile 1
if ($errLines.Count -gt 0 -and $errLines[0] -match "409|error|Error") {
    Write-Host ""
    Write-Host "--- Last error ---"
    $short = $errLines[0]
    if ($short.Length -gt 120) { $short = $short.Substring(0, 120) + "..." }
    Write-Host "  $short"
}

Write-Host ""
Write-Host "--- Commands ---"
Write-Host "  npm run win:status   - short status"
Write-Host "  npm run win:report   - this report"
Write-Host "  npm run win:stop     - stop bot"
Write-Host "  npm run win:start    - start bot"
Write-Host "  npm run win:logs     - watchdog logs"
Write-Host ""
Write-Host "========================================"
Write-Host ""