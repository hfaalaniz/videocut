using System.Text.Json;
using System.Text.Json.Serialization;

namespace VideoCut.App;

public enum ThemeMode { System, Light, Dark }

/// <summary>Preferencias del usuario, en %LOCALAPPDATA%\VideoCut\config.json.</summary>
public sealed class AppSettings
{
    public ThemeMode Theme { get; set; } = ThemeMode.System;

    private static readonly JsonSerializerOptions Json = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    /// <summary>
    /// Carpeta de datos (configuración y perfil de WebView2). VIDEOCUT_DATOS la
    /// cambia: la usan las pruebas de humo para no tocar la del usuario y para
    /// poder correr dos instancias a la vez (WebView2 no comparte un perfil
    /// entre procesos con distintos argumentos).
    /// </summary>
    public static string DefaultFolder =>
        Environment.GetEnvironmentVariable("VIDEOCUT_DATOS") is { Length: > 0 } propia
            ? propia
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VideoCut");

    public static string DefaultPath => Path.Combine(DefaultFolder, "config.json");

    /// <summary>
    /// Lee la configuración. Si no existe o está dañada, devuelve la de fábrica:
    /// una preferencia rota nunca impide abrir el programa.
    /// </summary>
    public static AppSettings Load(string path)
    {
        try
        {
            if (!File.Exists(path)) return new AppSettings();
            var s = JsonSerializer.Deserialize<AppSettings>(File.ReadAllText(path), Json) ?? new AppSettings();
            if (!Enum.IsDefined(s.Theme)) s.Theme = ThemeMode.System;
            return s;
        }
        catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException or NotSupportedException)
        {
            return new AppSettings();
        }
    }

    public void Save(string path)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var temp = path + ".tmp";
        File.WriteAllText(temp, JsonSerializer.Serialize(this, Json));
        File.Move(temp, path, overwrite: true);
    }
}
