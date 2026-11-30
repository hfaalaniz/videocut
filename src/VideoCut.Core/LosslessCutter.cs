using System.Globalization;

namespace VideoCut.Core;

/// <summary>Tramo a cortar, en segundos relativos al inicio del archivo.</summary>
public sealed record CutRequest(string Input, string Output, double Start, double End);

/// <summary>
/// Lo que se cortó de verdad, en la escala del archivo de origen. Sin
/// recodificar, el tramo arranca en el keyframe anterior (o igual) al inicio
/// pedido, y puede terminar unos cuadros después del fin pedido: los que se
/// muestran después pero hacen falta para decodificar los anteriores
/// (B-frames).
/// </summary>
/// <param name="ActualEnd">
/// Fin del último cuadro que se ve, medido sobre el archivo generado. Sin
/// pista de video, se toma la duración del archivo generado.
/// </param>
public sealed record CutResult(string Output, double ActualStart, double RequestedEnd, double ActualEnd)
{
    public double Duration => ActualEnd - ActualStart;
}

/// <summary>
/// Corte sin pérdida: copia los paquetes tal cual (-c copy) de TODAS las pistas,
/// con metadatos y capítulos. No recodifica nada.
/// </summary>
public sealed class LosslessCutter(FfmpegTools tools)
{
    /// <summary>Margen para considerar que un tiempo "cae" sobre un keyframe.</summary>
    internal const double Epsilon = 0.001;

    /// <summary>
    /// El keyframe donde arranca de verdad un corte sin pérdida pedido en
    /// <paramref name="start"/>: el último keyframe que no pasa de ese punto.
    /// </summary>
    public static double KeyframeAtOrBefore(IReadOnlyList<double> keyframes, double start)
    {
        var best = keyframes.Count > 0 ? Math.Min(keyframes[0], 0) : 0;
        foreach (var k in keyframes)
        {
            if (k <= start + Epsilon) best = k;
            else break;
        }
        return Math.Max(best, 0);
    }

