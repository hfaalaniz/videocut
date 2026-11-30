using VideoCut.Core;

namespace VideoCut.Core.Tests;

[Collection(nameof(ColeccionMuestras))]
public sealed class PreviewProxyTests(Muestras m)
{
    private readonly MediaProbe probe = new(m.Tools);
    private readonly PreviewProxy proxy = new(m.Tools);

    private string Cache(string nombre) => Path.Combine(m.Carpeta, "vistas-" + nombre);

    /// <summary>Tiempos (pts) de todos los cuadros de video, ordenados.</summary>
    private async Task<List<double>> TiemposDeCuadros(string archivo)
    {
        var r = await ProcessRunner.RunAsync(m.Tools.FfprobePath,
            ["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time", "-of", "csv=p=0", archivo], null, CancellationToken.None);
        return r.StdOut.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(l => l != "N/A")
            .Select(l => double.Parse(l, System.Globalization.CultureInfo.InvariantCulture))
            .Order()
            .ToList();
    }

    [Fact]
    public async Task Mpg_DaUnaCopiaH264De540ConAudio()
    {
        var info = await probe.ProbeAsync(m.Mpg);
        var copia = (await proxy.CreateAsync(info, Cache("formato"))).Path;

        var p = await probe.ProbeAsync(copia);
        var v = p.MainVideo!;
        Assert.Equal("h264", v.Codec);
        Assert.Equal(540, v.Height);
        Assert.Equal(960, v.Width);
        Assert.Equal("aac", Assert.Single(p.Streams, s => s.Kind == StreamKind.Audio).Codec);
        Assert.InRange(p.DurationSeconds, info.DurationSeconds - 0.15, info.DurationSeconds + 0.15);
    }

    [Fact]
    public async Task Copia_TieneUnKeyframeCadaMedioSegundo()
    {
        var info = await probe.ProbeAsync(m.Mpg);
        var copia = (await proxy.CreateAsync(info, Cache("keyframes"))).Path;

        var kf = await probe.GetKeyframesAsync(await probe.ProbeAsync(copia));
        Assert.True(kf.Count >= 11, $"Solo {kf.Count} keyframes en 6 s.");
        for (var i = 1; i < kf.Count; i++)
            Assert.True(kf[i] - kf[i - 1] <= PreviewProxy.KeyframeEvery + 0.05, $"Hueco de {kf[i] - kf[i - 1]:0.000} s entre keyframes.");
    }

    /// <summary>
    /// La condición para que los tiempos coincidan: para CADA cuadro, su tiempo
    /// en el original (relativo al inicio del archivo, como en la app) más el
    /// desfase medido da su tiempo en la copia (absoluto, como en el
    /// reproductor). Misma cantidad de cuadros, ±1 ms.
    /// </summary>
    [Theory]
    [InlineData("mpg")]
    [InlineData("mkv")]
    public async Task Copia_ElDesfaseAlineaTodosLosCuadros(string cual)
    {
        var origen = cual == "mpg" ? m.Mpg : m.Mkv;
        var info = await probe.ProbeAsync(origen);
        var r = await proxy.CreateAsync(info, Cache("cuadros-" + cual));

        var original = (await TiemposDeCuadros(origen)).Select(t => t - info.StartTimeSeconds).ToList();
        var copia = await TiemposDeCuadros(r.Path);

        Assert.Equal(original.Count, copia.Count);
        for (var i = 0; i < original.Count; i++)
            Assert.True(Math.Abs(original[i] + r.TimeOffset - copia[i]) <= 0.001,
                $"Cuadro {i}: original {original[i]:0.000000} + desfase {r.TimeOffset:0.000000} ≠ copia {copia[i]:0.000000}");
    }

    [Fact]
    public async Task VideoChico_NoSeAgranda()
    {
        var info = await probe.ProbeAsync(m.Mp4);   // 320×180
        var p = await probe.ProbeAsync((await proxy.CreateAsync(info, Cache("chico"))).Path);
        Assert.Equal(180, p.MainVideo!.Height);
        Assert.Equal(320, p.MainVideo.Width);
    }

