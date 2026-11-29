# VideoCut — bitácora

Qué está hecho y qué se aprendió. El plan está en `PLAN.md`.

## 29/11/2026 — E1: motor

**Hecho** (`src/VideoCut.Core`):

- `FfmpegTools.Find`: busca ffmpeg en `ffmpeg\` junto al .exe o en `vendor\ffmpeg` subiendo carpetas.
- `MediaProbe`: pistas (códec, idioma, título, rotación, canales…), duración, `StartTimeSeconds`,
  keyframes (`GetKeyframesAsync`, relativos al inicio del archivo) y `GetVideoSpanAsync` (del primer
  cuadro al final del último).
- `LosslessCutter`: `-c copy` de todas las pistas con metadatos y capítulos. Escribe a un temporal
  `*.videocut-tmp.ext` y renombra al terminar bien. Progreso con `-progress`, cancelación que mata
  el proceso. `CutResult` da `ActualStart` (el keyframe) y `ActualEnd` (medido sobre la salida).
- 53 pruebas (`tests/VideoCut.Core.Tests`), con muestras que se generan con ffmpeg.

**Aprendido (medido con `diagnostico/medir-e1.ps1`, log en `diagnostico/logs/medir-e1.txt`):**

- **MP4 en ffmpeg 7.1 no guarda el título de cada pista** (queda `handler_name=SoundHandler`). MKV sí.
- **Un archivo puede no empezar en 0**: en el MKV, el AAC arranca en −0,021 s (relleno del códec) y el
  video en 0. ffmpeg mide `-ss`/`-to` desde el inicio del archivo, así que los keyframes se dan
  relativos a ese inicio (0,021 / 2,021 / …). ⚠ Para la E2: verificar qué toma como 0 el `<video>`
  de Chromium en un archivo así.
- **El corte sin pérdida arranca con un poco de audio antes del primer cuadro** (80 ms en la muestra).
  Video y audio se corren lo mismo: la sincronía se mantiene (`Mp4_ConservaLaSincroniaEntreVideoYAudio`).
- **El fin se pasa unos cuadros**: con B-frames, ffmpeg copia hasta 2–3 cuadros que se muestran después
  del fin pedido, porque hacen falta para decodificar los anteriores (corte 4,7–8,0 → 122 cuadros,
  fin real 8,167 s). Sin recodificar no hay forma de evitarlo. Lo resuelve el corte inteligente (E6).
  `ActualEnd` informa el fin real.
- **Un subtítulo que empieza dentro del tramo se copia entero** aunque termine después del fin (el
  archivo dura más que el video). Con `-c copy` no se puede recortar el texto.
- **Copiar es tan rápido que ffmpeg da un solo valor de progreso**, al final (10 s de video copiados en
  50–100 ms, aunque se pida `-stats_period 0.01`; `diagnostico/medir-progreso.ps1`). Por eso la cuenta
  vive en `ProgressMath` y se prueba con líneas armadas a mano. La barra de progreso de la app solo
  se va a mover en archivos grandes.
- `MediaStream.StartTimeSeconds`: inicio de cada pista. El primer keyframe = inicio del video − inicio
  del archivo (prueba `Keyframes_SeMidenDesdeElInicioDelArchivo`).
- Edge headless no sirve para leer el editor de videos.net (no dibuja nada sin un video cargado). Los
  textos de la interfaz se leyeron del bundle `en-*.js`.

**Verificación por rotura:** `node diagnostico/romper/romper.mjs`. 18 mutaciones sobre copias
(`diagnostico/romper/trabajo/`), de a 3, con testigo y corte en la primera falla. Log:
`diagnostico/logs/romper_e1.log`. Monitor: tarea de VS Code «Progreso de la verificación».
