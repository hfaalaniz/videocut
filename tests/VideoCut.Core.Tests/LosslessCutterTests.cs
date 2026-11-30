using VideoCut.Core;

namespace VideoCut.Core.Tests;

public sealed class KeyframeAtOrBeforeTests
{
    private static readonly double[] Kf = [0, 2, 4, 6, 8];

    [Theory]
    [InlineData(0.0, 0.0)]
    [InlineData(3.5, 2.0)]
    [InlineData(4.0, 4.0)]
    [InlineData(3.9995, 4.0)]   // dentro del margen: cae sobre el keyframe
    [InlineData(3.99, 2.0)]
    [InlineData(9.5, 8.0)]
    public void DevuelveElUltimoKeyframeQueNoPasaDelInicio(double inicio, double esperado) =>
        Assert.Equal(esperado, LosslessCutter.KeyframeAtOrBefore(Kf, inicio), 6);

    [Fact]
    public void SinKeyframes_EsCero() =>
        Assert.Equal(0, LosslessCutter.KeyframeAtOrBefore([], 5));
}

[Collection(nameof(ColeccionMuestras))]
public sealed class LosslessCutterTests(Muestras m)
{
    private readonly MediaProbe probe = new(m.Tools);
    private readonly LosslessCutter cutter = new(m.Tools);

    private async Task<(MediaInfo info, IReadOnlyList<double> kf)> Leer(string path)
    {
        var info = await probe.ProbeAsync(path);
        return (info, await probe.GetKeyframesAsync(info));
    }

    /// <summary>
    /// Posición donde <paramref name="parte"/> aparece entera y seguida dentro
    /// de <paramref name="todo"/> (comparando tamaño y MD5), o -1.
    /// </summary>
    private static int PosicionContigua(List<Muestras.Paquete> todo, List<Muestras.Paquete> parte)
    {
        for (var i = 0; i + parte.Count <= todo.Count; i++)
        {
            var ok = true;
            for (var j = 0; j < parte.Count && ok; j++) ok = todo[i + j].Id == parte[j].Id;
            if (ok) return i;
        }
        return -1;
    }

    /// <summary>Cuánto se corrió en el tiempo la pista al cortarla (pts original − pts nuevo).</summary>
    private async Task<double> Corrimiento(string original, string cortado, string pista)
    {
        var o = await m.Paquetes(original, pista);
        var c = await m.Paquetes(cortado, pista);
        var i = PosicionContigua(o, c);
        Assert.True(i >= 0, $"La pista {pista} del corte no es un tramo del original.");
        return o[i].Pts - c[0].Pts;
    }

    private const double Cuadro = 1.0 / 30;

    [Fact]
    public async Task Mp4_ArrancaEnElKeyframeAnteriorYTerminaPocoDespuesDelFin()
    {
        var (_, kf) = await Leer(m.Mp4);
        var salida = m.Salida("corte-duracion.mp4");

        var r = await cutter.CutAsync(new CutRequest(m.Mp4, salida, 3.5, 7.0), kf);

        Assert.Equal(2.0, r.ActualStart, 3);
        Assert.Equal(7.0, r.RequestedEnd, 6);
        Assert.InRange(r.ActualEnd, 7.0, 7.0 + 6 * Cuadro + 0.002);
        Assert.Equal(r.ActualEnd - r.ActualStart, r.Duration, 6);
        var info = await probe.ProbeAsync(salida);
        Assert.InRange(info.DurationSeconds, 4.9, 5.2);
    }

    /// <summary>
    /// ActualEnd tiene que coincidir con lo que se mide a mano en la salida:
    /// inicio real + (pts del último cuadro + 1 cuadro − pts del primero).
    /// </summary>
    [Theory]
    [InlineData(3.5, 7.0)]
    [InlineData(4.7, 8.0)]
    [InlineData(0.0, 10.0)]
    public async Task Mp4_ActualEndEsElFinDelUltimoCuadroDeLaSalida(double inicio, double fin)
    {
        var (_, kf) = await Leer(m.Mp4);
        var salida = m.Salida($"corte-fin-{inicio}-{fin}.mp4");

        var r = await cutter.CutAsync(new CutRequest(m.Mp4, salida, inicio, fin), kf);

        var v = await m.Paquetes(salida, "v:0");
        var esperado = r.ActualStart + (v.Max(p => p.Pts) + Cuadro - v.Min(p => p.Pts));
        Assert.Equal(esperado, r.ActualEnd, 3);
        Assert.InRange(r.ActualEnd, fin - 0.002, fin + 6 * Cuadro + 0.002);
    }

