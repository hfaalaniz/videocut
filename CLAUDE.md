# VideoCut

Cortador de video de escritorio, para uso personal, que conserva la calidad
original (corte sin recodificar).

- **Leer primero:** `PLAN.md` (decisiones y etapas) y `BITACORA.md` (qué está
  hecho y qué se aprendió).
- **Stack:** .NET 10. `src/VideoCut.Core` es el motor (ffprobe/ffmpeg).
  `src/VideoCut.App` es la ventana (WinForms + WebView2): lo visual en
  `MainForm.Designer.cs` (posiciones fijas, handlers con nombre, editable con
  el diseñador de Visual Studio) y la edición en `wwwroot/`. El contrato de
  mensajes está en `Bridge.cs` y `wwwroot/js/app.js`: se cambian juntos.
- **Verificación completa de una parte:** `dotnet test` de las dos suites,
  `node --test "tests/web/*.test.mjs"`, `node diagnostico/humo/humo-e2.mjs`
  (después de `dotnet build src/VideoCut.App`) y
  `node diagnostico/romper/romper.mjs <e1|e2>` (mutaciones con testigo).
- **ffmpeg:** `pwsh tools\bajar-ffmpeg.ps1` lo deja en `vendor\ffmpeg`, versión
  7.1.1 fija con control de hash. `vendor/` no entra a git.
- **Pruebas:** generan sus propios videos de muestra con ffmpeg en carpetas
  temporales. Los logs van a `diagnostico/logs/` (no entra a git).
- **Regla de calidad:** nada de recodificar el video entero. Un cambio en el
  corte tiene que seguir pasando `Mp4_PaquetesIdenticosBitABit`.
- Commits con el autor del repo (`Fabian Alaniz Developers-Soft`, configurado
  local), sin coautores.
