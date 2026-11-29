using VideoCut.Core;

namespace VideoCut.App;

static class Program
{
    /// <summary>
    /// Arranque. Acepta la ruta de un video como primer argumento
    /// ("Abrir con…" o arrastrar el archivo sobre el .exe).
    /// </summary>
    [STAThread]
    static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();

        var settings = AppSettings.Load(AppSettings.DefaultPath);
        Theming.ApplyNative(settings.Theme);

        FfmpegTools tools;
        try
        {
            tools = FfmpegTools.Find();
        }
        catch (FileNotFoundException ex)
        {
            MessageBox.Show(ex.Message, "VideoCut", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        var form = new MainForm
        {
            Tools = tools,
            Settings = settings,
            SettingsPath = AppSettings.DefaultPath,
            InitialFile = args.Length > 0 && File.Exists(args[0]) ? Path.GetFullPath(args[0]) : null,
        };
        Application.Run(form);
    }
}
