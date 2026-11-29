// Mutaciones de la E2.1. Cada una rompe UNA cosa y dice qué suite y qué
// pruebas la tienen que detectar. "buscar" tiene que aparecer EXACTAMENTE
// una vez en el archivo.

const bridge = 'src/VideoCut.App/Bridge.cs';
const settings = 'src/VideoCut.App/AppSettings.cs';
const form = 'src/VideoCut.App/MainForm.cs';
const appjs = 'src/VideoCut.App/wwwroot/js/app.js';
const formato = 'src/VideoCut.App/wwwroot/js/formato.js';

export const mutaciones = [
  // ---- contrato de mensajes (app) ----
  {
    id: 'tipo-media', suite: 'app', desc: 'el mensaje "media" cambia de nombre',
    archivo: bridge, buscar: '[JsonDerivedType(typeof(MediaMessage), "media")]', poner: '[JsonDerivedType(typeof(MediaMessage), "medio")]',
    filtro: 'FullyQualifiedName~BridgeTests',
  },
  {
    id: 'tipo-primero', suite: 'app', desc: 'exige que "type" venga primero',
    archivo: bridge, buscar: 'AllowOutOfOrderMetadataProperties = true,', poner: 'AllowOutOfOrderMetadataProperties = false,',
    filtro: 'FullyQualifiedName~BridgeTests',
  },
  {
    id: 'parse-tira', suite: 'app', desc: 'un mensaje roto tira excepción',
    archivo: bridge, buscar: 'catch (Exception ex) when (ex is JsonException or NotSupportedException) { return null; }',
    poner: 'catch (NotSupportedException) { return null; }',
    filtro: 'FullyQualifiedName~BridgeTests',
  },
  {
    id: 'url-sin-escapar', suite: 'app', desc: 'el nombre del video no se escapa en la dirección',
    archivo: bridge, buscar: '{Uri.EscapeDataString(System.IO.Path.GetFileName(path))}', poner: '{System.IO.Path.GetFileName(path)}',
    filtro: 'FullyQualifiedName~BridgeTests',
  },
  {
    id: 'mono-estereo', suite: 'app', desc: 'confunde mono con estéreo',
    archivo: bridge, buscar: 'ch == 1 ? "mono" : ch == 2 ? "estéreo"', poner: 'ch == 2 ? "mono" : ch == 1 ? "estéreo"',
    filtro: 'FullyQualifiedName~BridgeTests',
  },
  {
    id: 'muestra-und', suite: 'app', desc: 'muestra el idioma "und"',
    archivo: bridge, buscar: ' && s.Language != "und"', poner: '',
    filtro: 'FullyQualifiedName~BridgeTests',
  },
  {
    id: 'video-caratula', suite: 'app', desc: 'toma la carátula como video principal',
    archivo: bridge, buscar: 'var v = info.MainVideo;', poner: 'var v = info.Streams.FirstOrDefault(s => s.Kind == StreamKind.Video);',
    filtro: 'FullyQualifiedName~BridgeTests',
  },
  {
    id: 'tema-invalido', suite: 'app', desc: 'acepta un tema que no existe',
    archivo: settings, buscar: 'if (!Enum.IsDefined(s.Theme)) s.Theme = ThemeMode.System;', poner: '',
    filtro: 'FullyQualifiedName~AppSettingsTests',
  },
  {
    id: 'config-rota-tira', suite: 'app', desc: 'una configuración dañada impide arrancar',
    archivo: settings, buscar: 'when (ex is JsonException or IOException', poner: 'when (ex is IOException',
    filtro: 'FullyQualifiedName~AppSettingsTests',
  },
  {
    id: 'datos-sin-variable', suite: 'app', desc: 'ignora VIDEOCUT_DATOS',
    archivo: settings, buscar: 'Environment.GetEnvironmentVariable("VIDEOCUT_DATOS")', poner: 'Environment.GetEnvironmentVariable("VIDEOCUT_OTRA")',
    filtro: 'FullyQualifiedName~AppSettingsTests',
  },
  {
    id: 'tema-claro-oscuro', suite: 'app', desc: 'el tema claro pone el oscuro',
    archivo: 'src/VideoCut.App/Theming.cs', buscar: 'ThemeMode.Light => SystemColorMode.Classic,', poner: 'ThemeMode.Light => SystemColorMode.Dark,',
    filtro: 'FullyQualifiedName~AppSettingsTests',
  },

  // ---- formato (web) ----
  {
    id: 'tiempo-trunca', suite: 'web', desc: 'formatTime trunca en vez de redondear',
    archivo: formato, buscar: 'const totalMs = Math.round(seconds * 1000);', poner: 'const totalMs = Math.floor(seconds * 1000);',
    filtro: 'formatTime',
  },
  {
    id: 'bytes-punto', suite: 'web', desc: 'formatBytes usa punto decimal',
    archivo: formato, buscar: "valor.toFixed(1).replace('.', ',')", poner: 'valor.toFixed(1)',
    filtro: 'formatBytes',
  },
  {
    id: 'fps-sin-redondeo', suite: 'web', desc: 'formatVideo no redondea los cps',
    archivo: formato, buscar: 'String(Math.round(fps * 1000) / 1000)', poner: 'String(fps)',
    filtro: 'formatVideo',
  },

  // ---- la app de verdad (humo) ----
  {
    id: 'sin-recargar', suite: 'humo', desc: 'no recarga la página al cambiar de carpeta',
    archivo: form, buscar: 'core.Reload();', poner: '',
  },
  {
    id: 'cola-sin-vaciar', suite: 'humo', desc: 'lo encolado durante la recarga no se manda',
    archivo: form, buscar: 'while (outbox.Count > 0) Post(outbox.Dequeue());', poner: '',
  },
  {
    id: 'recarga-siempre', suite: 'humo', desc: 'recarga aunque la carpeta sea la misma',
    archivo: form, buscar: 'if (!string.Equals(folder, mappedFolder, StringComparison.OrdinalIgnoreCase))', poner: 'if (true)',
  },
  {
    id: 'soltar-no-avisa', suite: 'humo', desc: 'soltar un archivo no avisa a C#',
    archivo: appjs, buscar: "if (files && files.length > 0) send({ type: 'drop' }, files);", poner: '',
  },
  {
    id: 'sin-aviso-formato', suite: 'humo', desc: 'no avisa cuando el visor no puede reproducir',
    archivo: appjs, buscar: "mostrarAviso('El visor no puede reproducir este archivo.", poner: "(() => {})('El visor no puede reproducir este archivo.",
  },
  {
    id: 'sin-argumento', suite: 'humo', desc: 'ignora el video pasado por línea de comandos',
    archivo: 'src/VideoCut.App/Program.cs', buscar: 'InitialFile = args.Length > 0', poner: 'InitialFile = args.Length > 99',
  },
];
