# Captura del splash en tema claro y oscuro (30/11/2026), para mirarlo.
#
# Lanza VideoCut con una carpeta de datos propia (no toca la del usuario), con
# el tema pedido en su config.json; espera la ventana del splash (por el PID de
# la app y su proporcion 480x260; no lee titulos) y, ya entrado el fundido,
# copia esa zona de la pantalla. Solo cierra la app que lanzo, por PID.
#
# Uso: pwsh diagnostico\humo\captura-splash.ps1   (antes: dotnet build src\VideoCut.App)
# Salida: diagnostico\logs\splash-claro.png y splash-oscuro.png

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class VentanasDeLaApp
{
    private delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc callback, IntPtr lParam);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }

    public static List<Rect> Visibles(uint pid)
    {
        var lista = new List<Rect>();
        EnumProc callback = (hwnd, l) =>
        {
            uint dueno;
            GetWindowThreadProcessId(hwnd, out dueno);
            Rect r;
            if (dueno == pid && IsWindowVisible(hwnd) && GetWindowRect(hwnd, out r) && r.Right > r.Left) lista.Add(r);
            return true;
        };
        EnumWindows(callback, IntPtr.Zero);
        GC.KeepAlive(callback);
        return lista;
    }
}
'@

$raiz = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$exe = Join-Path $raiz 'src\VideoCut.App\bin\Debug\net10.0-windows\VideoCut.exe'
$logs = Join-Path $raiz 'diagnostico\logs'

foreach ($tema in @(@{ Nombre = 'claro'; Valor = 'light' }, @{ Nombre = 'oscuro'; Valor = 'dark' })) {
    $datos = Join-Path ([IO.Path]::GetTempPath()) "videocut-captura-splash-$PID-$($tema.Nombre)"
    New-Item -ItemType Directory -Force $datos | Out-Null
    Set-Content -Path (Join-Path $datos 'config.json') -Value "{ `"theme`": `"$($tema.Valor)`" }"
    $info = [Diagnostics.ProcessStartInfo]::new($exe)
    $info.Environment['VIDEOCUT_DATOS'] = $datos
    $info.UseShellExecute = $false
    $app = [Diagnostics.Process]::Start($info)
    try {
        $splash = $null
        $hasta = (Get-Date).AddSeconds(15)
        while ((Get-Date) -lt $hasta -and $null -eq $splash) {
            # La sombra de CS_DROPSHADOW es otra ventana un poco mas grande: el splash es la menor.
            $splash = [VentanasDeLaApp]::Visibles([uint32]$app.Id) |
                Where-Object { $r = ($_.Right - $_.Left) / ($_.Bottom - $_.Top); $r -gt 1.75 -and $r -lt 1.95 } |
                Sort-Object { ($_.Right - $_.Left) * ($_.Bottom - $_.Top) } | Select-Object -First 1
            if ($null -eq $splash) { Start-Sleep -Milliseconds 50 }
        }
        if ($null -eq $splash) { "${tema.Nombre}: no aparecio el splash"; continue }
        Start-Sleep -Milliseconds 350   # que termine el fundido de entrada
        $w = $splash.Right - $splash.Left; $h = $splash.Bottom - $splash.Top
        $bmp = [System.Drawing.Bitmap]::new($w, $h)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.CopyFromScreen($splash.Left, $splash.Top, 0, 0, [System.Drawing.Size]::new($w, $h))
        $g.Dispose()
        $salida = Join-Path $logs "splash-$($tema.Nombre).png"
        $bmp.Save($salida, [System.Drawing.Imaging.ImageFormat]::Png)
        $bmp.Dispose()
        "$($tema.Nombre): ${w}x${h} -> $salida"
    } finally {
        if (-not $app.HasExited) { & taskkill /PID $app.Id /T /F | Out-Null }
        Start-Sleep -Milliseconds 800
        Remove-Item -Recurse -Force $datos -ErrorAction SilentlyContinue
    }
}
