using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace VideoCut.Core;

/// <summary>La copia de vista previa y cuánto quedaron corridos sus cuadros.</summary>
/// <param name="TimeOffset">
/// Tiempo de un cuadro en la copia (absoluto, como lo usa el reproductor) menos
/// el tiempo del mismo cuadro en el original (relativo al inicio del archivo,
/// como lo usa la app). Es constante para todos los cuadros (medido el
/// 29/11/2026: variación menor a 1 ms).
/// </param>
public sealed record PreviewResult(string Path, double TimeOffset);

/// <summary>
/// Copia liviana SOLO PARA MIRAR los videos que el reproductor (Chromium) no
/// puede mostrar: H.264 a 540p como máximo, un keyframe cada 0,5 s (para saltar
/// fluido) y el primer audio. Nunca se exporta desde acá: el corte siempre
/// sale del original.
///
/// Al recodificar, ffmpeg corre los cuadros unos milisegundos (depende del
/// códec y del archivo; -copyts -start_at_zero no lo evita). Por eso el
/// desfase no se supone: se mide en cada copia (PreviewResult.TimeOffset).
/// </summary>
public sealed class PreviewProxy(FfmpegTools tools)
{
    public const int MaxHeight = 540;
    public const double KeyframeEvery = 0.5;

    /// <summary>Cuántas copias se guardan como máximo (las más recientes).</summary>
    public const int KeepLatest = 10;

    /// <summary>
    /// Nombre de la copia: depende de la ruta, el tamaño y la fecha del
    /// original, así un archivo cambiado no reutiliza una copia vieja.
    /// </summary>
    public static string CacheName(string path)
    {
        var fi = new FileInfo(path);
        var clave = $"{Path.GetFullPath(path).ToUpperInvariant()}|{fi.Length}|{fi.LastWriteTimeUtc.Ticks}";
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(clave));
        return Convert.ToHexStringLower(hash.AsSpan(0, 10)) + ".mp4";
    }

    /// <summary>
    /// Devuelve la copia (haciéndola si no existe; si ya existe la reutiliza y
    /// la marca como usada ahora) y su desfase medido.
    /// </summary>
    public async Task<PreviewResult> CreateAsync(MediaInfo info, string cacheFolder, IProgress<double>? progress = null, CancellationToken ct = default)
    {
        ct.ThrowIfCancellationRequested();
        if (info.MainVideo is null)
            throw new ArgumentException("El archivo no tiene una pista de video.");

        Directory.CreateDirectory(cacheFolder);
        var output = Path.Combine(cacheFolder, CacheName(info.Path));
        if (File.Exists(output) && new FileInfo(output).Length > 0)
        {
            File.SetLastWriteTimeUtc(output, DateTime.UtcNow);
        }
        else
        {
            await EncodeAsync(info, output, progress, ct).ConfigureAwait(false);
        }

        var offset = await MeasureOffsetAsync(info, output, ct).ConfigureAwait(false);
        progress?.Report(1);
        return new PreviewResult(output, offset);
    }

    /// <summary>Primer cuadro de la copia (absoluto) menos primer cuadro del original (relativo).</summary>
    private async Task<double> MeasureOffsetAsync(MediaInfo original, string copyPath, CancellationToken ct)
    {
        var probe = new MediaProbe(tools);
        var copy = await probe.ProbeAsync(copyPath, ct).ConfigureAwait(false);
        var enCopia = await FirstFrameAbsoluteAsync(probe, copy, ct).ConfigureAwait(false);
        var enOriginal = await FirstFrameAbsoluteAsync(probe, original, ct).ConfigureAwait(false) - original.StartTimeSeconds;
        return Math.Round(enCopia - enOriginal, 6);
    }

    private static async Task<double> FirstFrameAbsoluteAsync(MediaProbe probe, MediaInfo info, CancellationToken ct)
    {
        if (info.MainVideo?.StartTimeSeconds is { } inicio) return inicio;
        // Sin start_time en la pista: el primer keyframe (relativo) + el inicio del archivo.
        var kf = await probe.GetKeyframesAsync(info, ct).ConfigureAwait(false);
        return (kf.Count > 0 ? kf[0] : 0) + info.StartTimeSeconds;
    }

    private async Task EncodeAsync(MediaInfo info, string output, IProgress<double>? progress, CancellationToken ct)
    {
        var video = info.MainVideo!;
        var cacheFolder = Path.GetDirectoryName(output)!;

        var temp = Path.Combine(cacheFolder, Path.GetFileNameWithoutExtension(output) + ".videocut-tmp.mp4");
        var audio = info.Streams.FirstOrDefault(s => s.Kind == StreamKind.Audio);
        var total = info.DurationSeconds;

        var args = new List<string>
        {
            "-hide_banner", "-nostdin", "-y",
            "-i", info.Path,
            "-map", "0:" + video.Index.ToString(CultureInfo.InvariantCulture),
        };
        if (audio is not null) args.AddRange(["-map", "0:" + audio.Index.ToString(CultureInfo.InvariantCulture)]);
        args.AddRange(
        [
            "-sn", "-dn",
            // Alto par (yuv420p lo exige), como máximo 540; el ancho sigue la proporción.
            "-vf", $"scale=-2:'min({MaxHeight},trunc(ih/2)*2)'",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p",
            "-force_key_frames", $"expr:gte(t,n_forced*{KeyframeEvery.ToString(CultureInfo.InvariantCulture)})",
            // Los cuadros quedan en sus tiempos: sin duplicar ni descartar.
            "-fps_mode", "passthrough",
        ]);
        if (audio is not null) args.AddRange(["-c:a", "aac", "-b:a", "128k", "-ac", "2"]);
        args.AddRange(["-movflags", "+faststart", "-progress", "pipe:1", "-nostats", temp]);

        void OnLine(string line)
        {
            if (progress is not null && ProgressMath.FromLine(line, total) is { } avance)
                progress.Report(avance);
        }

        try
        {
            var r = await ProcessRunner.RunAsync(tools.FfmpegPath, args, OnLine, ct).ConfigureAwait(false);
            if (r.ExitCode != 0)
                throw new FfmpegException($"No se pudo preparar la vista previa: {LastLine(r.StdErr)}", r.StdErr);
            if (!File.Exists(temp) || new FileInfo(temp).Length == 0)
                throw new FfmpegException("ffmpeg terminó sin generar la vista previa.", r.StdErr);
            File.Move(temp, output, overwrite: true);
        }
        catch
        {
            try { if (File.Exists(temp)) File.Delete(temp); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            throw;
        }
    }

    /// <summary>
    /// Deja solo las <paramref name="keep"/> copias más recientes (y nunca borra
    /// <paramref name="inUse"/>). Lo que no se puede borrar se deja.
    /// </summary>
    public static void Prune(string cacheFolder, int keep = KeepLatest, string? inUse = null)
    {
        if (!Directory.Exists(cacheFolder)) return;
        var copias = new DirectoryInfo(cacheFolder).GetFiles("*.mp4")
            .Where(f => !f.Name.Contains(".videocut-tmp", StringComparison.Ordinal))
            .OrderByDescending(f => f.LastWriteTimeUtc)
            .ToList();
        foreach (var f in copias.Skip(keep))
        {
            if (inUse is not null && string.Equals(f.FullName, Path.GetFullPath(inUse), StringComparison.OrdinalIgnoreCase)) continue;
            try { f.Delete(); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }

    private static string LastLine(string text)
    {
        var lines = text.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        return lines.Length > 0 ? lines[^1] : "(sin detalle)";
    }
}
