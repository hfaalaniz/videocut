using System.Text.Json;
using VideoCut.App;

namespace VideoCut.App.Tests;

public sealed class ExportTests
{
    [Fact]
    public void NombrePropuesto_EsElOriginalConCorte() =>
        Assert.Equal(@"C:\Videos\viaje.mp4".Replace("viaje.mp4", "viaje_corte.mp4"),
            ExportNaming.DefaultOutputPath(@"C:\Videos\viaje.mp4", _ => false));

    [Fact]
    public void NombrePropuesto_NoPisaUnCorteAnterior()
    {
        var existentes = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            @"C:\Videos\viaje_corte.mkv",
            @"C:\Videos\viaje_corte (2).mkv",
        };
        Assert.Equal(@"C:\Videos\viaje_corte (3).mkv", ExportNaming.DefaultOutputPath(@"C:\Videos\viaje.mkv", existentes.Contains));
    }

    [Fact]
    public void NombrePropuesto_ConservaPuntosYEspacios() =>
        Assert.Equal(@"C:\V\mi video.2024_corte.mov", ExportNaming.DefaultOutputPath(@"C:\V\mi video.2024.mov", _ => false));

    [Theory]
    [InlineData(@"C:\V\a.mp4", @"C:\V\a.mp4", true)]
    [InlineData(@"C:\V\a.mp4", @"c:\v\A.MP4", true)]
    [InlineData(@"C:\V\a.mp4", @"C:\V\.\a.mp4", true)]
    [InlineData(@"C:\V\a.mp4", @"C:\V\a_corte.mp4", false)]
    public void MismoArchivo(string a, string b, bool esperado) =>
        Assert.Equal(esperado, ExportNaming.IsSameFile(a, b));

    // ---- contrato ----

    [Fact]
    public void Parse_Export_TraeElTramo()
    {
        var m = Assert.IsType<ExportRequestMessage>(Bridge.Parse("""{"type":"export","start":3.5,"end":7}"""));
        Assert.Equal(3.5, m.Start);
        Assert.Equal(7, m.End);
    }

    [Theory]
    [InlineData("""{"type":"cancelExport"}""", typeof(CancelExportMessage))]
    [InlineData("""{"type":"showOutput"}""", typeof(ShowOutputMessage))]
    public void Parse_MensajesDeExportacion(string json, Type esperado) =>
        Assert.IsType(esperado, Bridge.Parse(json));

    [Fact]
    public void ExportStatus_UsaLosNombresQueLeeElJs()
    {
        var j = JsonDocument.Parse(Bridge.Serialize(
            new ExportStatusMessage("done", 1, @"C:\v\a_corte.mp4", "a_corte.mp4", 2, 7.1, 3.5, 7))).RootElement;
        Assert.Equal("exportStatus", j.GetProperty("type").GetString());
        foreach (var campo in new[] { "state", "progress", "output", "name", "actualStart", "actualEnd", "requestedStart", "requestedEnd", "message" })
            Assert.True(j.TryGetProperty(campo, out _), $"Falta el campo «{campo}».");
        Assert.Equal("done", j.GetProperty("state").GetString());
        Assert.Equal(7.1, j.GetProperty("actualEnd").GetDouble());
    }

    [Fact]
    public void RequestExport_SeLlamaAsi() =>
        Assert.Equal("requestExport", JsonDocument.Parse(Bridge.Serialize(new RequestExportMessage())).RootElement.GetProperty("type").GetString());
}
