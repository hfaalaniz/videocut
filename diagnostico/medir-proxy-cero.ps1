# Diagnostico E2.4 (29/11/2026): la copia de vista previa arranca el video en 0,
# pero en el original (relativo al inicio del archivo) arranca en 0,010 (MPG)
# o 0,021 (MKV). Compara el inicio del video de la copia hecha como hoy contra
# la hecha con -copyts -start_at_zero.
#
# Uso: pwsh diagnostico\medir-proxy-cero.ps1  (salida en diagnostico\logs\medir-proxy-cero.txt)

$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$ff = Join-Path $raiz 'vendor\ffmpeg\ffmpeg.exe'
$fp = Join-Path $raiz 'vendor\ffmpeg\ffprobe.exe'
$d = Join-Path ([IO.Path]::GetTempPath()) "videocut-medir-proxy-cero-$PID"
New-Item -ItemType Directory -Force $d | Out-Null
$log = Join-Path $raiz 'diagnostico\logs\medir-proxy-cero.txt'

& $ff -hide_banner -v error -y -f lavfi -i testsrc2=size=1280x720:rate=25:duration=6 -f lavfi -i sine=frequency=440:sample_rate=48000:duration=6 -c:v mpeg2video -q:v 5 -c:a mp2 "$d\m.mpg"
& $ff -hide_banner -v error -y -f lavfi -i testsrc2=size=320x180:rate=30:duration=6 -f lavfi -i sine=frequency=440:sample_rate=48000:duration=6 -c:v libx264 -preset veryfast -g 60 -c:a aac "$d\m.mkv"
& $ff -hide_banner -v error -y -i "$d\m.mkv" -c copy -output_ts_offset 3 "$d\m3.mkv"

function Inicio($archivo) {
    $j = & $fp -v error -print_format json -show_format -show_streams $archivo | ConvertFrom-Json
    $v = $j.streams | Where-Object codec_type -eq 'video' | Select-Object -First 1
    $a = $j.streams | Where-Object codec_type -eq 'audio' | Select-Object -First 1
    "archivo $($j.format.start_time) · video $($v.start_time) · audio $($a.start_time)"
}

$comun = @('-map', '0:v:0', '-map', '0:a:0', '-sn', '-dn', '-vf', "scale=-2:'min(540,trunc(ih/2)*2)'", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p', '-force_key_frames', 'expr:gte(t,n_forced*0.5)', '-fps_mode', 'passthrough', '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-movflags', '+faststart')

& {
    foreach ($n in 'm.mpg', 'm.mkv', 'm3.mkv') {
        "===== $n"
        "original:                 " + (Inicio "$d\$n")
        & $ff -hide_banner -v error -y -i "$d\$n" @comun "$d\hoy.mp4"
        "copia como hoy:           " + (Inicio "$d\hoy.mp4")
        & $ff -hide_banner -v error -y -copyts -start_at_zero -i "$d\$n" @comun "$d\copyts.mp4"
        "copia -copyts -start_at_zero: " + (Inicio "$d\copyts.mp4")
        "keyframes de la copia -copyts (primeros 3): " + ((& $fp -v error -select_streams v:0 -show_entries packet=pts_time,flags -of csv=p=0 "$d\copyts.mp4" | Where-Object { $_ -match 'K' } | Select-Object -First 3) -join ' | ')

        # ¿El corrimiento es CONSTANTE? Tiempos de todos los cuadros: original
        # (relativo al inicio del archivo) contra la copia (absoluto).
        $inv = [Globalization.CultureInfo]::InvariantCulture
        $ini = [double]::Parse((& $fp -v error -show_entries format=start_time -of csv=p=0 "$d\$n"), $inv)
        $o = & $fp -v error -select_streams v:0 -show_entries packet=pts_time -of csv=p=0 "$d\$n" | Where-Object { $_ -ne 'N/A' -and $_ } | ForEach-Object { [double]::Parse($_, $inv) - $ini } | Sort-Object
        $c = & $fp -v error -select_streams v:0 -show_entries packet=pts_time -of csv=p=0 "$d\hoy.mp4" | Where-Object { $_ -ne 'N/A' -and $_ } | ForEach-Object { [double]::Parse($_, $inv) } | Sort-Object
        "cuadros: original $($o.Count) · copia $($c.Count)"
        if ($o.Count -eq $c.Count) {
            $dif = for ($i = 0; $i -lt $o.Count; $i++) { $c[$i] - $o[$i] }
            $min = ($dif | Measure-Object -Minimum).Minimum; $max = ($dif | Measure-Object -Maximum).Maximum
            "corrimiento copia - original: min $($min.ToString('0.000000', $inv)) · max $($max.ToString('0.000000', $inv)) · variación $(($max - $min).ToString('0.000000', $inv))"
        }
    }
} *> $log

Remove-Item -Recurse -Force $d
Get-Content $log
