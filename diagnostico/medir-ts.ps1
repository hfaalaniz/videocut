# Diagnostico E3.0c (30/11/2026): el corte de MPEG-TS sale mal con cualquier
# forma (medir-arranque.ps1): cortes sin video o desde el keyframe siguiente.
#
# Hipotesis a medir (no supuesta): el TS no tiene indice; ffmpeg busca por una
# estimacion y puede caer DESPUES del keyframe, y al copiar descarta el video
# hasta el keyframe siguiente. Si es eso, el MPEG-PS (.mpg) falla igual.
#
# Formas, con los argumentos de LosslessCutter salvo el arranque:
#   hoy) concat con inpoint (LosslessCutter de la E3.0b)
#   ss)  -ss = inicio pedido (antes de la E3.0b)
#   X)   busqueda gruesa 3 s antes del keyframe y recorte fino en la salida
#        (-ss/-to de salida)
#   Y)   sin busqueda: solo el recorte en la salida (referencia, lee desde el principio)
# Segunda medicion (mismo dia): la hipotesis de la busqueda NO alcanza (Y, que no
# busca, falla igual). Un caso a mano mostro que ffmpeg recorta por DTS: el
# keyframe tiene dts 67 ms antes que su pts (B-frames) y queda afuera. Se agregan
# las formas que cortan en el DTS del keyframe, y MKV y MP4 para ver si una sola
# forma sirve para todos:
#   hoyD) concat con inpoint = dts del keyframe (- 0,5 ms)
#   XD)   como X, con el recorte fino en el dts del keyframe
#   YD)   como Y, con el recorte en el dts del keyframe
# Mide: cuadro donde arranca el video (contra el keyframe esperado), si es
# keyframe, cuadros, adelanto del audio, sincronia, errores al decodificar.
#
# Uso: pwsh diagnostico\medir-ts.ps1   (salida en diagnostico\logs\medir-ts.txt)

$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$ff = Join-Path $raiz 'vendor\ffmpeg\ffmpeg.exe'
$fp = Join-Path $raiz 'vendor\ffmpeg\ffprobe.exe'
$d = Join-Path ([IO.Path]::GetTempPath()) "videocut-medir-ts-$PID"
New-Item -ItemType Directory -Force $d | Out-Null
$log = Join-Path $raiz 'diagnostico\logs\medir-ts.txt'
$inv = [Globalization.CultureInfo]::InvariantCulture
function F([double]$x, [int]$dec = 3) { $x.ToString('0.' + ('0' * $dec), $inv) }
function S([double]$x) { $x.ToString('0.######', $inv) }

# ---- muestras ----------------------------------------------------------------------
$fuente = '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=10', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=10'
$h264 = '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '60', '-keyint_min', '60', '-sc_threshold', '0'
& $ff -hide_banner -v error -y @fuente @h264 -c:a aac -b:a 64k "$d\ts-b.ts"
& $ff -hide_banner -v error -y @fuente @h264 -bf 0 -c:a aac -b:a 64k "$d\ts-sinb.ts"
& $ff -hide_banner -v error -y @fuente @h264 -c:a aac -b:a 64k -f mpegts -mpegts_m2ts_mode 1 "$d\m2ts-b.m2ts"
& $ff -hide_banner -v error -y @fuente -c:v mpeg2video -q:v 4 -g 60 -bf 2 -c:a mp2 "$d\mpg-b.mpg"
& $ff -hide_banner -v error -y @fuente @h264 -c:a aac -b:a 64k "$d\mkv-b.mkv"
& $ff -hide_banner -v error -y @fuente @h264 -c:a aac -b:a 64k "$d\mp4-b.mp4"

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

function Posicion($todo, $parte) {
    if ($parte.Count -eq 0) { return -1 }
    for ($i = 0; $i + $parte.Count -le $todo.Count; $i++) {
        $ok = $true
        for ($k = 0; $k -lt $parte.Count -and $ok; $k++) { $ok = $todo[$i + $k].Id -eq $parte[$k].Id }
        if ($ok) { return $i }
    }
    -1
}

# Flags (K) del primer paquete de video de la salida.
function PrimeroEsKeyframe([string]$archivo) {
    $p = & $fp -v error -select_streams v:0 -show_entries packet=flags -of csv=p=0 -read_intervals '%+#1' $archivo | Select-Object -First 1
    "$p" -like '*K*'
}

