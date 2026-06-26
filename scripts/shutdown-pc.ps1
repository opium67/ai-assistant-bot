param(
    [int]$Seconds = 90
)

if ($Seconds -lt 30) { $Seconds = 30 }
if ($Seconds -gt 600) { $Seconds = 600 }

shutdown /s /t $Seconds /c "Ai Alex: пора домой. Отмена: shutdown /a"
exit $LASTEXITCODE