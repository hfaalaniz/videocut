# Baja ffmpeg/ffprobe (build "essentials" de gyan.dev, GPL, uso personal)
# y los deja en vendor\ffmpeg. La version queda fija para que el motor
# se pruebe siempre contra el mismo ffmpeg.
#
# Uso:  pwsh tools\bajar-ffmpeg.ps1

$ErrorActionPreference = 'Stop'
$version = '7.1.1'
$url     = "https://github.com/GyanD/codexffmpeg/releases/download/$version/ffmpeg-$version-essentials_build.zip"

$raiz    = Split-Path -Parent $PSScriptRoot
$destino = Join-Path $raiz 'vendor\ffmpeg'
$temp    = Join-Path ([IO.Path]::GetTempPath()) "videocut-ffmpeg-$version"

if ((Test-Path (Join-Path $destino 'ffmpeg.exe')) -and (Test-Path (Join-Path $destino 'ffprobe.exe'))) {
    Write-Host "ffmpeg ya esta en $destino"
    & (Join-Path $destino 'ffmpeg.exe') -hide_banner -version | Select-Object -First 1
    exit 0
}

New-Item -ItemType Directory -Force $temp | Out-Null
$zip = Join-Path $temp 'ffmpeg.zip'
Write-Host "Bajando $url"
Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing

$hash = (Get-FileHash $zip -Algorithm SHA256).Hash
Write-Host "SHA256 del zip: $hash"
# Hash del zip bajado el 29/11/2026, el primero que se uso en el proyecto.
$esperado = '04861D3339C5EBE38B56C19A15CF2C0CC97F5DE4FA8910E4D47E5E6404E4A2D4'
if ($hash -ne $esperado) { throw "El zip no coincide con el esperado ($esperado). No se instala." }

$extraido = Join-Path $temp 'x'
if (Test-Path $extraido) { Remove-Item -Recurse -Force $extraido }
Expand-Archive -Path $zip -DestinationPath $extraido

$bin = Get-ChildItem -Path $extraido -Recurse -Filter 'ffmpeg.exe' | Select-Object -First 1
if (-not $bin) { throw 'El zip no trae ffmpeg.exe' }

New-Item -ItemType Directory -Force $destino | Out-Null
Copy-Item (Join-Path $bin.DirectoryName 'ffmpeg.exe')  $destino -Force
Copy-Item (Join-Path $bin.DirectoryName 'ffprobe.exe') $destino -Force
$licencia = Get-ChildItem -Path $extraido -Recurse -Filter 'LICENSE*' | Select-Object -First 1
if ($licencia) { Copy-Item $licencia.FullName (Join-Path $destino 'LICENSE.txt') -Force }

Remove-Item -Recurse -Force $temp
& (Join-Path $destino 'ffmpeg.exe') -hide_banner -version | Select-Object -First 1
Write-Host "Listo: $destino"
