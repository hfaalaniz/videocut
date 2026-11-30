using System.Globalization;
using VideoCut.Core;

namespace VideoCut.Core.Tests;

/// <summary>
/// Genera una sola vez los videos de muestra con ffmpeg, en una carpeta
/// temporal que se borra al final. Todos duran 10 s, a 30 cuadros por segundo,
/// con un keyframe cada 2 s exactos (0, 2, 4, 6, 8).
/// </summary>
public sealed class Muestras : IAsyncLifetime
{
    public FfmpegTools Tools { get; } = FfmpegTools.Find();
    public string Carpeta { get; } = Path.Combine(Path.GetTempPath(), "videocut-pruebas-" + Guid.NewGuid().ToString("N")[..8]);

    /// <summary>
    /// H.264 (con B-frames) + 2 pistas AAC (spa, eng), título "Prueba". (MP4 en
    /// ffmpeg 7.1 no guarda el título de cada pista: eso se prueba en el MKV.)
    /// </summary>
    public string Mp4 => Path.Combine(Carpeta, "muestra.mp4");

    /// <summary>
    /// H.264 + AAC (título de pista "Comentario") + subtítulos SRT + 3 capítulos.
    /// El AAC arranca en -0,021 s, así que el archivo no empieza en 0.
    /// </summary>
    public string Mkv => Path.Combine(Carpeta, "muestra.mkv");

    /// <summary>El MP4 con rotación de 90° por metadato.</summary>
    public string Rotado => Path.Combine(Carpeta, "rotado.mp4");

    /// <summary>MPEG-2 1280×720 a 25 cps, 6 s, con audio MP2: Chromium no lo reproduce.</summary>
    public string Mpg => Path.Combine(Carpeta, "muestra.mpg");

    /// <summary>
    /// MPEG-TS: H.264 con B-frames + AAC. Sin índice, y el DTS del keyframe
    /// cae 67 ms antes que su pts (E3.0c). El archivo arranca en ~1,4 s.
    /// </summary>
    public string Ts => Path.Combine(Carpeta, "muestra.ts");

    public static readonly double[] KeyframesEsperados = [0, 2, 4, 6, 8];

    public async Task InitializeAsync()
    {
        Directory.CreateDirectory(Carpeta);

        string[] video =
        [
            "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
            "-g", "60", "-keyint_min", "60", "-sc_threshold", "0",
        ];

        await Ffmpeg(
        [
            "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30:duration=10",
            "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=10",
            "-f", "lavfi", "-i", "sine=frequency=880:sample_rate=48000:duration=10",
            "-map", "0", "-map", "1", "-map", "2",
            .. video,
            "-c:a", "aac", "-b:a", "64k",
            "-metadata", "title=Prueba",
            "-metadata:s:a:0", "language=spa",
            "-metadata:s:a:1", "language=eng",
            Mp4,
        ]);

        var srt = Path.Combine(Carpeta, "subs.srt");
        await File.WriteAllTextAsync(srt,
            "1\n00:00:01,000 --> 00:00:02,500\nUno\n\n" +
            "2\n00:00:05,000 --> 00:00:06,500\nDos\n\n" +
            "3\n00:00:08,000 --> 00:00:09,500\nTres\n");

        var capitulos = Path.Combine(Carpeta, "capitulos.txt");
        await File.WriteAllTextAsync(capitulos,
            ";FFMETADATA1\n" +
            "[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=3000\ntitle=A\n" +
            "[CHAPTER]\nTIMEBASE=1/1000\nSTART=3000\nEND=7000\ntitle=B\n" +
            "[CHAPTER]\nTIMEBASE=1/1000\nSTART=7000\nEND=10000\ntitle=C\n");

        await Ffmpeg(
        [
            "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30:duration=10",
            "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=10",
            "-i", srt,
            "-i", capitulos,
            "-map", "0", "-map", "1", "-map", "2", "-map_chapters", "3",
            .. video,
            "-c:a", "aac", "-b:a", "64k",
            "-c:s", "srt",
            "-metadata:s:a:0", "title=Comentario",
            Mkv,
        ]);

        await Ffmpeg(["-display_rotation", "90", "-i", Mp4, "-map", "0", "-c", "copy", Rotado]);

        await Ffmpeg(
        [
            "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=25:duration=6",
            "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=6",
            "-c:v", "mpeg2video", "-q:v", "5", "-c:a", "mp2",
            Mpg,
        ]);

        await Ffmpeg(
        [
            "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30:duration=10",
            "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=10",
            .. video,
            "-c:a", "aac", "-b:a", "64k",
            Ts,
        ]);
    }

    public Task DisposeAsync()
    {
        try { Directory.Delete(Carpeta, recursive: true); } catch (IOException) { }
        return Task.CompletedTask;
    }

    public string Salida(string nombre) => Path.Combine(Carpeta, nombre);

    public async Task Ffmpeg(string[] args)
    {
        var r = await ProcessRunner.RunAsync(Tools.FfmpegPath, ["-hide_banner", "-nostdin", "-v", "error", "-y", .. args], null, CancellationToken.None);
        if (r.ExitCode != 0) throw new InvalidOperationException("ffmpeg falló al generar la muestra:\n" + r.StdErr);
    }

    /// <summary>
    /// Tamaño y MD5 de cada paquete de una pista, sin decodificar (framemd5 con
    /// -c copy). Si dos listas coinciden, los datos comprimidos son idénticos
    /// bit a bit.
    /// </summary>
    public async Task<List<Paquete>> Paquetes(string archivo, string pista)
    {
        var r = await ProcessRunner.RunAsync(Tools.FfmpegPath,
            ["-hide_banner", "-nostdin", "-v", "error", "-copyts", "-i", archivo, "-map", "0:" + pista, "-c", "copy", "-f", "framemd5", "-"],
            null, CancellationToken.None);
        if (r.ExitCode != 0) throw new InvalidOperationException("framemd5 falló:\n" + r.StdErr);

        double tb = 0;
        var lista = new List<Paquete>();
        foreach (var linea in r.StdOut.Split('\n'))
        {
            var l = linea.Trim();
            if (l.StartsWith("#tb ", StringComparison.Ordinal))
            {
                // "#tb 0: 1/15360"
                var f = l[(l.IndexOf(':') + 1)..].Trim().Split('/');
                tb = double.Parse(f[0], CultureInfo.InvariantCulture) / double.Parse(f[1], CultureInfo.InvariantCulture);
                continue;
            }
            if (l.Length == 0 || l.StartsWith('#')) continue;
            // stream, dts, pts, duration, size, md5 y, en TS, los datos laterales
            // del paquete ("S=1, 1, <md5 del dato>", el mismo en todos): por eso
            // las columnas van por posición y no desde el final.
            var c = l.Split(',', StringSplitOptions.TrimEntries);
            var pts = long.Parse(c[2], CultureInfo.InvariantCulture) * tb;
            lista.Add(new Paquete(pts, c[4] + ":" + c[5]));
        }
        if (tb == 0) throw new InvalidOperationException("framemd5 no informó la base de tiempo.");
        return lista;
    }

    /// <summary>Un paquete: su pts en segundos y su identidad (tamaño:md5).</summary>
    public sealed record Paquete(double Pts, string Id);

    public static string S(double d) => d.ToString(CultureInfo.InvariantCulture);
}

[CollectionDefinition(nameof(ColeccionMuestras))]
public sealed class ColeccionMuestras : ICollectionFixture<Muestras>;
