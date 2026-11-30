# Diagnostico E3.0 (29/11/2026): como unir varios tramos del mismo video sin
# recodificar. Compara:
#   A) cortar cada tramo a un temporal (como LosslessCutter) y unirlos con el
#      demuxer concat;
#   B) el demuxer concat sobre el original, con inpoint (el keyframe) y
#      outpoint (el fin pedido) por tramo, sin temporales.
#
# Para cada forma y cada muestra mide, tramo por tramo, con los paquetes
# comprimidos (framemd5, como las pruebas): en que lugar del original cae cada
# tramo de paquetes del unido, cuanto se corrio cada pista (la sincronia es la
# diferencia video - audio; un corte suelto da menos de un paquete AAC, 21 ms),
# huecos o encimados en cada union, duracion, errores al decodificar,
# subtitulos y capitulos del MKV.
#
# Muestras: las de Muestras.cs (MP4 con dos audios, MKV con subtitulos y
# capitulos) y un MP4 con audio que no se repite (barrido): el seno de 440 Hz
# da paquetes AAC iguales cada 1,6 s y puede confundir la busqueda.
#
# Uso: pwsh diagnostico\medir-e3.ps1   (la salida queda en diagnostico\logs\medir-e3.txt)

$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$ff = Join-Path $raiz 'vendor\ffmpeg\ffmpeg.exe'
$fp = Join-Path $raiz 'vendor\ffmpeg\ffprobe.exe'
$d = Join-Path ([IO.Path]::GetTempPath()) "videocut-medir-e3-$PID"
New-Item -ItemType Directory -Force $d | Out-Null
$log = Join-Path $raiz 'diagnostico\logs\medir-e3.txt'
New-Item -ItemType Directory -Force (Split-Path $log) | Out-Null
$inv = [Globalization.CultureInfo]::InvariantCulture

function T($titulo) { "`n===== $titulo" }
function F([double]$x, [int]$dec = 3) { $x.ToString("0." + ('0' * $dec), $inv) }
function Ms([double]$x) { ($x * 1000).ToString('0.0', $inv) + ' ms' }

# ---- muestras (las mismas recetas que Muestras.cs) ----------------------------
$video = '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '60', '-keyint_min', '60', '-sc_threshold', '0'
& $ff -hide_banner -v error -y -f lavfi -i testsrc2=size=320x180:rate=30:duration=10 `
    -f lavfi -i sine=frequency=440:sample_rate=48000:duration=10 `
    -f lavfi -i sine=frequency=880:sample_rate=48000:duration=10 `
    -map 0 -map 1 -map 2 @video -c:a aac -b:a 64k -metadata title=Prueba `
    -metadata:s:a:0 language=spa -metadata:s:a:1 language=eng "$d\m.mp4"
Set-Content -Path "$d\subs.srt" -Value "1`n00:00:01,000 --> 00:00:02,500`nUno`n`n2`n00:00:05,000 --> 00:00:06,500`nDos`n`n3`n00:00:08,000 --> 00:00:09,500`nTres`n" -NoNewline
Set-Content -Path "$d\cap.txt" -Value ";FFMETADATA1`n[CHAPTER]`nTIMEBASE=1/1000`nSTART=0`nEND=3000`ntitle=A`n[CHAPTER]`nTIMEBASE=1/1000`nSTART=3000`nEND=7000`ntitle=B`n[CHAPTER]`nTIMEBASE=1/1000`nSTART=7000`nEND=10000`ntitle=C`n" -NoNewline
& $ff -hide_banner -v error -y -f lavfi -i testsrc2=size=320x180:rate=30:duration=10 `
    -f lavfi -i sine=frequency=440:sample_rate=48000:duration=10 -i "$d\subs.srt" -i "$d\cap.txt" `
    -map 0 -map 1 -map 2 -map_chapters 3 @video -c:a aac -b:a 64k -c:s srt -metadata:s:a:0 title=Comentario "$d\m.mkv"
& $ff -hide_banner -v error -y -f lavfi -i testsrc2=size=320x180:rate=30:duration=10 `
    -f lavfi -i "aevalsrc=sin(2*PI*(300+40*t)*t):s=48000:d=10" `
    -map 0 -map 1 @video -c:a aac -b:a 64k "$d\u.mp4"

# Tramos pedidos (relativos al inicio del archivo, como la app), armados con los
# keyframes de cada muestra (en el MKV el "de 4 s" es 4,021 relativo): el 1.º
# arranca a mitad del GOP, el 2.º justo en un keyframe, el 3.º cruza un keyframe.
function TramosDe([double[]]$kfRel) {
    @(@(($kfRel[1] + 0.5), ($kfRel[1] + 1.8)), @($kfRel[2], ($kfRel[2] + 1.5)), @(($kfRel[3] + 1.2), ($kfRel[3] + 3.0)))
}

