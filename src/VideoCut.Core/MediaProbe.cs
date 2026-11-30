using System.Globalization;
using System.Text.Json;

namespace VideoCut.Core;

/// <summary>Lee pistas, duración y keyframes con ffprobe.</summary>
public sealed class MediaProbe(FfmpegTools tools)
{
    public async Task<MediaInfo> ProbeAsync(string path, CancellationToken ct = default)
    {
        var r = await ProcessRunner.RunAsync(tools.FfprobePath,
        [
            "-v", "error", "-print_format", "json",
            "-show_format", "-show_streams", "-show_chapters",
            path,
        ], null, ct).ConfigureAwait(false);

        if (r.ExitCode != 0)
            throw new FfmpegException($"No se pudo leer el archivo: {FirstLine(r.StdErr)}", r.StdErr);

        return Parse(path, r.StdOut);
    }

    /// <summary>
    /// Tiempos de los keyframes de la pista de video principal, en segundos
    /// relativos al inicio del archivo y ordenados. Lee solo los paquetes, sin
    /// decodificar: es rápido. Sin pista de video devuelve una lista vacía.
    /// </summary>
    public async Task<IReadOnlyList<double>> GetKeyframesAsync(MediaInfo info, CancellationToken ct = default)
    {
        if (info.MainVideo is not { } video) return [];

        var r = await ProcessRunner.RunAsync(tools.FfprobePath,
        [
            "-v", "error",
            "-select_streams", video.Index.ToString(CultureInfo.InvariantCulture),
            "-show_entries", "packet=pts_time,flags",
            "-of", "csv=p=0",
            info.Path,
        ], null, ct).ConfigureAwait(false);

        if (r.ExitCode != 0)
            throw new FfmpegException($"No se pudieron leer los keyframes: {FirstLine(r.StdErr)}", r.StdErr);

        var list = new List<double>();
        foreach (var raw in r.StdOut.Split('\n'))
        {
            var line = raw.Trim();
            if (line.Length == 0) continue;
            var parts = line.Split(',');
            if (parts.Length < 2 || !parts[1].Contains('K')) continue;
            if (double.TryParse(parts[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var t))
                list.Add(Math.Round(t - info.StartTimeSeconds, 6));
        }
        list.Sort();
        return list;
    }

    /// <summary>
    /// DTS del keyframe que se muestra en <paramref name="keyframe"/> (segundos
    /// relativos al inicio del archivo, como los da <see cref="GetKeyframesAsync"/>),
    /// también relativo. Con B-frames cae antes que el pts. Lee solo los
    /// paquetes de ±1 s alrededor. Si el paquete no trae DTS (algunos MKV) o no
    /// aparece, devuelve el mismo <paramref name="keyframe"/>.
    /// </summary>
    public async Task<double> GetKeyframeDtsAsync(MediaInfo info, double keyframe, CancellationToken ct = default)
    {
        if (info.MainVideo is not { } video) return keyframe;

        var abs = keyframe + info.StartTimeSeconds;
        var r = await ProcessRunner.RunAsync(tools.FfprobePath,
        [
            "-v", "error",
            "-select_streams", video.Index.ToString(CultureInfo.InvariantCulture),
            "-read_intervals", $"{Sec(Math.Max(0, abs - 1))}%{Sec(abs + 1)}",
            "-show_entries", "packet=pts_time,dts_time,flags",
            "-of", "csv=p=0",
            info.Path,
        ], null, ct).ConfigureAwait(false);

        if (r.ExitCode != 0)
            throw new FfmpegException($"No se pudo leer el keyframe: {FirstLine(r.StdErr)}", r.StdErr);

        foreach (var raw in r.StdOut.Split('\n'))
        {
            var parts = raw.Trim().Split(',');
            if (parts.Length < 3 || !parts[2].Contains('K') ||
                !double.TryParse(parts[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var pts) ||
                Math.Abs(Math.Round(pts - info.StartTimeSeconds, 6) - keyframe) > 0.0005)
                continue;
            return double.TryParse(parts[1], NumberStyles.Float, CultureInfo.InvariantCulture, out var dts)
                ? Math.Round(dts - info.StartTimeSeconds, 6)
                : keyframe;
        }
        return keyframe;
    }

    private static string Sec(double s) => s.ToString("0.######", CultureInfo.InvariantCulture);

    /// <summary>
    /// Cuánto tiempo se ve video en el archivo: desde el primer cuadro hasta el
    /// final del último (su pts + su duración), en segundos. Lee solo los
    /// paquetes. Null si no hay pista de video o no trae tiempos.
    /// </summary>
    public async Task<double?> GetVideoSpanAsync(MediaInfo info, CancellationToken ct = default)
    {
        if (info.MainVideo is not { } video) return null;

        var r = await ProcessRunner.RunAsync(tools.FfprobePath,
        [
            "-v", "error",
            "-select_streams", video.Index.ToString(CultureInfo.InvariantCulture),
            "-show_entries", "packet=pts_time,duration_time",
            "-of", "csv=p=0",
            info.Path,
        ], null, ct).ConfigureAwait(false);

        if (r.ExitCode != 0)
            throw new FfmpegException($"No se pudieron leer los cuadros: {FirstLine(r.StdErr)}", r.StdErr);

        double? first = null, end = null;
        foreach (var raw in r.StdOut.Split('\n'))
        {
            var parts = raw.Trim().Split(',');
            if (parts.Length < 2 ||
                !double.TryParse(parts[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var pts))
                continue;
            var dur = double.TryParse(parts[1], NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? d : 0;
            first = first is null ? pts : Math.Min(first.Value, pts);
            end = end is null ? pts + dur : Math.Max(end.Value, pts + dur);
        }
        return first is null ? null : Math.Round(end!.Value - first.Value, 6);
    }

    internal static MediaInfo Parse(string path, string json)
    {
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;

        var format = root.GetProperty("format");
        var streams = new List<MediaStream>();
        if (root.TryGetProperty("streams", out var arr))
        {
            foreach (var s in arr.EnumerateArray())
                streams.Add(ParseStream(s));
        }

        var chapters = root.TryGetProperty("chapters", out var ch) ? ch.GetArrayLength() : 0;

        return new MediaInfo(
            path,
            Str(format, "format_name") ?? "",
            Num(format, "duration") ?? 0,
            Num(format, "start_time") ?? 0,
            Tag(format, "title"),
            chapters,
            streams);
    }

    private static MediaStream ParseStream(JsonElement s)
    {
        var kind = Str(s, "codec_type") switch
        {
            "video" => StreamKind.Video,
            "audio" => StreamKind.Audio,
            "subtitle" => StreamKind.Subtitle,
            "data" => StreamKind.Data,
            "attachment" => StreamKind.Attachment,
            _ => StreamKind.Other,
        };

        bool Disp(string name) =>
            s.TryGetProperty("disposition", out var d) && d.TryGetProperty(name, out var v) && v.GetInt32() == 1;

        int? rotation = null;
        if (s.TryGetProperty("side_data_list", out var sd))
        {
            foreach (var item in sd.EnumerateArray())
                if (item.TryGetProperty("rotation", out var rot) && rot.TryGetDouble(out var deg))
                    rotation = (int)Math.Round(deg);
        }
        if (rotation is null && Tag(s, "rotate") is { } rotTag &&
            int.TryParse(rotTag, NumberStyles.Integer, CultureInfo.InvariantCulture, out var rt))
            rotation = rt;

        return new MediaStream(
            Index: s.GetProperty("index").GetInt32(),
            Kind: kind,
            Codec: Str(s, "codec_name") ?? "",
            Language: Tag(s, "language"),
            Title: Tag(s, "title"),
            IsDefault: Disp("default"),
            IsAttachedPicture: Disp("attached_pic"),
            Width: Int(s, "width"),
            Height: Int(s, "height"),
            FrameRate: kind == StreamKind.Video ? Rate(Str(s, "avg_frame_rate")) ?? Rate(Str(s, "r_frame_rate")) : null,
            Rotation: rotation,
            Channels: Int(s, "channels"),
            SampleRate: Str(s, "sample_rate") is { } sr && int.TryParse(sr, CultureInfo.InvariantCulture, out var srv) ? srv : null,
            StartTimeSeconds: Num(s, "start_time"));
    }

    private static string? Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    private static int? Int(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetInt32() : null;

    private static double? Num(JsonElement e, string name) =>
        Str(e, name) is { } s && double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? d : null;

    private static string? Tag(JsonElement e, string name)
    {
        if (!e.TryGetProperty("tags", out var tags)) return null;
        foreach (var t in tags.EnumerateObject())
            if (string.Equals(t.Name, name, StringComparison.OrdinalIgnoreCase))
                return t.Value.GetString();
        return null;
    }

    private static double? Rate(string? r)
    {
        if (r is null) return null;
        var p = r.Split('/');
        if (p.Length == 2 &&
            double.TryParse(p[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var n) &&
            double.TryParse(p[1], NumberStyles.Float, CultureInfo.InvariantCulture, out var d) && d != 0 && n != 0)
            return n / d;
        return null;
    }

    internal static string FirstLine(string text)
    {
        foreach (var l in text.Split('\n'))
            if (l.Trim().Length > 0) return l.Trim();
        return "(sin detalle)";
    }
}
