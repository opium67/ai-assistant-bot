$ProjectDir = "C:\Users\User\Desktop\ai-assistant-bot"

. "$ProjectDir\scripts\bot-process.ps1"
Stop-PythonBotProcesses

$Pm2Path = Join-Path $ProjectDir "node_modules\pm2\bin\pm2"
if (Test-Path $Pm2Path) {
    & node $Pm2Path stop ai-assistant-bot 2>$null | Out-Null
    & node $Pm2Path delete ai-assistant-bot 2>$null | Out-Null
    Write-Host "Stopped PM2 bot (ai-assistant-bot)"
}

Get-CimInstance Win32_Process -Filter "name='node.exe'" |
    Where-Object { $_.CommandLine -like "*experimental-sqlite*" -and $_.CommandLine -like "*ai-assistant-bot*" -and $_.CommandLine -notlike "*Daemon.js*" } |
    ForEach-Object {
        Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        Write-Host "Stopped Node PID $($_.ProcessId)"
    }

$LockFile = Join-Path $ProjectDir "data\bot.lock"
if (Test-Path $LockFile) { Remove-Item $LockFile -Force }

Write-Host "Bot stopped."