# ---- herramientas ----------------------------------------------------------------

function Paquetes([string]$archivo, [string]$pista) {
    $out = & $ff -hide_banner -nostdin -v error -copyts -i $archivo -map "0:$pista" -c copy -f framemd5 - 2>$null
    $tb = 0.0
    $lista = [System.Collections.Generic.List[object]]::new()
    foreach ($l in $out) {
        $l = $l.Trim()
        if ($l -match '^#tb \d+: (\d+)/(\d+)') { $tb = [double]$Matches[1] / [double]$Matches[2]; continue }
        if ($l -eq '' -or $l.StartsWith('#')) { continue }
        $c = $l -split ',' | ForEach-Object { $_.Trim() }
        $lista.Add([pscustomobject]@{ Dts = [double]$c[1] * $tb; Pts = [double]$c[2] * $tb; Dur = [double]$c[3] * $tb; Id = "$($c[4])-$($c[5])" })
    }
    , $lista
}

# Parte los paquetes del unido (J) en tramos contiguos del original (O): en cada
# punto toma la coincidencia mas larga. Empates = otras posiciones igual de largas.
function Corridas($O, $J) {
    $pos = @{}
    for ($i = 0; $i -lt $O.Count; $i++) {
        $id = $O[$i].Id
        if (-not $pos.ContainsKey($id)) { $pos[$id] = [System.Collections.Generic.List[int]]::new() }
        $pos[$id].Add($i)
    }
    $runs = [System.Collections.Generic.List[object]]::new()
    # ⚠ PowerShell no distingue mayusculas: el indice no puede llamarse $j (pisaria $J).
    $q = 0
    while ($q -lt $J.Count) {
        $best = -1; $bestLen = 0; $empates = 0
        if ($pos.ContainsKey($J[$q].Id)) {
            foreach ($i in $pos[$J[$q].Id]) {
                $len = 0
                while ($q + $len -lt $J.Count -and $i + $len -lt $O.Count -and $O[$i + $len].Id -eq $J[$q + $len].Id) { $len++ }
                if ($len -gt $bestLen) { $best = $i; $bestLen = $len; $empates = 0 } elseif ($len -eq $bestLen) { $empates++ }
            }
        }
        if ($best -lt 0) { $runs.Add([pscustomobject]@{ J = $q; O = -1; N = 1; Empates = 0 }); $q++; continue }
        $runs.Add([pscustomobject]@{ J = $q; O = $best; N = $bestLen; Empates = $empates })
        $q += $bestLen
    }
    , $runs
}

function Inicio([string]$archivo) {
    [double](& $fp -v error -show_entries format=start_time -of csv=p=0 $archivo)
}

function KeyframesAbs([string]$archivo) {
    & $fp -v error -select_streams v:0 -show_entries packet=pts_time,flags -of csv=p=0 $archivo |
        Where-Object { ($_ -split ',')[1] -like '*K*' } |
        ForEach-Object { [double](($_ -split ',')[0]) } | Sort-Object
}

function Pistas([string]$archivo) {
    $tipos = & $fp -v error -show_entries stream=codec_type -of csv=p=0 $archivo
    $n = @{ video = 0; audio = 0; subtitle = 0 }
    foreach ($t in $tipos) {
        $t = $t.Trim()
        if ($n.ContainsKey($t)) { "$($t.Substring(0,1)):$($n[$t])"; $n[$t]++ }
    }
}

# Agrupa las corridas en tramos: una corrida sigue el mismo tramo si continua en
# el original justo despues de la anterior (contando los paquetes cambiados que
# quedaron en el medio). Los paquetes cambiados justo antes de una corrida nueva
# (el keyframe, si concat lo reescribe) son parte de ese tramo.
function Grupos($O, $J, $runs) {
    $grupos = [System.Collections.Generic.List[object]]::new()
    $g = $null; $pend = 0; $pendIni = -1
    foreach ($r in $runs) {
        if ($r.O -lt 0) { if ($pend -eq 0) { $pendIni = $r.J }; $pend++; continue }
        if ($null -ne $g -and $r.O -eq $g.OFin + $pend) {
            $g.OFin = $r.O + $r.N; $g.JFin = $r.J + $r.N; $g.Cambiados += $pend
        } else {
            if ($null -ne $g) { $grupos.Add($g) }
            $g = [pscustomobject]@{
                JIni = $(if ($pend) { $pendIni } else { $r.J }); JFin = $r.J + $r.N
                OIni = $r.O - $pend; OFin = $r.O + $r.N
                Corr = $O[$r.O].Pts - $J[$r.J].Pts; Cambiados = $pend; Empates = $r.Empates
            }
        }
        $pend = 0
    }
    if ($null -ne $g) { $grupos.Add($g) }
    , $grupos
}

