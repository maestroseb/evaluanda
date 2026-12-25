/**
 * Copia de seguridad automática del cuaderno de cada profe.
 *
 * Sin triggers ni permisos extra: al abrir la app, si hace más de ~20 h desde la
 * última copia, se copia el cuaderno (con fecha) en la carpeta «Evaluanda — Copias»
 * del Drive del propio usuario y se conservan las últimas MAX_COPIAS.
 *
 * IMPORTANTE — permiso 'drive.file': la API de Drive solo ve lo que se creó CON ELLA.
 * Lo que hacen SpreadsheetApp.create() y ss.copy() le da «no encontrado»: no se puede
 * mover ni tirar a la papelera (así se acumulaban sueltas en «Mi unidad»). Por eso la
 * copia nace con Drive.Files.create, ya dentro de la carpeta, y se rellena pestaña a
 * pestaña. SpreadsheetApp sí abre todas por id.
 *
 * Tampoco se puede BUSCAR en Drive: los ids se guardan en propiedades del usuario.
 *   respaldos       copias buenas, la más reciente primero: [{ id, fecha }]
 *   respaldosPend   ids por tirar a la papelera (los que fallan se reintentan)
 *   respaldoCurso   la que se está haciendo: { t, id }; si se cortó, su archivo se tira
 *   respaldoFallo   cuándo falló la última (se reintenta pasada una hora)
 * Las copias heredan el cifrado de nombres (LOPD).
 */
