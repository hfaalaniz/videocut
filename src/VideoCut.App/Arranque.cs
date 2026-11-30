namespace VideoCut.App;

/// <summary>Los pasos reales del arranque que muestra el splash.</summary>
internal enum EtapaArranque
{
    Ffmpeg,
    Reproductor,
    Editor,
    Abriendo,
}

/// <summary>Textos del splash (sin WinForms, para probarlos).</summary>
internal static class TextosArranque
{
    public static string Etapa(EtapaArranque etapa, string? archivo = null) => etapa switch
    {
        EtapaArranque.Ffmpeg => "Buscando ffmpeg…",
        EtapaArranque.Reproductor => "Preparando el reproductor…",
        EtapaArranque.Editor => "Cargando el editor…",
        EtapaArranque.Abriendo => string.IsNullOrWhiteSpace(archivo) ? "Abriendo el video…" : $"Abriendo {archivo}…",
        _ => "",
    };

    /// <summary>
    /// "versión 1.2.3". La versión informativa puede traer "+hash" del commit
    /// (lo agrega el SDK): eso no se muestra.
    /// </summary>
    public static string Version(string productVersion)
    {
        var v = productVersion.Split('+')[0].Trim();
        return v.Length == 0 ? "" : $"versión {v}";
    }
}
