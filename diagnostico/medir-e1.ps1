# Diagnostico de las 6 fallas de la primera corrida de la E1 (29/11/2026).
# Regenera las muestras como Muestras.cs y mide: start_time y primeros
# paquetes del MKV, titulo de la pista de audio en MP4, y el arranque/fin
# del corte 3.5-7.0 y 4.7-8.0 del MP4.
#
# Uso: pwsh diagnostico\medir-e1.ps1   (la salida queda en diagnostico\logs\medir-e1.txt)

$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$ff = Join-Path $raiz 'vendor\ffmpeg\ffmpeg.exe'
$fp = Join-Path $raiz 'vendor\ffmpeg\ffprobe.exe'
$d = Join-Path ([IO.Path]::GetTempPath()) 'videocut-medir-e1'
if (Test-Path $d) { Remove-Item -Recurse -Force $d }
New-Item -ItemType Directory $d | Out-Null
$log = Join-Path $raiz 'diagnostico\logs\medir-e1.txt'
New-Item -ItemType Directory -Force (Split-Path $log) | Out-Null

function T($titulo) { "`n===== $titulo" }

$video = '-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p','-g','60','-keyint_min','60','-sc_threshold','0'
& $ff -hide_banner -v error -y -f lavfi -i testsrc2=size=320x180:rate=30:duration=10 `
    -f lavfi -i sine=frequency=440:sample_rate=48000:duration=10 `
    -f lavfi -i sine=frequency=880:sample_rate=48000:duration=10 `
    -map 0 -map 1 -map 2 @video -c:a aac -b:a 64k -metadata title=Prueba `
    -metadata:s:a:0 language=spa -metadata:s:a:1 language=eng -metadata:s:a:1 title=Comentario "$d\m.mp4"
Set-Content -Path "$d\subs.srt" -Value "1`n00:00:01,000 --> 00:00:02,500`nUno`n`n2`n00:00:05,000 --> 00:00:06,500`nDos`n`n3`n00:00:08,000 --> 00:00:09,500`nTres`n" -NoNewline
Set-Content -Path "$d\cap.txt" -Value ";FFMETADATA1`n[CHAPTER]`nTIMEBASE=1/1000`nSTART=0`nEND=3000`ntitle=A`n[CHAPTER]`nTIMEBASE=1/1000`nSTART=3000`nEND=7000`ntitle=B`n[CHAPTER]`nTIMEBASE=1/1000`nSTART=7000`nEND=10000`ntitle=C`n" -NoNewline
& $ff -hide_banner -v error -y -f lavfi -i testsrc2=size=320x180:rate=30:duration=10 `
    -f lavfi -i sine=frequency=440:sample_rate=48000:duration=10 -i "$d\subs.srt" -i "$d\cap.txt" `
    -map 0 -map 1 -map 2 -map_chapters 3 @video -c:a aac -b:a 64k -c:s srt "$d\m.mkv"

& {
    T 'MP4: format start_time y pistas (tags)'
    & $fp -v error -show_entries 'format=start_time:stream=index,codec_type,start_time:stream_tags' -of compact "$d\m.mp4"

    T 'MKV: format start_time y start_time por pista'
    & $fp -v error -show_entries 'format=start_time:stream=index,codec_type,start_time' -of compact "$d\m.mkv"
    T 'MKV: primeros 3 paquetes de video (pts,dts,flags)'
    & $fp -v error -select_streams v:0 -show_entries packet=pts_time,dts_time,flags -of csv=p=0 -read_intervals '%+#3' "$d\m.mkv"
    T 'MKV: primeros 3 paquetes de audio'
    & $fp -v error -select_streams a:0 -show_entries packet=pts_time,dts_time -of csv=p=0 -read_intervals '%+#3' "$d\m.mkv"
    T 'MP4 original: start_time por pista'
    & $fp -v error -show_entries 'format=start_time:stream=index,codec_type,start_time' -of compact "$d\m.mp4"

    foreach ($c in @(@(3.5, 7.0), @(4.7, 8.0))) {
        $out = "$d\c-$($c[0])-$($c[1]).mp4"
        & $ff -hide_banner -v error -y -ss $c[0] -to $c[1] -i "$d\m.mp4" -map 0 -c copy -map_metadata 0 -map_chapters 0 -ignore_unknown -avoid_negative_ts make_zero $out
        T "CORTE $($c[0])-$($c[1]): start_time y duracion por pista"
        & $fp -v error -show_entries 'format=start_time,duration:stream=index,codec_type,start_time,duration,nb_frames' -of compact $out
        T "CORTE $($c[0])-$($c[1]): primeros 3 y ultimos 4 paquetes de video (pts,dts)"
        $p = & $fp -v error -select_streams v:0 -show_entries packet=pts_time,dts_time,flags -of csv=p=0 $out
        $p | Select-Object -First 3; '...'; $p | Select-Object -Last 4
        "cantidad de paquetes de video: $($p.Count)"
        T "CORTE $($c[0])-$($c[1]): pts maximo del video"
        ($p | ForEach-Object { [double]::Parse(($_ -split ',')[0], [Globalization.CultureInfo]::InvariantCulture) } | Measure-Object -Maximum).Maximum
        T "CORTE $($c[0])-$($c[1]): primeros 2 paquetes de audio"
        & $fp -v error -select_streams a:0 -show_entries packet=pts_time,dts_time -of csv=p=0 -read_intervals '%+#2' $out
    }

    # Segunda corrida (29/11): el MKV cortado 5,3-9,0 dura 5,567 s.
    $out = "$d\c.mkv"
    & $ff -hide_banner -v error -y -ss 5.3 -to 9.0 -i "$d\m.mkv" -map 0 -c copy -map_metadata 0 -map_chapters 0 -ignore_unknown -avoid_negative_ts make_zero $out
    T 'CORTE MKV 5.3-9.0: format y pistas'
    & $fp -v error -show_entries 'format=start_time,duration:stream=index,codec_type,start_time,duration' -of compact $out
    T 'CORTE MKV 5.3-9.0: ultimo paquete de cada pista (pts,duracion)'
    foreach ($s in 'v:0','a:0','s:0') {
        "$s -> " + (& $fp -v error -select_streams $s -show_entries packet=pts_time,duration_time -of csv=p=0 $out | Select-Object -Last 1)
    }
    T 'CORTE MKV 5.3-9.0: paquetes de subtitulos'
    & $fp -v error -select_streams s:0 -show_entries packet=pts_time,duration_time -of csv=p=0 $out
    T 'CORTE MKV 5.3-9.0: capitulos'
    & $fp -v error -show_entries chapter=start_time,end_time -of csv=p=0 $out
} *> $log

Remove-Item -Recurse -Force $d
"Listo: $log"
