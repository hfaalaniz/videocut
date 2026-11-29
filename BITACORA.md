# VideoCut — bitácora

Qué está hecho y qué se aprendió. El plan está en `PLAN.md`.

## 29/11/2026 — E2.3: exportar el tramo

**Hecho:**

- Botón **Exportar tramo…**, Ctrl+E (lo maneja la página) y Archivo → Exportar (le pide a la página
  que arranque, así todo pasa por el mismo aviso). Se habilita cuando están los keyframes.
- Si el inicio no cae en un keyframe, un aviso **dentro de la página** (`<dialog>`) dice la marca, el
  keyframe y cuánto antes arranca; "Exportar igual" o "Cancelar".
- C#: diálogo de guardar con `<original>_corte.<ext>` (`_corte (2)`… si ya existe, `ExportNaming`),
  corte con `LosslessCutter`, progreso, cancelación y rechazo de guardar sobre el original (en la
  ventana y en el motor).
- Panel de resultado: "arranca en … (keyframe, X s antes de tu marca) · termina en … (Y s después
  del fin…) · dura …", con "Mostrar en la carpeta" (`explorer /select,"ruta"`) y "Cerrar".
- `VIDEOCUT_SALIDA_PRUEBA` (solo pruebas): exporta a esa ruta sin el diálogo de guardar, que la
  prueba de humo no puede manejar. El diálogo queda para la prueba a mano.
- Pruebas: App 48 (`ExportTests`), humo 71 (exporta de verdad y mide el archivo con ffprobe).

**Aprendido:**

- `explorer.exe` no entiende `"/select,ruta"` entre comillas como un solo argumento: va
  `/select,"ruta"`, armado a mano (no con `ArgumentList`).
- El "dura" del panel es el del video (ActualEnd − ActualStart); ffprobe da algo más porque el
  archivo arranca con un poco de audio antes del primer cuadro (ver E1).
- Mutaciones de la E2: 52/52, testigo en verde. Una mutación escrita como `if (false)` no compila
  en la app (CS0162, código inaccesible, y las advertencias son errores): para "nunca entra" usar
  una condición que compile, como `output == "\0"`.

## 29/11/2026 — E2.2: línea de tiempo y marcas

**Hecho** (`wwwroot/js/`):

- `linea.js`: cuentas puras (tiempo↔píxel, zoom con ancla, vista mínima 0,5 s, keyframe del corte
  —misma regla que `LosslessCutter.KeyframeAtOrBefore`—, keyframe previo/siguiente estrictos,
  cuadros, marcas, corte real, paso de la regla). `formato.js`: `parseTime` (acepta coma).
- `timeline.js`: canvas con regla, tramo (azul), franja del corte real desde el keyframe (naranja),
  keyframes, marcas arrastrables y cabezal. Clic/arrastre mueve el cabezal, rueda acerca alrededor
  del mouse, Shift+rueda desplaza.
- Controles propios (sin los del `<video>`): ⏮ ◀ ▶ ▶ ⏭, tiempo, zoom (−, Ajustar, +), campos de
  inicio y fin (Enter aplica, Escape deshace, inválido se marca en rojo), Marcar inicio/fin,
  duración del tramo, Bucle, Empezar de nuevo, y la nota "el corte arranca en el keyframe…".
- Atajos: Espacio, ←/→ cuadro, Shift+←/→ 1 s, ↑/↓ keyframe anterior/siguiente, Inicio/Fin, I, O, L.
- El bucle muestra el tramo como va a quedar: desde el keyframe hasta el fin.
- Pruebas: web 19 (`linea.test.mjs` nuevo) y humo 50 (29 comprobaciones nuevas de la E2.2, con
  teclas, clics, arrastre y rueda reales por CDP).

**Aprendido:**

- **La nota que aparece y desaparece movía la línea de tiempo** bajo el mouse al arrastrar una marca
  por los keyframes (`diagnostico/humo/medir-rueda.mjs`: después del arrastre la rueda caía en un
  `<p>`). Ahora la nota ocupa siempre una línea fija; la prueba de humo verifica que la línea no se
  mueve.
