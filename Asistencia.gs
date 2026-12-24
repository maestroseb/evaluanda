/**
 * Asistencia por clase (evaluación = grupo + área). Cada clase guarda TODA su
 * asistencia como un único JSON en la pestaña _asistencia:
 *     una fila [evalId, items] con items = { fecha: { alumnoId: estado } }
 *
 * fecha = 'yyyy-MM-dd'. estado = 'F' (falta injustificada) | 'J' (justificada) |
 * 'R' (retraso). "Presente" es el valor por defecto: no se guarda (ausente del
 * mapa). Una fecha con TODO presente se guarda como objeto vacío {} para que la
 * columna (el día) siga existiendo.
 *
 * Los estados son códigos estructurados (como las notas), no texto libre: no se
 * cifran. Mismo modelo por-clase que las notas: leer/escribir toca solo esa
 * evaluación y va serializado con LockService.
 */

/** Todo lo necesario para pintar la asistencia de una clase: alumnado + días. */
function getAsistencia(evalId) {
  return lecturaPerezosa_([HOJAS.EVALUACIONES, HOJAS.CLASES, HOJAS.ASISTENCIA], function (ss) {
    return asistenciaDe_(ss, evalId);
  });
}
/** Como getAsistencia, con el cuaderno ya abierto (y la evaluación, si ya se tiene). */
function asistenciaDe_(ss, evalId, evYa) {
  var ev = evYa || Evaluaciones.obtener_(ss, evalId);
  var items = Asistencia.leer_(ss, evalId);
  return {
    evalId: evalId, area: ev.area, curso: ev.curso,
    alumnos: Evaluaciones.alumnosConAcs_(ev), // con marcas, nivel y ACS aplicados
    fechas: Object.keys(items).sort(),        // días registrados (orden natural ISO)
    items: items
  };
}

/** Fija (o borra, con estado vacío) la asistencia de un alumno/a en un día. */
function setAsistencia(evalId, fecha, alumnoId, estado) {
  return Asistencia.set_(abrirCuaderno_(), evalId, fecha, alumnoId, estado);
}

/** Añade un día (columna) a la asistencia de una clase. Devuelve la fecha saneada. */
function addFechaAsistencia(evalId, fecha) {
  return Asistencia.addFecha_(abrirCuaderno_(), evalId, fecha);
}

/** Quita un día (columna) de la asistencia de una clase, con sus marcas. */
function quitarFechaAsistencia(evalId, fecha) {
  return Asistencia.quitarFecha_(abrirCuaderno_(), evalId, fecha);
}

var Asistencia = (function () {

  var ESTADOS = { F: 1, J: 1, R: 1 };

  function hoja_(ss) { return ss.getSheetByName(HOJAS.ASISTENCIA); }

  /** Fila (1-based) de una evaluación en _asistencia, o -1. Escanea solo la col de ids. */
  function fila_(sh, evalId) {
    return Datos.filaDeId_(sh, evalId);
  }

  function parse_(json) {
    if (!json) return {};
    try { return JSON.parse(json) || {}; } catch (e) { return {}; }
  }

  function estadoNorm_(v) {
    var s = String(v == null ? '' : v).trim().toUpperCase();
    return ESTADOS[s] ? s : '';
  }
  function fechaNorm_(v) {
    var s = String(v == null ? '' : v).trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
  }

  /** Lee el blob de asistencia de una clase (los estados van en claro). */
  function leer_(ss, evalId) {
    var sh = hoja_(ss);
    if (!sh) return {}; // cuaderno aún sin migrar a v41
    var fila = fila_(sh, evalId);
    if (fila < 0) return {};
    return limpiar_(parse_(sh.getRange(fila, 2).getValue()));
  }

  /** Normaliza el blob: fechas válidas y estados válidos; conserva días vacíos. */
  function limpiar_(items) {
    var out = {};
    Object.keys(items || {}).forEach(function (f) {
      var fn = fechaNorm_(f);
      if (!fn) return;
      var m = items[f] || {}, mm = {};
      Object.keys(m).forEach(function (alId) {
        var e = estadoNorm_(m[alId]);
        if (e) mm[alId] = e;
      });
      out[fn] = mm; // se conserva aunque quede vacío: el día (columna) existe
    });
    return out;
  }

  /** Escribe el blob (crea o actualiza la fila de la evaluación). */
  function escribir_(sh, fila, evalId, items) {
    var json = JSON.stringify(items);
    if (fila < 0) sh.appendRow([evalId, json]);
    else sh.getRange(fila, 2).setValue(json);
  }

  function conLock_(fn) {
    var lock = tomarLockUsuario_('No se pudo guardar la asistencia (ocupado). Reintenta.');
    try { return fn(); } finally { lock.releaseLock(); }
  }

  function set_(ss, evalId, fecha, alumnoId, estado) {
    var f = fechaNorm_(fecha);
    if (!evalId || !f || !alumnoId) throw new Error('Faltan datos de la asistencia.');
    var e = estadoNorm_(estado);
    return conLock_(function () {
      var sh = hoja_(ss);
      var fila = fila_(sh, evalId);
      var items = fila < 0 ? {} : parse_(sh.getRange(fila, 2).getValue());
      if (!items[f]) items[f] = {}; // marcar crea el día si no existía
      if (e) items[f][alumnoId] = e; else delete items[f][alumnoId];
      escribir_(sh, fila, evalId, items);
      return { ok: true };
    });
  }

  function addFecha_(ss, evalId, fecha) {
    var f = fechaNorm_(fecha);
    if (!evalId || !f) throw new Error('Fecha no válida.');
    return conLock_(function () {
      var sh = hoja_(ss);
      var fila = fila_(sh, evalId);
      var items = fila < 0 ? {} : parse_(sh.getRange(fila, 2).getValue());
      if (!items[f]) items[f] = {};
      escribir_(sh, fila, evalId, items);
      return { ok: true, fecha: f };
    });
  }

  function quitarFecha_(ss, evalId, fecha) {
    var f = fechaNorm_(fecha);
    if (!evalId || !f) return { ok: true };
    return conLock_(function () {
      var sh = hoja_(ss);
      var fila = fila_(sh, evalId);
      if (fila < 0) return { ok: true };
      var items = parse_(sh.getRange(fila, 2).getValue());
      if (f in items) { delete items[f]; escribir_(sh, fila, evalId, items); }
      return { ok: true };
    });
  }

  /** Elimina la fila de asistencia de una clase (al borrar la evaluación). */
  function borrar_(ss, evalId) {
    var sh = hoja_(ss);
    if (!sh) return;
    var fila = fila_(sh, evalId);
    if (fila >= 0) sh.deleteRow(fila);
  }

  /** Fila cruda [evalId, json] de una clase, o null (para la papelera). */
  function filaCruda_(ss, evalId) {
    var sh = hoja_(ss);
    if (!sh) return null;
    var fila = fila_(sh, evalId);
    if (fila < 0) return null;
    return sh.getRange(fila, 1, 1, 2).getValues()[0];
  }

  return {
    leer_: leer_, set_: set_, addFecha_: addFecha_, quitarFecha_: quitarFecha_,
    borrar_: borrar_, filaCruda_: filaCruda_
  };
})();
