using Microsoft.Web.WebView2.Core;

namespace VideoCut.App;

/// <summary>Traduce la preferencia de tema a WinForms y a WebView2.</summary>
internal static class Theming
{
    public static SystemColorMode ToNative(ThemeMode mode) => mode switch
    {
        ThemeMode.Light => SystemColorMode.Classic,
        ThemeMode.Dark => SystemColorMode.Dark,
        _ => SystemColorMode.System,
    };

    public static CoreWebView2PreferredColorScheme ToWeb(ThemeMode mode) => mode switch
    {
        ThemeMode.Light => CoreWebView2PreferredColorScheme.Light,
        ThemeMode.Dark => CoreWebView2PreferredColorScheme.Dark,
        _ => CoreWebView2PreferredColorScheme.Auto,
    };

    /// <summary>Menú y barra de estado (la parte nativa de la ventana).</summary>
    public static void ApplyNative(ThemeMode mode) => Application.SetColorMode(ToNative(mode));
}
