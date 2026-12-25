/**
 * Punto de entrada de la Web App.
 *
 * Se despliega como Web App con:
 *   - "Ejecutar como": el usuario que accede
 *   - "Acceso": cualquier usuario del dominio
 *
 * Al correr con la identidad del profe, su cuaderno de datos se crea y vive
 * en SU propio Drive, de forma totalmente aislada y privada.
 */
function doGet(e) {
  // Cronómetro por fases («Acerca de»); lo que falta hasta el total es montar la página.
  var t0 = Date.now(), m0 = t0, fases = {};
  function fase(n) { var x = Date.now(); fases[n] = x - m0; m0 = x; }
  // Sin los permisos imprescindibles (casilla desmarcada al autorizar) la app
  // fallaría a medias: se explica y se ofrece concederlos antes de entrar.
  if (!concedido_(permisoDe_('cuaderno').scopes)) return paginaFaltanPermisos_();
  fase('permisos');
  // Primer arranque de una instalación nueva: comunidad autónoma y nombre.
  if (!Instancia.ccaa()) return paginaInstalacion_();
  fase('instancia');
  var plat = Instancia.plataforma();
  // Marcas {{…}} de ui.html (montarPagina_). Los textos sueltos son constantes de la app.
  var t = {
    app: CONFIG.NOMBRE_APP, plataformaJson: JSON.stringify(plat), seneca: plat === 'Séneca',
    copiarNotas: plat ? 'Copiar para ' + plat : 'Copiar notas',
    copiarCriterios: plat ? 'Copiar para ' + plat : 'Copiar notas por criterio',
    plataformaPar: plat ? ' (' + plat + ')' : ''
  };
  // ARRANQUE INCRUSTADO: el estado inicial se calcula AQUÍ y viaja dentro del
  // propio HTML, así el cliente pinta sin pagar un segundo viaje
  // (getEstadoInicial), que es donde se iba casi todo el tiempo de carga. En
  // iOS la caché de localStorage no sobrevive (sandbox de terceros), así que
  // esta es la vía robusta. Si algo falla aquí, se deja vacío y el cliente hace
  // la llamada de siempre (fallback): la app nunca se queda sin arrancar.
  try { t.arranque = jsonSeguro_(getEstadoInicial()); }
  catch (err) { t.arranque = 'null'; }
  fase('estado');
  // Parámetros de la URL (la vista a restaurar) también incrustados, para no
  // pagar otro viaje a google.script.url.getLocation.
  try { t.vista = jsonSeguro_((e && e.parameter) || {}); }
  catch (err2) { t.vista = '{}'; }
  // UNIDAD INCRUSTADA: recargar (o abrir un enlace) en la rejilla de una unidad
  // trae en la URL v=unidad&id=<unidad>&eid=<clase> (registrarHistorial); se
  // incrusta lo mismo que daría getUnidadConClase y el cliente pinta la rejilla
  // sin esa ida y vuelta. Solo si la URL lo pide y el estado llegó: a quien no
  // está en una unidad no le cuesta nada.
  t.unidad = t.arranque !== 'null' ? unidadIncrustada_(e && e.parameter) : 'null';
  fase('unidad');
  // TEMA (claro / oscuro / sistema): se guarda en las propiedades del USUARIO,
  // no en localStorage —que no sobrevive porque el subdominio del iframe de
  // Apps Script rota entre aperturas—. Al incrustarlo en el <html>, el aspecto
  // correcto viaja YA en el HTML servido: sin fogonazo claro→oscuro y sin
  // depender del navegador.
  try { t.tema = temaGuardado_(); }
  catch (errT) { t.tema = 'auto'; }
  // ESTILO visual (Elegante, Aurora…): igual que el tema, viaja ya en el HTML.
  // Su CSS (archivo estilo-*.html) solo se incluye si está elegido; si algo
  // falla, queda Elegante (sin CSS extra).
  try { t.estilo = estiloGuardado_(); t.estiloHtml = htmlEstilo_(t.estilo); }
  catch (errE) { t.estilo = 'elegante'; t.estiloHtml = ''; }
  fase('estilo');
  // URL de la propia Web App (/exec), incrustada para que el cliente pueda
  // ofrecer un botón «Recargar» fiable cuando detecte que la sesión de Google
  // ha caducado: recargar el iframe desde su propia URL en la ventana superior
  // (target="_top") vuelve a pasar por el login de Google y renueva la sesión.
  try { t.appUrl = jsonSeguro_(ScriptApp.getService().getUrl() || ''); }
  catch (errU) { t.appUrl = '""'; }
  fase('url');
  t.css = recursoApp_('estilos'); t.cssImpresion = include('estilos-impresion').replace('<style>', '<style id="rimp-css">');
  t.js = recursoApp_('cliente');
  var pagina = include('ui');
  fase('archivos');
  t.tiempos = function () { return JSON.stringify({ total: Date.now() - t0, fases: fases }); }; // la última marca
  return HtmlService.createHtmlOutput(montarPagina_(pagina, t))
    .setTitle(CONFIG.NOMBRE_APP)
    // Icono de la app (pestaña del navegador). Servido desde el repo público
    // de la organización (GitHub Pages); sustituye al favicon de Apps Script.
    .setFaviconUrl('https://evaluanda.github.io/icon-192.png')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    // DEFAULT = la app no puede embeberse en iframes de terceros (protección
    // anti-clickjacking). Se entra siempre por URL directa; si algún día se
    // quisiera incrustar en un Google Sites, habría que volver a ALLOWALL.
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/**
 * Rellena ui.html: {{nombre}} → datos.nombre (o lo que devuelva, si es función) y
 * {{#nombre}}…{{/nombre}} solo si datos.nombre. Es texto a texto: el motor de plantillas
 * de Apps Script (<? ?>) tardaba ~800 ms en cada apertura. No escapa: cada valor llega ya
 * seguro para su sitio (jsonSeguro_ o constantes), y lo insertado no se vuelve a mirar.
 */
function montarPagina_(html, datos) {
  return html.replace(/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, function (_, k, dentro) { return datos[k] ? dentro : ''; })
    .replace(/\{\{(\w+)\}\}/g, function (_, k) {
      if (!(k in datos)) throw new Error('ui.html: falta el valor de ' + k);
      return typeof datos[k] === 'function' ? datos[k]() : datos[k];
    });
}

/**
 * getUnidadConClase de la unidad que pide la URL, como JSON seguro para la
 * página: {eid, id, r}. 'null' si la URL no es de una unidad o si algo falla
 * (el cliente hace entonces la llamada de siempre); nunca tumba el arranque.
 */
function unidadIncrustada_(p) {
  if (!p || p.v !== 'unidad' || !p.id || !p.eid) return 'null';
  try {
    var eid = String(p.eid), id = String(p.id);
    return jsonSeguro_({ eid: eid, id: id, r: getUnidadConClase(eid, id) });
  } catch (err) {
    Logger.log('Unidad incrustada falló, el cliente la pedirá: ' + err);
    return 'null';
  }
}

/**
 * Tema elegido por el profe: 'light', 'dark' o 'auto' (sigue al sistema, por
 * defecto). Vive en las propiedades del usuario para que la preferencia
 * sobreviva a la rotación del subdominio del iframe de Apps Script, donde
 * localStorage se pierde. doGet lo incrusta en el <html>.
 */
function temaGuardado_() {
  var v = propUsuario_('tema');
  return (v === 'light' || v === 'dark') ? v : 'auto';
}

/**
 * Estilo visual elegido por el profe (preferencia de usuario, como el tema).
 * 'elegante' es el de siempre y no añade CSS; el resto vive en estilo-<id>.html.
 */
var ESTILOS_ = ['elegante', 'aurora', 'medianoche', 'cuaderno', 'bento', 'cielo'];
function estiloGuardado_() {
  var v = propUsuario_('estilo');
  return ESTILOS_.indexOf(v) >= 0 ? v : 'elegante';
}
/** CSS (y fuentes) de un estilo: el contenido de estilo-<id>.html, o '' para Elegante. */
function htmlEstilo_(v) {
  return v && v !== 'elegante' ? include('estilo-' + v) : '';
}
/** CSS de todos los estilos (Ajustes lo precarga para cambiar al instante). */
function htmlEstilos() {
  var o = {};
  ESTILOS_.forEach(function (v) { o[v] = htmlEstilo_(v); });
  return o;
}
/** Guarda el estilo elegido (su CSS ya lo tiene el cliente: htmlEstilos). Devuelve el aplicado. */
function guardarEstilo(v) {
  v = ESTILOS_.indexOf(v) >= 0 ? v : 'elegante';
  ponerPropUsuario_('estilo', v);
  return v;
}

/**
 * Latido de sesión. El cliente lo llama al recuperar el foco de la pestaña y
 * cada pocos minutos: si la llamada llega hasta aquí, la sesión de Google sigue
 * viva; si el cliente recibe un fallo (y hay red), es que la sesión caducó y
 * debe pedir recargar. Es deliberadamente trivial —no toca datos ni servicios—
 * para que sea lo más rápido y barato posible.
 */
function ping() {
  return true;
}

/**
 * Varias escrituras de clase en UNA ejecución: el cliente junta las que
 * coinciden en el tiempo (lote en curso de cliente.html: pasar lista, una nota
 * y un comentario a la vez…) y la cola sin conexión (PEND_FNS_) se envía por
 * lotes, en vez de una llamada por cambio. `ops` = [[funcion, args], …], en
 * orden. Devuelve, por cada una, {r: resultado} o {error: mensaje}: un fallo no
 * impide aplicar las demás (todas fijan «X = valor»; el cliente decide qué
 * reintenta). Cada una pasa por su función de siempre.
 *
 * El cuaderno se abre una sola vez y ANTES del bloqueo (abrirCuaderno_ lo
 * recuerda dentro de la ejecución; si falla, cada operación lo reintenta y
 * devuelve su error, como antes). Todo el lote va bajo UN bloqueo de usuario
 * (reentrante: el de cada función ya no espera): otra ejecución no escribe
 * entre dos operaciones del lote, y lo que una lee y recuerda en la ejecución
 * sigue valiendo para la siguiente. Si el bloqueo está ocupado, el lote entero
 * falla con un error pasajero (el cliente lo reintenta o lo encola).
 */
function guardarLote(ops) {
  var FNS = { setAsistencia: setAsistencia, addFechaAsistencia: addFechaAsistencia,
    quitarFechaAsistencia: quitarFechaAsistencia, guardarNotasUnidad: guardarNotasUnidad,
    setComentarioCelda: setComentarioCelda, setMarcasAlumno: setMarcasAlumno,
    guardarPlanoGrupo: guardarPlanoGrupo, guardarNotaInforme: guardarNotaInforme };
  ops = (Array.isArray(ops) ? ops : []).slice(0, 25);
  if (!ops.length) return [];
  try { abrirCuaderno_(); } catch (e) { /* cada operación lo reintenta y devuelve su error */ }
  var lock = tomarLockUsuario_('La app está ocupada guardando otro cambio. Reinténtalo en un momento.');
  try {
    return ops.map(function (op) {
      try {
        if (!op || !FNS.hasOwnProperty(op[0])) throw new Error('Operación no admitida.');
        return { r: FNS[op[0]].apply(null, Array.isArray(op[1]) ? op[1] : []) };
      } catch (e) {
        return { error: (e && e.message) || String(e) };
      }
    });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Guarda el tema elegido. Lo llama el cliente (en 2º plano) al cambiarlo.
 * Valida el valor para no persistir cualquier cosa. Devuelve el aplicado.
 */
function guardarTema(t) {
  var v = (t === 'light' || t === 'dark') ? t : 'auto';
  ponerPropUsuario_('tema', v);
  return v;
}

/**
 * Modo de las iniciales del avatar cuando un alumno/a no tiene foto:
 *   'nombreApellido' (por defecto): inicial del nombre + del 1er apellido (María
 *      García → «MG»).
 *   'apellidos': las dos iniciales de los apellidos (García Pérez → «GP»).
 * Vive en las propiedades del usuario y se entrega en getEstadoInicial.
 */
function inicialesModoGuardado_() {
  var v = propUsuario_('inicialesModo');
  return v === 'apellidos' ? 'apellidos' : 'nombreApellido';
}

/**
 * Cómo se numeran las unidades: prefijo (UD, SdA, Unit…; vacío = solo el
 * número) y si el número lleva cero delante (UD01) o no (UD1). Preferencia del
 * usuario (vale en todos sus dispositivos); se entrega en getEstadoInicial.
 */
function numUnidadGuardado_() {
  var p = propUsuario_('prefijoUnidad');
  return { prefijo: p == null ? 'UD' : p, cero: propUsuario_('ceroUnidad') !== '0' };
}
/** Guarda el formato de numeración de unidades. Devuelve el aplicado. */
function guardarNumUnidad(prefijo, cero) {
  ponerPropsUsuario_({ prefijoUnidad: String(prefijo == null ? '' : prefijo).trim().slice(0, 12), ceroUnidad: cero ? '1' : '0' });
  return numUnidadGuardado_();
}

/** Guarda el modo de iniciales elegido (lo llama el cliente). Devuelve el aplicado. */
function guardarInicialesModo(m) {
  var v = m === 'apellidos' ? 'apellidos' : 'nombreApellido';
  ponerPropUsuario_('inicialesModo', v);
  return v;
}

/**
 * ¿Está activada la opción «Colorear nota» del Cuaderno (las notas tecleadas
 * se destacan dentro de una píldora de color)? Vive en las propiedades del
 * usuario para que se sincronice entre dispositivos, igual que el tema. Se
 * entrega en getEstadoInicial. Por defecto, sí. Devuelve booleano.
 */
function burbujaNotasGuardada_() {
  return propUsuario_('burbujaNotas') !== '0';
}

/** ¿Nota en base 10 en la esquina de las celdas de ítems y carpetas en «Suma de
 *  puntos»? Preferencia del usuario (sincronizada); por defecto, sí. */
function nota10Guardada_() {
  return propUsuario_('nota10') !== '0';
}
/** Guarda la opción «Nota sobre 10 en la esquina» (cliente, en 2º plano). */
function guardarNota10(on) {
  ponerPropUsuario_('nota10', on ? '1' : '0');
  return !!on;
}

/** Fila de resumen al pie de la rejilla: {u: {unidadId: {columna: estadística}}}. */
function pieRejillaGuardado_() {
  try { return JSON.parse(propUsuario_('pieRejilla') || 'null'); } catch (e) { return null; }
}
/** Guarda la configuración de la fila de resumen (lo llama el cliente en 2º plano). */
function guardarPieRejilla(cfg) {
  var json = JSON.stringify({ u: (cfg && cfg.u) || {} });
  if (json.length > 8000) throw new Error('Configuración de la fila de resumen demasiado grande.');
  ponerPropUsuario_('pieRejilla', json);
  return true;
}

/** Evaluación elegida en el Resumen de cada clase (nota para Séneca): {evalId: '1'|'2'|'O'}. */
function periodosEvalGuardados_() {
  try { return JSON.parse(propUsuario_('periodosEval') || '{}') || {}; } catch (e) { return {}; }
}
/** Guarda las de `cambios` ({evalId: periodo|''}; '' la quita). Devuelve el mapa resultante. */
function guardarPeriodosEval(cambios) {
  return conLockUsuario_(function () {
    var m = periodosEvalGuardados_();
    Object.keys(cambios || {}).forEach(function (id) {
      var p = cambios[id];
      delete m[id]; // al final: si hay que recortar, caen primero las más antiguas
      if (p === '1' || p === '2' || p === 'O') m[String(id).slice(0, 60)] = p;
    });
    var ids = Object.keys(m);
    while (ids.length && JSON.stringify(m).length > 8000) delete m[ids.shift()];
    ponerPropUsuario_('periodosEval', JSON.stringify(m));
    return m;
  });
}

/** Guarda la opción «Colorear nota» (lo llama el cliente en 2º plano). Devuelve el aplicado. */
function guardarBurbujaNotas(on) {
  var v = on ? '1' : '0';
  ponerPropUsuario_('burbujaNotas', v);
  return v === '1';
}

/**
 * Dado aleatorio: alumnado que ya ha salido en un grupo (claseId), en las
 * propiedades del usuario para que se conserve entre sesiones y dispositivos.
 */
function leerSorteo(claseId) {
  try {
    var v = JSON.parse(PropertiesService.getUserProperties().getProperty('sorteo:' + claseId) || '[]');
    return Array.isArray(v) ? v : [];
  } catch (e) { return []; }
}
/** Guarda quién ha salido ya en el dado de un grupo ([] = bolsa vacía). */
function guardarSorteo(claseId, ids) {
  var l = (Array.isArray(ids) ? ids : []).map(String).slice(0, 300);
  var p = PropertiesService.getUserProperties(), k = 'sorteo:' + String(claseId || '').slice(0, 60);
  if (l.length) p.setProperty(k, JSON.stringify(l)); else p.deleteProperty(k);
  return true;
}

/**
 * Vista por defecto del planificador ({ def: 'dia'|'semana'|'mes', layout:
 * 'grupo'|'horario' }), sincronizada entre dispositivos en las propiedades del
 * usuario. Se entrega en getEstadoInicial; null si nunca se fijó.
 */
function plannerVistaGuardada_() {
  try { return JSON.parse(propUsuario_('plannerVista') || 'null'); }
  catch (e) { return null; }
}

/** Guarda la vista por defecto del planificador (lo llama el cliente en 2º plano). */
function guardarPlannerVista(def, defMovil, layout) {
  var vistas = ['dia', 'semana', 'mes'];
  var v = {
    def: vistas.indexOf(def) >= 0 ? def : '',
    defMovil: vistas.indexOf(defMovil) >= 0 ? defMovil : '',
    layout: ['grupo', 'horario'].indexOf(layout) >= 0 ? layout : ''
  };
  ponerPropUsuario_('plannerVista', JSON.stringify(v));
  return v;
}

/**
 * Con qué se abren las Notas: 'nota' (la de texto libre, por defecto), 'tareas'
 * (y la pestaña Tareas pasa a ser la primera) o 'ultima' (la última abierta).
 * Sincronizada entre dispositivos; se entrega en getEstadoInicial.
 */
var NOTAS_ABRIR_ = ['nota', 'tareas', 'ultima'];
function notasAbrirGuardado_() {
  var v = propUsuario_('notasAbrir');
  return NOTAS_ABRIR_.indexOf(v) >= 0 ? v : 'nota';
}
/** Guarda esa preferencia (lo llama el cliente en 2º plano). */
function guardarNotasAbrir(v) {
  v = NOTAS_ABRIR_.indexOf(v) >= 0 ? v : 'nota';
  ponerPropUsuario_('notasAbrir', v);
  return v;
}

/**
 * ¿Está activada la pestaña de Asistencia? Preferencia del usuario (sincronizada
 * entre dispositivos), por defecto DESACTIVADA: quien no la active no ve el botón.
 * Se entrega en getEstadoInicial. Devuelve booleano.
 */
function asistenciaVisibleGuardada_() {
  return propUsuario_('asistenciaVisible') === '1';
}

/** El profe cerró el aviso de la portada «Trae tu cuaderno de Séneca»: no vuelve a salir. */
function ocultarAvisoSeneca() {
  ponerPropUsuario_('avisoSenecaOculto', '1');
  return true;
}

/** Guarda si la Asistencia está activada (lo llama el cliente en 2º plano). Devuelve el aplicado. */
function guardarAsistenciaVisible(on) {
  var v = on ? '1' : '0';
  ponerPropUsuario_('asistenciaVisible', v);
  return v === '1';
}

/**
 * Lee VARIAS pestañas del cuaderno en UNA sola llamada a la API de Sheets
 * (batchGet), en vez de una lectura por pestaña. Devuelve { nombre: filas },
 * con las filas rellenadas a lo ancho del esquema —cada fila con todas sus
 * columnas, aunque las últimas estén vacías— para que el formato sea idéntico
 * al de getDataRange().getValues() y los parsers de cada módulo no noten la
 * diferencia. Incluye la fila de cabecera (fila 1), como getDataRange.
 */
function leerBatchHojas_(id, nombres, anchos, resp) {
  // UNFORMATTED_VALUE es CLAVE: sin él, la API devuelve todo formateado como
  // TEXTO según el idioma de la hoja, y un número decimal español («2,5») se
  // rompería al hacer Number(). Con «en crudo», los números llegan como números
  // y los booleanos como booleanos: idéntico a getDataRange().getValues(), que
  // es lo que esperan los parsers de cada módulo. Una celda FECHA llega como
  // texto (FORMATTED_STRING; un número, como número): leerFechasBatch_ se apoya
  // en ello para distinguirlas. `resp` (opcional): la respuesta de esta misma
  // petición ya hecha en paralelo (sheetsEnParalelo_), con los mismos parámetros.
  resp = resp || batchGetSerie_(id, nombres, 'FORMATTED_STRING');
  var rangos = resp.valueRanges || [];
  var out = {};
  nombres.forEach(function (nombre, i) {
    var cols = (ESQUEMA[nombre] || []).length || 1;
    var filas = (rangos[i] && rangos[i].values) || [];
    // Toda pestaña del esquema tiene AL MENOS su fila de cabecera, así que un
    // rango sin ninguna fila NO es «pestaña vacía» sino una lectura que no trajo
    // datos (un hueco del batchGet). Si lo dejáramos como [], los `listar_` se
    // fiarían de ese vacío (`valores || …` toma el [] como bueno) y el arranque
    // llegaría SIN sesiones/unidades aunque la hoja sí las tenga: el
    // planificador se vería pintar y vaciarse. Se deja el nombre SIN clave para
    // que cada consumidor (`V && V[nombre]`) caiga a su lectura directa de siempre.
    if (!filas.length) return;
    // `anchos` (opcional): última columna con datos de la pestaña, como
    // getLastColumn() (la API recorta las celdas vacías del final de cada fila).
    if (anchos) anchos[nombre] = filas.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
    out[nombre] = filas.map(function (r) {
      var f = r.slice();
      while (f.length < cols) f.push(''); // rellena las columnas vacías del final
      return f;
    });
  });
  return out;
}

/**
 * Pestañas con celdas FECHA leídas SIN abrir la hoja, en el mismo formato que
 * getValues() (las fechas, como Date). `V` ya las trae del batch principal, donde
 * una celda fecha llega como TEXTO (FORMATTED_STRING) y un número sigue siendo
 * número; aquí se piden otra vez con SERIAL_NUMBER, donde la fecha llega como
 * número de serie. Así se sabe con certeza qué celdas son fechas (texto en una
 * lectura, número en la otra) sin adivinar, y el número de serie se convierte en
 * el MISMO instante que daría getValues(): la medianoche de ese día en la zona
 * horaria DEL CUADERNO (que se pide a la API solo si hay alguna fecha). Solo se
 * releen las COLUMNAS con alguna celda que podría ser fecha (colsDudosas_): las de
 * JSON, ids y números no viajan dos veces. Ante cualquier duda —una fecha con
 * hora, una conversión que no se puede verificar— esa pestaña se quita de `V` y
 * su consumidor la lee directamente (abre la hoja).
 *
 * `extra` (opcional): más rangos A1 que pedir en ESA MISMA llamada (las filas de
 * bloques de lecturaPerezosa_); se devuelven sus filas en crudo, en su orden.
 * `o` (opcional): {serial: {pestaña: filas SERIAL_NUMBER de la pestaña ENTERA, ya
 * leídas en paralelo}, tz: zona ya leída}; a la vuelta, o.dudosas = nº de
 * columnas dudosas (0 = no hizo falta releer nada). La zona horaria NO se guarda
 * entre ejecuciones (si el profe la cambia en su hoja, la siguiente lectura ya
 * debe usar la nueva): se pide cuando hace falta, en paralelo si se puede.
 */
function leerFechasBatch_(id, V, nombres, extra, o) {
  o = o || {};
  var pide = [], quien = [], ya = o.serial || {};
  nombres.forEach(function (n) {
    if (!V[n]) return;
    colsDudosas_(V[n], ESQUEMA[n.split('!')[0]] || []).forEach(function (c) {
      // Pestaña ya releída ENTERA en paralelo (o.serial): su columna sale de ahí.
      if (ya[n]) { quien.push([n, c, ya[n]]); return; }
      // Una clave que ya es un rango (la columna de ids «_notas!A:A») se pide tal cual.
      pide.push(n.indexOf('!') >= 0 ? n : n + '!' + letraCol_(c) + ':' + letraCol_(c));
      quien.push([n, c, null, pide.length - 1]);
    });
  });
  o.dudosas = quien.length;
  extra = extra || [];
  var rangos = [], tz = o.tz || null;
  if (pide.length || extra.length) {
    var todos = pide.concat(extra), par = null;
    // Si alguna celda dudosa TIENE PINTA de fecha, la zona horaria (que hará
    // falta para convertirla) se pide a la vez, en paralelo: un viaje menos. Si
    // no la tiene o el paralelo falla, como siempre (y la zona, si hace falta, después).
    if (!tz && pide.length && pintaDeFecha_(V, quien)) {
      par = sheetsEnParalelo_(id, [{ ranges: todos, fechas: 'SERIAL_NUMBER' }, { zona: true }]);
    }
    if (par) tz = par[1];
    rangos = ((par && par[0]) || batchGetSerie_(id, todos, 'SERIAL_NUMBER')).valueRanges || [];
  }
  var malas = {}, cambios = [];
  quien.forEach(function (q) {
    var n = q[0], c = q[1];
    if (malas[n]) return;
    // De la columna releída (una celda por fila) o de la pestaña entera (columna c).
    var txt = V[n], num = q[2] || (rangos[q[3]] && rangos[q[3]].values) || [], k = q[2] ? c : 0;
    for (var r = 0; r < Math.max(txt.length, num.length); r++) {
      var a = txt[r] && c < txt[r].length ? txt[r][c] : '', b = num[r] && k < num[r].length ? num[r][k] : '';
      if (a === b) continue;
      if (typeof a !== 'string' || a === '' || typeof b !== 'number' || b !== Math.floor(b)) { malas[n] = true; return; }
      if (!tz) { tz = (Sheets.Spreadsheets.get(id, { fields: 'properties.timeZone' }).properties || {}).timeZone; contarSheets_(1); }
      var d = tz && fechaDeSerie_(b, tz);
      if (!d || r >= txt.length) { malas[n] = true; return; }
      cambios.push([n, r, c, d]);
    }
  });
  // Solo vuelve una pestaña si TODAS sus celdas se convierten sin dudas.
  Object.keys(malas).forEach(function (n) { delete V[n]; });
  cambios.forEach(function (x) { if (V[x[0]]) V[x[0]][x[1]][x[2]] = x[3]; });
  return rangos.slice(pide.length).map(function (vr) { return (vr && vr.values) || []; });
}

/** values.batchGet por el servicio avanzado (en serie), en crudo y con las fechas como `fechas`. */
function batchGetSerie_(id, ranges, fechas) {
  var r = Sheets.Spreadsheets.Values.batchGet(id,
    { ranges: ranges, valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: fechas });
  contarSheets_(1);
  return r;
}

/**
 * ¿Alguna celda dudosa (quien: [pestaña, columna]) tiene PINTA de fecha (toda
 * ella día, mes y año en cifras, como «5/10/2026» o «2026-10-05»; no una marca
 * de tiempo de la app, «2026-11-17T10:00:00.000Z»)? Solo decide si la zona
 * horaria se pide por adelantado: si se equivoca, se pide después, como siempre.
 */
function pintaDeFecha_(V, quien) {
  return quien.some(function (q) {
    return V[q[0]].some(function (f, i) {
      var v = f[q[1]];
      return i && typeof v === 'string' && /^\d{1,4}([\/.-])\d{1,2}\1\d{1,4}$/.test(v);
    });
  });
}

/**
 * Varias peticiones a la API de Sheets EN PARALELO, en un solo viaje: Apps
 * Script no tiene concurrencia salvo UrlFetchApp.fetchAll, aquí contra la API
 * REST con el token del propio usuario (scopes spreadsheets y
 * script.external_request del manifiesto: el mismo acceso que el servicio
 * avanzado). Cada petición es {ranges, fechas} —values.batchGet en crudo
 * (UNFORMATTED_VALUE, filas) con dateTimeRenderOption `fechas`: la MISMA
 * llamada y la misma respuesta JSON que Sheets.Spreadsheets.Values.batchGet— o
 * {zona: true} —la zona horaria del cuaderno, como Sheets.Spreadsheets.get con
 * fields properties.timeZone—. Devuelve, en orden, la respuesta ({valueRanges})
 * o la zona (texto). Ante CUALQUIER fallo (sin permiso, red, 4xx/5xx, URL
 * demasiado larga, respuesta incompleta), null: el llamante sigue en serie
 * con el servicio avanzado, como siempre (y en esta ejecución no se reintenta).
 */
var PARALELO_FALLO_ = false; // ya falló en esta ejecución: no se reintenta (en serie, directamente)
function sheetsEnParalelo_(id, peticiones) {
  if (PARALELO_FALLO_) return null;
  try {
    var base = 'https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(id), token = ScriptApp.getOAuthToken();
    var urls = peticiones.map(function (p) {
      return p.zona ? base + '?fields=properties.timeZone'
        : base + '/values:batchGet?' + p.ranges.map(function (r) { return 'ranges=' + encodeURIComponent(r); }).join('&') +
          '&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=' + p.fechas + '&majorDimension=ROWS';
    });
    // UrlFetchApp no admite URL de más de 2 KB: a la vía en serie (POST no: batchGet es GET).
    if (urls.some(function (u) { return u.length > 2000; })) return null;
    var resps = UrlFetchApp.fetchAll(urls.map(function (u) {
      return { url: u, headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true };
    }));
    contarSheets_(1, peticiones.length);
    return resps.map(function (r, i) {
      if (r.getResponseCode() !== 200) throw new Error('HTTP ' + r.getResponseCode());
      var j = JSON.parse(r.getContentText()), p = peticiones[i];
      if (p.zona) {
        var tz = j && j.properties && j.properties.timeZone;
        if (typeof tz !== 'string' || !tz) throw new Error('sin zona horaria');
        return tz;
      }
      if (!j || !Array.isArray(j.valueRanges) || j.valueRanges.length !== p.ranges.length) throw new Error('respuesta incompleta');
      return j;
    });
  } catch (e) {
    Logger.log('Sheets en paralelo falló; en serie, como siempre: ' + e);
    PARALELO_FALLO_ = true;
    return null;
  }
}

/**
 * Viajes a la API de Sheets de esta ejecución (para el `_perf` de «Acerca de»):
 * `viajes` (llamadas en serie + rondas de fetchAll) y `paralelo` (peticiones que
 * fueron dentro de un fetchAll). Sin argumentos, solo devuelve el recuento.
 */
var VIAJES_SHEETS_ = { viajes: 0, paralelo: 0 };
function contarSheets_(viajes, paralelo) {
  VIAJES_SHEETS_.viajes += viajes || 0;
  VIAJES_SHEETS_.paralelo += paralelo || 0;
  return { viajes: VIAJES_SHEETS_.viajes, paralelo: VIAJES_SHEETS_.paralelo };
}
/** Anota en `perf` los viajes a Sheets hechos desde el recuento `desde` (contarSheets_()). */
function perfViajes_(perf, desde) {
  var c = contarSheets_();
  perf.viajes = c.viajes - desde.viajes;
  if (c.paralelo > desde.paralelo) perf.paralelo = c.paralelo - desde.paralelo;
}

/** Letra de la columna `c` (0 = A). */
function letraCol_(c) {
  var s = '';
  for (c++; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s;
  return s;
}

/**
 * Columnas (0 = A) de estas filas (leídas con FORMATTED_STRING) con alguna celda
 * que PODRÍA ser una fecha. Una fecha llega como texto con el formato de la
 * celda, que por defecto empieza por una cifra o una letra y nunca lleva «_» ni
 * empieza por «{», «[» o «~». Así que es segura toda celda no-texto (número o
 * booleano: una fecha nunca llega así), vacía, un JSON o un trozo de bloque
 * («{», «[», «~»), un id de la app («u_1a2b3c4d») o, en la fila 1, la cabecera
 * del esquema (`cabecera`). Cualquier otra deja su columna como dudosa (se
 * relee y se comprueba).
 */
function colsDudosas_(filas, cabecera) {
  var dudosa = {};
  filas.forEach(function (f, i) {
    f.forEach(function (v, j) {
      if (dudosa[j] || typeof v !== 'string' || v === '' || (i === 0 && v === cabecera[j]) ||
        /^[{[~]/.test(v) || /^[a-z]+_[0-9a-f]{8}$/i.test(v)) return;
      dudosa[j] = true;
    });
  });
  return Object.keys(dudosa).map(Number).sort(function (a, b) { return a - b; });
}

/**
 * Date de un número de serie de Sheets (días desde el 30/12/1899) que es un día
 * ENTERO, tal y como lo devuelve getValues(): la medianoche de ese día en la zona
 * `tz` del cuaderno. Se comprueba el resultado (que en `tz` sea exactamente esa
 * medianoche); si no cuadra (p. ej. un desfase histórico raro), null.
 */
function fechaDeSerie_(serie, tz) {
  var pared = Math.round((serie - 25569) * 864e5); // 25569 = días del 30/12/1899 al 1/1/1970
  var desfase = function (ms) {
    var z = Utilities.formatDate(new Date(ms), tz, 'Z'); // «+0100»
    var m = /^([+-])(\d\d)(\d\d)$/.exec(z);
    return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60000 : null;
  };
  var o1 = desfase(pared);
  if (o1 == null) return null;
  var o2 = desfase(pared - o1);
  if (o2 == null) return null;
  var d = new Date(pared - o2);
  var f = 'yyyy-MM-dd HH:mm:ss';
  return Utilities.formatDate(d, tz, f) === Utilities.formatDate(new Date(pared), 'UTC', f) ? d : null;
}

/**
 * CUADERNO PEREZOSO para el arranque. Abrir la hoja (openById) es lo más caro de
 * getEstadoInicial y, con la lectura rápida, casi nunca hace falta: todo llega en
 * el batchGet, que solo necesita el id. Este objeto responde getId() sin abrir
 * nada y, en el PRIMER uso de cualquier otro método, abre el cuaderno con
 * abrirCuaderno_() —el de siempre, con su recuperación y su asegurarEsquema_— y
 * delega en él desde entonces. Así, si algo necesita la hoja de verdad (una
 * migración pendiente, una pestaña que no llegó en el batch…), la abre y hace
 * exactamente lo de siempre; nadie escribe sobre datos del batch.
 *
 * Solo se ofrece si es seguro saltarse la apertura: hay id guardado, la marca de
 * esquema dice que ESE cuaderno ya está al día (asegurarEsquema_ no haría nada) y
 * el cuaderno no está ya abierto en esta ejecución. Si no, null (camino de siempre).
 * Devuelve { ss, id, real, motivo, ms, error, abrir(motivo) }.
 */
function cuadernoPerezoso_() {
  if (cuadernoMemo_ || typeof Proxy !== 'function') return null;
  var id = propUsuario_('cuadernoId') || propUsuario_('cuadernoIdMirror') || '';
  if (!id || propUsuario_('esquemaOk') !== CONFIG.ESQUEMA_VERSION + ':' + id) return null;
  var pz = { id: id, real: null, motivo: '', ms: 0, error: null };
  pz.abrir = function (motivo) {
    if (pz.error) throw pz.error; // ya falló: no se reintenta en cada llamada
    if (!pz.real) {
      var t = Date.now();
      pz.motivo = pz.motivo || String(motivo);
      try { pz.real = abrirCuaderno_(); }
      catch (e) { e.deAbrir = true; pz.error = pz.error || e; throw e; } // se relanza también al final (getEstadoInicial)
      finally { pz.ms += Date.now() - t; }
    }
    return pz.real;
  };
  // Modo LECTURA (lecturaPerezosa_): con `pz.V` servido, las pestañas que trae
  // el batch se leen de ahí sin abrir (hojaDeLectura_) y NADA escribe: cualquier
  // método que no sea de lectura lanza (escrituraPerezosa_) antes de tocar nada.
  // `parciales`: pestañas de bloques leídas a medias ({nombre: {bloque, filas}}):
  // sus lectores las usan (Datos.leerBloque_/filasDeBloques_) y todo lo demás abre.
  pz.V = null; pz.anchos = null; pz.parciales = {};
  var hojas = {};
  pz.servir = function (V, anchos, parciales) { pz.V = V; pz.anchos = anchos; pz.parciales = parciales || {}; };
  pz.hoja = function (n) {
    if (hojas[n]) return hojas[n];
    var real = null, deVerdad = function () { return real || (real = pz.abrir('hoja ' + n).getSheetByName(n)); };
    if (pz.parciales[n]) {
      return (hojas[n] = Datos.hojaDeBloquesParcial_(objetoDeLectura_({ getName: function () { return n; } }, deVerdad),
        pz.parciales[n]));
    }
    if (!pz.V[n]) return soloLectura_(pz.abrir('getSheetByName ' + n).getSheetByName(n)); // no vino en el batch
    return (hojas[n] = hojaDeLectura_(n, pz.V[n], pz.anchos[n] || 1, deVerdad));
  };
  pz.ss = new Proxy({}, {
    get: function (o, k) {
      if (typeof k !== 'string' || k === 'then' || k === 'toJSON') return undefined;
      if (k === 'getId' && !pz.real) return function () { return id; };
      if (pz.V && k === 'getSheetByName') return function (n) { return pz.hoja(n); };
      if (pz.V && !LECTURA_RE_.test(k)) return function () { throw escrituraPerezosa_(k); };
      return function () {
        var r = pz.abrir(k);
        var x = r[k](...arguments); // con la propia hoja como `this` y los mismos argumentos
        return pz.V ? soloLectura_(x) : x;
      };
    }
  });
  return pz;
}

/** Métodos de solo lectura de Spreadsheet, Sheet y Range (getX, isX, hasX). */
var LECTURA_RE_ = /^(get|is|has)[A-Z]/;

/** Error de una ESCRITURA intentada en modo lectura (aún no se ha escrito nada). */
function escrituraPerezosa_(k) {
  var e = new Error('Lectura sin abrir la hoja: «' + k + '» escribiría; se repite por el camino de siempre.');
  e.escrituraPerezosa = true;
  return e;
}

/**
 * Objeto de SOLO LECTURA: lo que sabe `propio` lo responde él; cualquier otra
 * lectura (getX/isX/hasX) va al objeto de verdad que da real() —que puede abrir
 * la hoja— y su resultado también queda protegido; cualquier escritura lanza
 * escrituraPerezosa_ sin hacer nada.
 */
function objetoDeLectura_(propio, real) {
  return new Proxy({}, {
    get: function (o, k) {
      if (typeof k !== 'string' || k === 'then' || k === 'toJSON') return undefined;
      if (Object.prototype.hasOwnProperty.call(propio, k)) return propio[k];
      if (!LECTURA_RE_.test(k)) return function () { throw escrituraPerezosa_(k); };
      return function () { var r = real(); return soloLectura_(r[k](...arguments)); };
    }
  });
}
/** Un objeto de Apps Script (hoja, rango…) protegido contra escrituras; valores y listas, tal cual. */
function soloLectura_(x) {
  if (x === null || typeof x !== 'object' || Array.isArray(x) || x instanceof Date) return x;
  return objetoDeLectura_({}, function () { return x; });
}

/**
 * Pestaña leída del batch con la API de Sheet que usan los lectores, con la
 * semántica de getValues(): getLastRow/getLastColumn (última fila/columna con
 * datos), getDataRange, getRange(fila, col[, nFilas[, nCols]]) y
 * getRange('n:m') (filas enteras; hasta la última columna con datos: las
 * celdas de más serían vacías), con getValues/getValue (copias nuevas; las
 * celdas fuera de los datos, ''). Lo demás va a la hoja de verdad (real(),
 * que abre) y las escrituras lanzan (objetoDeLectura_).
 */
function hojaDeLectura_(nombre, filas, ancho, real) {
  function bloque(r, c, nr, nc) {
    var out = [];
    for (var i = r - 1; i < r - 1 + nr; i++) {
      var f = filas[i] || [], fila = [];
      for (var j = c - 1; j < c - 1 + nc; j++) {
        var v = j < f.length ? f[j] : '';
        fila.push(v instanceof Date ? new Date(v.getTime()) : v);
      }
      out.push(fila);
    }
    return out;
  }
  function rango(r, c, nr, nc) {
    return objetoDeLectura_({
      getValues: function () { return bloque(r, c, nr, nc); },
      getValue: function () { return bloque(r, c, 1, 1)[0][0]; },
      getRow: function () { return r; }, getColumn: function () { return c; },
      getNumRows: function () { return nr; }, getNumColumns: function () { return nc; }
    }, function () { return real().getRange(r, c, nr, nc); });
  }
  function pos(x) { return typeof x === 'number' && x >= 1 && x % 1 === 0; }
  return objetoDeLectura_({
    getName: function () { return nombre; },
    getLastRow: function () { return filas.length; },
    getLastColumn: function () { return ancho; },
    getDataRange: function () { return rango(1, 1, filas.length, ancho); },
    getRange: function (a, b, nr, nc) {
      var n = arguments.length, m = n === 1 && typeof a === 'string' && /^(\d+):(\d+)$/.exec(a);
      if (m && +m[1] >= 1 && +m[2] >= +m[1]) return rango(+m[1], 1, m[2] - m[1] + 1, ancho);
      if (n >= 2 && n <= 4 && pos(a) && pos(b) && (n < 3 || pos(nr)) && (n < 4 || pos(nc))) {
        return rango(a, b, n < 3 ? 1 : nr, n < 4 ? 1 : nc);
      }
      var args = arguments; // otra forma (A1, notación rara…): la hoja de verdad
      return soloLectura_(real().getRange(...args));
    }
  }, real);
}

/**
 * LECTURA SIN ABRIR LA HOJA (paso 2 del cuaderno perezoso): ejecuta `fn(ss)` —una
 * lectura de las de siempre (abrir una clase, una unidad…)— sobre un cuaderno
 * perezoso en modo lectura, con las pestañas `nombres` leídas con la API de Sheets
 * en DOS llamadas como mucho (leerBatchHojas_ y leerFechasBatch_, la de las
 * fechas). El código de lectura es el de siempre: solo cambia de dónde salen los
 * valores. Si algo necesita la hoja de verdad (una pestaña que no llegó, un
 * método no emulado), la abre y sigue.
 *
 * Las pestañas de BLOQUES (_notas, _comentarios: un JSON por unidad que crece con
 * los cursos) no viajan enteras si se da `unidadesDe(V)` (las unidades cuyos
 * bloques lee `fn`, sacadas de lo ya leído): en la 1ª llamada solo su columna de
 * ids y, en la 2ª, las FILAS de esas unidades (bloquesParciales_).
 *
 * Vuelta al camino de siempre (abrirCuaderno_ y `fn` desde cero) si no es
 * seguro saltarse la apertura (cuadernoPerezoso_, lecturaPerezosaPosible_), si
 * el batch falla, si `fn` intenta ESCRIBIR (lanza antes de escribir nada), si
 * al abrir apareció otro cuaderno o ante CUALQUIER excepción imprevista. Si el
 * fallo fue al abrir el cuaderno, se relanza sin repetir (no lo arreglaría).
 *
 * Al resultado (objeto) se le añade `_perf` {perezoso, abrir, abrioPor, repite,
 * batch, total} en ambos caminos: el cliente lo quita y lo enseña en «Acerca de».
 */
function lecturaPerezosa_(nombres, fn, unidadesDe, memo) {
  var t0 = Date.now(), perf = { perezoso: false }, r = null, hecho = false, v0 = contarSheets_();
  try {
    var pz = lecturaPerezosaPosible_() ? cuadernoPerezoso_() : null;
    if (pz) {
      var anchos = {}, V = null, parciales = null;
      var bloques = unidadesDe ? hojasBloques_().filter(function (n) { return nombres.indexOf(n) >= 0; }) : [];
      try {
        var rangos = nombres.filter(function (n) { return bloques.indexOf(n) < 0; })
          .concat(bloques.map(function (n) { return n + '!A:A'; }));
        V = leerBatchHojas_(pz.id, rangos, anchos);
        var pedir = bloques.length ? filasDeUnidades_(V, bloques, unidadesDe(V)) : null;
        var crudas = leerFechasBatch_(pz.id, V, rangos, pedir && pedir.rangos);
        if (pedir) parciales = bloquesParciales_(V, pedir, crudas);
      } catch (eB) { V = null; perf.repite = 'sin batch'; Logger.log('lecturaPerezosa_ sin batch: ' + eB); }
      perf.batch = Date.now() - t0;
      perfViajes_(perf, v0);
      var clave = V && memo ? claveMemoLectura_(memo, V, crudas) : null, previo = clave && leerMemo_(clave);
      if (previo) { r = previo; hecho = true; perf.perezoso = true; perf.memo = true; }
      else if (V) {
        pz.servir(V, anchos, parciales);
        r = fn(pz.ss);
        if (pz.error) throw pz.error;
        if (pz.real && pz.real.getId() !== pz.id) perf.repite = 'otro cuaderno';
        else {
          hecho = true; perf.perezoso = true;
          perf.abrir = pz.ms;                     // 0 si no hizo falta abrir la hoja
          if (pz.real) perf.abrioPor = pz.motivo; // qué obligó a abrirla
          // Solo si salió ENTERO de lo leído (sin abrir la hoja) y sin datos externos caídos.
          else if (clave && !Curriculo.huboFallo()) guardarMemo_(clave, r);
        }
      }
    }
  } catch (e) {
    if (e && e.deAbrir) throw e; // el cuaderno no abrió: repetir no arreglaría nada
    perf.repite = String((e && e.message) || e).slice(0, 80);
    Logger.log('Lectura perezosa falló, camino de siempre: ' + e);
  }
  if (!hecho) {
    var t1 = Date.now(), ss = abrirCuaderno_();
    perf.abrir = Date.now() - t1;
    r = fn(ss);
  }
  perf.total = Date.now() - t0;
  if (r && typeof r === 'object') r._perf = perf;
  return r;
}

/**
 * Memo de lecturas costosas (el resumen) en la caché del USUARIO. La clave es
 * una huella de TODO lo leído (V y `crudas`, las filas de los bloques), de `memo` (la
 * función y sus argumentos), de la versión desplegada y de los datos curriculares
 * en caché (Curriculo.sello): cualquier cambio en la
 * hoja —desde la app, otro dispositivo, el conector de IA o a mano— da otra
 * clave, así que nunca sirve datos viejos; solo se ahorra el cálculo. En picos
 * (evaluaciones) acorta cada ejecución y deja más hueco a los demás.
 */
var MEMO_TROZO_ = 90000, MEMO_TROZOS_MAX_ = 8, MEMO_SEG_ = 21600;
function claveMemoLectura_(memo, V, crudas) {
  var version = (typeof DESPLIEGUE_ === 'string' ? DESPLIEGUE_ : '') + ':' + CONFIG.ESQUEMA_VERSION + ':' + Curriculo.sello();
  var dig = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    JSON.stringify([memo, version, V, crudas || null]), Utilities.Charset.UTF_8);
  return 'lp:' + Utilities.base64EncodeWebSafe(dig).replace(/=+$/, '');
}
/** Lo guardado con `clave` (troceado) o null. Nunca lanza: sin caché, se calcula. */
function leerMemo_(clave) {
  try {
    var cache = CacheService.getUserCache(), n = Number(cache.get(clave) || 0);
    if (!n) return null;
    var claves = [];
    for (var i = 0; i < n; i++) claves.push(clave + '_' + i);
    var t = cache.getAll(claves), s = '';
    for (var j = 0; j < n; j++) { if (t[claves[j]] == null) return null; s += t[claves[j]]; }
    return JSON.parse(s);
  } catch (e) { return null; }
}
/** Guarda `datos` con `clave` en trozos (si cabe en MEMO_TROZOS_MAX_). Nunca lanza. */
function guardarMemo_(clave, datos) {
  try {
    var s = JSON.stringify(datos), o = {}, n = 0;
    if (s.length > MEMO_TROZO_ * MEMO_TROZOS_MAX_) return;
    for (var i = 0; i < s.length; i += MEMO_TROZO_) o[clave + '_' + n++] = s.substring(i, i + MEMO_TROZO_);
    o[clave] = String(n); // el recuento, el último: sin él no se lee nada a medias
    CacheService.getUserCache().putAll(o, MEMO_SEG_);
  } catch (e) { /* sin memo: la próxima vez se calcula */ }
}

/** Pestañas de bloques: un JSON por unidad (troceado si no cabe en una celda). */
function hojasBloques_() { return [HOJAS.NOTAS, HOJAS.COMENTARIOS]; }

/**
 * Filas que pedir de cada pestaña de bloques: las de las unidades `ids` según su
 * columna de ids (V['_notas!A:A'], de la 1ª llamada). Las consecutivas van en un
 * solo rango («_notas!7:9»). {rangos: [A1], de: [{hoja, fila1}]} (uno por rango).
 */
function filasDeUnidades_(V, bloques, ids) {
  var quiero = {}, out = { rangos: [], de: [] };
  (ids || []).forEach(function (id) { if (id) quiero[id] = true; });
  bloques.forEach(function (n) {
    var col = V[n + '!A:A'];
    if (!col) return;
    var filas = [];
    for (var r = 2; r <= col.length; r++) if (quiero[col[r - 1][0]]) filas.push(r);
    for (var i = 0; i < filas.length;) {
      var j = i;
      while (j + 1 < filas.length && filas[j + 1] === filas[j] + 1) j++;
      out.rangos.push(n + '!' + filas[i] + ':' + filas[j]);
      out.de.push({ hoja: n, fila1: filas[i], n: j - i + 1 });
      i = j + 1;
    }
  });
  return out;
}

/**
 * Las pestañas de bloques leídas a medias, para Datos.leerBloque_ y
 * Datos.filasDeBloques_: {nombre: {bloque(id), filas(solo)}}. Con la columna de
 * ids (ya comprobada: sin fechas) y las filas pedidas en la 2ª llamada
 * (SERIAL_NUMBER: una fecha llegaría como número). Una pestaña solo se usa si
 * cada fila pedida llegó, empieza por su id y solo tiene textos (un bloque nunca
 * tiene otra cosa); si no —p. ej. otro dispositivo movió filas entre las dos
 * llamadas—, no se usa y sus lectores abren la hoja como siempre. Se responde
 * solo lo que se sabe con certeza: un bloque o unas filas que no se pidieron dan
 * null y el lector lee la hoja (la abre).
 */
function bloquesParciales_(V, pedir, crudas) {
  var por = {}, malas = {}, out = {};
  pedir.de.forEach(function (d, i) {
    var col = V[d.hoja + '!A:A'], vals = crudas[i] || [], f = por[d.hoja] || (por[d.hoja] = {});
    for (var k = 0; k < d.n; k++) {
      var fila = d.fila1 + k, v = vals[k];
      if (!col || !v || v[0] !== col[fila - 1][0] || !v.every(function (x) { return typeof x === 'string'; })) {
        malas[d.hoja] = true; return;
      }
      f[fila] = v;
    }
  });
  hojasBloques_().forEach(function (n) {
    var col = V[n + '!A:A'];
    if (!col || malas[n]) return;
    var filas = por[n] || {};
    var primera = function (id) { for (var r = 2; r <= col.length; r++) if (col[r - 1][0] === id) return r; return -1; };
    out[n] = {
      bloque: function (id) {
        var r = primera(id);
        if (r < 0) return { fila: -1, json: '', ancho: 0 };
        return filas[r] ? Datos.bloqueDeFila_(r, filas[r]) : null;
      },
      filas: function (solo) {
        var res = [col[0]];
        for (var r = 2; r <= col.length; r++) {
          if (!solo[col[r - 1][0]]) continue;
          if (!filas[r]) return null;
          res.push(filas[r]);
        }
        return res;
      }
    };
  });
  return out;
}

/** Unidades de las clases `evalIds`, según la pestaña _unidades ya leída (para unidadesDe). */
function unidadesDeClases_(V, evalIds) {
  return (V[HOJAS.UNIDADES] || []).filter(function (f, i) { return i && f[0] && evalIds.indexOf(f[1]) >= 0; })
    .map(function (f) { return f[0]; });
}

/**
 * ¿Se permite leer sin abrir? Con la lectura rápida activada para este usuario
 * y sin la migración de una sola vez que hacen las lecturas de unidades
 * (Unidades.numerarUnaVez_, que escribe): pendiente, mejor el camino de siempre.
 */
function lecturaPerezosaPosible_() {
  return !!flagsDe_(Session.getActiveUser().getEmail()).lecturaRapida &&
    propUsuario_('unidadesNumeradas') === '1';
}

/**
 * Pestañas que lee abrir una CLASE (ficha, unidades y su avance) y, con
 * `rejilla`, también una UNIDAD (rejilla_). `mas`: otras que añadir. (Función y no
 * variable: HOJAS vive en Config.gs, que puede cargarse después que este archivo.)
 */
function hojasLectura_(rejilla, mas) {
  var l = [HOJAS.EVALUACIONES, HOJAS.CLASES, HOJAS.UNIDADES, HOJAS.ACTIVIDADES, HOJAS.NOTAS];
  if (rejilla) l = l.concat([HOJAS.MAPA_PROPIO, HOJAS.RUBRICAS, HOJAS.EVIDENCIAS, HOJAS.COMENTARIOS]);
  return l.concat(mas || []);
}

/**
 * JSON seguro para incrustar dentro de un <script> del HTML: escapa «<» (para
 * que ningún dato pueda cerrar la etiqueta con «</script>») y los separadores
 * de línea U+2028/U+2029 (válidos en JSON pero problemáticos en JS antiguo).
 */
function jsonSeguro_(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Contenido de un archivo HTML del proyecto (ui, estilos, cliente…), tal cual.
 */
function include(nombre) {
  return HtmlService.createHtmlOutputFromFile(nombre).getContent();
}

/**
 * CSS ('estilos') y JS ('cliente') de la app dentro de ui.html. Si el despliegue los
 * publicó en la web (EXTERNO_ en Despliegue.gs: url e integridad de cada uno), la página
 * solo lleva el cargador (carga-externa.html) y el navegador los guarda entre visitas.
 * Sin EXTERNO_ (otras instancias, o si la publicación falla) van incrustados.
 */
function recursoApp_(nombre) {
  if (typeof EXTERNO_ !== 'object' || !EXTERNO_) return include(nombre);
  return nombre === 'estilos'
    ? include('carga-externa').replace('__EXTERNO__', function () { return jsonSeguro_(EXTERNO_); })
    : '<script>__htmlListo();</script>';
}
/** Respaldo del cargador: el CSS o el JS sin su etiqueta, cuando la web pública no responde. */
function recursoIncrustado(nombre) {
  if (nombre !== 'estilos' && nombre !== 'cliente') throw new Error('Recurso desconocido.');
  return include(nombre).replace(/^\s*<\w+>/, '').replace(/<\/\w+>\s*$/, '');
}

/**
 * Estado inicial que pide el frontend al cargar: usuario, áreas/cursos del mapa
 * central, las clases del profe y sus evaluaciones (clase + área).
 *
 * La copia de seguridad automática NO se hace aquí: el cliente la dispara en
 * segundo plano tras pintar (respaldoAutomatico), para no retrasar el arranque.
 */
function getEstadoInicial() {
  // Red de seguridad de la vía perezosa (nueva): si algo suyo fallara de forma
  // imprevista en Google, se repite el arranque por el camino de siempre (abrir
  // la hoja primero). Si el fallo es real (p. ej. el cuaderno no se abre), el
  // camino de siempre lanza su error de siempre. Las migraciones son idempotentes.
  try { return estadoInicial_(true); }
  catch (e) {
    if (e && e.deAbrir) throw e; // el cuaderno no abrió: repetir no arreglaría nada
    Logger.log('Arranque perezoso falló, camino de siempre: ' + e);
    return estadoInicial_(false);
  }
}

/**
 * `perezoso` = se permite arrancar SIN abrir la hoja (cuadernoPerezoso_) si la
 * lectura rápida trae todo lo necesario. false = el camino de siempre (abrir
 * primero); las pruebas lo usan para comparar ambos estados.
 */
function estadoInicial_(perezoso) {
  // Cronómetro de arranque (diagnóstico): mide cada fase del servidor para ver
  // en qué se va el tiempo. Se devuelve en _perf y el cliente lo enseña en
  // «Acerca de». Coste ~0; se puede quitar cuando ya no haga falta.
  var _t0 = Date.now(), _m = _t0, _perf = {}, _v = contarSheets_();
  var email = Session.getActiveUser().getEmail();
  // Banderas de funcionalidad para este usuario: el cliente enseña u oculta
  // módulos en pruebas (p. ej. el planificador) según su valor.
  var flags = flagsDe_(email);
  _m = Date.now();
  // Sin lectura rápida todo se lee de la hoja: la vía perezosa no ahorraría nada.
  var pz = perezoso && flags.lecturaRapida ? cuadernoPerezoso_() : null;
  var ss = pz ? pz.ss : abrirCuaderno_();
  _perf.abrir = Date.now() - _m; _m = Date.now();
  // LECTURA RÁPIDA (bandera 'lecturaRapida'): una SOLA llamada a la API de
  // Sheets (batchGet) trae todas las pestañas del arranque de golpe, en vez de
  // abrir y leer 6 veces. Va detrás de bandera para validarla en cuenta propia
  // antes de abrirla a todo el profesorado; y si falla —o la bandera está
  // apagada— 'V' queda null y cada lectura cae a la de siempre (idéntica a
  // antes). No cambia ningún permiso: usa el mismo scope de hojas ya concedido.
  var V = null;
  if (flags.lecturaRapida) {
    // Pestañas del estado; y, si tiene planner, también las suyas, para poder
    // INCRUSTAR el planificador (sesiones de hoy) y que salga completo de golpe.
    var rangos = [HOJAS.CLASES, HOJAS.EVALUACIONES, HOJAS.CURSOS, HOJAS.CALSYNC, HOJAS.MAPA_PROPIO];
    if (flags.planner) {
      // _calendario y _tareas tienen FECHAS reales de Sheets (getValues las da
      // como Date), que este batch devuelve como texto y aFechaStr_ estropearía:
      // con la hoja ya abierta se leen aparte (coste ínfimo); en la vía perezosa
      // van al batch y leerFechasBatch_ las convierte. El resto son texto/JSON.
      rangos = rangos.concat([HOJAS.PLANNER, HOJAS.PLAN_UNIDADES, HOJAS.PLAN_PLANTILLAS, HOJAS.ACTIVIDADES,
        HOJAS.UNIDADES]); // _unidades: el número de cada unidad del planificador
      // Sin abrir la hoja, también lo que antes obligaba a abrirla: la pestaña
      // de la migración de provisionales (para saber si hay algo que migrar) y
      // las de fechas, que leerFechasBatch_ convierte como getValues().
      if (pz) rangos = rangos.concat([HOJAS.PROVISIONALES, HOJAS.CALENDARIO, HOJAS.TAREAS]);
    }
    // EN PARALELO (un solo viaje): si el último arranque tuvo que releer fechas
    // (marca `fechasArranque`), la relectura SERIAL_NUMBER de _calendario y
    // _tareas no depende del batch —se piden ENTERAS: son pequeñas— y va a la
    // vez que él, con la zona horaria. Si no o si el paralelo falla, en serie.
    var fechas = [HOJAS.CALENDARIO, HOJAS.TAREAS], par = null, of = {};
    var marca = pz && flags.planner && propUsuario_('fechasArranque') === pz.id;
    if (marca) {
      par = sheetsEnParalelo_(pz.id, [{ ranges: rangos, fechas: 'FORMATTED_STRING' },
        { ranges: fechas, fechas: 'SERIAL_NUMBER' }, { zona: true }]);
    }
    try {
      V = leerBatchHojas_(ss.getId(), rangos, null, par && par[0]);
    } catch (e) { V = null; Logger.log('lecturaRapida falló, uso lecturas normales: ' + e); }
    if (pz && V && flags.planner) {
      if (par) {
        of.tz = par[2]; of.serial = {};
        fechas.forEach(function (n, i) { of.serial[n] = par[1].valueRanges[i].values || []; });
      }
      try { leerFechasBatch_(pz.id, V, fechas, null, of); }
      catch (eF) { delete V[HOJAS.CALENDARIO]; delete V[HOJAS.TAREAS]; Logger.log('fechas por batch: ' + eF); }
      // La marca solo decide si ir en paralelo (el resultado es el mismo): se
      // reescribe solo si cambia.
      if (of.dudosas != null && !!of.dudosas !== marca) ponerPropUsuario_('fechasArranque', of.dudosas ? pz.id : '');
    }
  }
  // Sin batch, la vía perezosa ya no tiene nada que ahorrar: se abre YA, como siempre.
  if (pz && !V) pz.abrir('sin batch');
  _perf.batch = Date.now() - _m; _m = Date.now();
  perfViajes_(_perf, _v); // viajes a la API de Sheets de la fase batch (y cuántas peticiones en paralelo)
  Cursos.backfill_(ss); // asigna curso académico a los datos antiguos (idempotente, 1 vez)
  _perf.backfill = Date.now() - _m; _m = Date.now();
  var activo = Cursos.activo_();
  var clases = Clases.conOrigen_(Clases.listar_(ss, V && V[HOJAS.CLASES])); // _clases para todo el estado
  _perf.clases = Date.now() - _m; _m = Date.now();
  // Migración v18→v19: las clases provisionales pasan a ser clases reales sin
  // grupo. Idempotente (vacía su pestaña); solo aplica a quien tenga el planner.
  if (flags.planner) Planner.migrarProvisionales_(ss, V && V[HOJAS.PROVISIONALES]);
  // Migración v37: estampa el curso académico en sesiones y unidades antiguas
  // (perezosa y fail-safe). Idempotente; el flag corta en arranques posteriores.
  if (flags.planner) Planner.migrarCursos_(ss);
  nombresComoTexto_(ss); // una vez: nombres «1.1» / «1» que Sheets convertía en fecha / número
  _perf.migrar = Date.now() - _m; _m = Date.now();
  // «resto» partido en trozos para ver el culpable: nombre de perfil (posible
  // fetch de red), estado de agenda, mapa de áreas (posible fetch del mapa de
  // GitHub), cursos y evaluaciones (cada uno una lectura de hoja).
  var _n = Date.now();
  var perfil = perfilOpenId_();                          _perf.nombre = Date.now() - _n; _n = Date.now();
  var nombre = perfil.nombre;
  var agenda = flags.planner && CalSync.agendaVinculada_(ss, V && V[HOJAS.CALSYNC]); _perf.agenda = Date.now() - _n; _n = Date.now();
  var areas = Curriculo.listarAreasCursos(MapaPropio.filas_(ss, V && V[HOJAS.MAPA_PROPIO])); _perf.areas = Date.now() - _n; _n = Date.now();
  var cursos = Cursos.info_(ss, clases, V && V[HOJAS.CURSOS]); _perf.cursos = Date.now() - _n; _n = Date.now();
  var evals = Cursos.filtrar_(Evaluaciones.listar_(ss, clases, V && V[HOJAS.EVALUACIONES]), activo); _perf.evals = Date.now() - _n;
  // PLANIFICADOR INCRUSTADO: sus cuatro conjuntos de datos (sesiones, unidades,
  // criterios ya evaluados y calendario del curso) para que el cliente los
  // siembre en sus cachés y el planificador —la vista por defecto de muchos—
  // salga completo al instante, sin las cuatro llamadas de después.
  var planner = null;
  if (flags.planner) {
    var _p = Date.now();
    planner = {
      sesiones: Planner.listarCurso_(ss, V && V[HOJAS.PLANNER]),
      unidades: Planner.numerarU_(ss, Planner.listarUCurso_(ss, V && V[HOJAS.PLAN_UNIDADES]), evals,
        V && V[HOJAS.UNIDADES]),
      plantillas: Planner.listarPlantSes_(ss, V && V[HOJAS.PLAN_PLANTILLAS]),
      plantillasClases: Planner.mapaPlantClases_(),
      criterios: criteriosEvaluados_(ss, V && V[HOJAS.ACTIVIDADES]),
      // Fechas Date: lectura directa, salvo en la vía perezosa (leerFechasBatch_).
      calendario: Calendario.obtener_(ss, activo, V && V[HOJAS.CALENDARIO]),
      // Tipos de reunión/evento del profe (lectura de propiedades, sin hoja): el
      // cliente siembra con ellos su catálogo, con sus colores y plantillas.
      categorias: Planner.listarCategorias_(),
      // Tramos «sin clase» (recreo, coordinaciones…) del horario semanal.
      tramosNoLectivos: Planner.listarTramosNoLectivos_(),
      // Tareas del pósit: llegan con la planificación (sin un segundo viaje).
      // Sus fechas son celdas Date: como el calendario.
      tareas: tareasArranque_(ss, V && V[HOJAS.TAREAS])
    };
    _perf.planner = Date.now() - _p;
  }
  // ¿Perteneces a un centro activo? Solo una lectura de propiedades (no abre
  // ninguna hoja), pero se incrusta en el arranque para que el cliente revele
  // el acceso «Centro» (y la «Planificación compartida») con el PRIMER pintado,
  // sin esperar a la llamada asíncrona de centroEstado (que lo pintaba tarde).
  var centroActivo = false;
  if (flags.centro) { try { centroActivo = !!Centro.activo_(); } catch (eC) { centroActivo = false; } }
  _perf.centro = Date.now() - _m; _m = Date.now();
  var out = {
    usuario: email,
    nombre: nombre,  // nombre visible del perfil (o '' si no se puede leer)
    foto: perfil.foto, // foto de perfil de Google (URL) o '' si no hay
    esquemaVersion: CONFIG.ESQUEMA_VERSION,
    // Modo de iniciales del avatar sin foto (preferencia del usuario).
    inicialesModo: inicialesModoGuardado_(),
    numUnidad: numUnidadGuardado_(),
    // ¿«Colorear nota» activado? (preferencia del usuario, sincronizada).
    burbujaNotas: burbujaNotasGuardada_(),
    // ¿Nota sobre 10 en la esquina de ítems/carpetas? (por defecto, sí).
    nota10: nota10Guardada_(),
    // Fila de resumen al pie de la rejilla (preferencia del usuario, sincronizada).
    pieRejilla: pieRejillaGuardado_(),
    // Evaluación elegida en el Resumen de cada clase (nota para Séneca; sincronizada).
    periodosEval: periodosEvalGuardados_(),
    // Catálogo de escalas personalizadas (tipo de columna «personal»).
    escalasPersonales: Actividades.catalogoEscalas_(),
    // Columnas rápidas (plantillas de «+ Nueva»; preferencia del usuario).
    colsRapidas: Actividades.catalogoColsRapidas_(),
    // ¿Pestaña de Asistencia activada? (preferencia del usuario; por defecto no).
    asistenciaVisible: asistenciaVisibleGuardada_(),
    // ¿Cerró el aviso «Trae tu cuaderno de Séneca» de la portada? (en todos sus dispositivos).
    avisoSenecaOculto: propUsuario_('avisoSenecaOculto') === '1',
    // Con qué se abren las Notas (preferencia del usuario; por defecto la nota libre).
    notasAbrir: notasAbrirGuardado_(),
    // Vista por defecto del planificador (sincronizada entre dispositivos).
    plannerVista: plannerVistaGuardada_(),
    flags: flags,
    centroActivo: centroActivo, // ¿miembro de un centro activo? (para revelar el menú ya)
    // ¿Está activo el contador de uso? El cliente solo enseña el aviso de
    // transparencia en «Acerca de» si de verdad se está registrando.
    usoRegistro: !!usoConfig_().URL,
    responsable: Instancia.responsable(),
    // Marcas de las tareas de fondo del arranque (copia diaria y ping de uso):
    // con ellas el cliente no llama al servidor solo para que diga «hoy ya».
    ultimoRespaldo: Number(propUsuario_('ultimoRespaldo') || 0),
    usoPing: propUsuario_('usoPing') || '',
    // Con ella la extensión de Séneca sabe que esta página es la Evaluanda de este profe.
    senecaClave: senecaClave_(),
    // ¿Vuelca sus reuniones en Google Calendar? (solo lectura de hoja)
    agenda: agenda,
    areas: areas,
    cursos: cursos,
    clases: Cursos.filtrar_(clases, activo),
    evaluaciones: evals,
    planner: planner  // datos del planificador para sembrar sus cachés (o null)
  };
  _perf.resto = Date.now() - _m;
  if (pz) {
    // Si al abrir falló (algo lo tragó por el camino), el arranque falla como
    // siempre que no se puede abrir el cuaderno.
    if (pz.error) throw pz.error;
    // Abrir recuperó OTRO cuaderno (el del id no abría): lo leído del batch era
    // del anterior; se rehace entero por el camino de siempre.
    if (pz.real && V && pz.real.getId() !== pz.id) return estadoInicial_(false);
    _perf.perezoso = true;
    _perf.abrir = pz.ms;                       // 0 si no hizo falta abrir la hoja
    if (pz.real) _perf.abrioPor = pz.motivo;   // qué obligó a abrirla
  }
  _perf.total = Date.now() - _t0;
  out._perf = _perf; // desglose del servidor (diagnóstico de arranque)
  return out;
}

/** Tareas para el arranque; null si falla (el cliente las pide aparte). */
function tareasArranque_(ss, valores) {
  try { return Tareas.listar_(ss, valores); }
  catch (e) { Logger.log('tareasArranque_: ' + e); return null; }
}

/**
 * Banderas de funcionalidad para el correo dado. Cada bandera de CONFIG.FLAGS es
 * la lista de correos con acceso (o '*' = todo el mundo). Devuelve un objeto
 * { nombre: booleano }. Es el interruptor que permite tener módulos desplegados
 * pero ocultos hasta que se decida abrirlos, sin volver a desplegar código.
 */
function flagsDe_(email) {
  var out = {};
  var flags = CONFIG.FLAGS || {};
  Object.keys(flags).forEach(function (nombre) {
    var permitidos = flags[nombre];
    out[nombre] = permitidos === '*' ||
      (Array.isArray(permitidos) && permitidos.indexOf(email) >= 0);
  });
  return out;
}

/**
 * Nombre visible del profe, tal y como figura en su perfil de Google (p. ej.
 * "Sergio G."), para enseñarlo en la cabecera de la cuenta en lugar del correo.
 *
 * El correo institucional suele ser un código (abcdef123@…) que no dice nada,
 * así que el nombre solo se puede sacar del perfil vía el endpoint estándar de
 * OpenID (necesita el scope userinfo.profile). Para NO penalizar el arranque, el
 * resultado se cachea en las propiedades del usuario: solo la primera carga paga
 * la llamada de red; las siguientes son instantáneas. Si algo falla (permiso
 * denegado, red, dominio que lo restrinja), devuelve '' y el cliente sigue
 * mostrando el correo, exactamente como antes.
 */
function nombreDe_() {
  return perfilOpenId_().nombre;
}

/**
 * Perfil OpenID (nombre + foto) en UNA sola llamada, cacheado en las propiedades
 * del usuario. Solo va a la red cuando falta alguno de los dos en caché; en
 * cuanto ambos están guardados, las siguientes cargas son instantáneas. Si algo
 * falla (permiso, red, dominio que lo restrinja), devuelve lo que haya ('' en su
 * defecto) y el cliente sigue mostrando el correo y las iniciales, como antes.
 *
 * Una cuenta SIN foto de perfil nunca completaría la caché y pagaría la llamada
 * de red en CADA arranque: con el nombre ya guardado, el reintento de la foto se
 * limita a uno al día ('perfilIntento'). Mientras falte el nombre se reintenta
 * siempre, como antes.
 */
function perfilOpenId_() {
  var nombre = propUsuario_('nombrePerfil') || '';
  var foto = propUsuario_('fotoPerfil') || '';
  if (nombre && foto) return { nombre: nombre, foto: foto }; // todo en caché: sin red
  var hoy = Utilities.formatDate(new Date(), 'Europe/Madrid', 'yyyy-MM-dd');
  if (nombre && propUsuario_('perfilIntento') === hoy) return { nombre: nombre, foto: foto };
  var nombre0 = nombre, foto0 = foto;
  try {
    var resp = UrlFetchApp.fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true
    });
    if (resp.getResponseCode() === 200) {
      var info = JSON.parse(resp.getContentText());
      if (!nombre) nombre = String(info.name || info.given_name || '').trim();
      if (!foto) foto = String(info.picture || '').trim();
    }
  } catch (e) { /* nos quedamos con lo que haya, sin ruido */ }
  // Solo se escribe lo que ha cambiado (antes se reescribía también lo ya guardado).
  if (nombre && nombre !== nombre0) ponerPropUsuario_('nombrePerfil', nombre);
  if (foto && foto !== foto0) ponerPropUsuario_('fotoPerfil', foto);
  if (nombre && !foto) ponerPropUsuario_('perfilIntento', hoy);
  return { nombre: nombre, foto: foto };
}

/**
 * Copia de seguridad automática (máx. 1/día). La llama el cliente en segundo
 * plano tras cargar; nunca bloquea ni rompe la app. Devuelve los días que se
 * llevan sin copia si está fallando (0: todo bien).
 */
function respaldoAutomatico() {
  try { Recuperacion.asegurar_(); } // el archivo de recuperación, si falta (ver Recuperacion.gs)
  catch (e0) { Logger.log('Recuperacion.asegurar_: ' + e0); }
  try { return Respaldo.siToca_(abrirCuaderno_); }
  catch (e) { Logger.log('respaldoAutomatico: ' + e); return 0; }
}
