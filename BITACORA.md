# VideoCut — bitácora

Qué está hecho y qué se aprendió. El plan está en `PLAN.md`.

## 30/11/2026 — E3.0c: el TS y el MPG se cortan en el keyframe

**Hecho:** `LosslessCutter` corta con **XD** en todos los formatos, en un solo camino: búsqueda
gruesa de entrada (`-ss` = keyframe − 3 s) y recorte fino de salida en el **DTS** del keyframe
(−0,5 ms), con `-to` = fin − búsqueda gruesa; metadatos y capítulos de la misma entrada
(`-map_metadata 0 -map_chapters 0`). Se fueron la lista de concat y la segunda entrada de la
E3.0b. `MediaProbe.GetKeyframeDtsAsync` lee el DTS con ffprobe en ±1 s alrededor del keyframe
(sin DTS, como algunos MKV, usa el pts). Si el recorte fino cae en 0 o antes (cortar desde el
primer keyframe), no se pone: su DTS es negativo y un recorte en 0 lo descartaba (el TS salía
con 0 cuadros). La lista de keyframes que pasa la app no cambió.

Pruebas: muestra TS nueva (H.264 con B-frames + AAC), `Ts_ArrancaEnElKeyframeQueInforma` (en el
keyframe, +0,05, +0,10, +0,5 y desde el primero) y `Mpg_ArrancaEnElKeyframe` (+ sin errores al
decodificar). Las 8 fallaban antes del cambio (TS sin video; MPG en el paquete 72 en vez del 60).
Mutaciones: fuera `inpoint-antes-del-keyframe`, `concat-auto-convert`, `lista-sin-escapar-comilla`
y `lista-en-ansi`; nuevas `recorte-en-pts`, `recorte-despues-del-dts`, `busqueda-gruesa-pasada`,
`fin-sin-correr`, `primer-keyframe-recortado` y `dts-sin-inicio-archivo`; `sin-metadatos`,
`sin-capitulos` y `arranque-sin-inicio-archivo` (E2) apuntan al código nuevo.
`RutaConComillaYAcento_SeCortaIgual` queda como prueba general de rutas.
Humo: el MP4 corrido 3 s también cuenta los paquetes de video del exportado (≥ 60).
Verificación: Core 76, App 59, web 19, humo 91; mutaciones E1 24/24 (testigo 2 corridas sin
fallas) y E2 59/59 (58 en la corrida completa, testigo 8 sin fallas, y
`arranque-sin-inicio-archivo` después del refuerzo del humo, testigo sin fallas).

- **El humo no veía un corte con 2 cuadros de video:** `arranque-sin-inicio-archivo` pasó en la
  primera corrida. El panel decía «dura 0,167», pero el humo medía la duración del archivo, que el
  audio sostiene (2,06 s). Medir el tramo de video con ±0,15 s tampoco servía: el corte sano da
  2,23 s por los cuadros de más del final. Contar los paquetes separa bien: 62 sano, 2 roto.

**Aprendido** (`diagnostico/medir-ts.ps1`, log `diagnostico/logs/medir-ts.txt`):

| Formato | Antes (concat + inpoint) | XD |
|---|---|---|
| TS con B-frames, M2TS | sin video, o un GOP tarde | bien en los 5 desplazamientos |
| MPG (MPEG-2) | sin video, 16 errores al decodificar | bien, 0 errores |
| TS sin B-frames, MKV, MP4 | bien | bien |

- **Con copia, ffmpeg recorta por DTS, no por pts.** Con B-frames el DTS del keyframe cae
  67–100 ms antes que su pts, y un recorte en el pts lo deja afuera: se descarta todo hasta el
  keyframe siguiente. Cortar sin buscar (desde el principio del archivo) falla igual: no era la
  búsqueda sin índice, como se sospechaba primero.
- MKV y MP4 zafaban con concat + inpoint porque buscan por índice. concat con inpoint en el DTS
  sirve en TS pero rompe MKV/MP4 (busca el keyframe anterior) y en MPG deja errores.
- Con XD la sincronía queda en 0,0–0,3 ms en todos los casos, y el audio antes del primer cuadro
  baja de 74–80 ms a 31–53 ms. Los capítulos quedan alineados con el video (en el MKV, el capítulo
  C a 3,000 s del keyframe en la salida, igual que en el original).
- **`framemd5` agrega los datos laterales del paquete en el TS** (`S=1, 1, <md5>`, el mismo en
  todos): `Muestras.Paquetes` tomaba las dos últimas columnas como tamaño y md5 y en el TS
  comparaba solo el dato lateral. Ahora lee las columnas por posición.

