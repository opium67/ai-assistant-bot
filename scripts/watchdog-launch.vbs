' Запуск watchdog без окна PowerShell (без синей иконки в панели задач)
Set sh = CreateObject("WScript.Shell")
sh.Run "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File ""C:\Users\User\Desktop\ai-assistant-bot\scripts\watchdog.ps1""", 0, False