/**
 * CONTADOR DE USO de Evaluanda — proyecto SEPARADO del principal.
 *
 * Por qué separado: la app principal se despliega como «ejecutar como el
 * usuario que accede», así que no puede escribir en una hoja del autor. Este
 * mini-proyecto se despliega como «ejecutar como YO (el autor)», de modo que
 * el registro lo escribe SIEMPRE tu identidad: ningún profe puede leerlo ni
 * modificarlo, y no hace falta compartir nada con el dominio.
 *
 * La app principal le manda un «ping» (servidor a servidor, con un token
 * secreto que nunca viaja al navegador) una vez al día por usuario.
 *
 * Despliegue: ver README.md de esta carpeta.
 */

// Token compartido con la app principal (su propiedad de script USO_TOKEN).
// Cámbialo por una cadena larga y aleatoria propia, e idéntica en los dos
// proyectos.
//
// Este archivo es una PLANTILLA: el proyecto del contador se crea a mano
// pegando este código, y el despliegue automático de la app principal no lo
// toca nunca. Tu token está a salvo — pero si algún día vuelves a pegar una
// versión nueva de este archivo, acuérdate de volver a poner el tuyo.
var TOKEN = 'CAMBIA-ESTE-TOKEN-POR-UNO-LARGO-Y-ALEATORIO';

// Nombre de la hoja de cálculo del registro (se crea sola la primera vez y su
// id queda guardado en las propiedades del script).
var NOMBRE_HOJA = 'Evaluanda — Registro de uso';

/*
 * Dos pestañas:
 *  - «accesos»: cada ping AÑADE una línea (fecha, correo, nombre, versión). Sin
 *    bloqueo ni búsquedas, así aguanta bien los picos (Google atiende unas decenas a la vez).
 *  - «usuarios»: una fila por profe (primer/último acceso, días de uso). Se
 *    recalcula consolidando «accesos» al abrir la URL /exec y cada noche (si
 *    has ejecutado instalar() una vez).
 */
var CAB_ACCESOS = ['fecha', 'correo', 'nombre', 'versión'];
var CAB_USUARIOS = ['correo', 'nombre', 'primer acceso', 'último acceso', 'días de uso', 'versión'];

/** Un texto que empieza por «=» se guarda como texto, no como fórmula (el nombre lo pone cada usuario). */
function sinFormula_(v) { return typeof v === 'string' && v.charAt(0) === '=' ? "'" + v : v; }

/** Recibe el ping de la app principal (POST con JSON). */
function doPost(e) {
  try {
    var datos = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (datos.token !== TOKEN || /^CAMBIA-/.test(TOKEN)) return json_({ ok: false, error: 'token' });
    var correo = String(datos.correo || '').trim().toLowerCase();
    if (correo) {
      pestana_(libro_(), 'accesos', CAB_ACCESOS)
        .appendRow(["'" + hoy_(), correo, datos.nombre || '', datos.version || ''].map(sinFormula_));
    }
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

/**
 * ¿Quien visita es el autor? La web app se ejecuta como él (usuario efectivo) pero
 * está abierta a cualquiera, porque doPost lo necesita. Google da el correo vacío
 * de quien no puede identificar: cuenta como «no».
 */
function esAutor_() {
  var visita = Session.getActiveUser().getEmail();
  return !!visita && visita === Session.getEffectiveUser().getEmail();
}

/** Abrir la URL en el navegador consolida y da el resumen (solo al autor). */
function doGet() {
  // El rechazo va en texto plano, NO con HtmlService: una página suya daría al
  // visitante google.script.run y, con él, consolidar() y la lista de usuarios.
  if (!esAutor_()) return ContentService.createTextOutput('Este resumen solo lo puede ver el autor.');
  var r = resumen_(consolidar());
  return HtmlService.createHtmlOutput(
    '<meta charset="utf-8"><body style="font-family:Arial,sans-serif;padding:24px">' +
    '<h2>Evaluanda — uso</h2>' +
    '<p><b>' + r.total + '</b> usuarios en total · <b>' + r.activos30 + '</b> activos (30 días) · ' +
    '<b>' + r.nuevos30 + '</b> nuevos (30 días)</p>' +
    '<p><a href="' + r.url + '" target="_blank">Abrir la hoja con el detalle</a></p></body>');
}

/** Ejecútala UNA vez desde el editor: consolida ahora y cada noche (3:00–4:00). */
function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'consolidar') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('consolidar').timeBased().everyDays(1).atHour(3).inTimezone('Europe/Madrid').create();
  consolidar();
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o))
    .setMimeType(ContentService.MimeType.JSON);
}

function hoy_() { return Utilities.formatDate(new Date(), 'Europe/Madrid', 'yyyy-MM-dd'); }

/** Fecha como texto (hay filas antiguas que Sheets convirtió en fecha). */
function fecha_(v) {
  return v instanceof Date ? Utilities.formatDate(v, 'Europe/Madrid', 'yyyy-MM-dd') : String(v || '');
}