    public async Task<CutResult> CutAsync(
        CutRequest request,
        IReadOnlyList<double> keyframes,
        IProgress<double>? progress = null,
        CancellationToken ct = default)
    {
        Validate(request);
        ct.ThrowIfCancellationRequested();

        // Sin keyframes (sin video) el corte cae donde se pidió.
        var actualStart = keyframes.Count > 0 ? KeyframeAtOrBefore(keyframes, request.Start) : request.Start;
        var total = request.End - actualStart;

        // El arranque: búsqueda gruesa de entrada CoarseSeek antes del keyframe
        // y recorte fino de salida en el DTS del keyframe (diagnostico/medir-ts.ps1).
        // - Con copia, ffmpeg recorta por DTS, no por pts: con B-frames el DTS
        //   del keyframe cae 67–100 ms antes que su pts, y un recorte en el pts
        //   lo dejaba afuera (TS y MPG salían sin video o desde el keyframe
        //   siguiente). Por eso el recorte va en el DTS, 0,5 ms antes por el
        //   redondeo a 6 decimales.
        // - La búsqueda de entrada sola no sirve: en MKV y TS, con B-frames,
        //   retrocede un GOP (E3.0b); en TS y MPG, sin índice, puede caer
        //   después. Lejos del keyframe, cae antes y el recorte fino decide.
        // - Los tiempos de salida son relativos a la búsqueda gruesa (ffmpeg
        //   corre los tiempos para que ese punto sea el 0), y los de entrada,
        //   relativos al inicio del archivo, como los de la app.
        var probe = new MediaProbe(tools);
        var source = await probe.ProbeAsync(request.Input, ct).ConfigureAwait(false);
        var dts = keyframes.Count > 0
            ? await probe.GetKeyframeDtsAsync(source, actualStart, ct).ConfigureAwait(false)
            : actualStart;
        var coarse = Math.Max(0, actualStart - CoarseSeek);
        var fine = dts - coarse - DtsMargin;

        // Se escribe en un archivo temporal junto al destino (con la misma
        // extensión, ffmpeg elige el formato por ella) y se renombra recién
        // cuando terminó bien: nunca queda un archivo a medias con el nombre
        // final, ni se pisa un archivo existente si el corte falla.
        var output = Path.GetFullPath(request.Output);
        var stem = Path.Combine(Path.GetDirectoryName(output)!, $"{Path.GetFileNameWithoutExtension(output)}.videocut-tmp");
        var temp = stem + Path.GetExtension(output);

        var args = new List<string>
        {
            "-hide_banner", "-nostdin", "-y",
            "-ss", Sec(coarse),
            "-i", request.Input,
        };
        // Desde el primer keyframe su DTS cae antes del 0 (en el TS, 46 ms) y
        // un recorte en 0 lo descartaba: antes de él no hay nada que recortar.
        if (fine > 0)
            args.AddRange(["-ss", Sec(fine)]);
        args.AddRange(
        [
            "-to", Sec(request.End - coarse),
            "-map", "0",
            "-c", "copy",
            "-map_metadata", "0",
            "-map_chapters", "0",
            "-ignore_unknown",
            "-avoid_negative_ts", "make_zero",
            "-progress", "pipe:1",
            "-nostats",
            temp,
        ]);

        void OnLine(string line)
        {
            if (progress is not null && ProgressMath.FromLine(line, total) is { } avance)
                progress.Report(avance);
        }

        try
        {
            var r = await ProcessRunner.RunAsync(tools.FfmpegPath, args, OnLine, ct).ConfigureAwait(false);
            if (r.ExitCode != 0)
                throw new FfmpegException($"ffmpeg no pudo cortar el video: {LastError(r.StdErr)}", r.StdErr);
            if (!File.Exists(temp) || new FileInfo(temp).Length == 0)
                throw new FfmpegException("ffmpeg terminó sin generar el archivo.", r.StdErr);

            File.Move(temp, output, overwrite: true);
        }
        catch
        {
            TryDelete(temp);
            throw;
        }

        var info = await probe.ProbeAsync(output, ct).ConfigureAwait(false);
        var span = await probe.GetVideoSpanAsync(info, ct).ConfigureAwait(false) ?? info.DurationSeconds;

        progress?.Report(1);
        return new CutResult(output, actualStart, request.End, Math.Round(actualStart + span, 6));
    }

    internal static void Validate(CutRequest r)
    {
        if (!File.Exists(r.Input))
            throw new FileNotFoundException("No existe el video de origen.", r.Input);
        if (string.Equals(Path.GetFullPath(r.Input), Path.GetFullPath(r.Output), StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("El archivo de salida no puede ser el mismo que el de origen.");
        if (string.IsNullOrEmpty(Path.GetExtension(r.Output)))
            throw new ArgumentException("El archivo de salida necesita una extensión (.mp4, .mkv, …).");
        if (r.Start < 0 || double.IsNaN(r.Start))
            throw new ArgumentOutOfRangeException(nameof(r.Start), "El inicio no puede ser negativo.");
        if (!(r.End > r.Start))
            throw new ArgumentOutOfRangeException(nameof(r.End), "El fin tiene que ser posterior al inicio.");
    }

    private static string Sec(double s) => s.ToString("0.######", CultureInfo.InvariantCulture);

    /// <summary>Cuánto antes del keyframe cae la búsqueda gruesa (ver CutAsync).</summary>
    internal const double CoarseSeek = 3.0;

    /// <summary>El recorte fino va este margen antes del DTS del keyframe (ver CutAsync).</summary>
    internal const double DtsMargin = 0.0005;

    private static string LastError(string stderr)
    {
        var lines = stderr.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        return lines.Length > 0 ? lines[^1] : "(sin detalle)";
    }

    private static void TryDelete(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }
}
