function Test-NodeBotProcess([string]$CommandLine) {
    if ($CommandLine -like "*src/index.ts*") { return $true }
    if ($CommandLine -like "*Daemon.js*") { return $false }
    if ($CommandLine -like "*experimental-sqlite*" -and $CommandLine -like "*ai-assistant-bot*") {
        return $true
    }
    return $false
}

function Get-BotWorkerProcesses() {
    @(Get-CimInstance Win32_Process -Filter "name='node.exe'" |
        Where-Object { Test-NodeBotProcess $_.CommandLine })
}

function Get-AllBotProcesses() {
    Stop-PythonBotProcesses
    @(Get-BotWorkerProcesses)
}

function Get-BotProcessByHeartbeat([int]$TargetPid) {
    Stop-PythonBotProcesses
    Get-CimInstance Win32_Process -Filter "name='node.exe'" |
        Where-Object { Test-NodeBotProcess $_.CommandLine -and $_.ProcessId -eq $TargetPid } |
        Select-Object -First 1
}

function Test-HeartbeatHealthy([string]$HeartbeatFile) {
    if (-not (Test-Path $HeartbeatFile)) { return $false }
    try {
        $hb = Get-Content $HeartbeatFile -Raw | ConvertFrom-Json
        $at = [DateTime]::Parse($hb.at)
        $ageSec = ((Get-Date) - $at).TotalSeconds
        $proc = Get-BotProcessByHeartbeat ([int]$hb.pid)
        if (-not $proc) { return $false }
        return ($ageSec -le 45)
    } catch {
        return $false
    }
}

function Stop-PythonBotProcesses() {
    Get-CimInstance Win32_Process -Filter "name='python.exe'" |
        Where-Object { $_.CommandLine -like "*-m bot.main*" } |
        ForEach-Object {
            Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        }
}