# Informe de un archivo unido contra su original.
function Informe([string]$orig, [string]$unido, [string[]]$errores) {
    $avisos = @($errores | Where-Object { $_ -and $_.Trim() })
    "ffmpeg al unir: $($avisos.Count) avisos" + $(if ($avisos.Count) { ': ' + (($avisos | Select-Object -Unique -First 3) -join ' | ') } else { '' })
    $dec = @(& $ff -hide_banner -nostdin -v error -i $unido -map 0:v -map 0:a -f null - 2>&1 | ForEach-Object { "$_" } | Where-Object { $_.Trim() })
    "decodificar video y audio del unido: $($dec.Count) errores" + $(if ($dec.Count) { ': ' + (($dec | Select-Object -Unique -First 3) -join ' | ') } else { '' })
    & $fp -v error -show_entries 'format=start_time,duration:format_tags=title' -of compact $unido
    "pistas: " + ((& $fp -v error -show_entries 'stream=codec_type:stream_tags=language,title' -of compact=nk=0 $unido) -join ' / ')

    $corr = @{}
    foreach ($p in (Pistas $unido)) {
        if ($p.StartsWith('s')) {
            $s = Paquetes $unido $p
            "${p}: $($s.Count) subtitulos en " + (($s | ForEach-Object { "$(F $_.Pts)-$(F ($_.Pts + $_.Dur))" }) -join ', ')
            continue
        }
        $O = Paquetes $orig $p
        $J = Paquetes $unido $p
        $runs = Corridas $O $J
        $grupos = Grupos $O $J $runs
        $sin = @($runs | Where-Object { $_.O -lt 0 }).Count
        "${p}: $($J.Count) paquetes en $($grupos.Count) tramos" + $(if ($sin) { " · $sin paquetes NO idénticos al original" } else { ' · todos idénticos al original' })
        $lista = @()
        $prevFin = $null
        foreach ($g in $grupos) {
            $sub = $J.GetRange($g.JIni, $g.JFin - $g.JIni)
            $ini = ($sub | Measure-Object -Property Pts -Minimum).Minimum
            $fin = ($sub | ForEach-Object { $_.Pts + $_.Dur } | Measure-Object -Maximum).Maximum
            $union = if ($null -ne $prevFin) { ' · union: ' + $(if ($ini - $prevFin -ge -0.0005) { 'hueco ' } else { 'ENCIMA ' }) + (Ms ([math]::Abs($ini - $prevFin))) } else { '' }
            "   original desde el paquete $($g.OIni) (pts $(F $O[$g.OIni].Pts)) · $($g.JFin - $g.JIni) paquetes$(if ($g.Cambiados) { " ($($g.Cambiados) cambiados)" }) · en el unido $(F $ini)-$(F $fin) · corrimiento $(F $g.Corr 6)$(if ($g.Empates) { " · EMPATES $($g.Empates)" })$union"
            $lista += $g.Corr
            $prevFin = $fin
        }
        $corr[$p] = $lista
    }
    $v = $corr['v:0']
    foreach ($p in $corr.Keys | Where-Object { $_.StartsWith('a') } | Sort-Object) {
        $a = $corr[$p]
        if ($a.Count -ne $v.Count) { "sincronia ${p}: $($a.Count) tramos de audio contra $($v.Count) de video (no se comparan tramo a tramo)"; continue }
        $des = for ($k = 0; $k -lt $v.Count; $k++) { Ms ($v[$k] - $a[$k]) }
        "sincronia ${p} (video - audio) por tramo: " + ($des -join ' · ')
    }
    $cap = @(& $fp -v error -show_entries 'chapter=start_time,end_time:chapter_tags=title' -of csv=p=0 $unido)
    "capitulos: " + $(if ($cap.Count) { $cap -join ' | ' } else { '(ninguno)' })
}

# ---- medicion ----------------------------------------------------------------------

