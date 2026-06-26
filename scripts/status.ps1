$ProjectDir = "C:\Users\User\Desktop\ai-assistant-bot"
$HeartbeatFile = Join-Path $ProjectDir "data\heartbeat.json"

. "$ProjectDir\scripts\bot-process.ps1"

$all = @(Get-AllBotProcesses)
$proc = $all | Select-Object -First 1
$hbOk = Test-HeartbeatHealthy $HeartbeatFile

if ($all.Length -gt 1) {
    Write-Host "Bot process: DUPLICATE ($($all.Length) instances!)"
} elseif ($proc) {
    Write-Host "Bot process: RUNNING pid=$($proc.ProcessId) (Node.js)"
} elseif ($hbOk) {
    $hb = Get-Content $HeartbeatFile -Raw | ConvertFrom-Json
    Write-Host "Bot process: RUNNING pid=$($hb.pid) (Node.js, via heartbeat)"
} else {
    Write-Host "Bot process: STOPPED"
}

if (Test-Path $HeartbeatFile) {
    $hb = Get-Content $HeartbeatFile -Raw | ConvertFrom-Json
    $ageSec = if ($hb.at) { ((Get-Date) - [DateTime]::Parse($hb.at)).TotalSeconds } else { 999 }
    Write-Host "Heartbeat: $($hb.at) pid=$($hb.pid) age=$([int]$ageSec)s healthy=$hbOk"
} else {
    Write-Host "Heartbeat: missing"
}

Get-ScheduledTask -TaskName "AI-Assistant-Bot-*" -ErrorAction SilentlyContinue |
    Select-Object TaskName, State |
    Format-Table -AutoSize