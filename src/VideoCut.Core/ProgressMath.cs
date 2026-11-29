using System.Globalization;

namespace VideoCut.Core;

/// <summary>Convierte las líneas de "ffmpeg -progress" en un avance de 0 a 1.</summary>
internal static class ProgressMath
{
    /// <summary>
    /// Avance que indica una línea de -progress para un trabajo de
    /// <paramref name="totalSeconds"/> segundos, o null si la línea no lo dice
    /// (otra clave, "N/A", total no positivo).
    /// </summary>
    public static double? FromLine(string line, double totalSeconds)
    {
        const string clave = "out_time_us=";
        if (totalSeconds <= 0 || !line.StartsWith(clave, StringComparison.Ordinal)) return null;
        if (!long.TryParse(line.AsSpan(clave.Length), NumberStyles.Integer, CultureInfo.InvariantCulture, out var us))
            return null;
        return Math.Clamp(us / 1_000_000.0 / totalSeconds, 0, 1);
    }
}
