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
 *   respaldoFallo   { t, desde }: último fallo (se reintenta pasada una hora) y primero de la racha
 * Las copias heredan el cifrado de nombres (LOPD).
 */
var Respaldo = (function () {

  var HORAS_MIN = 20;        // intervalo mínimo entre copias
  var MAX_COPIAS = 7;        // copias que se conservan
  var MAX_PEND = 50;         // tope de ids pendientes de borrar (evita inflar props)
  var CORTADA_MS = 7 * 60000; // una copia de hace más ya no sigue en marcha (tope de Apps Script: 6 min)
  var AVISO_DIAS = 3;        // días fallando para avisar

  function prefijo_() { return CONFIG.NOMBRE_CUADERNO + ' — Copia '; }
  function carpetaNombre_() { return CONFIG.NOMBRE_APP + ' — Copias'; }

  function leer_(props, clave, defecto) {
    try { return JSON.parse(props.getProperty(clave)) || defecto; } catch (e) { return defecto; }
  }
  function leerLista_(props) { return leer_(props, 'respaldos', []); }

  /**
   * Tira a la papelera cada id; devuelve los que NO se pudieron (los que ya no están no
   * cuentan). Nunca toca el cuaderno en uso ni el anterior.
   */
  function purgar_(props, ids) {
    var suyos = [leerCuadernoId_(props), props.getProperty('cuadernoIdHuerfano')];
    return ids.filter(function (id) {
      if (suyos.indexOf(id) >= 0) return false;
      try { Drive.Files.update({ trashed: true }, id); return false; }
      catch (e) { Logger.log('Respaldo poda: ' + id + ': ' + e); return !noEncontrado_(e); }
    }).slice(-MAX_PEND);
  }

  // `abrir` es una función que devuelve el cuaderno: solo se abre si toca copia
  // (lo normal es que no toque, y abrirlo es lo caro). Devuelve los días que
  // llevan fallando, si ya son para avisar; si no, 0.
  function siToca_(abrir) {
    var props = PropertiesService.getUserProperties(), ahora = Date.now();
    var ultimo = Number(props.getProperty('ultimoRespaldo') || 0);
    if (ahora - ultimo < HORAS_MIN * 3600000) return 0;
    if (enCurso_(props)) return 0;
    var curso = leer_(props, 'respaldoCurso', null);
    if (curso) anotarFallo_(props, curso.t); // la cortó el tope de tiempo de Apps Script: no pasó por el catch
    if (ahora - (leer_(props, 'respaldoFallo', {}).t || 0) < 3600000) return 0;
    try { hacer_(abrir(), props); return 0; }
    catch (e) {
      Logger.log('Respaldo.siToca_: ' + e);
      var dias = Math.floor((ahora - (leer_(props, 'respaldoFallo', {}).desde || ahora)) / 86400000);
      return dias >= AVISO_DIAS ? dias : 0;
    }
  }
  function anotarFallo_(props, t) {
    props.setProperty('respaldoFallo', JSON.stringify({ t: t, desde: leer_(props, 'respaldoFallo', {}).desde || t }));
  }

  /** Cambia las propiedades de las copias con el bloqueo tomado (solo un instante, no durante la copia). */
  function conLock_(fn) {
    var lock = tomarLockUsuario_('No se pudo hacer la copia (ocupado). Reintenta en un momento.');
    try { return fn(); } finally { lock.releaseLock(); }
  }

  /**
   * Hace una copia entera y retira las que sobran (con `sinPoda`, ninguna: ya lo hará la
   * siguiente). Si algo falla, retira lo que quedó a medias y lanza.
   */
  function hacer_(ss, props, sinPoda) {
    // El cuaderno en uso no puede parecer una copia más: alguien la borraría.
    if (ss.getName().indexOf(prefijo_()) === 0) ss.rename(CONFIG.NOMBRE_CUADERNO);
    var file = null;
    conLock_(function () {
      var previa = leer_(props, 'respaldoCurso', null);
      if (enCurso_(props)) throw new Error('Ya se está haciendo una copia. Espera un momento.');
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
        var p = leer_(props, 'respaldosPend', []).concat(lista.splice(sinPoda ? lista.length : MAX_COPIAS).map(function (c) { return c.id; }));
        props.setProperties({ respaldos: JSON.stringify(lista), respaldosPend: JSON.stringify(p), ultimoRespaldo: String(Date.now()) });
        props.deleteProperty('respaldoCurso');
        props.deleteProperty('respaldoFallo');
        return p;
      });
    } catch (e) {
      if (file) {
        var queda = purgar_(props, [file.id]); // si tampoco se deja tirar, a la siguiente
        if (queda.length) props.setProperty('respaldosPend', JSON.stringify(leer_(props, 'respaldosPend', []).concat(queda)));
      }
      anotarFallo_(props, Date.now());
      props.deleteProperty('respaldoCurso');
      throw e;
    }
    if (pend.length) props.setProperty('respaldosPend', JSON.stringify(purgar_(props, pend)));
    return { id: file.id, fecha: fecha };
  }

  /**
   * Copia todas las pestañas de un cuaderno a otro recién creado (con su misma zona horaria
   * e idioma: fechas y decimales). Va pestaña a pestaña y sin bloqueo, para no parar al
   * profe: lo que edite mientras tanto puede entrar en unas pestañas y en otras no.
   */
  function copiarPestanas_(ss, dst) {
    dst.setSpreadsheetLocale(ss.getSpreadsheetLocale());
    dst.setSpreadsheetTimeZone(ss.getSpreadsheetTimeZone());
    var vacia = dst.getSheets()[0].setName('(vacía)');
    ss.getSheets().forEach(function (sh) { sh.copyTo(dst).setName(sh.getName()); });
    dst.deleteSheet(vacia);
    SpreadsheetApp.flush(); // si algo no se pudo escribir, que lance aquí
  }

  /** Fuerza una copia ahora (uso manual). Devuelve info de la copia. */
  function ahora_(ss, sinPoda) {
    return hacer_(ss, PropertiesService.getUserProperties(), sinPoda);
  }

  /** ¿Se está haciendo una copia ahora mismo (p. ej. la diaria, al abrir la app)? */
  function enCurso_(props) {
    var c = leer_(props, 'respaldoCurso', null);
    return !!c && Date.now() - c.t < CORTADA_MS;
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
   * La copia se lee entera antes de tocar nada, y en cada pestaña se escribe primero
   * y se vacía después lo que sobre: un corte no deja una pestaña en blanco.
   */
  function restaurar_(ss, backupId) {
    if (!listar_().some(function (c) { return c.id === backupId; })) {
      throw new Error('Esa copia no está registrada.');
    }
    var origen;
    try { origen = SpreadsheetApp.openById(backupId); }
    catch (e) { throw new Error('No pude abrir esa copia (¿la borraste del Drive?).'); }
    var datos = {};
    Object.keys(ESQUEMA).forEach(function (nombre) {
      var src = nombre !== HOJAS.META && origen.getSheetByName(nombre); // el meta (versión/dueño) se queda como está
      if (src) datos[nombre] = src.getDataRange().getValues().slice(1);
    });
    ahora_(ss, true); // el estado actual, sin retirar ninguna: quizá quiera probar otra de las antiguas
    Object.keys(datos).forEach(function (nombre) {
      var dst = ss.getSheetByName(nombre), filas = datos[nombre];
      if (!dst) return;
      var n = filas.length, antes = dst.getLastRow() - 1, cols = Math.max(1, dst.getLastColumn());
      if (n) {
        cols = Math.min(Math.max(cols, filas[0].length), dst.getMaxColumns());
        var faltan = n + 1 - dst.getMaxRows();
        if (faltan > 0) dst.insertRowsAfter(dst.getMaxRows(), faltan);
        dst.getRange(2, 1, n, cols).setValues(filas.map(function (r) {
          r = sinFormulas_(r.slice(0, cols));
          while (r.length < cols) r.push('');
          return r;
        }));
      }
      if (antes > n) dst.getRange(n + 2, 1, antes - n, cols).clearContent();
    });
    Cursos.invalidarBackfill_(); // por si la copia trae filas sin cursoAcademico
    return { ok: true };
  }

  /**
   * Autorrecuperación: la copia REGISTRADA más reciente que parezca un cuaderno de
   * Evaluanda (tiene _meta), como { ss, id, fecha }, o null si no hay ninguna. Es la
   * red que evita que perder el puntero al cuaderno acabe en "datos perdidos". Solo
   * salta una copia si CONSTA que ya no existe: ante un fallo pasajero lanza, en vez de
   * conformarse con otra más antigua. Quien la adopte llama luego a dejarDeSerCopia_.
   */
  function ultimaUtil_() {
    var lista = listar_(); // ya viene de más reciente a más antigua
    for (var i = 0; i < lista.length; i++) {
      var c = lista[i], ss;
      try { ss = SpreadsheetApp.openById(c.id); }
      catch (e) {
        if (Datos.cuadernoConfirmadoInexistente_(c.id)) continue;
        throw new Error('No pudimos abrir tu última copia de seguridad ahora mismo (posible fallo temporal de Google). ' +
          'Tus datos siguen a salvo: reintenta en unos minutos y no borres nada.');
      }
      if (ss.getSheetByName(HOJAS.META)) return { ss: ss, id: c.id, fecha: c.fecha };
    }
    return null;
  }

  /**
   * El cuaderno `id` pasa a ser el que se usa: si era una copia, sale de las listas (la
   * poda no debe tirarlo), de la papelera y de la carpeta de copias (alguien podría
   * vaciarla), y deja de llamarse «— Copia …».
   */
  function dejarDeSerCopia_(props, id, ss) {
    var lista = leerLista_(props), quedan = lista.filter(function (c) { return c.id !== id; });
    var pend = leer_(props, 'respaldosPend', []).filter(function (x) { return x !== id; });
    props.setProperties({ respaldos: JSON.stringify(quedan), respaldosPend: JSON.stringify(pend) });
    if (ss.getName().indexOf(prefijo_()) !== 0) return;
    try { ss.rename(CONFIG.NOMBRE_CUADERNO); } catch (e) { /* lo reintenta la próxima copia (hacer_) */ }
    try { Drive.Files.update({ trashed: false }, id, null, { addParents: 'root', removeParents: props.getProperty('carpetaRespaldos') }); }
    catch (e) { Logger.log('Respaldo: el cuaderno sigue en la carpeta de copias: ' + e); }
  }

  return {
    siToca_: siToca_, ahora_: ahora_, enCurso_: enCurso_, listar_: listar_, restaurar_: restaurar_,
    ultimaUtil_: ultimaUtil_, dejarDeSerCopia_: dejarDeSerCopia_
  };
})();

