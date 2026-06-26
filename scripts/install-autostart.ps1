# Устанавливает автозапуск бота при входе в Windows через Планировщик заданий
$ErrorActionPreference = "Stop"

$ProjectDir = "C:\Users\User\Desktop\ai-assistant-bot"
$TaskName = "AI-Assistant-Bot"
$NodePath = (Get-Command node).Source
$Pm2Path = Join-Path $ProjectDir "node_modules\pm2\bin\pm2"

if (-not (Test-Path $Pm2Path)) {
    Write-Host "PM2 не найден. Сначала выполните: npm install" -ForegroundColor Red
    exit 1
}

$Action = New-ScheduledTaskAction `
    -Execute $NodePath `
    -Argument "`"$Pm2Path`" resurrect" `
    -WorkingDirectory $ProjectDir

$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME

$Settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $Action `
    -Trigger $Trigger `
    -Settings $Settings `
    -Description "Автозапуск Telegram AI-бота (PM2 resurrect)" `
    -Force | Out-Null

Write-Host "Автозапуск установлен: задача '$TaskName'" -ForegroundColor Green
Write-Host "Бот будет подниматься при каждом входе в Windows." -ForegroundColor Green