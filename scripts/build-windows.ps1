param(
    [string]$Version = ""
)

$ErrorActionPreference = "Stop"
$Root = Resolve-Path (Join-Path $PSScriptRoot "..")
if ([string]::IsNullOrWhiteSpace($Version)) {
    $Version = (Get-Content (Join-Path $Root "DESKTOP_VERSION") -Raw).Trim()
}

$Proj = Join-Path $Root "desktop\windows\BiiPod.csproj"
$BuildOut = Join-Path $Root "build-win"
$DistDir = Join-Path $Root "dist"
if (Test-Path $BuildOut) { Remove-Item -Recurse -Force $BuildOut }
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

Write-Host "==> 1. Bien dich BiiPod Desktop Windows (.NET 4.8 + WebView2) v$Version..."
dotnet build $Proj -c Release -p:Version=$Version -o $BuildOut
if ($LASTEXITCODE -ne 0) { throw "dotnet build failed" }

$PortableZip = Join-Path $DistDir "BiiPod-Portable-$Version-win64.zip"
if (Test-Path $PortableZip) { Remove-Item -Force $PortableZip }
Compress-Archive -Path "$BuildOut\*" -DestinationPath $PortableZip -CompressionLevel Optimal
Write-Host "==> 2. Da tao Portable: $PortableZip"

$Iscc = @(
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "${env:ProgramFiles}\Inno Setup 6\ISCC.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($Iscc) {
    $Iss = Join-Path $Root "packaging\windows\BiiPod.iss"
    Write-Host "==> 3. Dong goi Installer .exe bang Inno Setup 6..."
    & $Iscc "/DMyAppVersion=$Version" $Iss
    if ($LASTEXITCODE -ne 0) { throw "ISCC failed" }
} else {
    Write-Warning "Khong tim thay Inno Setup 6 (ISCC.exe); da tao san ban Portable .zip."
}
