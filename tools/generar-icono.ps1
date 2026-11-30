# Arma el icono de la app (src\VideoCut.App\Recursos\videocut.ico) a partir de
# los SVG de la misma carpeta: videocut-chico.svg para 16-24 px y videocut.svg
# para el resto.
#
# Los SVG los dibuja Edge (headless, perfil propio y temporal): una sola pagina
# con todas las medidas una al lado de la otra, fondo transparente, escala 1.
# Cada medida se recorta con System.Drawing y se guarda como PNG dentro del
# .ico (Windows lee PNG dentro de un .ico desde Vista).
#
# Uso:  pwsh tools\generar-icono.ps1
#       (tambien deja diagnostico\logs\icono-medidas.png para mirarlo)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$raiz = Split-Path -Parent $PSScriptRoot
$recursos = Join-Path $raiz 'src\VideoCut.App\Recursos'
$svgGrande = Join-Path $recursos 'videocut.svg'
$svgChico = Join-Path $recursos 'videocut-chico.svg'
$ico = Join-Path $recursos 'videocut.ico'
$vista = Join-Path $raiz 'diagnostico\logs\icono-medidas.png'

$medidas = 16, 20, 24, 32, 40, 48, 64, 128, 256
$separacion = 8

$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
    Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw 'No se encontro Microsoft Edge (msedge.exe): hace falta para dibujar los SVG.' }

# Cierra los Edge de este perfil temporal. Una pasada no alcanza: Edge sigue
# arrancando procesos auxiliares un rato (medido: quedaban 14 despues de una), y
# los cerrados tardan en desaparecer de la lista (medido: mas de 10 s).
function Stop-EdgePropio([string]$carpeta) {
    for ($i = 0; $i -lt 60; $i++) {
        $propios = @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like "*$carpeta*" })
        if ($propios.Count -eq 0) { return }
        $propios | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
        Start-Sleep -Milliseconds 500
    }
    Write-Warning "Quedaron procesos de Edge del perfil $carpeta."
}

# Pone (o reemplaza) una entrada binaria en un .resx, con el formato del
# disenador de WinForms. Si el .resx no existe, lo crea con la cabecera estandar.
function Set-ResxDato([string]$ruta, [string]$nombre, [string]$tipo, [byte[]]$bytes) {
    if (-not (Test-Path $ruta)) {
        $vacio = @'
<?xml version="1.0" encoding="utf-8"?>
<root>
  <resheader name="resmimetype">
    <value>text/microsoft-resx</value>
  </resheader>
  <resheader name="version">
    <value>2.0</value>
  </resheader>
  <resheader name="reader">
    <value>System.Resources.ResXResourceReader, System.Windows.Forms, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089</value>
  </resheader>
  <resheader name="writer">
    <value>System.Resources.ResXResourceWriter, System.Windows.Forms, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089</value>
  </resheader>
</root>
'@
        [IO.File]::WriteAllText($ruta, $vacio.Replace("`r`n", "`n").Replace("`n", "`r`n"), [Text.UTF8Encoding]::new($true))
    }
    $xml = [xml]::new()
    $xml.PreserveWhitespace = $true
    $xml.Load($ruta)
    $dato = $xml.root.SelectSingleNode("data[@name='$nombre']")
    if ($null -eq $dato) {
        $dato = $xml.CreateElement('data')
        $dato.SetAttribute('name', $nombre)
        $xml.root.AppendChild($xml.CreateTextNode('  ')) | Out-Null
        $xml.root.AppendChild($dato) | Out-Null
        $xml.root.AppendChild($xml.CreateTextNode("`r`n")) | Out-Null
    }
    $dato.SetAttribute('type', $tipo)
    $dato.SetAttribute('mimetype', 'application/x-microsoft.net.object.bytearray.base64')
    $dato.InnerXml = ''
    $valor = $xml.CreateElement('value')
    $valor.InnerText = [Convert]::ToBase64String($bytes)
    $dato.AppendChild($valor) | Out-Null
    $xml.Save($ruta)
}

