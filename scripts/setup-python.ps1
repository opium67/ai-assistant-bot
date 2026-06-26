$ProjectDir = "C:\Users\User\Desktop\ai-assistant-bot"
Set-Location $ProjectDir

function Find-Python {
    $candidates = @(
        "$ProjectDir\.venv\Scripts\python.exe",
        "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe",
        "$env:LOCALAPPDATA\Programs\Python\Python311\python.exe"
    )
    foreach ($path in $candidates) {
        if (Test-Path $path) { return $path }
    }
    $cmd = Get-Command python -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source -notlike "*WindowsApps*") {
        return $cmd.Source
    }
    return $null
}

$python = Find-Python
if (-not $python) {
    Write-Host "Python not found. Installing Python 3.12 via winget..."
    winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
    $python = "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe"
    if (-not (Test-Path $python)) {
        Write-Host "Install failed. Download from https://www.python.org/downloads/"
        exit 1
    }
}

Write-Host "Python: $python"
& $python --version

if (-not (Test-Path "$ProjectDir\.venv\Scripts\python.exe")) {
    Write-Host "Creating .venv ..."
    & $python -m venv "$ProjectDir\.venv"
}

$venvPython = "$ProjectDir\.venv\Scripts\python.exe"
& $venvPython -m pip install --upgrade pip
& $venvPython -m pip install -r "$ProjectDir\requirements.txt"

Write-Host ""
Write-Host "Done. Run bot:"
Write-Host "  VS Code: F5 -> Bot (Python)"
Write-Host "  Terminal: .\.venv\Scripts\python.exe -m bot.main"
Write-Host "  npm run win:start"