/** Copia de seguridad manual: botón «Hacer copia ahora» (o desde el editor). { enCurso } si ya hay una en marcha. */
function copiaDeSeguridadAhora() {
  if (Respaldo.enCurso_(PropertiesService.getUserProperties())) return { enCurso: true };
  var r = Respaldo.ahora_(abrirCuaderno_());
  Logger.log('Copia creada: ' + (r && r.fecha));
  return r;
}

/**
 * Recuperación manual: vuelve a apuntar la app a un cuaderno existente por su id
 * (p. ej. si por un fallo se creó uno vacío y el bueno sigue en tu Drive; su id
 * queda guardado en la propiedad 'cuadernoIdHuerfano'). Verifica que el id abre
 * y que parece un cuaderno de Evaluanda (tiene la pestaña _meta) ANTES de
 * cambiar nada, para no dejar la app apuntando a un archivo cualquiera. Desde
 * Copia de seguridad → Restaurar («Volver a mi cuaderno») o desde el
 * editor de Apps Script. Devuelve el id anterior y el nuevo.
 */
function revincularCuaderno(id) {
  id = String(id || '').trim();
  if (!id) throw new Error('Falta el id del cuaderno al que revincular.');
  var ss = SpreadsheetApp.openById(id); // lanza si no se puede abrir
  if (!ss.getSheetByName(HOJAS.META)) {
    throw new Error('Ese id no parece un cuaderno de Evaluanda (sin pestaña _meta).');
  }
  var props = PropertiesService.getUserProperties();
  var previo = leerCuadernoId_(props);
  if (previo && previo !== id) props.setProperty('cuadernoIdHuerfano', previo);
  guardarCuadernoId_(props, id);
  Respaldo.dejarDeSerCopia_(props, id, ss); // por si lo era: la poda no debe tirarlo
  props.deleteProperty('cuadernoRecuperado'); // ya no usa la copia que adoptó la app
  props.deleteProperty('esquemaOk'); // que el próximo arranque re-verifique el esquema
  return { ok: true, cuadernoId: id, anterior: previo };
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
