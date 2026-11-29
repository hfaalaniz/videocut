using Microsoft.Web.WebView2.Core;
using VideoCut.App;

namespace VideoCut.App.Tests;

public sealed class AppSettingsTests : IDisposable
{
    private readonly string carpeta = Path.Combine(Path.GetTempPath(), "videocut-config-" + Guid.NewGuid().ToString("N")[..8]);
    private string Ruta => Path.Combine(carpeta, "sub", "config.json");

    public void Dispose()
    {
        try { Directory.Delete(carpeta, recursive: true); } catch (IOException) { }
    }

    [Fact]
    public void SinArchivo_EsElTemaDeWindows() =>
        Assert.Equal(ThemeMode.System, AppSettings.Load(Ruta).Theme);

    [Theory]
    [InlineData(ThemeMode.System)]
    [InlineData(ThemeMode.Light)]
    [InlineData(ThemeMode.Dark)]
    public void GuardaYLeeElTema(ThemeMode tema)
    {
        new AppSettings { Theme = tema }.Save(Ruta);
        Assert.Equal(tema, AppSettings.Load(Ruta).Theme);
        Assert.False(File.Exists(Ruta + ".tmp"));
    }

    [Fact]
    public void ElArchivoEsLegible()
    {
        new AppSettings { Theme = ThemeMode.Dark }.Save(Ruta);
        Assert.Contains("\"theme\": \"dark\"", File.ReadAllText(Ruta));
    }

    [Theory]
    [InlineData("esto no es json")]
    [InlineData("""{"theme":"violeta"}""")]
    [InlineData("""{"theme":7}""")]
    [InlineData("")]
    public void ArchivoDaniado_EsElTemaDeWindows(string contenido)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(Ruta)!);
        File.WriteAllText(Ruta, contenido);
        Assert.Equal(ThemeMode.System, AppSettings.Load(Ruta).Theme);
    }

    [Fact]
    public void VIDEOCUT_DATOS_CambiaLaCarpetaDeDatos()
    {
        var antes = Environment.GetEnvironmentVariable("VIDEOCUT_DATOS");
        try
        {
            Environment.SetEnvironmentVariable("VIDEOCUT_DATOS", carpeta);
            Assert.Equal(carpeta, AppSettings.DefaultFolder);
            Assert.Equal(Path.Combine(carpeta, "config.json"), AppSettings.DefaultPath);

            Environment.SetEnvironmentVariable("VIDEOCUT_DATOS", null);
            Assert.Equal(
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VideoCut"),
                AppSettings.DefaultFolder);
        }
        finally
        {
            Environment.SetEnvironmentVariable("VIDEOCUT_DATOS", antes);
        }
    }

    [Theory]
    [InlineData(ThemeMode.System, SystemColorMode.System, CoreWebView2PreferredColorScheme.Auto)]
    [InlineData(ThemeMode.Light, SystemColorMode.Classic, CoreWebView2PreferredColorScheme.Light)]
    [InlineData(ThemeMode.Dark, SystemColorMode.Dark, CoreWebView2PreferredColorScheme.Dark)]
    public void Theming_TraduceElTema(ThemeMode tema, SystemColorMode nativo, CoreWebView2PreferredColorScheme web)
    {
        Assert.Equal(nativo, Theming.ToNative(tema));
        Assert.Equal(web, Theming.ToWeb(tema));
    }
}
