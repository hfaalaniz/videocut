# Diagnostico E3.0b (29/11/2026): como hacer que el corte sin perdida arranque
# en el keyframe que informa ActualStart. Hoy (-ss = inicio pedido), en un MKV
# con B-frames un inicio en el keyframe o hasta ~100-130 ms despues corta desde
# el keyframe anterior (medir-ss-mkv.ps1).
#
# Compara, con los mismos argumentos que LosslessCutter salvo el arranque:
#   hoy) -ss = inicio pedido
#   a)   -ss = keyframe + delta (0,15 y 0,20 s), para que ffmpeg caiga en el keyframe
#   b)   demuxer concat con inpoint = keyframe y outpoint = fin pedido
# Mide: paquete donde arranca el video (contra el keyframe esperado), sincronia
# video - audio, fin del video, subtitulos, capitulos, titulo y avisos de ffmpeg.
#
# Uso: pwsh diagnostico\medir-arranque.ps1   (salida en diagnostico\logs\medir-arranque.txt)

$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$ff = Join-Path $raiz 'vendor\ffmpeg\ffmpeg.exe'
$fp = Join-Path $raiz 'vendor\ffmpeg\ffprobe.exe'
$d = Join-Path ([IO.Path]::GetTempPath()) "videocut-medir-arranque-$PID"
New-Item -ItemType Directory -Force $d | Out-Null
$log = Join-Path $raiz 'diagnostico\logs\medir-arranque.txt'
$inv = [Globalization.CultureInfo]::InvariantCulture
function F([double]$x, [int]$dec = 3) { $x.ToString('0.' + ('0' * $dec), $inv) }
function S([double]$x) { $x.ToString('0.######', $inv) }

# ---- muestras ----------------------------------------------------------------------
$h264 = '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '60', '-keyint_min', '60', '-sc_threshold', '0'
$fuente = '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=10', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=10'
Set-Content -Path "$d\subs.srt" -Value "1`n00:00:01,000 --> 00:00:02,500`nUno`n`n2`n00:00:05,000 --> 00:00:06,500`nDos`n`n3`n00:00:08,000 --> 00:00:09,500`nTres`n" -NoNewline
Set-Content -Path "$d\cap.txt" -Value ";FFMETADATA1`n[CHAPTER]`nTIMEBASE=1/1000`nSTART=0`nEND=3000`ntitle=A`n[CHAPTER]`nTIMEBASE=1/1000`nSTART=3000`nEND=7000`ntitle=B`n[CHAPTER]`nTIMEBASE=1/1000`nSTART=7000`nEND=10000`ntitle=C`n" -NoNewline
# Como Muestras.cs: MKV con subtitulos, capitulos y titulo de pista; MP4 con titulo.
& $ff -hide_banner -v error -y @fuente -i "$d\subs.srt" -i "$d\cap.txt" -map 0 -map 1 -map 2 -map_chapters 3 @h264 -c:a aac -b:a 64k -c:s srt -metadata:s:a:0 title=Comentario "$d\mkv-b.mkv"
& $ff -hide_banner -v error -y @fuente @h264 -c:a aac -b:a 64k -metadata title=Prueba "$d\mp4-b.mp4"
& $ff -hide_banner -v error -y @fuente @h264 -bf 0 -c:a aac -b:a 64k "$d\mkv-sinb.mkv"
& $ff -hide_banner -v error -y @fuente @h264 -c:a aac -b:a 64k "$d\ts-b.ts"
# GOP de 4 cuadros (133 ms) con B-frames: "un poco despues del keyframe" puede pasar al siguiente.
& $ff -hide_banner -v error -y @fuente -c:v libx264 -preset veryfast -pix_fmt yuv420p -g 4 -keyint_min 4 -sc_threshold 0 -bf 2 -c:a aac -b:a 64k "$d\mkv-gop4.mkv"
# Lo mismo donde ffmpeg no retrocede la busqueda (MP4, o sin B-frames): "keyframe + delta"
# podria caer en el keyframe SIGUIENTE (deducido, no medido: por eso estas muestras).
& $ff -hide_banner -v error -y @fuente -c:v libx264 -preset veryfast -pix_fmt yuv420p -g 4 -keyint_min 4 -sc_threshold 0 -bf 2 -c:a aac -b:a 64k "$d\mp4-gop4.mp4"
& $ff -hide_banner -v error -y @fuente -c:v libx264 -preset veryfast -pix_fmt yuv420p -g 4 -keyint_min 4 -sc_threshold 0 -bf 0 -c:a aac -b:a 64k "$d\mkv-gop4-sinb.mkv"