    /// <summary>
    /// Sincronía: el video y los audios se corren en el tiempo lo mismo
    /// (±1 paquete AAC = 1024/48000 s).
    /// </summary>
    [Theory]
    [InlineData(3.5, 7.0)]
    [InlineData(4.7, 8.0)]
    public async Task Mp4_ConservaLaSincroniaEntreVideoYAudio(double inicio, double fin)
    {
        var (_, kf) = await Leer(m.Mp4);
        var salida = m.Salida($"corte-sincronia-{inicio}-{fin}.mp4");

        await cutter.CutAsync(new CutRequest(m.Mp4, salida, inicio, fin), kf);

        var video = await Corrimiento(m.Mp4, salida, "v:0");
        var audio0 = await Corrimiento(m.Mp4, salida, "a:0");
        var audio1 = await Corrimiento(m.Mp4, salida, "a:1");
        const double unPaqueteAac = 1024.0 / 48000;
        Assert.True(Math.Abs(video - audio0) <= unPaqueteAac, $"Desincronía a:0 = {video - audio0:0.000000} s");
        Assert.True(Math.Abs(video - audio1) <= unPaqueteAac, $"Desincronía a:1 = {video - audio1:0.000000} s");
    }

    [Fact]
    public async Task Mp4_ConservaTodasLasPistasCodecsIdiomasYTitulo()
    {
        var (orig, kf) = await Leer(m.Mp4);
        var salida = m.Salida("corte-pistas.mp4");

        await cutter.CutAsync(new CutRequest(m.Mp4, salida, 2.0, 6.0), kf);

        var info = await probe.ProbeAsync(salida);
        Assert.Equal("Prueba", info.Title);
        Assert.Equal(orig.Streams.Count, info.Streams.Count);
        for (var i = 0; i < orig.Streams.Count; i++)
        {
            Assert.Equal(orig.Streams[i].Kind, info.Streams[i].Kind);
            Assert.Equal(orig.Streams[i].Codec, info.Streams[i].Codec);
            Assert.Equal(orig.Streams[i].Language, info.Streams[i].Language);
            Assert.Equal(orig.Streams[i].Width, info.Streams[i].Width);
            Assert.Equal(orig.Streams[i].SampleRate, info.Streams[i].SampleRate);
        }
    }

    /// <summary>
    /// La prueba de "sin pérdida": los paquetes comprimidos de la salida son
    /// un tramo continuo e idéntico bit a bit de los del original.
    /// </summary>
    [Theory]
    [InlineData("v:0", 3.5, 7.0)]
    [InlineData("a:0", 3.5, 7.0)]
    [InlineData("a:1", 3.5, 7.0)]
    [InlineData("v:0", 0.0, 10.0)]
    public async Task Mp4_PaquetesIdenticosBitABit(string pista, double inicio, double fin)
    {
        var (_, kf) = await Leer(m.Mp4);
        var salida = m.Salida($"corte-bits-{pista.Replace(':', '_')}-{inicio}-{fin}.mp4");

        await cutter.CutAsync(new CutRequest(m.Mp4, salida, inicio, fin), kf);

        var original = await m.Paquetes(m.Mp4, pista);
        var cortado = await m.Paquetes(salida, pista);

        Assert.NotEmpty(cortado);
        // Un corte sin pérdida tiene casi todos los paquetes del tramo, no unos pocos.
        Assert.True(cortado.Count >= (fin - inicio) / Cuadro * (pista.StartsWith('v') ? 1 : 0.6),
            $"Solo {cortado.Count} paquetes en {pista}.");
        Assert.True(PosicionContigua(original, cortado) >= 0,
            $"Los {cortado.Count} paquetes de {pista} no son un tramo idéntico del original ({original.Count}).");
    }

    [Fact]
    public async Task Mp4_ElVideoCortadoEmpiezaJustoEnElKeyframe()
    {
        var (_, kf) = await Leer(m.Mp4);
        var salida = m.Salida("corte-arranque.mp4");

        await cutter.CutAsync(new CutRequest(m.Mp4, salida, 4.7, 8.0), kf);

        var original = await m.Paquetes(m.Mp4, "v:0");
        var cortado = await m.Paquetes(salida, "v:0");
        // 30 cuadros/s: el keyframe de 4 s es el paquete 120 en orden de decodificación.
        Assert.Equal(120, PosicionContigua(original, cortado));
        // De 4,0 a 8,0 s son 120 cuadros; sin recodificar se cuelan hasta 3 más
        // (los que se muestran después del fin pero hacen falta para decodificar).
        Assert.InRange(cortado.Count, 120, 123);
    }

