using System.Text.Json;
using VideoCut.App;
using VideoCut.Core;

namespace VideoCut.App.Tests;

/// <summary>
/// El contrato con wwwroot/js/app.js: los nombres de "type" y de los campos
/// están escritos en el JS, así que acá se fijan tal cual.
/// </summary>
public sealed class BridgeTests
{
    private static JsonElement Json(HostMessage m) => JsonDocument.Parse(Bridge.Serialize(m)).RootElement;

    [Fact]
    public void Media_UsaLosNombresQueLeeElJs()
    {
        var m = new MediaMessage("https://media.videocut/a.mp4?v=1", "a.mp4", @"C:\v\a.mp4", 1234, "mov,mp4",
            10.5, 0, 1920, 1080, 29.97, 90, [new StreamView(0, "video", "h264")], -0.021);

        var j = Json(m);
        Assert.Equal("media", j.GetProperty("type").GetString());
        Assert.Equal(-0.021, j.GetProperty("timeOffset").GetDouble());
        foreach (var campo in new[] { "url", "name", "path", "sizeBytes", "format", "duration", "startTime", "width", "height", "fps", "rotation", "streams", "timeOffset" })
            Assert.True(j.TryGetProperty(campo, out _), $"Falta el campo «{campo}».");
        var s = j.GetProperty("streams")[0];
        Assert.Equal("video", s.GetProperty("kind").GetString());
        Assert.Equal("h264", s.GetProperty("description").GetString());
    }

    [Fact]
    public void Keyframes_YError_UsanLosNombresQueLeeElJs()
    {
        var k = Json(new KeyframesMessage("ready", [0, 2.5]));
        Assert.Equal("keyframes", k.GetProperty("type").GetString());
        Assert.Equal("ready", k.GetProperty("state").GetString());
        Assert.Equal(2.5, k.GetProperty("times")[1].GetDouble());

        var e = Json(new ErrorMessage("mal"));
        Assert.Equal("error", e.GetProperty("type").GetString());
        Assert.Equal("mal", e.GetProperty("message").GetString());
    }

    [Theory]
    [InlineData("""{"type":"ready"}""", typeof(ReadyMessage))]
    [InlineData("""{"type":"open"}""", typeof(OpenRequestMessage))]
    [InlineData("""{"type":"drop"}""", typeof(DropMessage))]
    [InlineData("""{"type":"videoError","code":4,"message":"x"}""", typeof(VideoErrorMessage))]
    [InlineData("""{"code":4,"type":"videoError"}""", typeof(VideoErrorMessage))]   // "type" no primero
    public void Parse_ReconoceLosMensajesDeLaPagina(string json, Type esperado) =>
        Assert.IsType(esperado, Bridge.Parse(json));

    [Fact]
    public void Parse_VideoError_TraeElCodigo()
    {
        var m = Assert.IsType<VideoErrorMessage>(Bridge.Parse("""{"type":"videoError","code":4,"message":"no"}"""));
        Assert.Equal(4, m.Code);
        Assert.Equal("no", m.Message);
    }

    [Theory]
    [InlineData("""{"type":"otraCosa"}""")]
    [InlineData("""{"sinTipo":true}""")]
    [InlineData("no es json")]
    [InlineData("""{"type":"videoError","code":"cuatro"}""")]
    [InlineData("null")]
    public void Parse_LoDesconocidoDaNull(string json) =>
        Assert.Null(Bridge.Parse(json));

