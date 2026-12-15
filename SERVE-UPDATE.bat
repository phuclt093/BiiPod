@echo off
title BiiPod TV - Cap nhat qua Wi-Fi/LAN (Cong 8787)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\serve-update.ps1"
pause
