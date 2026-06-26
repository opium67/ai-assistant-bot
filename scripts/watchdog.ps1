$ProjectDir = "C:\Users\User\Desktop\ai-assistant-bot"
$DataDir = Join-Path $ProjectDir "data"
$HeartbeatFile = Join-Path $DataDir "heartbeat.json"
$SleepFile = Join-Path $DataDir "bot.sleeping"
$StartingFile = Join-Path $DataDir "bot-starting.flag"
$LogFile = Join-Path $DataDir "watchdog.log"

. "$ProjectDir\scripts\bot-process.ps1"

function Write-Log([string]$Message) {
    if (-not (Test-Path $DataDir)) {
        New-Item -ItemType Directory -Path $DataDir | Out-Null
    }
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $Message"
    Add-Content -Path $LogFile -Value $line
}

if (Test-Path $SleepFile) {
    Write-Log "SLEEPING - skip restart (user requested shutdown)"
    exit 0
}

if (Test-Path $StartingFile) {
    Write-Log "STARTING - skip (another start in progress)"
    exit 0
}

$allBots = Get-AllBotProcesses
$heartbeatOk = Test-HeartbeatHealthy $HeartbeatFile

if ($heartbeatOk) {
    if ($allBots.Count -gt 1) {
        $hb = Get-Content $HeartbeatFile -Raw | ConvertFrom-Json
        $keepPid = [int]$hb.pid
        Stop-PythonBotProcesses
        Get-CimInstance Win32_Process -Filter "name='node.exe'" |
            Where-Object { $_.CommandLine -like "*src/index.ts*" -and $_.ProcessId -ne $keepPid } |
            ForEach-Object {
                Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
                Write-Log "TRIM extra pid=$($_.ProcessId), kept=$keepPid"
            }
    } else {
        Write-Log "OK pid=$($allBots[0].ProcessId)"
    }
    exit 0
}

$proc = $allBots | Select-Object -First 1
Write-Log "RESTART reason=proc:$([bool]$proc) heartbeat:$heartbeatOk count=$($allBots.Count)"

if (Test-Path $HeartbeatFile) { Remove-Item $HeartbeatFile -Force }

& "$ProjectDir\scripts\stop-bot.ps1" | Out-Null
Start-Sleep -Seconds 5
& "$ProjectDir\scripts\start-bot.ps1"
Write-Log "RESTART done exit=$LASTEXITCODE"