## 30/11/2026 — README, licencia, ícono y splash

**Hecho:**

- `README.md` (qué hace, lo que hay que saber del corte por keyframe, atajos, compilar, pruebas,
  limitaciones) y `LICENSE`: licencia propia, todos los derechos reservados. FFmpeg conserva su GPL
  (su texto viaja junto a los ejecutables).
- **Ícono** dibujado en SVG (`src/VideoCut.App/Recursos/videocut.svg`, y `videocut-chico.svg` para
  16–24 px, sin los detalles que se empastan). `tools/generar-icono.ps1` lo dibuja con Edge headless
  y arma `videocut.ico` (16, 20, 24, 32, 40, 48, 64, 128 y 256 px, PNG dentro del .ico),
  `videocut-256.png` y las entradas de `MainForm.resx` y `SplashForm.resx` (formato del diseñador).
  `ApplicationIcon` en el csproj.
- **Splash** (`SplashForm` + `Designer.cs`, `BarraAnimada`, `Arranque.cs`): muestra el paso real del
  arranque (ffmpeg → reproductor → editor → "Abriendo <video>…"), una barra con el tramo naranja
  que va y viene, y entra y sale con fundido. Se cierra con el primer `ready` del editor, o cuando
  el video de la línea de comandos se mandó al editor (los keyframes siguen después); si nada de
  eso llega, solo a los 20 s. No le saca el foco a la ventana. Sigue el tema.
- El video de la línea de comandos ya no recarga la página: su carpeta se mapea antes de la
  primera navegación (con el splash a la vista se veía la recarga).
- Pruebas: App `ArranqueTests`; humo con un vigía de ventanas (`diagnostico/humo/ventanas.ps1`:
  tamaños de las ventanas visibles del PID de la app, sin títulos) que ve aparecer e irse el splash,
  y "abre sin recargar la página". Mutaciones: `splash-no-se-cierra`, `splash-sin-mostrar`,
  `arranque-recarga-carpeta`, `splash-etapa-equivocada`, `splash-version-con-commit`.
  Verificación: App 59, web 19, humo 90; mutaciones E2 59/59, testigo 8 corridas sin fallas.
  Capturas del splash en los dos temas: `diagnostico/humo/captura-splash.ps1`.

**Aprendido:**

- **Edge headless escribe la captura y a veces no termina**, y sus procesos se desprenden del padre
  (`taskkill /T` no los alcanza): quedaron 22 procesos de las pruebas. El generador espera la
  captura completa y cierra solo los Edge de su perfil temporal (por la línea de comandos), en
  varias pasadas: los cerrados tardan más de 10 s en desaparecer de la lista.
- `System.Drawing.Icon` no devuelve la entrada de 256 px de un .ico (la de tamaño "0"): da la de
  128. El Explorador y la barra de tareas sí la usan.
- Desde CDP no se ven las ventanas de WinForms: el humo necesita su propio vigía. Se arranca antes
  que la app (compilar su parte de Windows tarda) y recibe el PID después.

## 29/11/2026 — E3.0b: el corte arranca en el keyframe que informa

**Hecho:** `LosslessCutter` ya no arranca con `-ss`. Usa el demuxer `concat` con `inpoint` = keyframe
(+0,5 ms, por el redondeo de los keyframes) y `outpoint` = fin pedido, ambos en tiempo absoluto
(el motor lee el inicio del archivo con `MediaProbe`), con `-auto_convert 0`. El original entra
otra vez como segunda entrada (`-ss`/`-to`) solo por los metadatos y los capítulos. La lista va
junto al temporal (`*.videocut-tmp.ffconcat`), en UTF-8 sin BOM, con la ruta entre comillas
simples (`'` → `'\''`), y se borra siempre. Sin keyframes (solo audio), el corte cae en la marca y
`ActualStart` también (antes informaba 0 y el archivo arrancaba en la marca).

Pruebas: `Mkv_ArrancaEnElKeyframeQueInforma` (en el keyframe, +0,05, +0,10 y +0,5 s; las tres
primeras fallaban con el paquete 60 en vez del 120) y `RutaConComillaYAcento_SeCortaIgual`.
Mutaciones nuevas: `inpoint-antes-del-keyframe`, `concat-auto-convert`, `lista-sin-escapar-comilla`,
`lista-en-ansi` (E1) y `arranque-sin-inicio-archivo` (E2, humo: el MP4 corrido 3 s).
`sin-metadatos`, `sin-capitulos` y `sin-temporal` apuntan al código nuevo. Verificación: Core 68,
App 50, web 19, humo 83; mutaciones E1 22/22 y E2 54/54, testigo sin fallas.

