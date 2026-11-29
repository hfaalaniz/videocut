namespace VideoCut.Core;

/// <summary>Rutas de ffmpeg.exe y ffprobe.exe.</summary>
public sealed record FfmpegTools(string FfmpegPath, string FfprobePath)
{
    /// <summary>
    /// Busca ffmpeg primero en la carpeta "ffmpeg" junto al ejecutable (la app
    /// instalada) y después en "vendor\ffmpeg" subiendo desde ahí (desarrollo y
    /// pruebas).
    /// </summary>
    public static FfmpegTools Find(string? startDirectory = null)
    {
        var start = startDirectory ?? AppContext.BaseDirectory;

        var junto = TryFolder(Path.Combine(start, "ffmpeg"));
        if (junto is not null) return junto;

        for (var dir = new DirectoryInfo(start); dir is not null; dir = dir.Parent)
        {
            var vendor = TryFolder(Path.Combine(dir.FullName, "vendor", "ffmpeg"));
            if (vendor is not null) return vendor;
        }

        throw new FileNotFoundException(
            "No se encontró ffmpeg. Debería estar en la carpeta 'ffmpeg' junto al programa " +
            "(en desarrollo: correr tools\\bajar-ffmpeg.ps1).");
    }

    private static FfmpegTools? TryFolder(string folder)
    {
        var ffmpeg = Path.Combine(folder, "ffmpeg.exe");
        var ffprobe = Path.Combine(folder, "ffprobe.exe");
        return File.Exists(ffmpeg) && File.Exists(ffprobe) ? new FfmpegTools(ffmpeg, ffprobe) : null;
    }
}
