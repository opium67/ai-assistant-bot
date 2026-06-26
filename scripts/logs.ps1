$ProjectDir = "C:\Users\User\Desktop\ai-assistant-bot"
$LogFiles = @(
    @{ Name = "watchdog"; Path = Join-Path $ProjectDir "data\watchdog.log" },
    @{ Name = "bot"; Path = Join-Path $ProjectDir "data\bot.log" },
    @{ Name = "errors"; Path = Join-Path $ProjectDir "data\bot-err.log" }
)

Write-Host ""
Write-Host "=== BOT LOGS (last 15 lines each) ===" -ForegroundColor Cyan
Write-Host "Project: $ProjectDir"
Write-Host ""

foreach ($log in $LogFiles) {
    Write-Host "--- $($log.Name) ---" -ForegroundColor Yellow
    if (Test-Path $log.Path) {
        Get-Content $log.Path -Tail 15 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host $_ }
    } else {
        Write-Host "(file not found: $($log.Path))"
    }
    Write-Host ""
}