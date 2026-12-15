@echo off
setlocal
title BiiPod TV - Build APK Android TV Box
cd /d "%~dp0"

echo ============================================
echo   BiiPod TV - Build APK cho Android TV Box
echo ============================================
echo.

if not defined JAVA_HOME (
  if exist "%USERPROFILE%\.jdks\corretto-17.0.14\bin\java.exe" (
    set "JAVA_HOME=%USERPROFILE%\.jdks\corretto-17.0.14"
  ) else if exist "%ProgramFiles%\Android\Android Studio\jbr\bin\java.exe" (
    set "JAVA_HOME=%ProgramFiles%\Android\Android Studio\jbr"
  )
)

call gradlew.bat :app:assembleRelease
if errorlevel 1 (
  echo [X] Build that bai! Xem thong bao loi ben tren.
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "$utf8 = New-Object System.Text.UTF8Encoding($false); $g = Get-Content 'app\build.gradle.kts' -Raw; $v = if ($g -match 'versionName\s*=\s*\"([^\"]+)\"') { $Matches[1] } else { '1.0.4' }; $c = if ($g -match 'versionCode\s*=\s*(\d+)') { [int]$Matches[1] } else { 5 }; New-Item -ItemType Directory -Force -Path 'dist','site' | Out-Null; $apk = \"BiiPod-TV-v$v.apk\"; Copy-Item 'app\build\outputs\apk\release\app-release.apk' \"dist\$apk\" -Force; Copy-Item 'app\build\outputs\apk\release\app-release.apk' 'site\BiiPod-TV-latest.apk' -Force; $mDist = ([ordered]@{ version=$v; versionCode=$c; apkUrl=$apk; notes=\"BiiPod TV v$v (build $c)\" } | ConvertTo-Json); [System.IO.File]::WriteAllText((Join-Path $PWD 'dist\update.json'), $mDist, $utf8); $mSite = ([ordered]@{ version=$v; versionCode=$c; apkUrl='https://biipod.pages.dev/BiiPod-TV-latest.apk'; notes=\"BiiPod TV v$v (build $c)\" } | ConvertTo-Json); [System.IO.File]::WriteAllText((Join-Path $PWD 'site\update.json'), $mSite, $utf8); Write-Host \"[OK] dist\$apk + site\BiiPod-TV-latest.apk + site\update.json (UTF-8 no BOM)\""

echo.
echo [1] Day len https://biipod.pages.dev : chay DEPLOY-PAGES.bat
echo [2] Hoac cap nhat nhanh qua Wi-Fi LAN: chay SERVE-UPDATE.bat
echo.
pause