var Respaldo = (function () {

  var HORAS_MIN = 20;        // intervalo mínimo entre copias
  var MAX_COPIAS = 7;        // copias que se conservan
  var MAX_PEND = 50;         // tope de ids pendientes de borrar (evita inflar props)
  var CORTADA_MS = 7 * 60000; // una copia de hace más ya no sigue en marcha (tope de Apps Script: 6 min)
  var AVISO_DIAS = 3;        // días sin una copia buena para avisar

  function prefijo_() { return CONFIG.NOMBRE_CUADERNO + ' — Copia '; }
  function carpetaNombre_() { return CONFIG.NOMBRE_APP + ' — Copias'; }

  function leer_(props, clave, defecto) {
    try { return JSON.parse(props.getProperty(clave)) || defecto; } catch (e) { return defecto; }
  }
  function leerLista_(props) { return leer_(props, 'respaldos', []); }

  /** Tira a la papelera cada id; devuelve los que NO se pudieron (los que ya no están no cuentan). */
  function purgar_(ids) {
    return ids.filter(function (id) {
      try { Drive.Files.update({ trashed: true }, id); return false; }
      catch (e) { Logger.log('Respaldo poda: ' + id + ': ' + e); return !noEncontrado_(e); }
    }).slice(-MAX_PEND);
  }

  // `abrir` es una función que devuelve el cuaderno: solo se abre si toca copia
  // (lo normal es que no toque, y abrirlo es lo caro). Si falla y ya van días sin
  // ninguna buena, devuelve cuántos, para avisar.
  function siToca_(abrir) {
    var props = PropertiesService.getUserProperties(), ahora = Date.now();
    var ultimo = Number(props.getProperty('ultimoRespaldo') || 0);
    if (ahora - ultimo < HORAS_MIN * 3600000) return 0;
    if (ahora - Number(props.getProperty('respaldoFallo') || 0) < 3600000) return 0;
    if (ahora - leer_(props, 'respaldoCurso', { t: 0 }).t < CORTADA_MS) return 0;
    try { hacer_(abrir(), props); return 0; }
    catch (e) {
      Logger.log('Respaldo.siToca_: ' + e);
      var dias = ultimo ? Math.floor((ahora - ultimo) / 86400000) : 0;
      return dias >= AVISO_DIAS ? dias : 0;
    }
  }

  /** Cambia las propiedades de las copias con el bloqueo tomado (solo un instante, no durante la copia). */
  function conLock_(fn) {
    var lock = tomarLockUsuario_('No se pudo hacer la copia (ocupado). Reintenta en un momento.');
    try { return fn(); } finally { lock.releaseLock(); }
  }

  /** Hace una copia entera y retira las que sobran. Si algo falla, no deja nada a medias y lanza. */
  function hacer_(ss, props) {
    // El cuaderno en uso no puede parecer una copia más: alguien la borraría.
    if (ss.getName().indexOf(prefijo_()) === 0) ss.rename(CONFIG.NOMBRE_CUADERNO);
    var file = null;
    conLock_(function () {
      var previa = leer_(props, 'respaldoCurso', null);
      if (previa && Date.now() - previa.t < CORTADA_MS) throw new Error('Ya se está haciendo una copia. Espera un momento.');
      if (previa && previa.id) props.setProperty('respaldosPend', JSON.stringify(leer_(props, 'respaldosPend', []).concat(previa.id)));
      props.setProperty('respaldoCurso', JSON.stringify({ t: Date.now() }));
    });
    try {
      var fecha = Utilities.formatDate(new Date(), 'Europe/Madrid', 'yyyy-MM-dd HH:mm');
      file = Drive.Files.create({ name: prefijo_() + fecha, mimeType: 'application/vnd.google-apps.spreadsheet',
        parents: [carpetaDrive_('carpetaRespaldos', carpetaNombre_(), props)] });
      props.setProperty('respaldoCurso', JSON.stringify({ t: Date.now(), id: file.id }));
      copiarPestanas_(ss, SpreadsheetApp.openById(file.id));
      var pend = conLock_(function () {
        var lista = leerLista_(props);
        lista.unshift({ id: file.id, fecha: fecha }); // la más reciente, primera
        var p = leer_(props, 'respaldosPend', []).concat(lista.splice(MAX_COPIAS).map(function (c) { return c.id; }));
        props.setProperties({ respaldos: JSON.stringify(lista), respaldosPend: JSON.stringify(p), ultimoRespaldo: String(Date.now()) });
        props.deleteProperty('respaldoCurso');
        props.deleteProperty('respaldoFallo');
        return p;
      });
    } catch (e) {
      if (file) purgar_([file.id]);
      props.setProperty('respaldoFallo', String(Date.now()));
      props.deleteProperty('respaldoCurso');
      throw e;
    }
    if (pend.length) props.setProperty('respaldosPend', JSON.stringify(purgar_(pend)));
    return { id: file.id, fecha: fecha };
  }

  /** Copia todas las pestañas de un cuaderno a otro recién creado (con su misma zona horaria e idioma: fechas y decimales). */
  function copiarPestanas_(ss, dst) {
    dst.setSpreadsheetLocale(ss.getSpreadsheetLocale());
    dst.setSpreadsheetTimeZone(ss.getSpreadsheetTimeZone());
    var vacia = dst.getSheets()[0].setName('(vacía)');
    ss.getSheets().forEach(function (sh) { sh.copyTo(dst).setName(sh.getName()); });
    dst.deleteSheet(vacia);
    SpreadsheetApp.flush(); // si algo no se pudo escribir, que lance aquí
  }

  /** Fuerza una copia ahora (uso manual). Devuelve info de la copia. */
  function ahora_(ss) {
    return hacer_(ss, PropertiesService.getUserProperties());
  }

  /** Copias registradas, SIEMPRE de más reciente a más antigua. */
  function listar_() {
    return leerLista_(PropertiesService.getUserProperties())
      .map(function (c) { return { id: c.id, fecha: c.fecha }; })
      // La fecha 'YYYY-MM-DD HH:MM' ordena bien como texto; así da igual el orden
      // en que se guardaran (mezcla de registros viejos y nuevos).
      .sort(function (a, b) { return a.fecha < b.fecha ? 1 : (a.fecha > b.fecha ? -1 : 0); });
  }

  /**
   * Restaura una copia: SUSTITUYE los datos del cuaderno vivo por los de la
   * copia elegida, copiando pestaña a pestaña. Antes hace una copia de seguridad
   * del estado ACTUAL (por si el profe se equivoca de copia). Se mantiene el
   * MISMO archivo del cuaderno (id, permisos, compartidos): solo cambia su
   * contenido. No se re-cifra nada: la copia ya guarda los nombres cifrados.
   *
   * Abrir la copia por id (openById) SÍ está permitido con 'drive.file' cuando
   * es un archivo que creó la propia app —como estas copias—.
   */
  function restaurar_(ss, backupId) {
    if (!listar_().some(function (c) { return c.id === backupId; })) {
      throw new Error('Esa copia no está registrada.');
    }
    var origen;
    try { origen = SpreadsheetApp.openById(backupId); }
    catch (e) { throw new Error('No pude abrir esa copia (¿la borraste del Drive?).'); }
    ahora_(ss); // copia de seguridad del estado actual antes de sobrescribir
    Object.keys(ESQUEMA).forEach(function (nombre) {
      if (nombre === '_meta') return; // el meta (versión/dueño) se queda como está
      var src = origen.getSheetByName(nombre), dst = ss.getSheetByName(nombre);
      if (!src || !dst) return;
      if (dst.getLastRow() > 1) {
        dst.getRange(2, 1, dst.getLastRow() - 1, dst.getLastColumn()).clearContent();
      }
      var datos = src.getDataRange().getValues();
      if (datos.length > 1) {
        var cols = Math.min(datos[0].length, dst.getMaxColumns());
        dst.getRange(2, 1, datos.length - 1, cols)
          .setValues(datos.slice(1).map(function (r) { return sinFormulas_(r.slice(0, cols)); }));
      }
    });
    Cursos.invalidarBackfill_(); // por si la copia trae filas sin cursoAcademico
    return { ok: true };
  }

  /**
   * Autorrecuperación: adopta la copia REGISTRADA más reciente que abra y parezca
   * un cuaderno de Evaluanda (tiene _meta), y la convierte en el cuaderno vivo.
   * La renombra (deja de ser «— Copia …») y la saca de la lista de copias para
   * que la poda no la mande a la papelera. Devuelve { ss, id, fecha } o null si no
   * hay ninguna copia utilizable. Pensado para el arranque cuando se ha perdido el
   * puntero al cuaderno: es la red que evita que un fallo acabe en "datos
   * perdidos". No sobrescribe nada: solo reutiliza una copia que ya era del profe.
   */
  function adoptarUltimaCopia_(props) {
    var lista = listar_(); // ya viene de más reciente a más antigua
    for (var i = 0; i < lista.length; i++) {
      var c = lista[i];
      if (!c || !c.id) continue;
      var ss;
      try { ss = SpreadsheetApp.openById(c.id); }
      catch (e) { continue; } // esa copia no abre: probar la siguiente
      try { if (!ss.getSheetByName(HOJAS.META)) continue; } // no parece cuaderno
      catch (e) { continue; }
      try { ss.rename(CONFIG.NOMBRE_CUADERNO); } catch (e) { /* el nombre es cosmético */ }
      // Fuera de la carpeta de copias, que alguien podría vaciar.
      try { Drive.Files.update({}, c.id, null, { addParents: 'root', removeParents: props.getProperty('carpetaRespaldos') }); }
      catch (e) { Logger.log('Respaldo: la copia adoptada sigue en su carpeta: ' + e); }
      var quedan = leerLista_(props).filter(function (x) { return x && x.id !== c.id; });
      props.setProperty('respaldos', JSON.stringify(quedan));
      return { ss: ss, id: c.id, fecha: c.fecha };
    }
    return null;
  }

  return {
    siToca_: siToca_, ahora_: ahora_, listar_: listar_, restaurar_: restaurar_,
    adoptarUltimaCopia_: adoptarUltimaCopia_
  };
})();