    /// <summary>
    /// En un MKV con B-frames, un inicio en el keyframe (o hasta ~100–130 ms
    /// después) cortaba desde el keyframe ANTERIOR, mientras ActualStart
    /// informaba el pedido (diagnostico/medir-ss-mkv.ps1). El corte tiene que
    /// arrancar en el keyframe que informa, sin perder la sincronía.
    /// </summary>
    [Theory]
    [InlineData(0.0)]
    [InlineData(0.05)]
    [InlineData(0.10)]
    [InlineData(0.5)]
    public async Task Mkv_ArrancaEnElKeyframeQueInforma(double despues)
    {
        var (_, kf) = await Leer(m.Mkv);
        var salida = m.Salida($"corte-arranque-mkv-{despues}.mkv");
        var inicio = kf[2] + despues;

        var r = await cutter.CutAsync(new CutRequest(m.Mkv, salida, inicio, inicio + 1.5), kf);

        Assert.Equal(kf[2], r.ActualStart, 6);
        var original = await m.Paquetes(m.Mkv, "v:0");
        var cortado = await m.Paquetes(salida, "v:0");
        // 30 cuadros/s: el keyframe de "4 s" (4,021 en este MKV) es el paquete 120.
        Assert.Equal(120, PosicionContigua(original, cortado));
        var video = await Corrimiento(m.Mkv, salida, "v:0");
        var audio = await Corrimiento(m.Mkv, salida, "a:0");
        Assert.True(Math.Abs(video - audio) <= 1024.0 / 48000, $"Desincronía = {video - audio:0.000000} s");
    }

    /// <summary>
    /// En un MPEG-TS con B-frames, ffmpeg recorta por DTS y el keyframe tiene
    /// su DTS 67 ms antes que su pts: salían cortes sin video o desde el
    /// keyframe siguiente (diagnostico/medir-ts.ps1). Desde el primer keyframe,
    /// su DTS cae antes del 0 del archivo y un recorte en 0 lo descartaba.
    /// </summary>
    [Theory]
    [InlineData(2, 0.0)]
    [InlineData(2, 0.05)]
    [InlineData(2, 0.10)]
    [InlineData(2, 0.5)]
    [InlineData(0, 0.0)]
    public async Task Ts_ArrancaEnElKeyframeQueInforma(int keyframe, double despues)
    {
        var (_, kf) = await Leer(m.Ts);
        var salida = m.Salida($"corte-arranque-ts-{keyframe}-{despues}.ts");
        var inicio = kf[keyframe] + despues;
        var fin = inicio + 1.5;

        var r = await cutter.CutAsync(new CutRequest(m.Ts, salida, inicio, fin), kf);

        Assert.Equal(kf[keyframe], r.ActualStart, 6);
        var original = await m.Paquetes(m.Ts, "v:0");
        var cortado = await m.Paquetes(salida, "v:0");
        // 30 cuadros/s y un keyframe cada 2 s: el keyframe N es el paquete 60·N.
        Assert.Equal(60 * keyframe, PosicionContigua(original, cortado));
        // Todos los cuadros del keyframe al fin, y hasta 3 más (B-frames).
        var minimo = (int)Math.Round((fin - kf[keyframe]) / Cuadro);
        Assert.InRange(cortado.Count, minimo, minimo + 3);
        var video = await Corrimiento(m.Ts, salida, "v:0");
        var audio = await Corrimiento(m.Ts, salida, "a:0");
        Assert.True(Math.Abs(video - audio) <= 1024.0 / 48000, $"Desincronía = {video - audio:0.000000} s");
    }