# ---- herramientas --------------------------------------------------------------------

function Paquetes([string]$archivo, [string]$pista) {
    $out = & $ff -hide_banner -nostdin -v error -copyts -i $archivo -map "0:$pista" -c copy -f framemd5 - 2>$null
    $tb = 0.0
    $lista = [System.Collections.Generic.List[object]]::new()
    foreach ($l in $out) {
        $l = $l.Trim()
        if ($l -match '^#tb \d+: (\d+)/(\d+)') { $tb = [double]$Matches[1] / [double]$Matches[2]; continue }
        if ($l -eq '' -or $l.StartsWith('#')) { continue }
        $c = $l -split ',' | ForEach-Object { $_.Trim() }
        $lista.Add([pscustomobject]@{ Pts = [double]$c[2] * $tb; Dur = [double]$c[3] * $tb; Id = "$($c[4])-$($c[5])" })
    }
    , $lista
}

# Como PosicionContigua de las pruebas: donde aparece la parte entera y seguida.
function Posicion($todo, $parte) {
    for ($i = 0; $i + $parte.Count -le $todo.Count; $i++) {
        $ok = $true
        for ($k = 0; $k -lt $parte.Count -and $ok; $k++) { $ok = $todo[$i + $k].Id -eq $parte[$k].Id }
        if ($ok) { return $i }
    }
    -1
}

function Medir([string]$orig, [string]$salida, $Ov, $Oa, [string[]]$avisos) {
    if (-not (Test-Path $salida)) { return "NO SE GENERO: $(($avisos | Select-Object -First 2) -join ' | ')" }
    $cv = Paquetes $salida 'v:0'
    $ca = Paquetes $salida 'a:0'
    $iv = Posicion $Ov $cv
    $ia = Posicion $Oa $ca
    $sinc = if ($iv -ge 0 -and $ia -ge 0) { ' · sincronia ' + (F ((($Ov[$iv].Pts - $cv[0].Pts) - ($Oa[$ia].Pts - $ca[0].Pts)) * 1000) 1) + ' ms' } else { ' · sincronia ?' }
    $finV = ($cv | ForEach-Object { $_.Pts + $_.Dur } | Measure-Object -Maximum).Maximum - ($cv | Measure-Object -Property Pts -Minimum).Minimum
    $subs = @(& $fp -v error -select_streams s -show_entries packet=pts_time -of csv=p=0 $salida).Count
    $cap = @(& $fp -v error -show_entries chapter=start_time,end_time -of csv=p=0 $salida | ForEach-Object { ($_ -split ',' | ForEach-Object { F ([double]$_) 2 }) -join '-' }).Count
    $capT = (& $fp -v error -show_entries chapter=start_time,end_time -of csv=p=0 $salida | ForEach-Object { ($_ -split ',' | ForEach-Object { F ([double]$_) 2 }) -join '-' }) -join ' '
    if ($capT) { $cap = "$cap ($capT)" }
    $tit = & $fp -v error -show_entries format_tags=title -of csv=p=0 $salida
    $av = @($avisos | Where-Object { $_ -and $_.Trim() }).Count
    [pscustomobject]@{ Paquete = $iv; Texto = "paquete $iv$sinc · video $(F $finV) s ($($cv.Count) cuadros) · subs $subs · capitulos $cap · titulo '$tit' · avisos $av" }
}

$comunes = '-map', '0', '-c', 'copy', '-map_metadata', '0', '-map_chapters', '0', '-ignore_unknown', '-avoid_negative_ts', 'make_zero'

