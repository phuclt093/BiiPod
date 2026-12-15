@echo off
setlocal
title BiiPod TV - Deploy len Cloudflare Pages (biipod.pages.dev)
cd /d "%~dp0"

if exist ".env.local" (
  for /f "usebackq tokens=1,* delims==" %%A in (".env.local") do (
    if not "%%A"=="" if not "%%A:~0,1%"=="#" set "%%A=%%B"
  )
)

echo ========================================================
echo   Deploy BiiPod TV len Cloudflare Pages (biipod.pages.dev)
echo ========================================================
echo.

if not exist "site\BiiPod-TV-latest.apk" (
  echo [X] Chua co file site\BiiPod-TV-latest.apk. Hay chay BUILD-APK.bat truoc!
  pause
  exit /b 1
)

call npx --yes wrangler@3 pages deploy site --project-name=biipod --branch=main --commit-dirty=true
if errorlevel 1 (
  echo.
  echo [!] Dang thu tao project "biipod" va deploy lai...
  call npx --yes wrangler@3 pages project create biipod --production-branch=main
  call npx --yes wrangler@3 pages deploy site --project-name=biipod --branch=main --commit-dirty=true
)

echo.
echo [OK] Da day ban cap nhat len https://biipod.pages.dev/update.json
echo Tren TV Box: mo BiiPod -^> bam "Cap nhat"!
echo.
pause
