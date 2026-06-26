$TaskName = "AI-Assistant-Bot"
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
Write-Host "Автозапуск удалён: $TaskName" -ForegroundColor Yellow