& {
    foreach ($n in 'mkv-b.mkv', 'mp4-b.mp4', 'mkv-sinb.mkv', 'ts-b.ts', 'mkv-gop4.mkv', 'mp4-gop4.mp4', 'mkv-gop4-sinb.mkv') {
        $orig = "$d\$n"
        $ext = [IO.Path]::GetExtension($n)
        $ini = [double](& $fp -v error -show_entries format=start_time -of csv=p=0 $orig)
        $Ov = Paquetes $orig 'v:0'
        $Oa = Paquetes $orig 'a:0'
        # Keyframes relativos al inicio del archivo (como MediaProbe), y su lugar en orden de decodificacion.
        $pk = & $fp -v error -select_streams v:0 -show_entries packet=pts_time,flags -of csv=p=0 $orig
        $kfRel = @(); $kfPos = @{}; $idx = 0
        foreach ($l in $pk) {
            $c = $l -split ','
            if ($c[1] -like '*K*') { $r = [math]::Round([double]$c[0] - $ini, 6); $kfRel += $r; $kfPos["$r"] = $idx }
            $idx++
        }
        $kfRel = @($kfRel | Sort-Object)
        "`n===== $n · inicio del archivo $(F $ini) · keyframes relativos: $(($kfRel | Select-Object -First 8 | ForEach-Object { F $_ }) -join ', ')$(if ($kfRel.Count -gt 8) { ', ...' })"

        $base = ($kfRel | Where-Object { $_ -ge 4.0 } | Select-Object -First 1)
        foreach ($desp in 0.0, 0.05, 0.10, 0.5, 1.5) {
            $s = $base + $desp
            $e = $s + 1.5
            $k = ($kfRel | Where-Object { $_ -le $s + 0.001 } | Select-Object -Last 1)
            $esp = $kfPos["$k"]
            "inicio $(F $s) (keyframe + $(F $desp 2)) · keyframe esperado $(F $k) = paquete $esp"
            $casos = [ordered]@{
                'hoy        ' = @{ Ss = $s }
                'a) +0,15   ' = @{ Ss = ($k + 0.15) }
                'a) +0,20   ' = @{ Ss = ($k + 0.20) }
                'b) inpoint ' = @{ Concat = $true }
                'b2) +meta  ' = @{ Concat = $true; Meta = $true }
            }
            foreach ($nombre in $casos.Keys) {
                $salida = "$d\c$ext"
                Remove-Item $salida -ErrorAction SilentlyContinue
                $c = $casos[$nombre]
                if ($c.Concat) {
                    $lista = "$d\lista.txt"
                    "ffconcat version 1.0`nfile '$($orig -replace '\\', '/')'`ninpoint $(S ($k + $ini))`noutpoint $(S ($e + $ini))" | Set-Content -Path $lista -NoNewline
                    if ($c.Meta) {
                        # El original como segunda entrada, solo para metadatos y capitulos
                        # (con -ss/-to para que los capitulos se corran y recorten como hoy).
                        $av = & $ff -hide_banner -nostdin -v warning -y -f concat -safe 0 -auto_convert 0 -i $lista -ss (S $k) -to (S $e) -i $orig `
                            -map 0 -c copy -map_metadata 1 -map_chapters 1 -ignore_unknown -avoid_negative_ts make_zero $salida 2>&1 | ForEach-Object { "$_" }
                    } else {
                        $av = & $ff -hide_banner -nostdin -v warning -y -f concat -safe 0 -auto_convert 0 -i $lista @comunes $salida 2>&1 | ForEach-Object { "$_" }
                    }
                } else {
                    $av = & $ff -hide_banner -nostdin -v warning -y -ss (S $c.Ss) -to (S $e) -i $orig @comunes $salida 2>&1 | ForEach-Object { "$_" }
                }
                $m = Medir $orig $salida $Ov $Oa $av
                if ($m -is [string]) { "   $nombre $m"; continue }
                "   $nombre $(if ($m.Paquete -eq $esp) { 'ok      ' } else { 'DISTINTO' }) · $($m.Texto)"
            }
        }
    }
} *> $log

Remove-Item -Recurse -Force $d -ErrorAction SilentlyContinue
Get-Content $log
