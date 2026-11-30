# Diagnostico (29/11/2026, durante la E3.0): en medir-e3.ps1, el MKV cortado
# con -ss 4,021 (justo el keyframe "de 4 s", que en ese archivo es 4,021
# relativo) arranco en el keyframe ANTERIOR (2,021). En el MP4, -ss 4,0
# arranco bien.
#
# Corta con los mismos argumentos que LosslessCutter, en el keyframe y en
# varios puntos despues, y mide donde arranca de verdad el video (primer
# paquete de la salida buscado en el original por MD5), contra lo que diria
# KeyframeAtOrBefore (el ultimo keyframe <= inicio + 1 ms).
#
# Uso: pwsh diagnostico\medir-ss-mkv.ps1   (salida en diagnostico\logs\medir-ss-mkv.txt)

$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$ff = Join-Path $raiz 'vendor\ffmpeg\ffmpeg.exe'
$fp = Join-Path $raiz 'vendor\ffmpeg\ffprobe.exe'
$d = Join-Path ([IO.Path]::GetTempPath()) "videocut-medir-ss-$PID"
New-Item -ItemType Directory -Force $d | Out-Null
$log = Join-Path $raiz 'diagnostico\logs\medir-ss-mkv.txt'
$inv = [Globalization.CultureInfo]::InvariantCulture
function F([double]$x) { $x.ToString('0.000', $inv) }

$video = '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '60', '-keyint_min', '60', '-sc_threshold', '0'
$fuente = '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=10', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=10'
& $ff -hide_banner -v error -y @fuente @video -c:a aac -b:a 64k "$d\m.mkv"
& $ff -hide_banner -v error -y @fuente @video -c:a aac -b:a 64k "$d\m.mp4"
# Sin B-frames: si la causa es el retraso de los B-frames, este no tendria que fallar.
& $ff -hide_banner -v error -y @fuente @video -bf 0 -c:a aac -b:a 64k "$d\sinb.mkv"

function PrimerCuadro([string]$orig, [string]$salida) {
    $o = & $ff -hide_banner -nostdin -v error -copyts -i $orig -map 0:v:0 -c copy -f framemd5 - 2>$null | Where-Object { $_ -notmatch '^#' -and $_.Trim() }
    $s = & $ff -hide_banner -nostdin -v error -copyts -i $salida -map 0:v:0 -c copy -f framemd5 - 2>$null | Where-Object { $_ -notmatch '^#' -and $_.Trim() } | Select-Object -First 1
    $md5 = ($s -split ',')[-1].Trim()
    $i = 0
    foreach ($l in $o) { if ((($l -split ',')[-1].Trim()) -eq $md5) { return $i }; $i++ }
    -1
}

& {
    foreach ($n in 'm.mkv', 'sinb.mkv', 'm.mp4') {
        $orig = "$d\$n"
        $ini = [double](& $fp -v error -show_entries format=start_time -of csv=p=0 $orig)
        $kfAbs = @(& $fp -v error -select_streams v:0 -show_entries packet=pts_time,flags -of csv=p=0 $orig |
            Where-Object { ($_ -split ',')[1] -like '*K*' } | ForEach-Object { [double](($_ -split ',')[0]) } | Sort-Object)
        $kfRel = @($kfAbs | ForEach-Object { [math]::Round($_ - $ini, 6) })
        $bf = & $fp -v error -select_streams v:0 -show_entries stream=has_b_frames -of csv=p=0 $orig
        "`n===== $n · inicio del archivo $(F $ini) · has_b_frames $bf · keyframes relativos $(($kfRel | ForEach-Object { F $_ }) -join ', ')"
        $k = $kfRel[2]
        foreach ($s in @($k, ($k + 0.05), ($k + 0.10), ($k + 0.13), ($k + 0.14), ($k + 0.20))) {
            $esperado = ($kfRel | Where-Object { $_ -le $s + 0.001 } | Select-Object -Last 1)
            $salida = "$d\c$([IO.Path]::GetExtension($n))"
            $ss = $s.ToString('0.######', $inv)
            & $ff -hide_banner -nostdin -v error -y -ss $ss -to ($s + 1.5).ToString('0.######', $inv) -i $orig -map 0 -c copy -map_metadata 0 -map_chapters 0 -ignore_unknown -avoid_negative_ts make_zero $salida
            $p = PrimerCuadro $orig $salida
            $real = $p / 30.0 + ($kfAbs[0] - $ini)
            $marca = if ([math]::Abs($real - $esperado) -lt 0.002) { 'ok' } else { 'DISTINTO' }
            "-ss $ss → KeyframeAtOrBefore dice $(F $esperado) · arranca de verdad en el paquete $p ($(F $real) relativo) · $marca"
        }
    }
} *> $log

Remove-Item -Recurse -Force $d -ErrorAction SilentlyContinue
Get-Content $log