& {
    foreach ($n in 'm.mp4', 'u.mp4', 'm.mkv') {
        $orig = "$d\$n"
        $ext = [IO.Path]::GetExtension($n)
        $base = [IO.Path]::GetFileNameWithoutExtension($n)
        $ini = Inicio $orig
        $kfs = @(KeyframesAbs $orig)
        $tramos = TramosDe @($kfs | ForEach-Object { $_ - $ini })
        T "$n · inicio del archivo $(F $ini) · keyframes (absolutos) $(($kfs | ForEach-Object { F $_ }) -join ', ')"
        'tramos pedidos (relativos): ' + (($tramos | ForEach-Object { "$(F $_[0])-$(F $_[1])" }) -join ', ')

        # Cortes sueltos (como LosslessCutter) = los pedazos de A, con su propia sincronia.
        $piezas = @()
        $finPieza = @()
        $suma = 0.0
        for ($k = 0; $k -lt $tramos.Count; $k++) {
            $pieza = "$d\$base-pieza$($k + 1)$ext"
            & $ff -hide_banner -v error -y -ss $tramos[$k][0] -to $tramos[$k][1] -i $orig -map 0 -c copy -map_metadata 0 -map_chapters 0 -ignore_unknown -avoid_negative_ts make_zero $pieza
            $pv = Paquetes $pieza 'v:0'
            $span = ($pv | ForEach-Object { $_.Pts + $_.Dur } | Measure-Object -Maximum).Maximum - ($pv | Measure-Object -Property Pts -Minimum).Minimum
            $suma += $span
            $pa = Paquetes $pieza 'a:0'
            $Ov = Paquetes $orig 'v:0'; $Oa = Paquetes $orig 'a:0'
            $rv = (Corridas $Ov $pv)[0]; $ra = (Corridas $Oa $pa)[0]
            $sinc = ($Ov[$rv.O].Pts - $pv[$rv.J].Pts) - ($Oa[$ra.O].Pts - $pa[$ra.J].Pts)
            $va = & $fp -v error -show_entries stream=codec_type,start_time -of csv=p=0 $pieza
            # Fin del video y del audio de la pieza (sin los subtitulos, que pueden pasarse).
            $fin = (@($pv) + @($pa) | ForEach-Object { $_.Pts + $_.Dur } | Measure-Object -Maximum).Maximum
            $dur = [double](& $fp -v error -show_entries format=duration -of csv=p=0 $pieza)
            "pieza $($k + 1) (corte suelto $(F $tramos[$k][0])-$(F $tramos[$k][1])): video $(F $span) s · sincronia a:0 $(Ms $sinc) · duracion del archivo $(F $dur) · fin de video y audio $(F $fin) · inicio por pista: $($va -join ' ')"
            $piezas += $pieza
            $finPieza += $fin
        }
        "suma del video de los cortes sueltos: $(F $suma) s"

        # A) pedazos + concat, con y sin auto_convert (por defecto reescribe los keyframes
        # H.264 de MP4), y con duration = fin de video y audio de cada pieza.
        $variantes = @(
            @{ Nombre = 'A) pedazos + concat (por defecto)'; Opc = @(); Dur = $false; Sufijo = 'a' },
            @{ Nombre = 'A0) pedazos + concat -auto_convert 0'; Opc = @('-auto_convert', '0'); Dur = $false; Sufijo = 'a0' },
            @{ Nombre = 'A0d) pedazos + concat -auto_convert 0 + duration = fin de video y audio'; Opc = @('-auto_convert', '0'); Dur = $true; Sufijo = 'a0d' }
        )
        foreach ($var in $variantes) {
            $lineas = @('ffconcat version 1.0')
            for ($k = 0; $k -lt $piezas.Count; $k++) {
                $lineas += "file '" + ($piezas[$k] -replace '\\', '/') + "'"
                if ($var.Dur) { $lineas += "duration $(F $finPieza[$k] 6)" }
            }
            $lista = "$d\$base-lista-$($var.Sufijo).txt"
            ($lineas -join "`n") | Set-Content -Path $lista -NoNewline
            $unido = "$d\$base-unido-$($var.Sufijo)$ext"
            $err = & $ff -hide_banner -nostdin -v warning -y -f concat -safe 0 @($var.Opc) -i $lista -map 0 -c copy $unido 2>&1 | ForEach-Object { "$_" }
            T "$n · $($var.Nombre)"
            Informe $orig $unido $err
        }

        # B0) concat con inpoint (keyframe) y outpoint (fin pedido), en tiempos absolutos
        $lineas = @('ffconcat version 1.0')
        foreach ($t in $tramos) {
            $inAbs = $t[0] + $ini
            $kf = ($kfs | Where-Object { $_ -le $inAbs + 0.001 } | Select-Object -Last 1)
            $lineas += "file '" + ($orig -replace '\\', '/') + "'"
            $lineas += "inpoint $(F $kf 6)"
            $lineas += "outpoint $(F ($t[1] + $ini) 6)"
        }
        $listaB = "$d\$base-lista-b.txt"
        ($lineas -join "`n") | Set-Content -Path $listaB -NoNewline
        $unidoB = "$d\$base-unido-b$ext"
        $errB = & $ff -hide_banner -nostdin -v warning -y -f concat -safe 0 -auto_convert 0 -i $listaB -map 0 -c copy $unidoB 2>&1 | ForEach-Object { "$_" }
        T "$n · B0) concat -auto_convert 0 con inpoint/outpoint sobre el original"
        "lista: " + (($lineas | Select-Object -Skip 1) -join ' ; ')
        Informe $orig $unidoB $errB
    }
} *> $log

Remove-Item -Recurse -Force $d -ErrorAction SilentlyContinue
"Listo: $log"