/** Copia de seguridad manual: botón «Hacer copia ahora» (o desde el editor). */
function copiaDeSeguridadAhora() {
  var r = Respaldo.ahora_(abrirCuaderno_());
  Logger.log('Copia creada: ' + (r && r.fecha));
  return r;
}

/**
 * El cuaderno que se usaba antes del actual, si la app lo cambió (autorrecuperación
 * o revincularCuaderno) y sigue abriéndose: { id, url, desde }. Si no, null.
 */
function cuadernoAnterior_() {
  var id = propUsuario_('cuadernoIdHuerfano');
  if (!id || id === propUsuario_('cuadernoId')) return null;
  try {
    var ss = SpreadsheetApp.openById(id);
    if (!ss.getSheetByName(HOJAS.META)) return null;
    return { id: id, url: ss.getUrl(), desde: String(propUsuario_('cuadernoRecuperado') || '').slice(0, 10) };
  } catch (e) { return null; }
}

/** Copias registradas (recientes primero) para restaurar, y el cuaderno anterior si la app lo cambió. */
function listarRespaldos() {
  return { copias: Respaldo.listar_(), anterior: cuadernoAnterior_() };
}

/** Restaura la copia elegida (sustituye el cuaderno; copia de seguridad antes). */
function restaurarRespaldo(backupId) {
  return Respaldo.restaurar_(abrirCuaderno_(), backupId);
}
