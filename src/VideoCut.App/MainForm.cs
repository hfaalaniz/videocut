using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using VideoCut.Core;

namespace VideoCut.App;

public partial class MainForm : Form
{
    // Los pone Program antes de mostrar la ventana. No son del diseñador.
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal FfmpegTools Tools { get; init; } = null!;
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal AppSettings Settings { get; init; } = new();
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal string SettingsPath { get; init; } = AppSettings.DefaultPath;
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal string? InitialFile { get; init; }
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal SplashForm? Splash { get; init; }

    private MediaProbe? probe;
    private CancellationTokenSource? loadCts;
    private bool pageReady;
    private string? pendingOpen;
    private MediaInfo? current;

    // Carpeta servida en https://media.videocut/. WebView2 aplica el mapeo
    // recién en la navegación siguiente (medido el 29/11/2026, ver
    // diagnostico/humo/medir-media.mjs): al cambiar de carpeta se recarga la
    // página, y lo que se manda mientras tanto espera en la cola.
    private string? mappedFolder;
    private readonly Queue<HostMessage> outbox = new();

    // Vista previa: carpeta de copias (mapeada al arrancar) y la copia en curso.
    private string previewFolder = "";
    private CancellationTokenSource? previewCts;
    private string? previewFor;

    // Exportación. Los keyframes son los del video abierto (null mientras se leen).
    private IReadOnlyList<double>? currentKeyframes;
    private CancellationTokenSource? exportCts;
    private string? lastOutput;

    /// <summary>
    /// Solo para la prueba de humo: si está definida, se exporta a esa ruta sin
    /// mostrar el diálogo de guardar (que la prueba no puede manejar).
    /// </summary>
    private static string? TestOutputPath => Environment.GetEnvironmentVariable("VIDEOCUT_SALIDA_PRUEBA") is { Length: > 0 } p ? p : null;

    private const string VideoFilter =
        "Videos|*.mp4;*.m4v;*.mov;*.mkv;*.webm;*.avi;*.ts;*.mts;*.m2ts;*.mpg;*.mpeg;*.wmv;*.flv;*.3gp|Todos los archivos|*.*";

    public MainForm()
    {
        InitializeComponent();
    }

    // ---- arranque --------------------------------------------------------------

