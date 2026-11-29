# Diagnostico (29/11/2026): por que la mutacion "progreso-al-reves" no fue
# detectada. Cuenta cuantas lineas out_time_us= da ffmpeg -progress al copiar
# la muestra de 10 s (como en Progreso_VaDeCeroAUnoSinRetroceder), con el
# periodo por defecto y con -stats_period 0.01.
#
# Uso: pwsh diagnostico\medir-progreso.ps1  (salida en diagnostico\logs\medir-progreso.txt)

$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$ff = Join-Path $raiz 'vendor\ffmpeg\ffmpeg.exe'
$d = Join-Path ([IO.Path]::GetTempPath()) 'videocut-medir-progreso'
if (Test-Path $d) { Remove-Item -Recurse -Force $d }
New-Item -ItemType Directory $d | Out-Null
$log = Join-Path $raiz 'diagnostico\logs\medir-progreso.txt'

& $ff -hide_banner -v error -y -f lavfi -i testsrc2=size=320x180:rate=30:duration=10 `
    -f lavfi -i sine=frequency=440:sample_rate=48000:duration=10 -map 0 -map 1 `
    -c:v libx264 -preset veryfast -g 60 -c:a aac "$d\m.mp4"

& {
    foreach ($periodo in @($null, '0.01')) {
        $extra = if ($periodo) { @('-stats_period', $periodo) } else { @() }
        "===== stats_period: $(if ($periodo) { $periodo } else { 'por defecto' })"
        $sw = [Diagnostics.Stopwatch]::StartNew()
        $lineas = & $ff -hide_banner -nostdin -y -ss 0 -to 10 -i "$d\m.mp4" -map 0 -c copy @extra -progress pipe:1 -nostats "$d\c.mp4" 2>$null
        "tardo: $($sw.ElapsedMilliseconds) ms"
        $t = $lineas | Where-Object { $_ -like 'out_time_us=*' }
        "lineas out_time_us: $($t.Count)"
        $t
    }
} *> $log

Remove-Item -Recurse -Force $d
"Listo: $log"
