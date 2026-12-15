param(
  [int]$Port = 8787
)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Dist = Join-Path $Root "dist"
New-Item -ItemType Directory -Force -Path $Dist | Out-Null

# Tìm APK mới nhất trong dist\
$LatestApk = Get-ChildItem -Path $Dist -Filter "BiiPod-TV-*.apk" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $LatestApk) {
  Write-Host "[X] Chua co file APK trong $Dist. Hay chay BUILD-APK.bat truoc!" -ForegroundColor Red
  exit 1
}

# Đọc versionName và versionCode từ app/build.gradle.kts
$GradleText = Get-Content (Join-Path $Root "app\build.gradle.kts") -Raw
$Ver = if ($GradleText -match 'versionName\s*=\s*"([^"]+)"') { $Matches[1] } else { "1.0.1" }
$Code = if ($GradleText -match 'versionCode\s*=\s*(\d+)') { [int]$Matches[1] } else { 2 }

$ManifestPath = Join-Path $Dist "update.json"
$ManifestObj = [ordered]@{
  version = $Ver
  versionCode = $Code
  apkUrl = $LatestApk.Name
  notes = "Ban cap nhat BiiPod TV v$Ver (build $Code) qua mang LAN."
}
[System.IO.File]::WriteAllText($ManifestPath, ($ManifestObj | ConvertTo-Json), (New-Object System.Text.UTF8Encoding($false)))

# Hiển thị IP LAN để người dùng dễ kiểm tra
$LanIps = [System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName()) |
  Where-Object { $_.AddressFamily -eq 'InterNetwork' -and -not $_.IPAddressToString.StartsWith('127.') -and -not $_.IPAddressToString.StartsWith('169.254.') } |
  Select-Object -ExpandProperty IPAddressToString

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  BiiPod TV - May chu Cap nhat qua Wi-Fi / LAN (cong $Port)" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  APK hien tai : $($LatestApk.Name) (v$Ver / build $Code)"
foreach ($ip in $LanIps) {
  Write-Host "  Dia chi LAN  : http://${ip}:${Port}/update.json" -ForegroundColor Green
  Write-Host "  Link tai APK : http://${ip}:${Port}/$($LatestApk.Name)" -ForegroundColor Yellow
}
Write-Host ""
Write-Host "  Tren TV Box: Mo BiiPod -> Cai dat -> bam 'Kiem tra cap nhat'"
Write-Host "  (BiiPod se TU QUET tim thay may tinh nay trong mang LAN!)"
Write-Host "  Nhan Ctrl+C de dung may chu."
Write-Host ""

# Dùng HttpListener (.NET sẵn trên Windows, không cần Python/Node)
$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add("http://+:$Port/")
try {
  $Listener.Start()
} catch {
  # Fallback localhost/IP cụ thể nếu không có quyền Admin cho wildcard '+'
  $Listener = New-Object System.Net.HttpListener
  $Listener.Prefixes.Add("http://localhost:$Port/")
  foreach ($ip in $LanIps) {
    try { $Listener.Prefixes.Add("http://${ip}:${Port}/") } catch {}
  }
  $Listener.Start()
}

try {
  while ($Listener.IsListening) {
    $Ctx = $Listener.GetContext()
    $ReqPath = $Ctx.Request.Url.AbsolutePath.TrimStart('/')
    if ([string]::IsNullOrWhiteSpace($ReqPath)) { $ReqPath = "update.json" }
    $SafeName = [System.IO.Path]::GetFileName($ReqPath)
    $FullPath = Join-Path $Dist $SafeName

    if ((Test-Path $FullPath) -and -not (Get-Item $FullPath).PSIsContainer) {
      Write-Host "[$(Get-Date -Format 'HH:mm:ss')] 200 $($Ctx.Request.RemoteEndPoint.Address) -> /$SafeName"
      $Bytes = [System.IO.File]::ReadAllBytes($FullPath)
      if ($SafeName.EndsWith(".apk")) {
        $Ctx.Response.ContentType = "application/vnd.android.package-archive"
        $Ctx.Response.AddHeader("Content-Disposition", "attachment; filename=`"$SafeName`"")
      } elseif ($SafeName.EndsWith(".json")) {
        $Ctx.Response.ContentType = "application/json; charset=utf-8"
      } else {
        $Ctx.Response.ContentType = "application/octet-stream"
      }
      $Ctx.Response.ContentLength64 = $Bytes.Length
      $Ctx.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
    } else {
      Write-Host "[$(Get-Date -Format 'HH:mm:ss')] 404 $($Ctx.Request.RemoteEndPoint.Address) -> /$SafeName"
      $Ctx.Response.StatusCode = 404
    }
    $Ctx.Response.OutputStream.Close()
  }
} finally {
  $Listener.Stop()
  $Listener.Close()
}