    [Fact]
    public async Task SeReutiliza()
    {
        var info = await probe.ProbeAsync(m.Mpg);
        var carpeta = Cache("reuso");
        var primera = await proxy.CreateAsync(info, carpeta);
        File.SetLastWriteTimeUtc(primera.Path, DateTime.UtcNow.AddDays(-3));
        var contenido = await File.ReadAllBytesAsync(primera.Path);

        var progreso = new List<double>();
        var segunda = await proxy.CreateAsync(info, carpeta, new Progreso(progreso));

        Assert.Equal(primera, segunda);   // misma ruta y mismo desfase
        Assert.Equal(contenido, await File.ReadAllBytesAsync(segunda.Path));
        Assert.True(File.GetLastWriteTimeUtc(segunda.Path) > DateTime.UtcNow.AddMinutes(-1), "No se marcó como usada.");
        Assert.Equal([1.0], progreso);
    }

    [Fact]
    public async Task ElNombreCambiaSiCambiaElArchivo()
    {
        var copiaDelOriginal = m.Salida("cambia.mpg");
        File.Copy(m.Mpg, copiaDelOriginal, overwrite: true);
        var antes = PreviewProxy.CacheName(copiaDelOriginal);

        Assert.Equal(antes, PreviewProxy.CacheName(copiaDelOriginal));
        Assert.Equal(antes, PreviewProxy.CacheName(copiaDelOriginal.ToUpperInvariant()));
        File.SetLastWriteTimeUtc(copiaDelOriginal, DateTime.UtcNow.AddHours(-1));
        Assert.NotEqual(antes, PreviewProxy.CacheName(copiaDelOriginal));
        Assert.NotEqual(PreviewProxy.CacheName(m.Mpg), PreviewProxy.CacheName(m.Mp4));
    }

    [Fact]
    public async Task Cancelado_NoDejaArchivos()
    {
        var info = await probe.ProbeAsync(m.Mpg);
        var carpeta = Cache("cancelado");
        using var cts = new CancellationTokenSource();
        cts.Cancel();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => proxy.CreateAsync(info, carpeta, null, cts.Token));
        Assert.True(!Directory.Exists(carpeta) || Directory.GetFiles(carpeta).Length == 0);
    }

    [Fact]
    public async Task OrigenRoto_TiraFfmpegExceptionYNoDejaTemporales()
    {
        var info = await probe.ProbeAsync(m.Mpg);
        var roto = m.Salida("roto.mpg");
        await File.WriteAllTextAsync(roto, "esto no es un video");
        var carpeta = Cache("roto");

        await Assert.ThrowsAsync<FfmpegException>(() => proxy.CreateAsync(info with { Path = roto }, carpeta));
        Assert.Empty(Directory.GetFiles(carpeta));
    }

    [Fact]
    public void Prune_DejaLasMasRecientesYLaQueSeUsa()
    {
        var carpeta = Cache("limpieza");
        Directory.CreateDirectory(carpeta);
        var ahora = DateTime.UtcNow;
        var archivos = new List<string>();
        for (var i = 0; i < 13; i++)
        {
            var f = Path.Combine(carpeta, $"copia{i:00}.mp4");
            File.WriteAllText(f, "x");
            File.SetLastWriteTimeUtc(f, ahora.AddMinutes(-i));   // copia00 es la más reciente
            archivos.Add(f);
        }
        var temporal = Path.Combine(carpeta, "otra.videocut-tmp.mp4");
        File.WriteAllText(temporal, "x");
        File.SetLastWriteTimeUtc(temporal, ahora.AddDays(-10));

        PreviewProxy.Prune(carpeta, keep: 10, inUse: archivos[12]);

        for (var i = 0; i < 10; i++) Assert.True(File.Exists(archivos[i]), $"Borró una reciente: {i}");
        Assert.False(File.Exists(archivos[10]));
        Assert.False(File.Exists(archivos[11]));
        Assert.True(File.Exists(archivos[12]), "Borró la que está en uso.");
        Assert.True(File.Exists(temporal), "Tocó un temporal (puede estar escribiéndose).");
    }

    private sealed class Progreso(List<double> destino) : IProgress<double>
    {
        public void Report(double value) { lock (destino) destino.Add(value); }
    }
}
