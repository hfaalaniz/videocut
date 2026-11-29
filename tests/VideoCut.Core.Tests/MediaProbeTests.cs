using VideoCut.Core;

namespace VideoCut.Core.Tests;

[Collection(nameof(ColeccionMuestras))]
public sealed class MediaProbeTests(Muestras m)
{
    private readonly MediaProbe probe = new(m.Tools);

    [Fact]
    public async Task Mp4_LeeDuracionPistasIdiomasYTitulo()
    {
        var info = await probe.ProbeAsync(m.Mp4);

        Assert.InRange(info.DurationSeconds, 9.9, 10.2);
        Assert.Equal("Prueba", info.Title);

        var v = Assert.Single(info.Streams, s => s.Kind == StreamKind.Video);
        Assert.Equal("h264", v.Codec);
        Assert.Equal(320, v.Width);
        Assert.Equal(180, v.Height);
        Assert.NotNull(v.FrameRate);
        Assert.Equal(30, v.FrameRate!.Value, 2);
        Assert.Same(v, info.MainVideo);

        var audios = info.Streams.Where(s => s.Kind == StreamKind.Audio).ToList();
        Assert.Equal(2, audios.Count);
        Assert.All(audios, a => Assert.Equal("aac", a.Codec));
        Assert.Equal("spa", audios[0].Language);
        Assert.Equal("eng", audios[1].Language);
        Assert.Equal(48000, audios[0].SampleRate);
        Assert.Equal(1, audios[0].Channels);
    }

    [Fact]
    public async Task Mkv_LeeSubtitulosCapitulosYTituloDePista()
    {
        var info = await probe.ProbeAsync(m.Mkv);

        Assert.Equal(3, info.ChapterCount);
        Assert.Equal("Comentario", Assert.Single(info.Streams, s => s.Kind == StreamKind.Audio).Title);
        var sub = Assert.Single(info.Streams, s => s.Kind == StreamKind.Subtitle);
        Assert.Equal("subrip", sub.Codec);
    }

    [Fact]
    public async Task Rotado_LeeLaRotacion()
    {
        var normal = await probe.ProbeAsync(m.Mp4);
        var rotado = await probe.ProbeAsync(m.Rotado);

        Assert.Null(normal.MainVideo!.Rotation);
        Assert.NotNull(rotado.MainVideo!.Rotation);
        Assert.Equal(90, Math.Abs(rotado.MainVideo.Rotation!.Value));
    }

    [Theory]
    [InlineData("mp4")]
    [InlineData("mkv")]
    public async Task Keyframes_CadaDosSegundos(string cual)
    {
        var info = await probe.ProbeAsync(cual == "mp4" ? m.Mp4 : m.Mkv);
        var kf = await probe.GetKeyframesAsync(info);

        // El primero cae en 0 o apenas después (en el MKV el archivo arranca con
        // el audio, 21 ms antes que el video); de ahí en más, cada 2 s exactos.
        Assert.Equal(Muestras.KeyframesEsperados.Length, kf.Count);
        Assert.InRange(kf[0], 0, 0.05);
        for (var i = 0; i < kf.Count; i++)
            Assert.Equal(Muestras.KeyframesEsperados[i], kf[i] - kf[0], 3);
    }

    /// <summary>
    /// El primer keyframe cae donde empieza el video, medido desde el inicio
    /// del archivo: 0 en el MP4, 0,021 en el MKV (el audio arranca antes).
    /// </summary>
    [Theory]
    [InlineData("mp4", 0.0)]
    [InlineData("mkv", 0.021)]
    public async Task Keyframes_SeMidenDesdeElInicioDelArchivo(string cual, double esperado)
    {
        var info = await probe.ProbeAsync(cual == "mp4" ? m.Mp4 : m.Mkv);
        var kf = await probe.GetKeyframesAsync(info);

        var video = info.MainVideo!;
        Assert.NotNull(video.StartTimeSeconds);
        Assert.Equal(video.StartTimeSeconds!.Value - info.StartTimeSeconds, kf[0], 3);
        Assert.Equal(esperado, kf[0], 3);
    }

    [Theory]
    [InlineData("mp4")]
    [InlineData("mkv")]
    public async Task VideoSpan_DuraDiezSegundos(string cual)
    {
        var info = await probe.ProbeAsync(cual == "mp4" ? m.Mp4 : m.Mkv);
        Assert.Equal(10.0, (await probe.GetVideoSpanAsync(info))!.Value, 2);
    }

    [Fact]
    public async Task ArchivoQueNoEsVideo_TiraFfmpegException()
    {
        var falso = m.Salida("no-es-video.mp4");
        await File.WriteAllTextAsync(falso, "esto no es un video");

        var ex = await Assert.ThrowsAsync<FfmpegException>(() => probe.ProbeAsync(falso));
        Assert.False(string.IsNullOrWhiteSpace(ex.StdErr));
    }
}
