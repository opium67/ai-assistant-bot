# Публикация бота на GitHub (omninimo/ai-assistant-bot)
$ErrorActionPreference = "Stop"
$ProjectDir = Split-Path $PSScriptRoot -Parent
$git = "C:\Program Files\Git\bin\git.exe"
$gh = "C:\Program Files\GitHub CLI\gh.exe"

Set-Location $ProjectDir

Write-Host "=== GitHub push: ai-assistant-bot ===" -ForegroundColor Cyan

& $gh auth status 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Войди в GitHub (откроется браузер или код device):" -ForegroundColor Yellow
    & $gh auth login --hostname github.com --git-protocol https --web
}

$repo = "omninimo/ai-assistant-bot"
$visibility = "public"

Write-Host "Создаю репозиторий $repo ($visibility)..." -ForegroundColor Green
& $gh repo create ai-assistant-bot --public --source . --remote origin --push --description "Grandis Group AI assistant Telegram bot (Grok + Groq STT)"

if ($LASTEXITCODE -eq 0) {
    $url = (& $gh repo view --json url -q .url)
    Write-Host "Готово: $url" -ForegroundColor Green
} else {
    Write-Host "Если репозиторий уже есть:" -ForegroundColor Yellow
    & $git remote remove origin 2>$null
    & $git remote add origin "https://github.com/$repo.git"
    & $git branch -M main
    & $git push -u origin main
}