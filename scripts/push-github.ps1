# Push ai-assistant-bot to GitHub (opium67/ai-assistant-bot)
$ErrorActionPreference = "Continue"
$ProjectDir = Split-Path $PSScriptRoot -Parent
$git = "C:\Program Files\Git\bin\git.exe"
$gh = "C:\Program Files\GitHub CLI\gh.exe"
$repo = "opium67/ai-assistant-bot"

Set-Location $ProjectDir

Write-Host ""
Write-Host "=== GitHub push: ai-assistant-bot ===" -ForegroundColor Cyan
Write-Host ""

& $gh auth status 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Host "STEP 1: GitHub login" -ForegroundColor Yellow
    Write-Host "  - A code like ABCD-1234 will appear below" -ForegroundColor Yellow
    Write-Host "  - Open https://github.com/login/device in browser" -ForegroundColor Yellow
    Write-Host "  - Paste the code there and approve access" -ForegroundColor Yellow
    Write-Host "  - DO NOT type Y or anything at PS prompt until browser is done" -ForegroundColor Yellow
    Write-Host ""

    & $gh auth login --hostname github.com --git-protocol https --web --skip-ssh-key

    if ($LASTEXITCODE -ne 0) {
        Write-Host "Login cancelled or failed. Run script again." -ForegroundColor Red
        exit 1
    }

    & $gh auth setup-git
    Write-Host "GitHub login OK" -ForegroundColor Green
    Write-Host ""
}

Write-Host "STEP 2: Create repo and push..." -ForegroundColor Green
$desc = "Grandis Group AI assistant Telegram bot - Grok + Groq STT"
& $gh repo create ai-assistant-bot --public --source . --remote origin --push --description $desc 2>&1

if ($LASTEXITCODE -ne 0) {
    Write-Host "Repo may already exist, pushing to origin..." -ForegroundColor Yellow
    & $git remote remove origin 2>$null
    & $git remote add origin "https://github.com/$repo.git"
    & $git branch -M main
    & $git push -u origin main
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Push failed." -ForegroundColor Red
        exit 1
    }
}

$url = & $gh repo view $repo --json url -q .url
Write-Host ""
Write-Host "DONE: $url" -ForegroundColor Green
Write-Host ""