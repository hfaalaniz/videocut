# VideoCut

Cortador de video de escritorio, para uso personal, que conserva la calidad
original (corte sin recodificar).

- **Leer primero:** `PLAN.md` (decisiones y etapas) y `BITACORA.md` (qué está
  hecho y qué se aprendió).
- **Stack:** .NET 10. `src/VideoCut.Core` es el motor (ffprobe/ffmpeg).
  `src/VideoCut.App` (WinForms + WebView2) llega en la E2.
- **ffmpeg:** `pwsh tools\bajar-ffmpeg.ps1` lo deja en `vendor\ffmpeg`, versión
  7.1.1 fija con control de hash. `vendor/` no entra a git.
- **Pruebas:** `dotnet test tests/VideoCut.Core.Tests`. Generan sus propios
  videos de muestra con ffmpeg en una carpeta temporal. Los logs van a
  `diagnostico/logs/`.
- **Regla de calidad:** nada de recodificar el video entero. Un cambio en el
  corte tiene que seguir pasando `Mp4_PaquetesIdenticosBitABit`.
- Commits con el autor del repo (`Fabian Alaniz Developers-Soft`, configurado
  local), sin coautores.