/**
 * Libro del registro (se crea la primera vez; su id queda en propiedades). Si no se
 * puede abrir NO se crea otro: un fallo pasajero de Google dejaría el bueno olvidado.
 * Si de verdad lo borraste, quita «hojaId» de las propiedades del script.
 */
function libro_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('hojaId');
  if (id) return SpreadsheetApp.openById(id);
  var lock = LockService.getScriptLock(); // solo al crearlo: que dos pings no creen dos libros
  lock.waitLock(20000);
  try {
    id = props.getProperty('hojaId');
    if (id) return SpreadsheetApp.openById(id);
    var ss = SpreadsheetApp.create(NOMBRE_HOJA);
    pestana_(ss, 'accesos', CAB_ACCESOS);
    ss.deleteSheet(ss.getSheets()[0]); // la «Hoja 1» vacía que trae por defecto
    props.setProperty('hojaId', ss.getId());
    return ss;
  } finally {
    lock.releaseLock();
  }
}

/** Pestaña con cabecera (se crea si falta). */
function pestana_(ss, nombre, cab) {
  var sh = ss.getSheetByName(nombre);
  if (sh) return sh;
  try {
    sh = ss.insertSheet(nombre);
  } catch (e) { // otro ping la creó a la vez (sin bloqueo a propósito): se usa esa
    sh = ss.getSheetByName(nombre);
    if (sh) return sh;
    throw e;
  }
  sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold');
  sh.setFrozenRows(1);
  return sh;
}

/**
 * Pasa los accesos pendientes a «usuarios» (una sola lectura y una escritura
 * por pestaña) y vacía solo las filas leídas: lo que llegue mientras tanto se
 * añade detrás y queda para la próxima vez. Se vacían en vez de borrarse porque
 * Sheets no deja borrar todas las filas bajo la cabecera, y cada borrado encoge
 * la hoja: acababa fallando.
 */
function consolidar() {
  var ss = libro_(); // antes del lock: libro_() lo usa al crear el libro
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var acc = pestana_(ss, 'accesos', CAB_ACCESOS);
    var usu = pestana_(ss, 'usuarios', CAB_USUARIOS);
    var n = acc.getLastRow() - 1, nUsu = usu.getLastRow() - 1;
    var filas = (nUsu > 0 ? usu.getRange(2, 1, nUsu, CAB_USUARIOS.length).getValues() : [])
      .filter(function (f) { return f[0]; });
    filas.forEach(function (f) { f[2] = fecha_(f[2]); f[3] = fecha_(f[3]); f[4] = Number(f[4]) || 0; });
    var nuevos = (n > 0 ? acc.getRange(2, 1, n, CAB_ACCESOS.length).getValues() : [])
      .filter(function (a) { return a[1]; });
    if (nuevos.length) {
      var porCorreo = {};
      filas.forEach(function (f) { porCorreo[f[0]] = f; });
      nuevos.forEach(function (a) { a[0] = fecha_(a[0]); });
      nuevos.sort(function (x, y) { return x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0; }).forEach(function (a) {
        var f = porCorreo[a[1]];
        if (!f) { f = porCorreo[a[1]] = [a[1], '', a[0], '', 0, '']; filas.push(f); }
        if (a[2]) f[1] = a[2];
        if (a[3]) f[5] = a[3];
        if (a[0] > f[3]) { f[3] = a[0]; f[4]++; } // un día de uso por fecha distinta
      });
      var salida = filas.map(function (f) { return f.map(sinFormula_); });
      while (salida.length < nUsu) salida.push(['', '', '', '', '', '']); // donde había filas en blanco por medio
      var faltan = salida.length + 1 - usu.getMaxRows();
      if (faltan > 0) { // setValues no amplía la hoja
        usu.insertRowsAfter(usu.getMaxRows(), faltan);
        SpreadsheetApp.flush();
      }
      var rango = usu.getRange(2, 1, salida.length, CAB_USUARIOS.length);
      // Texto plano para que Sheets no convierta las fechas. Si la pestaña es una
      // «tabla» con tipos de columna, Sheets lo prohíbe: se omite (fecha_() ya
      // normaliza al leer). El flush hace que el error salte aquí y no más abajo.
      try { rango.setNumberFormat('@'); SpreadsheetApp.flush(); } catch (e) {}
      rango.setValues(salida);
      SpreadsheetApp.flush(); // guardados de verdad antes de vaciar los accesos
      acc.getRange(2, 1, n, CAB_ACCESOS.length).clearContent();
      SpreadsheetApp.flush(); // y vaciados antes de soltar el bloqueo
    }
    return { filas: filas, url: ss.getUrl() };
  } finally {
    lock.releaseLock();
  }
}

/** Cifras rápidas (total, activos y nuevos en 30 días). */
function resumen_(c) {
  var hace30 = Utilities.formatDate(new Date(Date.now() - 30 * 864e5), 'Europe/Madrid', 'yyyy-MM-dd');
  var out = { total: c.filas.length, activos30: 0, nuevos30: 0, url: c.url };
  c.filas.forEach(function (f) {
    if (f[3] >= hace30) out.activos30++;
    if (f[2] >= hace30) out.nuevos30++;
  });
  return out;
}
