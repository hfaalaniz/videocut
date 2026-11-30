# Vigia de ventanas para la prueba de humo (splash, 30/11/2026).
#
# Desde CDP no se ven las ventanas de WinForms: este vigia lista, cada 100 ms,
# el tamanio de las ventanas de primer nivel VISIBLES de UN proceso (la app que
# lanzo el humo). Solo de ese PID, y sin leer titulos: nada de otros programas.
#
# Protocolo (stdin/stdout): escribe "listo" cuando termino de compilar; lee el
# PID de la app en una linea; despues escribe "<ms> <ancho>x<alto>;..." por
# muestra, hasta -Segundos o hasta que el proceso termina.
#
# Uso (lo lanza diagnostico/humo/humo-e2.mjs): pwsh -File ventanas.ps1 -Segundos 40

param([double]$Segundos = 30)
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class VentanasDeUnProceso
{
    private delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc callback, IntPtr lParam);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
    [StructLayout(LayoutKind.Sequential)] private struct Rect { public int Left, Top, Right, Bottom; }

    public static string Visibles(uint pid)
    {
        var lista = new List<string>();
        EnumProc callback = (hwnd, l) =>
        {
            uint dueno;
            GetWindowThreadProcessId(hwnd, out dueno);
            if (dueno != pid || !IsWindowVisible(hwnd)) return true;
            Rect r;
            if (GetWindowRect(hwnd, out r) && r.Right > r.Left && r.Bottom > r.Top)
                lista.Add((r.Right - r.Left) + "x" + (r.Bottom - r.Top));
            return true;
        };
        EnumWindows(callback, IntPtr.Zero);
        GC.KeepAlive(callback);
        return string.Join(";", lista);
    }
}
'@

[Console]::Out.WriteLine('listo')
[Console]::Out.Flush()
$linea = [Console]::In.ReadLine()
if (-not $linea) { exit 0 }
$pidApp = [uint32]$linea.Trim()

$reloj = [Diagnostics.Stopwatch]::StartNew()
while ($reloj.Elapsed.TotalSeconds -lt $Segundos) {
    if (-not (Get-Process -Id $pidApp -ErrorAction SilentlyContinue)) { break }
    [Console]::Out.WriteLine("$([int]$reloj.ElapsedMilliseconds) $([VentanasDeUnProceso]::Visibles($pidApp))")
    [Console]::Out.Flush()
    Start-Sleep -Milliseconds 100
}
