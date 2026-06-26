$ErrorActionPreference = "Stop"
$ProjectDir = "C:\Users\User\Desktop\ai-assistant-bot"
$WatchdogScript = Join-Path $ProjectDir "scripts\watchdog.ps1"
$WatchdogVbs = Join-Path $ProjectDir "scripts\watchdog-launch.vbs"
$MorningScript = Join-Path $ProjectDir "scripts\morning-start.ps1"
$TaskNameBoot = "AI-Assistant-Bot-Start"
$TaskNameWatch = "AI-Assistant-Bot-Watchdog"

$WatchdogMinutes = 15
if ($env:WATCHDOG_INTERVAL_MIN) {
  $parsed = 0
  if ([int]::TryParse($env:WATCHDOG_INTERVAL_MIN, [ref]$parsed) -and $parsed -ge 5) {
    $WatchdogMinutes = $parsed
  }
}

$ActionBoot = New-ScheduledTaskAction `
    -Execute "wscript.exe" `
    -Argument "`"$((Join-Path $ProjectDir 'scripts\morning-launch.vbs'))`"" `
    -WorkingDirectory $ProjectDir

$ActionWatch = New-ScheduledTaskAction `
    -Execute "wscript.exe" `
    -Argument "`"$WatchdogVbs`"" `
    -WorkingDirectory $ProjectDir

$TriggerBoot = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$TriggerWatch = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes $WatchdogMinutes) -RepetitionDuration (New-TimeSpan -Days 3650)

$Settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 5) `
    -Hidden

Register-ScheduledTask -TaskName $TaskNameBoot -Action $ActionBoot -Trigger $TriggerBoot -Settings $Settings -Description "Start AI Telegram bot on login" -Force | Out-Null
Register-ScheduledTask -TaskName $TaskNameWatch -Action $ActionWatch -Trigger $TriggerWatch -Settings $Settings -Description "Watchdog: restart bot if down (silent)" -Force | Out-Null

Write-Host "Installed:"
Write-Host "  - $TaskNameBoot (on Windows login)"
Write-Host "  - $TaskNameWatch (every $WatchdogMinutes minutes, no window flash)"
Write-Host "Run now: npm run win:watchdog"