- La prueba del bucle se conformaba con el primer pasaje (al apretar L se salta al keyframe para
  empezar): la mutación `bucle-desde-marca` pasaba. Ahora mira lo que pasa después de la vuelta.
- `Emulation.setFocusEmulationEnabled` hace que las teclas por CDP lleguen aunque la ventana no
  tenga el foco del sistema.

## 29/11/2026 — E2.1: abrir y reproducir

**Hecho** (`src/VideoCut.App`, el ejecutable se llama `VideoCut.exe`):

- Ventana WinForms (`MainForm.Designer.cs`): menú Archivo (Abrir, Exportar —deshabilitado hasta
  E2.3—, Salir), Ver → Tema (Según Windows / Claro / Oscuro), WebView2 y barra de estado.
- Interfaz en `wwwroot/` servida en `https://app.videocut/`. Mensajes JSON con contrato en
  `Bridge.cs` (C#) y `js/app.js`. El video se sirve en `https://media.videocut/<nombre>`.
- Abrir por menú (Ctrl+O), arrastrando a la ventana o como argumento (`VideoCut.exe video.mp4`).
- Tema guardado en `%LOCALAPPDATA%\VideoCut\config.json`; `VIDEOCUT_DATOS` cambia esa carpeta.
- ffmpeg se copia a `bin\…\ffmpeg\` al compilar.
- Pruebas: `tests/VideoCut.App.Tests` (36), `node --test "tests/web/*.test.mjs"` (6) y la prueba de
  humo `node diagnostico/humo/humo-e2.mjs` (21 comprobaciones sobre la app real, por CDP, con
  capturas en claro y oscuro en `diagnostico/logs/`).

**Aprendido:**

- **WebView2 aplica `SetVirtualHostNameToFolderMapping` recién en la navegación siguiente**
  (`diagnostico/humo/medir-media.mjs`): hecho con la página cargada, el host da
  `ERR_NAME_NOT_RESOLVED` y el `<video>` da error 4. Al abrir un video de otra carpeta se cambia el
  mapeo y se recarga la página; lo que C# manda mientras tanto espera en una cola. Con el mapeo
  activo, el host atiende rangos (206) y los saltos funcionan.
- **El paquete WebView2 mete `Microsoft.Web.WebView2.Wpf.dll` en todo proyecto .NET 5+**
  (`build/Common.targets`) y eso da MSB3277 (WindowsBase 4 vs 5). El csproj la saca con un target.
- `Application.SetColorMode` ya no es experimental en .NET 10.
- Las propiedades públicas o internas de un Form necesitan
  `[DesignerSerializationVisibility(Hidden)]` (error WFO1000).
- WebView2 no comparte un perfil entre procesos lanzados con distintos argumentos: dos pruebas de
  humo a la vez necesitan carpetas de datos distintas (`VIDEOCUT_DATOS`).
- **Verificación por rotura de la E2.1: 20/20, testigo 4/4.** Las tres corridas anteriores no
  valieron, y el testigo lo mostró cada vez:
  1. Las copias no tenían `vendor/ffmpeg` y la app no compilaba: ahora llevan enlaces duros a los
     tres archivos (no una junction: el borrado recursivo podría seguirla al `vendor` real).
  2. Matar `dotnet test` en la primera falla deja un `error MSB4166` que el corredor tomaba como
     "NO COMPILA": ahora una falla de prueba manda.
  3. Las dos instancias de la prueba de humo compartían la carpeta de datos y, con carga, la segunda
     no arrancaba porque el WebView2 de la primera todavía la tenía tomada: una carpeta por
     lanzamiento. Con esa falla, `sin-argumento` figuraba "detectada" sin serlo.
  4. La limpieza final daba `EPERM` por lo mismo y cortaba la prueba con código 1 después de 21/21:
     la limpieza ya no decide el resultado.
- **El 0 del `<video>` (para E2.4):** en el MKV que empieza en −0,021 s, Chromium muestra el primer
  cuadro en `mediaTime 0` y da una duración de 10,021 s. Parece usar los tiempos del archivo tal
  cual (video en 0), mientras ffmpeg mide desde el inicio del archivo (−0,021). A confirmar en E2.4
  con un keyframe del medio.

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
