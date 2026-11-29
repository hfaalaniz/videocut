using VideoCut.Core;

namespace VideoCut.Core.Tests;

/// <summary>
/// La cuenta del progreso, con líneas armadas a mano: una copia real es tan
/// rápida que ffmpeg da un solo valor, al final (medido el 29/11/2026).
/// </summary>
public sealed class ProgressMathTests
{
    [Theory]
    [InlineData("out_time_us=0", 10.0, 0.0)]
    [InlineData("out_time_us=2500000", 10.0, 0.25)]
    [InlineData("out_time_us=7500000", 10.0, 0.75)]
    [InlineData("out_time_us=10000000", 10.0, 1.0)]
    [InlineData("out_time_us=12000000", 10.0, 1.0)]    // se pasa del total: queda en 1
    [InlineData("out_time_us=-50000", 10.0, 0.0)]      // negativo: queda en 0
    [InlineData("out_time_us=1000000", 4.0, 0.25)]
    public void CalculaElAvance(string linea, double total, double esperado) =>
        Assert.Equal(esperado, ProgressMath.FromLine(linea, total)!.Value, 6);

    [Theory]
    [InlineData("out_time_us=N/A", 10.0)]
    [InlineData("out_time_ms=2500000", 10.0)]
    [InlineData("progress=continue", 10.0)]
    [InlineData("", 10.0)]
    [InlineData("out_time_us=2500000", 0.0)]
    public void IgnoraLoQueNoEsAvance(string linea, double total) =>
        Assert.Null(ProgressMath.FromLine(linea, total));

    [Fact]
    public void UnaSecuenciaCrecienteDaUnAvanceCreciente()
    {
        var valores = new[] { 0L, 1_000_000, 4_000_000, 9_000_000 }
            .Select(us => ProgressMath.FromLine($"out_time_us={us}", 10)!.Value)
            .ToList();
        for (var i = 1; i < valores.Count; i++) Assert.True(valores[i] > valores[i - 1]);
    }
}
