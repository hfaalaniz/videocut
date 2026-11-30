using VideoCut.App;

namespace VideoCut.App.Tests;

public sealed class ArranqueTests
{
    // La etapa va por nombre: EtapaArranque es internal y un método de prueba público no puede recibirla.
    [Theory]
    [InlineData(nameof(EtapaArranque.Ffmpeg), "Buscando ffmpeg…")]
    [InlineData(nameof(EtapaArranque.Reproductor), "Preparando el reproductor…")]
    [InlineData(nameof(EtapaArranque.Editor), "Cargando el editor…")]
    [InlineData(nameof(EtapaArranque.Abriendo), "Abriendo el video…")]
    public void CadaEtapaTieneSuTexto(string etapa, string esperado) =>
        Assert.Equal(esperado, TextosArranque.Etapa(Enum.Parse<EtapaArranque>(etapa)));

    [Fact]
    public void Abriendo_DiceElNombreDelArchivo() =>
        Assert.Equal("Abriendo viaje año #1.mkv…", TextosArranque.Etapa(EtapaArranque.Abriendo, "viaje año #1.mkv"));

    [Fact]
    public void LasEtapasNoRepitenTexto()
    {
        var textos = Enum.GetValues<EtapaArranque>().Select(e => TextosArranque.Etapa(e)).ToList();
        Assert.All(textos, t => Assert.False(string.IsNullOrWhiteSpace(t)));
        Assert.Equal(textos.Count, textos.Distinct().Count());
    }

    [Theory]
    [InlineData("1.0.0", "versión 1.0.0")]
    [InlineData("1.0.0+a27741f0c3d2", "versión 1.0.0")]   // el SDK agrega el commit
    [InlineData("", "")]
    public void Version_SinElCommit(string producto, string esperado) =>
        Assert.Equal(esperado, TextosArranque.Version(producto));
}