- **Una prueba que pasaba sin controlar nada:** `SiFfmpegFalla_NoPisaLaSalidaExistenteNiDejaTemporales`
  usaba un origen falso. Con la lectura previa del original (ffprobe), fallaba ahí y ffmpeg nunca
  llegaba a escribir: la mutación `sin-temporal` pasó. Ahora corta el MKV (subtítulos SRT) a `.mp4`:
  se lee bien y ffmpeg falla al armar el archivo, que es el caso a proteger. Lo mostraron las
  mutaciones, no la suite (que seguía en verde).

**Aprendido** (`diagnostico/medir-arranque.ps1`, log `diagnostico/logs/medir-arranque.txt`):

| Muestra | `-ss` (antes) | `-ss` = keyframe + 0,15/0,20 | concat + inpoint |
|---|---|---|---|
| MKV con B-frames | 1 GOP antes en el keyframe, +0,05 y +0,10 | bien | bien |
| MKV, GOP de 4 cuadros, B-frames | 1 GOP antes **siempre** | bien | bien |
| MP4 / MKV sin B-frames, GOP de 4 | bien | **keyframe siguiente** (corta el principio) | bien |

- "Keyframe + delta" depende de que ffmpeg retroceda la búsqueda; donde no retrocede (MP4, o sin
  B-frames) y el GOP es corto, cae en el keyframe siguiente. Se sospechaba y se midió antes de
  descartarlo.
- `concat` sola pierde los capítulos y el título; con el original como segunda entrada
  (`-map_metadata 1 -map_chapters 1` y `-ss`/`-to`) quedan, y los capítulos se corren desde el
  keyframe real (con `-ss` = marca quedaban corridos 0,05–0,10 s).
- **El MPEG-TS no se corta bien con ninguna forma, tampoco con la de antes:** cortes sin video o
  desde el keyframe siguiente. Es otra cosa (la búsqueda en TS, sin índice). Queda en la E3.0c.

## 29/11/2026 — E3.0: cómo unir tramos sin recodificar

Medido con `diagnostico/medir-e3.ps1` (log `diagnostico/logs/medir-e3.txt`) sobre las muestras de
`Muestras.cs` y un MP4 con audio que no se repite. Tres tramos por muestra: uno a mitad del GOP,
uno justo en un keyframe y uno que cruza un keyframe.

**Elegida A0d: cortar cada tramo a un temporal (como `LosslessCutter`) y unirlos con el demuxer
`concat`, con `-auto_convert 0` y `duration` por pedazo.**

| | A0d (pedazos + concat) | B (concat con inpoint/outpoint) |
|---|---|---|
| Sincronía por tramo | 0,0–0,7 ms (igual que un corte suelto) | 50–72 ms corrida |
| Uniones | el video sostiene el cuadro 36–74 ms; audio continuo | cuadros encimados 66–100 ms |
| Avisos de ffmpeg / errores al decodificar | 0 / 0 | 5–18 / 4–8 |

**Aprendido:**

- **`concat` reescribe por defecto los keyframes H.264 de MP4** (`auto_convert` pasa por
  `h264_mp4toannexb`): 4 paquetes no eran idénticos al original, justo los keyframes. Con
  `-auto_convert 0`, todos idénticos.
- **Un subtítulo que se pasa del tramo alarga el pedazo** (ya visto en la E1) y `concat` arranca el
  siguiente después: en el MKV quedó un hueco de 956 ms sin video ni audio. Con `duration` = fin del
  video y del audio del pedazo, el hueco desaparece. El subtítulo se copia entero y se mete en el
  tramo siguiente.
- El cuadro sostenido en cada unión viene del audio que cada pedazo trae antes de su primer cuadro.
  Sin recodificar no se evita; la sincronía no se pierde.
- `concat` **descarta los capítulos** y **el título del archivo** (el MP4 pierde `title=Prueba`).
  Idiomas y títulos de las pistas sí quedan.
- ⚠ PowerShell no distingue mayúsculas en los nombres de variables: `$J` (lista) y `$j` (índice)
  son la misma. El primer intento del diagnóstico falló por eso.
