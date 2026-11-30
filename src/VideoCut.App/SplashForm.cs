using System.Diagnostics;
using System.Runtime.InteropServices;

namespace VideoCut.App;

/// <summary>
/// Pantalla de arranque. Muestra el paso real en curso (lo informan Program y
/// MainForm), una barra animada y entra y sale con un fundido. Se cierra cuando
/// el editor avisa que está listo; si eso no llega, se cierra sola a los
/// <see cref="TopeSegundos"/> para no quedar encima de la ventana.
/// </summary>
public partial class SplashForm : Form
{
    /// <summary>Duración del fundido de entrada y de salida.</summary>
    internal const double FundidoSegundos = 0.2;

    /// <summary>Una vuelta del tramo de la barra.</summary>
    internal const double VueltaSegundos = 1.6;

    /// <summary>Si el editor nunca avisa, el splash se cierra solo.</summary>
    internal const double TopeSegundos = 20;

    private readonly Stopwatch reloj = new();
    private TimeSpan? inicioCierre;

    public SplashForm()
    {
        InitializeComponent();
        etiquetaVersion.Text = TextosArranque.Version(Application.ProductVersion);
    }

    /// <summary>¿Ya empezó a cerrarse? (Lo mira MainForm para no pedirlo dos veces.)</summary>
    internal bool Cerrando => inicioCierre is not null;

    internal void AplicarTema(bool oscuro)
    {
        var fondo = oscuro ? Color.FromArgb(0x1E, 0x22, 0x30) : Color.White;
        var texto = oscuro ? Color.FromArgb(0xF3, 0xF4, 0xF6) : Color.FromArgb(0x1F, 0x29, 0x37);
        var tenue = oscuro ? Color.FromArgb(0x9C, 0xA3, 0xAF) : Color.FromArgb(0x6B, 0x72, 0x80);
        BackColor = fondo;
        etiquetaNombre.ForeColor = texto;
        etiquetaLema.ForeColor = texto;
        etiquetaVersion.ForeColor = tenue;
        etiquetaEtapa.ForeColor = tenue;
        etiquetaDerechos.ForeColor = tenue;
        barra.ColorPista = oscuro ? Color.FromArgb(0x3A, 0x40, 0x50) : Color.FromArgb(0xE5, 0xE7, 0xEB);
        barra.BackColor = fondo;
    }

    /// <summary>Muestra el paso del arranque en curso.</summary>
    internal void MostrarEtapa(EtapaArranque etapa, string? archivo = null)
    {
        etiquetaEtapa.Text = TextosArranque.Etapa(etapa, archivo);
    }

    /// <summary>Empieza el fundido de salida; al terminar, el splash se cierra.</summary>
    internal void Cerrar()
    {
        if (inicioCierre is not null || IsDisposed) return;
        inicioCierre = reloj.Elapsed;
        if (!temporizador.Enabled) Close();
    }

    // No le saca el foco a la ventana principal.
    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            const int CS_DROPSHADOW = 0x00020000;
            var cp = base.CreateParams;
            cp.ClassStyle |= CS_DROPSHADOW;
            return cp;
        }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        // Esquinas redondeadas en Windows 11 (en Windows 10 el atributo no existe y se ignora).
        const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
        var redondo = 2; // DWMWCP_ROUND
        _ = DwmSetWindowAttribute(Handle, DWMWA_WINDOW_CORNER_PREFERENCE, ref redondo, sizeof(int));
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        // Un borde fino: sin él, en tema claro el splash se pierde sobre fondos blancos.
        using var borde = new Pen(Color.FromArgb(40, 128, 128, 128));
        e.Graphics.DrawRectangle(borde, 0, 0, ClientSize.Width - 1, ClientSize.Height - 1);
    }

    private void SplashForm_Load(object? sender, EventArgs e)
    {
        reloj.Start();
        temporizador.Start();
    }

    private void temporizador_Tick(object? sender, EventArgs e)
    {
        var t = reloj.Elapsed.TotalSeconds;
        barra.Fase = t / VueltaSegundos;

        if (inicioCierre is null)
        {
            Opacity = Math.Min(1, t / FundidoSegundos);
            if (t >= TopeSegundos) Cerrar();
            return;
        }

        var salida = (reloj.Elapsed - inicioCierre.Value).TotalSeconds / FundidoSegundos;
        if (salida >= 1)
        {
            temporizador.Stop();
            Close();
            return;
        }
        Opacity = Math.Min(Opacity, 1 - salida);
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
}
