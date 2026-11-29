namespace VideoCut.Core;

public enum StreamKind { Video, Audio, Subtitle, Data, Attachment, Other }

/// <summary>Una pista del archivo, como la describe ffprobe.</summary>
public sealed record MediaStream(
    int Index,
    StreamKind Kind,
    string Codec,
    string? Language,
    string? Title,
    bool IsDefault,
    bool IsAttachedPicture,
    int? Width,
    int? Height,
    double? FrameRate,
    int? Rotation,
    int? Channels,
    int? SampleRate,
    // Inicio de la pista en la escala del archivo (sin restar el inicio del archivo).
    double? StartTimeSeconds);

public sealed record MediaInfo(
    string Path,
    string FormatName,
    double DurationSeconds,
    // Inicio del archivo (start_time). ffmpeg mide -ss y -to desde acá, y la
    // app trabaja siempre con tiempos relativos a este punto.
    double StartTimeSeconds,
    string? Title,
    int ChapterCount,
    IReadOnlyList<MediaStream> Streams)
{
    /// <summary>La pista de video principal (no la tapa/carátula), o null.</summary>
    public MediaStream? MainVideo =>
        Streams.FirstOrDefault(s => s.Kind == StreamKind.Video && !s.IsAttachedPicture);
}
