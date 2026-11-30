// Mutaciones de la E2.1. Cada una rompe UNA cosa y dice qué suite y qué
// pruebas la tienen que detectar. "buscar" tiene que aparecer EXACTAMENTE
// una vez en el archivo.

const bridge = 'src/VideoCut.App/Bridge.cs';
const settings = 'src/VideoCut.App/AppSettings.cs';
const form = 'src/VideoCut.App/MainForm.cs';
const appjs = 'src/VideoCut.App/wwwroot/js/app.js';
const formato = 'src/VideoCut.App/wwwroot/js/formato.js';
const lineajs = 'src/VideoCut.App/wwwroot/js/linea.js';
const timeline = 'src/VideoCut.App/wwwroot/js/timeline.js';
const css = 'src/VideoCut.App/wwwroot/css/app.css';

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
    // Con el host: PreviewUrl (E2.4) escapa igual, y el texto tiene que ser único.
    archivo: bridge, buscar: '{MediaHost}/{Uri.EscapeDataString(System.IO.Path.GetFileName(path))}', poner: '{MediaHost}/{System.IO.Path.GetFileName(path)}',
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
    // E2.4 reemplazó el aviso por la vista previa: lo que se rompe ahora es el pedido.
    id: 'sin-vista-previa', suite: 'humo', desc: 'cuando el visor no puede, no pide la vista previa',
    archivo: appjs, buscar: "  send({ type: 'videoError', code, message });", poner: '',
  },
  {
    // E2.4: con desfase (MKV en −0,021 s), el paso en tiempo de la app cae en el mismo cuadro.
    id: 'cuadro-en-tiempo-app', suite: 'humo', desc: 'el paso de cuadro se calcula en tiempo de la app, no del reproductor',
    archivo: appjs, buscar: 'irA(pasoCuadro(video.currentTime, estado.fps, dir, fin) - estado.offset);',
    poner: 'irA(pasoCuadro(ahora(), estado.fps, dir, estado.duracion));',
  },
  {
    // E3.0b: en el MKV de las pruebas Core son 21 ms (no se ve); el MP4 corrido 3 s del humo sí.
    // E3.0c: desde que los tiempos de ffmpeg van relativos, el inicio del archivo solo lo usa la
    // lectura del DTS del keyframe (el TS de Core también la detecta: dts-sin-inicio-archivo, E1).
    id: 'arranque-sin-inicio-archivo', suite: 'humo', desc: 'el corte ignora el inicio del archivo (DTS del keyframe leído en otro lado)',
    archivo: 'src/VideoCut.Core/MediaProbe.cs', buscar: 'var abs = keyframe + info.StartTimeSeconds;', poner: 'var abs = keyframe;',
  },
  // ---- splash (30/11/2026) ----
  {
    id: 'splash-no-se-cierra', suite: 'humo', desc: 'el splash no se cierra cuando el editor está listo',
    archivo: form, buscar: 'if (Splash is { IsDisposed: false, Cerrando: false } splash) splash.Cerrar();', poner: '',
  },
  {
    id: 'splash-sin-mostrar', suite: 'humo', desc: 'el splash no se muestra al arrancar',
    archivo: 'src/VideoCut.App/Program.cs', buscar: 'splash.Show();', poner: '',
  },
  {
    id: 'arranque-recarga-carpeta', suite: 'humo', desc: 'el video de la línea de comandos recarga la página (no se mapea antes)',
    archivo: form, buscar: '            mappedFolder = carpeta;\n', poner: '',
  },
  {
    id: 'splash-etapa-equivocada', suite: 'app', desc: 'dos etapas del arranque muestran el mismo texto',
    archivo: 'src/VideoCut.App/Arranque.cs', buscar: 'EtapaArranque.Editor => "Cargando el editor…",', poner: 'EtapaArranque.Editor => "Preparando el reproductor…",',
    filtro: 'FullyQualifiedName~ArranqueTests',
  },
  {
    id: 'splash-version-con-commit', suite: 'app', desc: 'la versión del splash muestra el hash del commit',
    archivo: 'src/VideoCut.App/Arranque.cs', buscar: "var v = productVersion.Split('+')[0].Trim();", poner: 'var v = productVersion.Trim();',
    filtro: 'FullyQualifiedName~ArranqueTests',
  },
  {
    id: 'sin-argumento', suite: 'humo', desc: 'ignora el video pasado por línea de comandos',
    archivo: 'src/VideoCut.App/Program.cs', buscar: 'InitialFile = args.Length > 0', poner: 'InitialFile = args.Length > 99',
  },

  // ==== E2.2: cuentas de la línea de tiempo (web) ====
  {
    id: 'parse-segundos-60', suite: 'web', desc: 'parseTime acepta 60 segundos con minutos',
    archivo: formato, buscar: 'if (partes.length >= 2 && seg >= 60) return null;', poner: '',
    filtro: 'parseTime',
  },
  {
    id: 'parse-sin-coma', suite: 'web', desc: 'parseTime no acepta coma decimal',
    archivo: formato, buscar: "const t = texto.trim().replace(',', '.');", poner: 'const t = texto.trim();',
    filtro: 'parseTime',
  },
  {
    id: 'kf-corte-margen', suite: 'web', desc: 'el margen del keyframe del corte se resta',
    archivo: lineajs, buscar: 'if (k <= t + EPS) mejor = k;', poner: 'if (k <= t - EPS) mejor = k;',
    filtro: 'keyframeDelCorte',
  },
  {
    id: 'kf-previo-no-estricto', suite: 'web', desc: '↑ se queda en el keyframe actual',
    archivo: lineajs, buscar: 'if (k < t - EPS) previo = k;', poner: 'if (k <= t + EPS) previo = k;',
    filtro: 'keyframePrevio',
  },
  {
    id: 'kf-siguiente-no-estricto', suite: 'web', desc: '↓ se queda en el keyframe actual',
    archivo: lineajs, buscar: 'for (const k of kfs) if (k > t + EPS) return k;', poner: 'for (const k of kfs) if (k >= t - EPS) return k;',
    filtro: 'keyframePrevio',
  },
  {
    id: 'zoom-sin-ancla', suite: 'web', desc: 'el zoom no deja quieto el punto bajo el mouse',
    archivo: lineajs, buscar: 'const inicio = ancla - r * nuevo;', poner: 'const inicio = vista.inicio;',
    filtro: 'zoom',
  },
  {
    id: 'vista-sin-minimo', suite: 'web', desc: 'la vista se puede acercar sin límite',
    archivo: lineajs, buscar: 'Math.min(VISTA_MINIMA, duracion)', poner: '0',
    filtro: 'ajustarVista',
  },
  {
    id: 'cuadro-afuera', suite: 'web', desc: 'el paso de cuadro apunta fuera del cuadro',
    archivo: lineajs, buscar: 'return limitar(n / fps + 1e-4, 0, duracion);', poner: 'return limitar(n / fps - 1e-4, 0, duracion);',
    filtro: 'cuadros',
  },
  {
    id: 'inicio-sin-fin', suite: 'web', desc: 'marcar el inicio después del fin no mueve el fin',
    archivo: lineajs, buscar: 'const fin = marcas.fin > inicio + EPS ? marcas.fin : duracion;', poner: 'const fin = marcas.fin;',
    filtro: 'marcarInicio',
  },
  {
    id: 'fin-sin-inicio', suite: 'web', desc: 'marcar el fin antes del inicio no mueve el inicio',
    archivo: lineajs, buscar: 'const inicio = marcas.inicio < fin - EPS ? marcas.inicio : 0;', poner: 'const inicio = marcas.inicio;',
    filtro: 'marcarFin',
  },
  {
    id: 'corte-real-sin-kf', suite: 'web', desc: 'el corte real arranca en la marca, no en el keyframe',
    archivo: lineajs, buscar: 'const inicio = keyframeDelCorte(kfs, marcas.inicio);', poner: 'const inicio = marcas.inicio;',
    filtro: 'corteReal',
  },
  {
    id: 'regla-apretada', suite: 'web', desc: 'la regla no respeta la separación mínima',
    archivo: lineajs, buscar: 'for (const p of PASOS) if (p / porPixel >= minPx) return p;', poner: 'for (const p of PASOS) return p;',
    filtro: 'pasoRegla',
  },

  // ==== E2.2: la línea de tiempo en la app real (humo) ====
  {
    id: 'nota-salta', suite: 'humo', desc: 'la nota deja de ocupar lugar y la línea de tiempo salta',
    archivo: css, buscar: '.nota-corte.oculta { visibility: hidden; }', poner: '.nota-corte.oculta { display: none; }',
  },
  {
    id: 'bucle-desde-marca', suite: 'humo', desc: 'el bucle vuelve a la marca y no al keyframe',
    archivo: appjs, buscar: 'if (estado.bucle && !video.paused && t >= estado.marcas.fin) irA(real().inicio);',
    poner: 'if (estado.bucle && !video.paused && t >= estado.marcas.fin) irA(estado.marcas.inicio);',
  },
  {
    id: 'bucle-no-controla', suite: 'humo', desc: 'el bucle no corta al llegar al fin',
    archivo: appjs, buscar: '  controlarBucle(t);\n', poner: '\n',
  },
  {
    id: 'tecla-i-al-reves', suite: 'humo', desc: 'I marca el fin',
    archivo: appjs, buscar: '    i: marcarInicioAqui,', poner: '    i: marcarFinAqui,',
  },
  {
    id: 'shift-diez', suite: 'humo', desc: 'Shift+→ avanza diez segundos',
    archivo: appjs, buscar: 'ArrowRight: () => (e.shiftKey ? segundos(1) : cuadro(1)),', poner: 'ArrowRight: () => (e.shiftKey ? segundos(10) : cuadro(1)),',
  },
  {
    id: 'campo-sin-validar', suite: 'humo', desc: 'el campo no rechaza un tiempo inválido',
    archivo: appjs, buscar: 'if (t === null || t > estado.duracion + 0.0005) {', poner: 'if (false) {',
  },
  {
    id: 'reiniciar-sin-marcas', suite: 'humo', desc: 'Empezar de nuevo no vuelve al video entero',
    archivo: appjs, buscar: '  ponerMarcas({ inicio: 0, fin: estado.duracion });\n', poner: '\n',
  },
  {
    id: 'arrastre-no-marca', suite: 'humo', desc: 'arrastrar una marca no la mueve',
    archivo: timeline, buscar: '    else this.onMarca(this.arrastre, this.tiempoEn(e));', poner: '',
  },
  {
    id: 'rueda-al-reves', suite: 'humo', desc: 'la rueda hacia arriba aleja',
    archivo: timeline, buscar: 'const factor = e.deltaY < 0 ? 0.8 : 1.25;', poner: 'const factor = e.deltaY < 0 ? 1.25 : 0.8;',
  },
  {
    id: 'clic-no-salta', suite: 'humo', desc: 'clic en la línea de tiempo no mueve el cabezal',
    archivo: timeline, buscar: '    else this.onSeek(this.tiempoEn(e));', poner: '',
  },

  // ==== E2.3: exportar ====
  {
    id: 'nombre-sin-corte', suite: 'app', desc: 'el nombre propuesto es el del original',
    archivo: 'src/VideoCut.App/ExportNaming.cs', buscar: 'var candidate = Path.Combine(folder, $"{name}_corte{ext}");', poner: 'var candidate = Path.Combine(folder, $"{name}{ext}");',
    filtro: 'FullyQualifiedName~ExportTests',
  },
  {
    id: 'nombre-pisa', suite: 'app', desc: 'el nombre propuesto pisa un corte anterior',
    archivo: 'src/VideoCut.App/ExportNaming.cs', buscar: 'exists(candidate) && n < 1000', poner: 'false && n < 1000',
    filtro: 'FullyQualifiedName~ExportTests',
  },
  {
    id: 'mismo-archivo-mayusculas', suite: 'app', desc: 'no reconoce el original si cambian las mayúsculas',
    archivo: 'src/VideoCut.App/ExportNaming.cs', buscar: 'StringComparison.OrdinalIgnoreCase);', poner: 'StringComparison.Ordinal);',
    filtro: 'FullyQualifiedName~ExportTests',
  },
  {
    id: 'tipo-export', suite: 'app', desc: 'el mensaje "export" cambia de nombre',
    archivo: bridge, buscar: '[JsonDerivedType(typeof(ExportRequestMessage), "export")]', poner: '[JsonDerivedType(typeof(ExportRequestMessage), "exportar")]',
    filtro: 'FullyQualifiedName~ExportTests',
  },
  {
    id: 'exporta-sin-aviso', suite: 'humo', desc: 'exporta sin avisar que el corte arranca antes',
    archivo: appjs, buscar: '  if (r.adelanto > 0.0005) {', poner: '  if (false) {',
  },
  {
    id: 'cancelar-exporta', suite: 'humo', desc: 'Cancelar en el aviso exporta igual',
    archivo: appjs, buscar: "$('botonDialogoCancelar').addEventListener('click', () => $('dialogoKeyframe').close());",
    poner: "$('botonDialogoCancelar').addEventListener('click', () => { $('dialogoKeyframe').close(); enviarExportacion(); });",
  },
  {
    id: 'ctrl-e-muerto', suite: 'humo', desc: 'Ctrl+E no exporta',
    archivo: appjs, buscar: '    iniciarExportacion();\n    return;', poner: '    return;',
  },
  {
    id: 'panel-sin-adelanto', suite: 'humo', desc: 'el resultado no dice cuánto antes arrancó',
    archivo: appjs, buscar: "if (antes > 0.0005) partes[0] += ' (keyframe, ' + antes.toFixed(3).replace('.', ',') + ' s antes de tu marca)';", poner: '',
  },
  {
    id: 'sin-listo', suite: 'humo', desc: 'no avisa que terminó',
    archivo: form, buscar: 'Send(new ExportStatusMessage("done", 1, r.Output, name, r.ActualStart, r.ActualEnd, start, end));', poner: '',
  },
  {
    id: 'ventana-no-protege-original', suite: 'humo', desc: 'la ventana no frena guardar sobre el original',
    // No "if (false)": deja código inaccesible (CS0162) y la app trata las
    // advertencias como errores. Una condición que nunca se cumple, sí compila.
    archivo: form, buscar: 'if (ExportNaming.IsSameFile(output, info.Path))', poner: 'if (output == "\\0")',
  },
];