    [Theory]
    [InlineData(@"C:\Videos\simple.mp4", "simple.mp4")]
    [InlineData(@"C:\Videos\con espacios.mp4", "con%20espacios.mp4")]
    [InlineData(@"C:\Videos\año #1 100%.mkv", "a%C3%B1o%20%231%20100%25.mkv")]
    public void MediaUrl_EscapaElNombre(string ruta, string esperado)
    {
        var url = Bridge.MediaUrl(ruta, 42);
        Assert.Equal($"https://{Bridge.MediaHost}/{esperado}?v=42", url);
        var uri = new Uri(url);
        Assert.Equal(Bridge.MediaHost, uri.Host);
        Assert.Equal(Path.GetFileName(ruta), Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/')));
    }

    private static MediaStream Pista(StreamKind kind, string codec, int index = 0, string? lang = null, string? title = null,
        int? w = null, int? h = null, double? fps = null, int? rot = null, int? ch = null, int? sr = null, bool cover = false) =>
        new(index, kind, codec, lang, title, false, cover, w, h, fps, rot, ch, sr, 0);

    [Fact]
    public void Describe_Video()
    {
        var d = Bridge.Describe(Pista(StreamKind.Video, "h264", w: 1920, h: 1080, fps: 29.97, rot: 90));
        Assert.Equal("video", d.Kind);
        Assert.Equal("h264 · 1920×1080 · 29,97 cps · rotado 90°", d.Description);
    }

    [Theory]
    [InlineData(1, 44100, "aac · mono · 44,1 kHz · spa · «Comentario»")]
    [InlineData(2, 48000, "aac · estéreo · 48 kHz · spa · «Comentario»")]
    [InlineData(6, 48000, "aac · 6 canales · 48 kHz · spa · «Comentario»")]
    public void Describe_Audio(int canales, int muestreo, string esperado)
    {
        var d = Bridge.Describe(Pista(StreamKind.Audio, "aac", lang: "spa", title: "Comentario", ch: canales, sr: muestreo));
        Assert.Equal("audio", d.Kind);
        Assert.Equal(esperado, d.Description);
    }

    [Fact]
    public void Describe_IdiomaIndefinidoNoSeMuestra() =>
        Assert.Equal("subrip", Bridge.Describe(Pista(StreamKind.Subtitle, "subrip", lang: "und")).Description);

    [Fact]
    public void Describe_Caratula() =>
        Assert.Equal("imagen", Bridge.Describe(Pista(StreamKind.Video, "mjpeg", cover: true)).Kind);

    [Fact]
    public void ToMessage_TomaElVideoPrincipalYTodasLasPistas()
    {
        var info = new MediaInfo(@"C:\v\peli.mkv", "matroska,webm", 125.5, -0.021, null, 0,
        [
            Pista(StreamKind.Video, "mjpeg", index: 0, w: 600, h: 600, cover: true),
            Pista(StreamKind.Video, "hevc", index: 1, w: 3840, h: 2160, fps: 23.976023, rot: 0),
            Pista(StreamKind.Audio, "opus", index: 2, ch: 2, sr: 48000),
        ]);

        var m = Bridge.ToMessage(info, "https://media.videocut/peli.mkv?v=1", 999);

        Assert.Equal("peli.mkv", m.Name);
        Assert.Equal(3840, m.Width);
        Assert.Equal(2160, m.Height);
        Assert.Equal(23.976, m.Fps);
        Assert.Equal(-0.021, m.StartTime);
        Assert.Equal(999, m.SizeBytes);
        Assert.Equal(3, m.Streams.Count);
        // Chromium usa los tiempos absolutos: reproductor = app + inicio del archivo.
        Assert.Equal(-0.021, m.TimeOffset);
    }

    [Fact]
    public void Preview_UsaLosNombresQueLeeElJs()
    {
        var j = Json(new PreviewMessage("ready", 1, "https://vistas.videocut/x.mp4?v=1", 0.012));
        Assert.Equal("preview", j.GetProperty("type").GetString());
        Assert.Equal("ready", j.GetProperty("state").GetString());
        Assert.Equal(0.012, j.GetProperty("timeOffset").GetDouble());
        foreach (var campo in new[] { "progress", "url", "message" })
            Assert.True(j.TryGetProperty(campo, out _), $"Falta el campo «{campo}».");
    }

    [Theory]
    [InlineData(@"C:\Users\x\AppData\Local\VideoCut\vistas\0a1b2c.mp4", "https://vistas.videocut/0a1b2c.mp4?v=7")]
    public void PreviewUrl_UsaElHostDeLasVistas(string ruta, string esperado) =>
        Assert.Equal(esperado, Bridge.PreviewUrl(ruta, 7));
}
