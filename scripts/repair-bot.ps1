$ProjectDir = "C:\Users\User\Desktop\ai-assistant-bot"

Write-Host "=== Repair AI Assistant Bot (Node.js) ==="

Disable-ScheduledTask -TaskName "AI-Assistant-Bot-Watchdog" -ErrorAction SilentlyContinue | Out-Null

. "$ProjectDir\scripts\bot-process.ps1"
Stop-PythonBotProcesses
Write-Host "Stopped Python bot processes (if any)"

$Pm2Path = Join-Path $ProjectDir "node_modules\pm2\bin\pm2"
if (Test-Path $Pm2Path) {
    & node $Pm2Path stop ai-assistant-bot 2>$null | Out-Null
    & node $Pm2Path delete ai-assistant-bot 2>$null | Out-Null
}

Get-CimInstance Win32_Process -Filter "name='node.exe'" |
    Where-Object { $_.CommandLine -like "*experimental-sqlite*" -and $_.CommandLine -like "*ai-assistant-bot*" -and $_.CommandLine -notlike "*Daemon.js*" } |
    ForEach-Object {
        Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        Write-Host "Killed Node PID $($_.ProcessId)"
    }

$lock = Join-Path $ProjectDir "data\bot.lock"
$hb = Join-Path $ProjectDir "data\heartbeat.json"
$starting = Join-Path $ProjectDir "data\bot-starting.flag"
if (Test-Path $lock) { Remove-Item $lock -Force }
if (Test-Path $hb) { Remove-Item $hb -Force }
if (Test-Path $starting) { Remove-Item $starting -Force }

Start-Sleep -Seconds 3

& "$ProjectDir\scripts\start-bot.ps1"
if ($LASTEXITCODE -ne 0) { exit 1 }

Start-Sleep -Seconds 3
Enable-ScheduledTask -TaskName "AI-Assistant-Bot-Watchdog" -ErrorAction SilentlyContinue | Out-Null
Enable-ScheduledTask -TaskName "AI-Assistant-Bot-Start" -ErrorAction SilentlyContinue | Out-Null

Start-Sleep -Seconds 5
& "$ProjectDir\scripts\status.ps1"