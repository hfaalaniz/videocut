using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using VideoCut.Core;

namespace VideoCut.App;

// ---------------------------------------------------------------------------
// Contrato de mensajes entre C# y la página (wwwroot/js/app.js).
// Cada mensaje es un objeto JSON con "type". Si se cambia algo acá, cambiar
// también app.js: las pruebas de BridgeTests fijan los nombres.
// ---------------------------------------------------------------------------

/// <summary>C# → página.</summary>
[JsonPolymorphic(TypeDiscriminatorPropertyName = "type")]
[JsonDerivedType(typeof(MediaMessage), "media")]
[JsonDerivedType(typeof(KeyframesMessage), "keyframes")]
[JsonDerivedType(typeof(ErrorMessage), "error")]
[JsonDerivedType(typeof(ExportStatusMessage), "exportStatus")]
[JsonDerivedType(typeof(RequestExportMessage), "requestExport")]
[JsonDerivedType(typeof(PreviewMessage), "preview")]
public abstract record HostMessage;

/// <summary>
/// Vista previa para formatos que el reproductor no lee: "preparing" (con
/// Progress), "ready" (con Url y TimeOffset de la copia) o "error" (con Message).
/// </summary>
public sealed record PreviewMessage(
    string State,
    double Progress = 0,
    string? Url = null,
    double TimeOffset = 0,
    string? Message = null) : HostMessage;

/// <summary>
/// Estado de una exportación: "running" (con Progress 0..1), "done" (con el
/// archivo y lo que se cortó de verdad), "canceled" o "error" (con Message).
/// </summary>
public sealed record ExportStatusMessage(
    string State,
    double Progress = 0,
    string? Output = null,
    string? Name = null,
    double? ActualStart = null,
    double? ActualEnd = null,
    double? RequestedStart = null,
    double? RequestedEnd = null,
    string? Message = null) : HostMessage;

/// <summary>El menú Archivo → Exportar le pide a la página que arranque la exportación (con su aviso).</summary>
public sealed record RequestExportMessage : HostMessage;

/// <summary>Se abrió un video: dónde reproducirlo y qué tiene.</summary>
public sealed record MediaMessage(
    string Url,
    string Name,
    string Path,
    long SizeBytes,
    string Format,
    double Duration,
    double StartTime,
    int? Width,
    int? Height,
    double? Fps,
    int? Rotation,
    IReadOnlyList<StreamView> Streams,
    // Tiempo del reproductor = tiempo de la app (ffmpeg, relativo al inicio del
    // archivo) + TimeOffset. Para el original es el inicio del archivo
    // (Chromium usa los tiempos absolutos; medido el 29/11/2026).
    double TimeOffset) : HostMessage;

public sealed record StreamView(int Index, string Kind, string Description);

/// <summary>Estado de la lectura de keyframes: "loading", "ready" o "error".</summary>
public sealed record KeyframesMessage(string State, IReadOnlyList<double> Times) : HostMessage;

public sealed record ErrorMessage(string Message) : HostMessage;

/// <summary>Página → C#.</summary>
[JsonPolymorphic(TypeDiscriminatorPropertyName = "type")]
[JsonDerivedType(typeof(ReadyMessage), "ready")]
[JsonDerivedType(typeof(OpenRequestMessage), "open")]
[JsonDerivedType(typeof(DropMessage), "drop")]
[JsonDerivedType(typeof(VideoErrorMessage), "videoError")]
[JsonDerivedType(typeof(ExportRequestMessage), "export")]
[JsonDerivedType(typeof(CancelExportMessage), "cancelExport")]
[JsonDerivedType(typeof(ShowOutputMessage), "showOutput")]
public abstract record PageMessage;

/// <summary>Exportar el tramo [Start, End] (ya confirmado el aviso del keyframe, si hubo).</summary>
public sealed record ExportRequestMessage(double Start, double End) : PageMessage;

/// <summary>Cancelar la exportación en curso.</summary>
public sealed record CancelExportMessage : PageMessage;

/// <summary>Mostrar en el Explorador el último archivo exportado (la ruta la sabe C#, no la página).</summary>
public sealed record ShowOutputMessage : PageMessage;

/// <summary>La página cargó y ya escucha mensajes.</summary>
public sealed record ReadyMessage : PageMessage;

