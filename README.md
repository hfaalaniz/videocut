<img src="src/VideoCut.App/Recursos/videocut.svg" alt="" width="96" align="right">

# VideoCut

Cortador de video de escritorio para Windows que **conserva la calidad original**: corta copiando
los datos comprimidos tal cual (`ffmpeg -c copy`), sin recodificar. Cortar un tramo de un video de
una hora tarda segundos y el resultado es idéntico, bit a bit, a esa parte del original.

> Estado: en desarrollo, para uso personal. Funciona abrir, reproducir, marcar y exportar un
> tramo. La lista de varios tramos (separados o unidos) está en curso. Ver [PLAN.md](PLAN.md).

## Qué hace

- **Abre** MP4, M4V, MOV, MKV, WebM, AVI, TS/MTS/M2TS, MPG, WMV, FLV y 3GP: por el menú, arrastrando
  el archivo a la ventana o como argumento (`VideoCut.exe video.mp4`).
- **Reproduce** el video con su línea de tiempo: zoom con la rueda, keyframes a la vista, cabezal
  arrastrable y paso cuadro a cuadro.
- **Marca el tramo** con inicio y fin (botones, teclas o campos `hh:mm:ss.mmm`) y lo repite en
  bucle tal como va a quedar.
- **Exporta el tramo sin pérdida**, con todas las pistas (video, audios, subtítulos), metadatos y
  capítulos, con progreso y cancelación. Nunca escribe sobre el original.
- **Vista previa para lo que el reproductor no lee** (MPEG-2, parte de AVI y MKV…): arma una copia
  liviana solo para mirar. La exportación sale siempre del original.
- Tema claro u oscuro, o el de Windows.

### Lo que hay que saber del corte sin pérdida

Sin recodificar, un video solo se puede cortar donde empieza un **keyframe** (un cuadro completo).

- El corte **arranca en el keyframe anterior** a la marca de inicio. La línea de tiempo lo muestra
  en naranja, y antes de exportar se avisa cuánto antes arranca.
- Puede **terminar unos cuadros después** de la marca de fin: son cuadros que hacen falta para
  mostrar los anteriores.
- Un subtítulo que empieza dentro del tramo se copia entero, aunque termine después.

El panel de resultado informa el inicio y el fin reales. El corte al cuadro exacto (recodificando
solo los bordes) está planeado para más adelante.

## Atajos

| Tecla | Acción |
|---|---|
| Espacio | Reproducir / pausa |
| ← / → | Cuadro anterior / siguiente |
| Shift + ← / → | 1 segundo atrás / adelante |
| ↑ / ↓ | Keyframe anterior / siguiente |
| Inicio / Fin | Principio / final del video |
| I / O | Marcar inicio / fin del tramo |
| L | Bucle del tramo |
| Ctrl + O | Abrir video |
| Ctrl + E | Exportar el tramo |

## Requisitos

- Windows 10 u 11 (x64).
- [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)
  (viene con Windows 11 y con Edge actualizado).
- Para compilar: [.NET 10 SDK](https://dotnet.microsoft.com/download) y PowerShell 7.

## Compilar y ejecutar

```powershell
pwsh tools\bajar-ffmpeg.ps1      # baja ffmpeg 7.1.1 (versión fija, con control de hash) a vendor\ffmpeg
dotnet build src\VideoCut.App
src\VideoCut.App\bin\Debug\net10.0-windows\VideoCut.exe
```

ffmpeg y ffprobe se copian a la carpeta `ffmpeg\` junto al ejecutable. `vendor\` no entra a git.

## Cómo está hecho

| Parte | Qué es |
|---|---|
| `src/VideoCut.Core` | El motor: lee el video con ffprobe (pistas, keyframes, duración) y corta con ffmpeg. |
| `src/VideoCut.App` | La ventana: WinForms + WebView2. C# maneja el menú, los diálogos y ffmpeg. |
| `src/VideoCut.App/wwwroot` | El editor (reproductor, línea de tiempo, marcas) en HTML, CSS y JavaScript. |
| `Bridge.cs` ↔ `wwwroot/js/app.js` | El contrato de mensajes JSON entre la ventana y el editor (se cambian juntos). |
| `tests/` | Pruebas del motor y de la ventana (xUnit) y de las cuentas del editor (`node --test`). |
| `diagnostico/` | Prueba de humo sobre la app real, verificación por mutaciones y mediciones. |

Las decisiones y las etapas están en [PLAN.md](PLAN.md). Lo hecho y lo aprendido en cada etapa, en
[BITACORA.md](BITACORA.md).

## Pruebas

Las pruebas generan sus propios videos de muestra con ffmpeg, en carpetas temporales.

```powershell
dotnet test tests\VideoCut.Core.Tests
dotnet test tests\VideoCut.App.Tests
node --test "tests/web/*.test.mjs"
dotnet build src\VideoCut.App; node diagnostico\humo\humo-e2.mjs   # la app real, por CDP
node diagnostico\romper\romper.mjs e1                              # mutaciones (e1 = motor, e2 = app)
```

La prueba clave del motor compara los paquetes de la salida con los del original: tienen que ser
idénticos bit a bit.

## Limitaciones conocidas

- **MPEG-TS:** el corte de archivos `.ts` todavía no es confiable (puede salir sin video o
  arrancar en el keyframe siguiente). Está en estudio.
- No recorta, no cambia la resolución ni la velocidad, ni agrega texto: todo eso obliga a
  recodificar y queda fuera de la versión 1.

## Licencia

© 2026 Fabian Alaniz Developers-Soft. **Todos los derechos reservados.** El código de VideoCut no es
de código abierto; ver [LICENSE](LICENSE).

VideoCut usa [FFmpeg](https://ffmpeg.org) (build "essentials" de gyan.dev, licencia GPL) como
programa aparte. FFmpeg conserva su propia licencia, que se distribuye junto a sus ejecutables
(`ffmpeg\LICENSE.txt`).