    private async void MainForm_Load(object? sender, EventArgs e)
    {
        probe = new MediaProbe(Tools);
        MarkTheme(Settings.Theme);
        pendingOpen = InitialFile;

        // El splash queda encima de esta ventana (y se va con ella si se cierra).
        if (Splash is { IsDisposed: false } splash)
        {
            splash.Owner = this;
            splash.MostrarEtapa(EtapaArranque.Reproductor);
        }

        try
        {
            var dataFolder = Path.Combine(AppSettings.DefaultFolder, "WebView2");
            var env = await CoreWebView2Environment.CreateAsync(null, dataFolder);
            await webView.EnsureCoreWebView2Async(env);
        }
        catch (Exception ex) when (ex is WebView2RuntimeNotFoundException or COMException or InvalidOperationException)
        {
            if (Splash is { IsDisposed: false }) Splash.Close();
            MessageBox.Show(
                "No se pudo iniciar el visor (WebView2). Instalá «Microsoft Edge WebView2 Runtime» y volvé a abrir VideoCut.\n\n" + ex.Message,
                "VideoCut", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
            return;
        }

        var core = webView.CoreWebView2;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.Settings.AreDevToolsEnabled = Debugger.IsAttached || DevToolsRequested();
        core.Profile.PreferredColorScheme = Theming.ToWeb(Settings.Theme);

        var wwwroot = Path.Combine(AppContext.BaseDirectory, "wwwroot");
        core.SetVirtualHostNameToFolderMapping(Bridge.AppHost, wwwroot, CoreWebView2HostResourceAccessKind.Deny);
        // Antes de navegar: WebView2 aplica los mapeos en la navegación siguiente.
        previewFolder = Path.Combine(AppSettings.DefaultFolder, "vistas");
        Directory.CreateDirectory(previewFolder);
        core.SetVirtualHostNameToFolderMapping(Bridge.PreviewHost, previewFolder, CoreWebView2HostResourceAccessKind.Allow);
        core.WebMessageReceived += Core_WebMessageReceived;
        core.NavigationStarting += Core_NavigationStarting;
        // Video de la línea de comandos: su carpeta se mapea ya, antes de la primera
        // navegación, así abrirlo no recarga la página (con el splash a la vista).
        if (InitialFile is { } inicial && Path.GetDirectoryName(inicial) is { } carpeta)
        {
            core.SetVirtualHostNameToFolderMapping(Bridge.MediaHost, carpeta, CoreWebView2HostResourceAccessKind.Allow);
            mappedFolder = carpeta;
        }
        if (Splash is { IsDisposed: false }) Splash.MostrarEtapa(EtapaArranque.Editor);
        core.Navigate($"https://{Bridge.AppHost}/index.html");
    }

    /// <summary>
    /// El editor está listo. Sin video pendiente, el arranque terminó. Con un
    /// video (de la línea de comandos), el splash espera a que se mande al
    /// editor: lo cierra OpenAsync (los keyframes siguen en segundo plano).
    /// </summary>
    private void TerminarArranque(string? abrir)
    {
        if (abrir is null)
        {
            CerrarSplash();
            return;
        }
        if (Splash is { IsDisposed: false, Cerrando: false } splash)
            splash.MostrarEtapa(EtapaArranque.Abriendo, Path.GetFileName(abrir));
        _ = OpenAsync(abrir);
    }

    private void CerrarSplash()
    {
        if (Splash is { IsDisposed: false, Cerrando: false } splash) splash.Cerrar();
    }

    private static bool DevToolsRequested() =>
        Environment.GetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS")?.Contains("remote-debugging-port") == true;

    /// <summary>La página nunca navega fuera de la interfaz (por ejemplo, al soltar un archivo).</summary>
    private void Core_NavigationStarting(object? sender, CoreWebView2NavigationStartingEventArgs e)
    {
        if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri) || uri.Host != Bridge.AppHost)
            e.Cancel = true;
    }

    private void MainForm_FormClosing(object? sender, FormClosingEventArgs e)
    {
        loadCts?.Cancel();
        exportCts?.Cancel();
        previewCts?.Cancel();
    }

    // ---- mensajes de la página -------------------------------------------------

    private void Core_WebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        switch (Bridge.Parse(e.WebMessageAsJson))
        {
            case ReadyMessage:
                pageReady = true;
                while (outbox.Count > 0) Post(outbox.Dequeue());
                var abrir = pendingOpen;
                pendingOpen = null;
                TerminarArranque(abrir);
                break;

            case OpenRequestMessage:
                ShowOpenDialog();
                break;

            case DropMessage:
                var file = e.AdditionalObjects?.OfType<CoreWebView2File>().FirstOrDefault();
                if (file is not null) _ = OpenAsync(file.Path);
                break;

            case VideoErrorMessage err:
                if (current is { } info && previewFor != info.Path)
                {
                    _ = PreviewAsync(info);
                }
                else
                {
                    SetStatus($"No se pudo reproducir la vista previa (código {err.Code}).");
                }
                break;

            case ExportRequestMessage req:
                _ = ExportAsync(req.Start, req.End);
                break;

            case CancelExportMessage:
                exportCts?.Cancel();
                break;

            case ShowOutputMessage:
                ShowLastOutput();
                break;
        }
    }

    /// <summary>Manda un mensaje a la página; si se está recargando, lo deja en la cola.</summary>
    private void Send(HostMessage message)
    {
        if (pageReady) Post(message);
        else outbox.Enqueue(message);
    }

    private void Post(HostMessage message) => webView.CoreWebView2?.PostWebMessageAsJson(Bridge.Serialize(message));

    private void SetStatus(string text) => etiquetaEstado.Text = text;

    // ---- abrir ---------------------------------------------------------------

    private void menuAbrir_Click(object? sender, EventArgs e) => ShowOpenDialog();

    private void ShowOpenDialog()
    {
        using var dlg = new OpenFileDialog
        {
            Title = "Abrir video",
            Filter = VideoFilter,
            InitialDirectory = current is null ? Environment.GetFolderPath(Environment.SpecialFolder.MyVideos) : Path.GetDirectoryName(current.Path),
        };
        if (dlg.ShowDialog(this) == DialogResult.OK) _ = OpenAsync(dlg.FileName);
    }

    private async Task OpenAsync(string path)
    {
        if (!pageReady)
        {
            pendingOpen = path;
            return;
        }

        loadCts?.Cancel();
        previewCts?.Cancel();
        previewFor = null;
        var cts = loadCts = new CancellationTokenSource();
        var name = Path.GetFileName(path);
        SetStatus($"Leyendo {name}…");

        MediaInfo info;
        try
        {
            info = await probe!.ProbeAsync(path, cts.Token);
        }
        catch (OperationCanceledException) { return; }
        catch (FfmpegException ex)
        {
            CerrarSplash();
            ShowError($"No se pudo abrir «{name}»: {ex.Message}");
            return;
        }

        if (cts.IsCancellationRequested) return;
        if (info.MainVideo is null)
        {
            CerrarSplash();
            ShowError($"«{name}» no tiene una pista de video.");
            return;
        }

        // Lo que quedó en la cola es de un video anterior.
        outbox.Clear();
        var folder = Path.GetDirectoryName(path)!;
        if (!string.Equals(folder, mappedFolder, StringComparison.OrdinalIgnoreCase))
        {
            var core = webView.CoreWebView2;
            core.ClearVirtualHostNameToFolderMapping(Bridge.MediaHost);
            core.SetVirtualHostNameToFolderMapping(Bridge.MediaHost, folder, CoreWebView2HostResourceAccessKind.Allow);
            mappedFolder = folder;
            pageReady = false;
            core.Reload();
        }

        current = info;
        currentKeyframes = null;
        UpdateExportMenu();
        Text = $"{name} — VideoCut";
        Send(Bridge.ToMessage(info, Bridge.MediaUrl(path, DateTime.UtcNow.Ticks), new FileInfo(path).Length));
        CerrarSplash();
        SetStatus($"{name} · leyendo keyframes…");
        Send(new KeyframesMessage("loading", []));

        try
        {
            var kf = await probe.GetKeyframesAsync(info, cts.Token);
            if (cts.IsCancellationRequested) return;
            currentKeyframes = kf;
            UpdateExportMenu();
            Send(new KeyframesMessage("ready", kf));
            SetStatus($"{name} · {kf.Count} keyframes");
        }
        catch (OperationCanceledException) { }
        catch (FfmpegException ex)
        {
            Send(new KeyframesMessage("error", []));
            SetStatus($"{name} · no se pudieron leer los keyframes: {ex.Message}");
        }
    }

    /// <summary>
    /// El reproductor no puede mostrar el original: se hace (o se reutiliza) una
    /// copia liviana solo para mirar. La exportación sigue saliendo del original.
    /// </summary>
    private async Task PreviewAsync(MediaInfo info)
    {
        previewCts?.Cancel();
        var cts = previewCts = new CancellationTokenSource();
        previewFor = info.Path;
        var name = Path.GetFileName(info.Path);
        SetStatus($"{name} · preparando la vista previa…");
        Send(new PreviewMessage("preparing"));
        var progress = new Progress<double>(p =>
        {
            if (!cts.IsCancellationRequested) Send(new PreviewMessage("preparing", p));
        });

        try
        {
            var r = await new PreviewProxy(Tools).CreateAsync(info, previewFolder, progress, cts.Token);
            if (cts.IsCancellationRequested || current?.Path != info.Path) return;
            PreviewProxy.Prune(previewFolder, inUse: r.Path);
            Send(new PreviewMessage("ready", 1, Bridge.PreviewUrl(r.Path, DateTime.UtcNow.Ticks), r.TimeOffset));
            SetStatus($"{name} · vista previa lista (se exporta desde el original)");
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) when (ex is FfmpegException or IOException or UnauthorizedAccessException or ArgumentException)
        {
            if (current?.Path != info.Path) return;
            Send(new PreviewMessage("error", Message: $"No se pudo preparar la vista previa: {ex.Message}"));
            SetStatus($"{name} · sin vista previa: {ex.Message}");
        }
    }

    private void ShowError(string message)
    {
        SetStatus(message);
        Send(new ErrorMessage(message));
    }

    private void menuSalir_Click(object? sender, EventArgs e) => Close();

    // ---- exportar ------------------------------------------------------------

    private void UpdateExportMenu() =>
        menuExportar.Enabled = current is not null && currentKeyframes is not null && exportCts is null;

    /// <summary>El menú le pide a la página que arranque: así pasa por el mismo aviso del keyframe.</summary>
    private void menuExportar_Click(object? sender, EventArgs e) => Send(new RequestExportMessage());

    private async Task ExportAsync(double start, double end)
    {
        if (exportCts is not null) return;   // ya hay una exportación en curso
        if (current is not { } info || currentKeyframes is not { } keyframes)
        {
            Send(new ExportStatusMessage("error", Message: "Esperá a que termine de leer los keyframes del video."));
            return;
        }

        var output = TestOutputPath ?? AskOutputPath(info.Path);
        if (output is null) return;   // canceló el diálogo
        if (ExportNaming.IsSameFile(output, info.Path))
        {
            Send(new ExportStatusMessage("error", Message: "No se puede guardar sobre el video original. Elegí otro nombre."));
            return;
        }

        var cts = exportCts = new CancellationTokenSource();
        UpdateExportMenu();
        var name = Path.GetFileName(output);
        SetStatus($"Exportando {name}…");
        Send(new ExportStatusMessage("running", 0, Name: name));
        var progress = new Progress<double>(p => Send(new ExportStatusMessage("running", p, Name: name)));

        try
        {
            var cutter = new LosslessCutter(Tools);
            var r = await cutter.CutAsync(new CutRequest(info.Path, output, start, end), keyframes, progress, cts.Token);
            lastOutput = r.Output;
            Send(new ExportStatusMessage("done", 1, r.Output, name, r.ActualStart, r.ActualEnd, start, end));
            SetStatus($"Exportado: {name}");
        }
        catch (OperationCanceledException)
        {
            Send(new ExportStatusMessage("canceled", Name: name));
            SetStatus("Exportación cancelada.");
        }
        catch (Exception ex) when (ex is FfmpegException or ArgumentException or IOException or UnauthorizedAccessException)
        {
            Send(new ExportStatusMessage("error", Name: name, Message: ex.Message));
            SetStatus($"No se pudo exportar: {ex.Message}");
        }
        finally
        {
            exportCts = null;
            cts.Dispose();
            UpdateExportMenu();
        }
    }

    private string? AskOutputPath(string source)
    {
        var ext = Path.GetExtension(source);
        var propuesto = ExportNaming.DefaultOutputPath(source);
        using var dlg = new SaveFileDialog
        {
            Title = "Exportar tramo",
            InitialDirectory = Path.GetDirectoryName(propuesto),
            FileName = Path.GetFileName(propuesto),
            Filter = $"Mismo formato que el original (*{ext})|*{ext}",
            DefaultExt = ext.TrimStart('.'),
            AddExtension = true,
            OverwritePrompt = true,
        };
        return dlg.ShowDialog(this) == DialogResult.OK ? dlg.FileName : null;
    }

    private void ShowLastOutput()
    {
        if (lastOutput is null || !File.Exists(lastOutput)) return;
        // explorer no entiende "/select,ruta" entre comillas como un solo argumento:
        // va /select,"ruta" (las comillas solo alrededor de la ruta).
        Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{lastOutput}\"") { UseShellExecute = false });
    }

    // ---- tema ----------------------------------------------------------------

    private void menuTemaSistema_Click(object? sender, EventArgs e) => ChangeTheme(ThemeMode.System);
    private void menuTemaClaro_Click(object? sender, EventArgs e) => ChangeTheme(ThemeMode.Light);
    private void menuTemaOscuro_Click(object? sender, EventArgs e) => ChangeTheme(ThemeMode.Dark);

    private void ChangeTheme(ThemeMode mode)
    {
        Settings.Theme = mode;
        MarkTheme(mode);
        Theming.ApplyNative(mode);
        if (webView.CoreWebView2 is { } core) core.Profile.PreferredColorScheme = Theming.ToWeb(mode);
        try
        {
            Settings.Save(SettingsPath);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            SetStatus($"No se pudo guardar la preferencia de tema: {ex.Message}");
        }
    }

    private void MarkTheme(ThemeMode mode)
    {
        menuTemaSistema.Checked = mode == ThemeMode.System;
        menuTemaClaro.Checked = mode == ThemeMode.Light;
        menuTemaOscuro.Checked = mode == ThemeMode.Dark;
    }
}
