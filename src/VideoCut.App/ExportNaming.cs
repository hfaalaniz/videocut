namespace VideoCut.App;

/// <summary>Nombre que se propone al exportar un tramo.</summary>
public static class ExportNaming
{
    /// <summary>
    /// "&lt;carpeta&gt;\&lt;nombre&gt;_corte.&lt;ext&gt;" junto al original. Si ya existe,
    /// "_corte (2)", "_corte (3)"… para no proponer pisar un corte anterior.
    /// </summary>
    public static string DefaultOutputPath(string source, Func<string, bool>? exists = null)
    {
        exists ??= File.Exists;
        var folder = Path.GetDirectoryName(source) ?? "";
        var name = Path.GetFileNameWithoutExtension(source);
        var ext = Path.GetExtension(source);

        var candidate = Path.Combine(folder, $"{name}_corte{ext}");
        for (var n = 2; exists(candidate) && n < 1000; n++)
            candidate = Path.Combine(folder, $"{name}_corte ({n}){ext}");
        return candidate;
    }

    /// <summary>¿Es el mismo archivo que el original? (Sin distinguir mayúsculas, como Windows.)</summary>
    public static bool IsSameFile(string a, string b) =>
        string.Equals(Path.GetFullPath(a), Path.GetFullPath(b), StringComparison.OrdinalIgnoreCase);
}