& {
    foreach ($n in 'ts-b.ts', 'ts-sinb.ts', 'm2ts-b.m2ts', 'mpg-b.mpg', 'mkv-b.mkv', 'mp4-b.mp4') {
        $orig = "$d\$n"
        $ext = [IO.Path]::GetExtension($n)
        $ini = [double](& $fp -v error -show_entries format=start_time -of csv=p=0 $orig)
        $Ov = Paquetes $orig 'v:0'
        $Oa = Paquetes $orig 'a:0'

        # ¿Copiar el archivo entero a su mismo formato deja los paquetes identicos?
        & $ff -hide_banner -v error -y -i $orig -map 0 -c copy "$d\copia$ext"
        $cv = Paquetes "$d\copia$ext" 'v:0'; $ca = Paquetes "$d\copia$ext" 'a:0'
        $identicos = "video $(if ((Posicion $Ov $cv) -eq 0 -and $cv.Count -eq $Ov.Count) { 'si' } else { "NO (posicion $(Posicion $Ov $cv), $($cv.Count) de $($Ov.Count))" }) · audio $(if ((Posicion $Oa $ca) -eq 0 -and $ca.Count -eq $Oa.Count) { 'si' } else { "NO (posicion $(Posicion $Oa $ca))" })"

        $pk = & $fp -v error -select_streams v:0 -show_entries packet=pts_time,dts_time,flags -of csv=p=0 $orig
        $kfRel = @(); $kfPos = @{}; $kfDts = @{}; $idx = 0
        foreach ($l in $pk) {
            $c = $l -split ','
            if ($c[2] -like '*K*') {
                $r = [math]::Round([double]$c[0] - $ini, 6); $kfRel += $r; $kfPos["$r"] = $idx
                # Sin dts (algunos MKV), el dts es el pts.
                $kfDts["$r"] = if ($c[1] -and $c[1] -ne 'N/A') { [math]::Round([double]$c[1] - $ini, 6) } else { $r }
            }
            $idx++
        }
        $kfRel = @($kfRel | Sort-Object)
        $bf = & $fp -v error -select_streams v:0 -show_entries stream=has_b_frames -of csv=p=0 $orig
        "`n===== $n · inicio del archivo $(F $ini) · has_b_frames $bf · keyframes relativos $(($kfRel | ForEach-Object { F $_ }) -join ', ')"
        "copia entera al mismo formato, paquetes identicos: $identicos"

        $base = ($kfRel | Where-Object { $_ -ge 4.0 } | Select-Object -First 1)
        foreach ($desp in 0.0, 0.05, 0.10, 0.5, 1.5) {
            $s = $base + $desp
            $e = $s + 1.5
            $k = ($kfRel | Where-Object { $_ -le $s + 0.001 } | Select-Object -Last 1)
            $esp = $kfPos["$k"]
            # Cuadros del original con pts en [keyframe, fin]: lo minimo que tiene que tener el corte.
            $minimo = @($Ov | Where-Object { ($_.Pts - $ini) -ge $k - 0.0005 -and ($_.Pts - $ini) -lt $e - 0.0005 }).Count
            $kd = $kfDts["$k"]
            "inicio $(F $s) (keyframe + $(F $desp 2)) · keyframe esperado $(F $k) (dts $(F $kd)) = paquete $esp · minimo $minimo cuadros"
            $gruesa = [math]::Max(0, $k - 3)
            $casos = [ordered]@{
                'hoy ' = 'hoy'
                'ss  ' = 'ss'
                'X   ' = 'X'
                'Y   ' = 'Y'
                'hoyD' = 'hoyD'
                'XD  ' = 'XD'
                'YD  ' = 'YD'
            }
            foreach ($nombre in $casos.Keys) {
                $salida = "$d\c$ext"
                Remove-Item $salida -ErrorAction SilentlyContinue
                $reloj = [Diagnostics.Stopwatch]::StartNew()
                switch ($casos[$nombre]) {
                    'hoy' {
                        $lista = "$d\lista.txt"
                        "ffconcat version 1.0`nfile '$($orig -replace '\\', '/')'`ninpoint $(S ($k + $ini + 0.0005))`noutpoint $(S ($e + $ini))" | Set-Content -Path $lista -NoNewline
                        $av = & $ff -hide_banner -nostdin -v warning -y -f concat -safe 0 -auto_convert 0 -i $lista -ss (S $k) -to (S $e) -i $orig `
                            -map 0 -c copy -map_metadata 1 -map_chapters 1 -ignore_unknown -avoid_negative_ts make_zero $salida 2>&1 | ForEach-Object { "$_" }
                    }
                    'ss' {
                        $av = & $ff -hide_banner -nostdin -v warning -y -ss (S $s) -to (S $e) -i $orig -map 0 -c copy -map_metadata 0 -map_chapters 0 -ignore_unknown -avoid_negative_ts make_zero $salida 2>&1 | ForEach-Object { "$_" }
                    }
                    'X' {
                        $av = & $ff -hide_banner -nostdin -v warning -y -ss (S $gruesa) -i $orig -ss (S ($k - $gruesa - 0.0005)) -to (S ($e - $gruesa)) `
                            -map 0 -c copy -map_metadata 0 -map_chapters 0 -ignore_unknown -avoid_negative_ts make_zero $salida 2>&1 | ForEach-Object { "$_" }
                    }
                    'hoyD' {
                        $lista = "$d\lista.txt"
                        "ffconcat version 1.0`nfile '$($orig -replace '\\', '/')'`ninpoint $(S ($kd + $ini - 0.0005))`noutpoint $(S ($e + $ini))" | Set-Content -Path $lista -NoNewline
                        $av = & $ff -hide_banner -nostdin -v warning -y -f concat -safe 0 -auto_convert 0 -i $lista -ss (S $k) -to (S $e) -i $orig `
                            -map 0 -c copy -map_metadata 1 -map_chapters 1 -ignore_unknown -avoid_negative_ts make_zero $salida 2>&1 | ForEach-Object { "$_" }
                    }
                    'XD' {
                        $av = & $ff -hide_banner -nostdin -v warning -y -ss (S $gruesa) -i $orig -ss (S ($kd - $gruesa - 0.0005)) -to (S ($e - $gruesa)) `
                            -map 0 -c copy -map_metadata 0 -map_chapters 0 -ignore_unknown -avoid_negative_ts make_zero $salida 2>&1 | ForEach-Object { "$_" }
                    }
                    'YD' {
                        $av = & $ff -hide_banner -nostdin -v warning -y -i $orig -ss (S ($kd - 0.0005)) -to (S $e) `
                            -map 0 -c copy -map_metadata 0 -map_chapters 0 -ignore_unknown -avoid_negative_ts make_zero $salida 2>&1 | ForEach-Object { "$_" }
                    }
                    'Y' {
                        $av = & $ff -hide_banner -nostdin -v warning -y -i $orig -ss (S ($k - 0.0005)) -to (S $e) `
                            -map 0 -c copy -map_metadata 0 -map_chapters 0 -ignore_unknown -avoid_negative_ts make_zero $salida 2>&1 | ForEach-Object { "$_" }
                    }
                }
                $ms = $reloj.ElapsedMilliseconds
                if (-not (Test-Path $salida)) { "   $nombre NO SE GENERO: $(($av | Select-Object -First 2) -join ' | ')"; continue }
                $sv = Paquetes $salida 'v:0'
                $sa = Paquetes $salida 'a:0'
                $iv = Posicion $Ov $sv
                $ia = Posicion $Oa $sa
                $kf = PrimeroEsKeyframe $salida
                # Arranque: por MD5 si los paquetes quedan identicos; si no, por el pts del primer cuadro mostrado.
                $primerPts = if ($sv.Count) { ($sv | Measure-Object -Property Pts -Minimum).Minimum } else { $null }
                $primerAudio = if ($sa.Count) { ($sa | Measure-Object -Property Pts -Minimum).Minimum } else { $null }
                $adelanto = if ($null -ne $primerPts -and $null -ne $primerAudio) { (F (($primerPts - $primerAudio) * 1000) 0) + ' ms' } else { '?' }
                $sinc = if ($iv -ge 0 -and $ia -ge 0) { (F ((($Ov[$iv].Pts - $sv[0].Pts) - ($Oa[$ia].Pts - $sa[0].Pts)) * 1000) 1) + ' ms' } else { '?' }
                $dec = @(& $ff -hide_banner -nostdin -v error -i $salida -map 0:v? -map 0:a? -f null - 2>&1 | ForEach-Object { "$_" } | Where-Object { $_.Trim() }).Count
                $marca = if ($iv -eq $esp -and $sv.Count -ge $minimo) { 'ok      ' } else { 'DISTINTO' }
                "   $nombre $marca · paquete $iv · primero keyframe $kf · $($sv.Count) cuadros · audio antes del video $adelanto · sincronia $sinc · errores al decodificar $dec · avisos $(@($av | Where-Object { $_ -and $_.Trim() }).Count) · $ms ms"
            }
        }
    }
} *> $log

Remove-Item -Recurse -Force $d -ErrorAction SilentlyContinue
Get-Content $log