/// <summary>El usuario pidió abrir un video desde la página.</summary>
public sealed record OpenRequestMessage : PageMessage;

/// <summary>Soltaron archivos en la página (vienen como objetos adicionales).</summary>
public sealed record DropMessage : PageMessage;

/// <summary>El &lt;video&gt; no pudo reproducir el archivo.</summary>
public sealed record VideoErrorMessage(int Code, string? Message) : PageMessage;

public static class Bridge
{
    /// <summary>Host virtual donde se sirve la interfaz.</summary>
    public const string AppHost = "app.videocut";

    /// <summary>Host virtual donde se sirve la carpeta del video abierto.</summary>
    public const string MediaHost = "media.videocut";

    /// <summary>
    /// Host virtual de las copias de vista previa. Su carpeta es fija, así que se
    /// mapea al arrancar (antes de navegar) y no hace falta recargar la página.
    /// </summary>
    public const string PreviewHost = "vistas.videocut";

    public static string PreviewUrl(string path, long version) =>
        $"https://{PreviewHost}/{Uri.EscapeDataString(System.IO.Path.GetFileName(path))}?v={version}";

    private static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        AllowOutOfOrderMetadataProperties = true,
    };

    public static string Serialize(HostMessage message) => JsonSerializer.Serialize(message, Json);

    /// <summary>Lee un mensaje de la página. Lo desconocido o roto da null, nunca una excepción.</summary>
    public static PageMessage? Parse(string json)
    {
        try { return JsonSerializer.Deserialize<PageMessage>(json, Json); }
        catch (Exception ex) when (ex is JsonException or NotSupportedException) { return null; }
    }

    /// <summary>
    /// Dirección del video dentro de la página. El nombre va escapado (espacios,
    /// '#', '%', acentos) y con un "v=" que cambia en cada apertura, para que el
    /// navegador no muestre una versión vieja de un archivo con el mismo nombre.
    /// </summary>
    public static string MediaUrl(string path, long version) =>
        $"https://{MediaHost}/{Uri.EscapeDataString(System.IO.Path.GetFileName(path))}?v={version}";

    public static MediaMessage ToMessage(MediaInfo info, string url, long sizeBytes)
    {
        var v = info.MainVideo;
        return new MediaMessage(
            url,
            System.IO.Path.GetFileName(info.Path),
            info.Path,
            sizeBytes,
            info.FormatName,
            info.DurationSeconds,
            info.StartTimeSeconds,
            v?.Width,
            v?.Height,
            v?.FrameRate is { } f ? Math.Round(f, 3) : null,
            v?.Rotation,
            info.Streams.Select(Describe).ToList(),
            info.StartTimeSeconds);
    }

    private static readonly CultureInfo Es = CultureInfo.GetCultureInfo("es-AR");

    /// <summary>Descripción corta de una pista, en castellano.</summary>
    public static StreamView Describe(MediaStream s)
    {
        var partes = new List<string> { s.Codec };
        string kind;
        switch (s.Kind)
        {
            case StreamKind.Video when s.IsAttachedPicture:
                kind = "imagen";
                partes.Add("carátula");
                break;
            case StreamKind.Video:
                kind = "video";
                if (s.Width is { } w && s.Height is { } h) partes.Add($"{w}×{h}");
                if (s.FrameRate is { } fps) partes.Add(fps.ToString("0.###", Es) + " cps");
                if (s.Rotation is { } r && r != 0) partes.Add($"rotado {r}°");
                break;
            case StreamKind.Audio:
                kind = "audio";
                if (s.Channels is { } ch) partes.Add(ch == 1 ? "mono" : ch == 2 ? "estéreo" : $"{ch} canales");
                if (s.SampleRate is { } sr) partes.Add((sr / 1000.0).ToString("0.#", Es) + " kHz");
                break;
            case StreamKind.Subtitle:
                kind = "subtítulos";
                break;
            default:
                kind = "otros";
                break;
        }
        if (!string.IsNullOrEmpty(s.Language) && s.Language != "und") partes.Add(s.Language);
        if (!string.IsNullOrEmpty(s.Title)) partes.Add($"«{s.Title}»");
        return new StreamView(s.Index, kind, string.Join(" · ", partes));
    }
}