    /// <summary>
    /// El MPEG-PS (.mpg, MPEG-2 + MP2) tampoco tiene índice y fallaba igual que
    /// el TS, con errores al decodificar (diagnostico/medir-ts.ps1).
    /// </summary>
    [Theory]
    [InlineData(0.0)]
    [InlineData(0.05)]
    [InlineData(0.10)]
    public async Task Mpg_ArrancaEnElKeyframe(double despues)
    {
        var (info, kf) = await Leer(m.Mpg);
        var salida = m.Salida($"corte-arranque-mpg-{despues}.mpg");
        var k = kf.First(t => t >= 2.0);
        var inicio = k + despues;
        var fin = inicio + 1.5;

        var r = await cutter.CutAsync(new CutRequest(m.Mpg, salida, inicio, fin), kf);

        Assert.Equal(k, r.ActualStart, 6);
        var original = await m.Paquetes(m.Mpg, "v:0");
        var cortado = await m.Paquetes(salida, "v:0");
        // El paquete del keyframe en el original (Paquetes da tiempos absolutos).
        var esperado = original.FindIndex(p => Math.Abs(p.Pts - (k + info.StartTimeSeconds)) < 0.001);
        Assert.True(esperado >= 0, "No se encontró el keyframe en el original.");
        Assert.Equal(esperado, PosicionContigua(original, cortado));
        var minimo = (int)Math.Round((fin - k) * 25);
        Assert.InRange(cortado.Count, minimo, minimo + 3);
        var video = await Corrimiento(m.Mpg, salida, "v:0");
        var audio = await Corrimiento(m.Mpg, salida, "a:0");
        Assert.True(Math.Abs(video - audio) <= 1152.0 / 48000, $"Desincronía = {video - audio:0.000000} s");
        var dec = await ProcessRunner.RunAsync(m.Tools.FfmpegPath,
            ["-hide_banner", "-nostdin", "-v", "error", "-i", salida, "-f", "null", "-"], null, CancellationToken.None);
        Assert.True(string.IsNullOrWhiteSpace(dec.StdErr), "Errores al decodificar:\n" + dec.StdErr);
    }

    /// <summary>
    /// Una comilla simple o un acento en la ruta del original no tienen que
    /// romper el corte (desde la E3.0b hasta la E3.0c la ruta iba en una lista
    /// de concat, con su propio escape).
    /// </summary>
    [Fact]
    public async Task RutaConComillaYAcento_SeCortaIgual()
    {
        var origen = m.Salida("o'brien año.mp4");
        File.Copy(m.Mp4, origen, overwrite: true);
        var (_, kf) = await Leer(origen);
        var salida = m.Salida("o'brien año_corte.mp4");

        var r = await cutter.CutAsync(new CutRequest(origen, salida, 4.7, 8.0), kf);

        Assert.Equal(4.0, r.ActualStart, 3);
        Assert.Equal(120, PosicionContigua(await m.Paquetes(m.Mp4, "v:0"), await m.Paquetes(salida, "v:0")));
    }

    [Fact]
    public async Task Mkv_ConservaSubtitulosCapitulosYTituloDePista()
    {
        var (_, kf) = await Leer(m.Mkv);
        var salida = m.Salida("corte.mkv");

        var r = await cutter.CutAsync(new CutRequest(m.Mkv, salida, 5.3, 9.0), kf);

        Assert.Equal(kf[2], r.ActualStart, 6);     // el keyframe de "4 s" (4,021 en este MKV)
        Assert.InRange(r.ActualEnd, 9.0 - 0.002, 9.0 + 6 * Cuadro + 0.002);
        var info = await probe.ProbeAsync(salida);
        Assert.Single(info.Streams, s => s.Kind == StreamKind.Subtitle);
        Assert.True(info.ChapterCount >= 1, "Se perdieron los capítulos.");
        Assert.Equal("Comentario", Assert.Single(info.Streams, s => s.Kind == StreamKind.Audio).Title);
        // Los subtítulos "Dos" (5,0–6,5) y "Tres" (8,0–9,5) empiezan dentro del
        // tramo y se conservan enteros, aunque "Tres" termine después del fin
        // (por eso no se mide acá la duración del archivo: la del video es ActualEnd).
        Assert.Equal(2, (await m.Paquetes(salida, "s:0")).Count);
    }

    [Fact]
    public async Task Rotado_ConservaLaRotacion()
    {
        var (orig, kf) = await Leer(m.Rotado);
        var salida = m.Salida("corte-rotado.mp4");

        await cutter.CutAsync(new CutRequest(m.Rotado, salida, 2.0, 6.0), kf);

        var info = await probe.ProbeAsync(salida);
        Assert.Equal(orig.MainVideo!.Rotation, info.MainVideo!.Rotation);
    }