$temp = Join-Path ([IO.Path]::GetTempPath()) "videocut-icono-$PID"
New-Item -ItemType Directory -Force $temp | Out-Null
try {
    # Pagina con todas las medidas en fila, arriba a la izquierda.
    $x = 0
    $lugares = @()
    $imgs = foreach ($m in $medidas) {
        $svg = if ($m -le 24) { $svgChico } else { $svgGrande }
        $url = 'file:///' + ($svg -replace '\\', '/')
        $lugares += [pscustomobject]@{ Medida = $m; X = $x }
        "<img src=`"$url`" width=`"$m`" height=`"$m`" style=`"position:absolute;left:${x}px;top:0`">"
        $x += $m + $separacion
    }
    $ancho = $x
    $alto = ($medidas | Measure-Object -Maximum).Maximum
    $html = Join-Path $temp 'medidas.html'
    Set-Content -Path $html -Encoding utf8 -Value "<!doctype html><html><head><meta charset=`"utf-8`"><style>html,body{margin:0;background:transparent;overflow:hidden}</style></head><body>$($imgs -join '')</body></html>"

    $captura = Join-Path $temp 'medidas.png'
    $argumentos = @(
        '--headless', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
        '--force-device-scale-factor=1', '--default-background-color=00000000',
        "--user-data-dir=$(Join-Path $temp 'perfil')",
        "--window-size=$ancho,$alto", "--screenshot=$captura",
        ('file:///' + ($html -replace '\\', '/'))
    )
    # Edge escribe la captura pero a veces no termina (medido el 29/11/2026), y sus
    # procesos se desprenden del padre: se espera la captura completa y despues se
    # cierran SOLO los procesos de este perfil temporal (por su linea de comandos).
    $p = Start-Process -FilePath $edge -ArgumentList $argumentos -PassThru -WindowStyle Hidden
    $hasta = (Get-Date).AddSeconds(60)
    $tamanio = -1
    while ((Get-Date) -lt $hasta) {
        Start-Sleep -Milliseconds 500
        if (Test-Path $captura) {
            $ahora = (Get-Item $captura).Length
            if ($ahora -gt 0 -and $ahora -eq $tamanio) { break }
            $tamanio = $ahora
        } elseif ($p.HasExited) { break }
    }
    Stop-EdgePropio $temp
    if (-not (Test-Path $captura) -or (Get-Item $captura).Length -eq 0) { throw 'Edge no genero la captura en 60 s.' }

    $hoja = [System.Drawing.Bitmap]::new($captura)
    try {
        if ($hoja.Width -lt $ancho -or $hoja.Height -lt $alto) {
            throw "La captura mide $($hoja.Width)x$($hoja.Height) y se esperaba ${ancho}x${alto} (¿escala de pantalla?)."
        }
        # El fondo tiene que ser transparente: la esquina de abajo entre medidas.
        $fondo = $hoja.GetPixel($lugares[0].X + 2, $alto - 2)
        if ($fondo.A -ne 0) { throw "El fondo de la captura no es transparente (alfa $($fondo.A))." }

        $pngs = foreach ($l in $lugares) {
            $rect = [System.Drawing.Rectangle]::new($l.X, 0, $l.Medida, $l.Medida)
            $recorte = $hoja.Clone($rect, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
            try {
                $ms = [IO.MemoryStream]::new()
                $recorte.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
                [pscustomobject]@{ Medida = $l.Medida; Bytes = $ms.ToArray() }
            } finally { $recorte.Dispose() }
        }
        New-Item -ItemType Directory -Force (Split-Path $vista) | Out-Null
        $hoja.Save($vista, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally { $hoja.Dispose() }

    # .ico: cabecera (6 bytes), una entrada de 16 bytes por medida, y los PNG.
    $ms = [IO.MemoryStream]::new()
    $w = [IO.BinaryWriter]::new($ms)
    $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$pngs.Count)
    $offset = 6 + 16 * $pngs.Count
    foreach ($p in $pngs) {
        $lado = if ($p.Medida -ge 256) { 0 } else { $p.Medida }   # 0 = 256
        $w.Write([byte]$lado); $w.Write([byte]$lado)
        $w.Write([byte]0); $w.Write([byte]0)                      # sin paleta, reservado
        $w.Write([uint16]1); $w.Write([uint16]32)                  # planos, bits por pixel
        $w.Write([uint32]$p.Bytes.Length); $w.Write([uint32]$offset)
        $offset += $p.Bytes.Length
    }
    foreach ($p in $pngs) { $w.Write($p.Bytes) }
    $w.Flush()
    [IO.File]::WriteAllBytes($ico, $ms.ToArray())

    # La imagen del splash (256 px: se ve nitida tambien con la pantalla al 150 %).
    $png256 = ($pngs | Where-Object Medida -eq 256).Bytes
    [IO.File]::WriteAllBytes((Join-Path $recursos 'videocut-256.png'), $png256)

    # El icono de las ventanas va por los .resx, como lo guarda el disenador de
    # Visual Studio. Solo se tocan estas entradas; lo demas del .resx queda.
    $app = Join-Path $raiz 'src\VideoCut.App'
    $bytesIco = [IO.File]::ReadAllBytes($ico)
    Set-ResxDato (Join-Path $app 'MainForm.resx') '$this.Icon' 'System.Drawing.Icon, System.Drawing' $bytesIco
    Set-ResxDato (Join-Path $app 'SplashForm.resx') '$this.Icon' 'System.Drawing.Icon, System.Drawing' $bytesIco
    Set-ResxDato (Join-Path $app 'SplashForm.resx') 'pictureIcono.Image' 'System.Drawing.Bitmap, System.Drawing' $png256

    "Listo: $ico ($([math]::Round((Get-Item $ico).Length / 1KB, 1)) KB, medidas $($medidas -join ', '))"
    "Tambien: Recursos\videocut-256.png, MainForm.resx y SplashForm.resx"
    "Vista: $vista"
} finally {
    Stop-EdgePropio $temp
    Remove-Item -Recurse -Force $temp -ErrorAction SilentlyContinue
}
