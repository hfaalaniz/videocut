# VideoCut — plan

Cortador de video de escritorio para uso personal que **conserva la calidad
original**. Aprobado por Fabián el 28/11/2026.

## Decisiones

- **Plataforma:** WinForms + WebView2 sobre **.NET 10**. C# maneja la ventana,
  los archivos y ffmpeg. El reproductor y la línea de tiempo son una página HTML
  dentro de WebView2 (el `<video>` de Chromium). Se descartó Electron por el
  peso (~150 MB).
- **ffmpeg incluido** en la app: build "essentials" de gyan.dev (GPL, uso
  personal), versión fija **7.1.1**, en `vendor/ffmpeg`. No entra a git: lo baja
  `tools/bajar-ffmpeg.ps1`.
- **Calidad:** nunca se recodifica el video entero.
  - *Sin pérdida:* `-c copy`, el corte cae en el keyframe anterior al punto
    marcado.
  - *Corte inteligente (E6):* se recodifica solo desde el punto marcado hasta el
    próximo keyframe, con el mismo códec, y el resto se copia.
- Lo que Chromium no reproduce (AVI, MPEG-2, ProRes, parte de MKV) se mira con
  una copia liviana hecha por ffmpeg. **Se exporta siempre desde el original.**

## Referencia: videos.net/editor/trim

Ese recortador recodifica todo. Se toma de ahí solo lo que no pierde calidad:
inicio y fin en campos editables, previsualizar el tramo, empezar de nuevo,
renombrar la salida, unir, silenciar, extraer audio, cambiar de formato y bucle.
Quedan **fuera de la versión 1** porque obligan a recodificar: crop,
redimensionar, velocidad, comprimir, texto encima y subir la resolución.

## Etapas

Cada etapa = commit (y push cuando haya remoto).

- [x] **E1 — Motor** (`VideoCut.Core`) — 29/11/2026: 53 pruebas, 18/18 mutaciones detectadas.
  - Ubicar ffmpeg/ffprobe (junto al .exe o en `vendor/ffmpeg`).
  - `ffprobe`: duración, pistas (video, audio, subtítulos) con códec, idioma y
    rotación, y lista de keyframes del video.
  - Corte sin pérdida `-c copy` de todas las pistas, con metadatos y capítulos,
    y el inicio ajustado al keyframe anterior.
  - Progreso (`-progress`) y cancelación (borra la salida incompleta).
  - Pruebas con videos de muestra que ffmpeg genera al vuelo. La prueba clave:
    los paquetes de video de la salida son **idénticos bit a bit** a un tramo
    continuo de los del original.
- [x] **E2 — Ventana y reproductor** (plan aprobado el 29/11/2026; terminada el 29/11/2026:
  App 50, web 19, humo 83, 53/53 mutaciones detectadas). C# mínimo
  (menú, WebView2, barra de estado, diálogos; todo en `MainForm.Designer.cs`);
  la edición en HTML (`wwwroot/`); mensajes JSON con clases fijas. El video se
  sirve como archivo local con un host virtual de WebView2.
  - [x] **E2.1 — Abrir y reproducir** (29/11/2026; al abrir un video de otra
    carpeta se recarga la página, porque WebView2 aplica el mapeo en la
    navegación siguiente): `VideoCut.App`; abrir por menú, por
    arrastre o por línea de comandos; ffprobe → reproducir y mostrar datos y
    pistas; keyframes en segundo plano. **Tema:** el de Windows por defecto y
    Ver → Tema → Según Windows / Claro / Oscuro, guardado en
    `%LOCALAPPDATA%\VideoCut\config.json`.
  - [x] **E2.2 — Línea de tiempo y marcas** (29/11/2026): cabezal, zoom, keyframes, tramo y
    franja del corte real; campos `hh:mm:ss.mmm`; bucle; "Empezar de nuevo";
    atajos (Espacio, ←/→ cuadro, Shift ±1 s, ↑/↓ keyframe, I/O, L). Cuentas en
    un módulo JS probado con `node --test`.
  - [x] **E2.3 — Exportar el tramo** (29/11/2026; el aviso va dentro de la página): diálogo con `<original>_corte.<ext>`,
    progreso y cancelar, informe de ActualStart/ActualEnd, aviso previo si el
    inicio no cae en un keyframe.
  - [x] **E2.4 — Formatos que Chromium no lee y el 0 del reproductor** (29/11/2026; el
    desfase de la copia se mide en cada una, no se alinea): copia
    liviana (H.264 540p, keyframe cada 0,5 s) en `%LOCALAPPDATA%\VideoCut\vistas`
    alineada al 0 del original; medir el 0 del `<video>` con el MKV de muestra.
  - Verificar qué toma como 0 el `<video>` en un archivo que no empieza en 0
    (el MKV de muestra arranca en −0,021 s) para que las marcas del reproductor
    coincidan con los tiempos de ffmpeg (`StartTimeSeconds`).
  - Avisar en la interfaz que sin recodificar el corte arranca en el keyframe
    y puede terminar unos cuadros después (`ActualStart` / `ActualEnd`).
- [ ] **E3 — Tramos:** varios tramos en una lista, exportarlos por separado o
  unidos, y renombrar la salida.
- [ ] **E4 — Pistas y contenedor:** elegir pistas de audio y subtítulos,
  silenciar, extraer audio (copia; MP3 opcional recodificando solo el audio),
  pasar de MP4 a MKV a MOV, y rotar 90/180° por metadato.
- [ ] **E5 — Unir y bucle:** unir varios videos, reordenarlos y repetir 2–10
  veces, con aviso si los códecs o parámetros no coinciden.
- [ ] **E6 — Corte inteligente:** corte al cuadro exacto recodificando solo los
  bordes.
- [ ] **E7 — Instalador.**

## Forma de trabajo

- Explicar antes de aplicar; cada cambio fuera de este plan necesita el OK de
  Fabián.
- Una prueba nueva no está terminada hasta verla fallar rompiendo el código que
  protege.
- Autor de los commits: `Fabian Alaniz Developers-Soft
  <contacto@developers-soft.com>` (configurado en el repo).