    [Fact]
    public async Task Progreso_VaDeCeroAUnoSinRetroceder()
    {
        var (_, kf) = await Leer(m.Mp4);
        var valores = new List<double>();
        var progreso = new ProgresoSincronico(valores);

        await cutter.CutAsync(new CutRequest(m.Mp4, m.Salida("corte-progreso.mp4"), 0, 10), kf, progreso);

        // ffmpeg da siempre al menos su valor final (medido: uno solo, porque la
        // copia es muy rápida) y CutAsync agrega el 1 al terminar: si llega uno
        // solo, el progreso de ffmpeg no está cableado.
        Assert.True(valores.Count >= 2, $"Llegaron {valores.Count} valores de progreso.");
        Assert.Equal(1.0, valores[^1]);
        Assert.All(valores, v => Assert.InRange(v, 0, 1));
        for (var i = 1; i < valores.Count; i++)
            Assert.True(valores[i] >= valores[i - 1], $"El progreso retrocedió: {valores[i - 1]} → {valores[i]}");
    }

    [Fact]
    public async Task Cancelado_NoDejaArchivos()
    {
        var (_, kf) = await Leer(m.Mp4);
        var salida = m.Salida("corte-cancelado.mp4");
        using var cts = new CancellationTokenSource();
        cts.Cancel();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(
            () => cutter.CutAsync(new CutRequest(m.Mp4, salida, 0, 5), kf, null, cts.Token));

        Assert.False(File.Exists(salida));
        Assert.Empty(Directory.GetFiles(m.Carpeta, "corte-cancelado*"));
    }

    /// <summary>
    /// ffmpeg falla cuando ya empezó a escribir: el MKV (con subtítulos SRT) se
    /// lee bien, pero MP4 no acepta esos subtítulos y el muxer se corta al armar
    /// el archivo. Antes se usaba un origen falso; desde la E3.0b el motor lee
    /// el original con ffprobe antes de cortar, y eso fallaba primero sin que
    /// ffmpeg llegara a escribir (la mutación sin-temporal pasaba).
    /// </summary>
    [Fact]
    public async Task SiFfmpegFalla_NoPisaLaSalidaExistenteNiDejaTemporales()
    {
        var (_, kf) = await Leer(m.Mkv);
        var salida = m.Salida("salida-previa.mp4");
        await File.WriteAllTextAsync(salida, "contenido previo");

        var ex = await Assert.ThrowsAsync<FfmpegException>(
            () => cutter.CutAsync(new CutRequest(m.Mkv, salida, 0, 5), kf));

        Assert.False(string.IsNullOrWhiteSpace(ex.StdErr));
        Assert.Equal("contenido previo", await File.ReadAllTextAsync(salida));
        Assert.Empty(Directory.GetFiles(m.Carpeta, "*videocut-tmp*"));
    }

    [Fact]
    public async Task NoDejaSobrescribirElOrigen()
    {
        var antes = await File.ReadAllBytesAsync(m.Mp4);

        await Assert.ThrowsAsync<ArgumentException>(
            () => cutter.CutAsync(new CutRequest(m.Mp4, m.Mp4.ToUpperInvariant(), 0, 5), []));

        Assert.Equal(antes, await File.ReadAllBytesAsync(m.Mp4));
    }

    [Theory]
    [InlineData(-1.0, 5.0)]
    [InlineData(5.0, 5.0)]
    [InlineData(6.0, 5.0)]
    public async Task RangoInvalido_SeRechazaAntesDeCorrerFfmpeg(double inicio, double fin)
    {
        var salida = m.Salida($"rango-{inicio}-{fin}.mp4");
        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(
            () => cutter.CutAsync(new CutRequest(m.Mp4, salida, inicio, fin), []));
        Assert.False(File.Exists(salida));
    }

    [Fact]
    public async Task OrigenInexistente_SeRechaza() =>
        await Assert.ThrowsAsync<FileNotFoundException>(
            () => cutter.CutAsync(new CutRequest(m.Salida("no-existe.mp4"), m.Salida("x.mp4"), 0, 5), []));

    [Fact]
    public async Task SalidaSinExtension_SeRechaza() =>
        await Assert.ThrowsAsync<ArgumentException>(
            () => cutter.CutAsync(new CutRequest(m.Mp4, m.Salida("sin-extension"), 0, 5), []));

    /// <summary>Progress&lt;T&gt; reporta en otro hilo y puede llegar tarde; este no.</summary>
    private sealed class ProgresoSincronico(List<double> destino) : IProgress<double>
    {
        public void Report(double value) { lock (destino) destino.Add(value); }
    }
}