- **Un error del corte que ya estaba (E1/E2.3)**, hallado porque un tramo del MKV arrancó en el
  keyframe anterior. Medido aparte con `diagnostico/medir-ss-mkv.ps1`: en un MKV con B-frames, un
  inicio en el keyframe o hasta 100–130 ms después corta desde el keyframe **anterior** (un GOP
  entero de más), mientras `ActualStart` informa el pedido. Sin B-frames, o en MP4, arranca bien.
  Ninguna prueba lo veía: la de arranque en el keyframe usa MP4. Probable causa (sin verificar en
  el código de ffmpeg): en formatos que no buscan por pts, ffmpeg retrocede un poco la búsqueda
  cuando hay B-frames. Se arregla en la E3.0b, antes de la E3.1.

## 29/11/2026 — E2.4: vista previa y el 0 del reproductor

**Hecho:**

- `PreviewProxy` (Core): copia **solo para mirar** de lo que Chromium no lee (MPEG-2, etc.): H.264
  a 540p como máximo, un keyframe cada 0,5 s, el primer audio en AAC. Va a
  `%LOCALAPPDATA%\VideoCut\vistas` con un nombre que sale de la ruta, el tamaño y la fecha del
  original (si el archivo cambia, se hace otra); se reutiliza y se guardan las 10 más recientes.
  Temporal `*.videocut-tmp.mp4`, cancelación y error de ffmpeg sin dejar restos. Se exporta
  siempre desde el original.
- Ventana: si el `<video>` da error (o carga sin imagen), C# arma la vista previa con progreso
  ("Preparando la vista previa… N %") y la página muestra la etiqueta de vista previa. Si falla
  también la vista previa, un aviso: se puede marcar y exportar igual con los campos de tiempo.
  El host `vistas.videocut` se mapea al arrancar (carpeta fija: no hace falta recargar).
- **Escala de tiempo:** la app (marcas, keyframes, exportación) usa siempre los tiempos de ffmpeg,
  relativos al inicio del archivo. El reproductor usa otros: `tiempo del reproductor = tiempo de
  la app + TimeOffset`. C# manda el `TimeOffset` en `media` (el inicio del archivo) y en `preview`
  (el desfase medido de la copia). El paso de cuadro se calcula en la grilla del reproductor.
- Pruebas: Core 63 (`PreviewProxyTests`), App 50 (mensaje `preview` y `TimeOffset`), web 19, humo 83 (MKV que
  arranca en −0,021 s, MP4 corrido 3 s —se marca y exporta bien—, MPG con vista previa).
  Mutaciones nuevas: `sin-vista-previa` y `cuadro-en-tiempo-app` (la detectan justo las dos del
  MKV: → queda en 2,000 y ← cae en 1,967). Mutaciones de la E2: **53/53, testigo 8 corridas sin
  fallas** (14 min).
- `url-sin-escapar` ahora busca con el host (`{MediaHost}/…`): `PreviewUrl` escapa con el mismo
  texto y el corredor exige que aparezca una sola vez. `PreviewUrl` no tiene mutación: sus nombres
  son siempre hexadecimales y la prueba no tiene un nombre que haya que escapar.

**Aprendido:**

- **El `<video>` de Chromium usa los tiempos absolutos del archivo**
  (`diagnostico/humo/medir-cero.mjs`): en un MP4 que arranca en 2,978 s, `currentTime = 0` muestra
  el cuadro 3,000 y `duration` es 10,022 (la duración, no el final). ffmpeg mide desde el inicio
  del archivo. Sin el desfase, todo quedaría corrido (3 s en las grabaciones de TV).
- **Al recodificar, ffmpeg corre los cuadros unos milisegundos** (`diagnostico/medir-proxy-cero.ps1`):
  −10 ms en el MPG, +12 ms en el MKV, constante en todos los cuadros (variación < 1 ms).
  `-copyts -start_at_zero` no lo evita. Por eso el desfase de la copia se mide en cada una.
- **Un `Runtime.evaluate` con `awaitPromise: true` espera la promesa que devuelve la expresión.**
  `window.__cuadro = new Promise(...)` devuelve la promesa: la evaluación que "solo registraba"
  esperaba los 4 s del plazo y la tecla llegaba cuando ya nadie escuchaba. El humo daba `null` en
  → y ← del MKV y parecía un problema del desfase; no lo era (fallaba igual con el MP4). Se
  registra con `void (...)`. Lo midió `diagnostico/humo/medir-cuadro-mkv.mjs`, que primero cometió
  el mismo error y llevó a una explicación falsa ("Chromium no avisa si el callback se pide en
  otra evaluación"): un diagnóstico también puede estar mal medido.
- La muestra `testsrc2` lleva impresos el tiempo y el número de cuadro: una captura de pantalla
  dice qué cuadro se ve sin depender de los eventos. Las capturas por hash no sirven solas: a
  veces `Page.captureScreenshot` todavía muestra el cuadro anterior.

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
