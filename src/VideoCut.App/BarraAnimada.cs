using System.ComponentModel;
using System.Drawing.Drawing2D;

namespace VideoCut.App;

/// <summary>
/// Barra del splash: la pista de la línea de tiempo con el tramo naranja que va
/// y viene. No muestra un porcentaje porque WebView2 no informa cuánto le falta.
/// </summary>
internal sealed class BarraAnimada : Control
{
    private double fase;

    public BarraAnimada()
    {
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer |
                 ControlStyles.UserPaint | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true);
    }

    /// <summary>Dónde va el tramo (vuelta completa = 1). La avanza el temporizador del splash.</summary>
    [Browsable(false)]
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    public double Fase
    {
        get => fase;
        set { fase = value - Math.Floor(value); Invalidate(); }
    }

    [Category("Apariencia")]
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Visible)]
    public Color ColorPista { get; set; } = Color.FromArgb(70, 128, 128, 128);

    [Category("Apariencia")]
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Visible)]
    public Color ColorTramo { get; set; } = Color.FromArgb(0xF9, 0x73, 0x16);

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        using var pista = new SolidBrush(ColorPista);
        Pastilla(g, pista, new RectangleF(0, 0, Width, Height));

        // El tramo ocupa un tercio y va y viene con un vaivén suave (coseno).
        var ancho = Width / 3f;
        var t = (1 - Math.Cos(fase * 2 * Math.PI)) / 2;
        using var tramo = new SolidBrush(ColorTramo);
        Pastilla(g, tramo, new RectangleF((float)((Width - ancho) * t), 0, ancho, Height));
    }

    /// <summary>Rectángulo con los extremos redondos.</summary>
    private static void Pastilla(Graphics g, Brush brush, RectangleF r)
    {
        if (r.Width <= 0 || r.Height <= 0) return;
        var d = Math.Min(r.Height, r.Width);
        using var path = new GraphicsPath();
        path.AddArc(r.X, r.Y, d, d, 90, 180);
        path.AddArc(r.Right - d, r.Y, d, d, 270, 180);
        path.CloseFigure();
        g.FillPath(brush, path);
    }
}
