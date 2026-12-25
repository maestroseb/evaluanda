/**
 * Comentarios por celda de la rejilla (unidad + actividad + alumno).
 *
 * Complementan a las columnas de Observación: son una nota suelta anclada a UNA
 * celda de nota, señalada con un punto en la esquina. Cada unidad guarda TODOS
 * sus comentarios como un único JSON en la pestaña _comentarios:
 *     una fila [unidadId, items] con items = { actividadId: { alumnoId: texto } }
 *
 * El texto es dato personal, así que se guarda CIFRADO (como las observaciones
 * de Notas). Mismo modelo por-unidad que Notas: leer/escribir toca solo esa
 * unidad y va serializado con LockService.
 */

/** Fija (o borra, con texto vacío) el comentario de una celda. */
function setComentarioCelda(unidadId, actividadId, alumnoId, texto) {
  return Comentarios.set_(abrirCuaderno_(), unidadId, actividadId, alumnoId, texto);
}

var Comentarios = (function () {

  function hoja_(ss) { return ss.getSheetByName(HOJAS.COMENTARIOS); }

  function parse_(json) {
    if (!json) return {};
    try { return JSON.parse(json) || {}; } catch (e) { return {}; }
  }

  /** Recorre el blob aplicando fn a cada texto (cifrar/descifrar). */
  function mapaTextos_(items, fn) {
    var out = {};
    Object.keys(items || {}).forEach(function (actId) {
      var m = items[actId] || {}, mm = {};
      Object.keys(m).forEach(function (alId) {
        var v = m[alId];
        if (typeof v === 'string' && v !== '') mm[alId] = fn(v);
      });
      if (Object.keys(mm).length) out[actId] = mm;
    });
    return out;
  }
  function descifrar_(items) { return mapaTextos_(items, Cripto.descifrar); }

  /** Lee el blob de una unidad con los comentarios EN CLARO (para pintar la rejilla). */
  function leer_(ss, unidadId) {
    var sh = hoja_(ss);
    if (!sh) return {}; // cuaderno aún sin migrar a v40: sin comentarios todavía
    return descifrar_(parse_(Datos.leerBloque_(sh, unidadId).json));
  }

  /** Comentarios en claro de varias unidades ({unidadId: true}) en UNA lectura. */
  function deUnidades_(ss, solo) {
    var sh = hoja_(ss), out = {};
    if (!sh) return out;
    var datos = Datos.filasDeBloques_(sh, solo) || sh.getDataRange().getValues();
    for (var i = 1; i < datos.length; i++) {
      if (solo[datos[i][0]]) out[datos[i][0]] = descifrar_(parse_(Datos.unirBloque_(datos[i])));
    }
    return out;
  }

  /** Fija/borra el comentario de una celda (leer-modificar-escribir con lock). */
  function set_(ss, unidadId, actividadId, alumnoId, texto) {
    if (!unidadId || !actividadId || !alumnoId) throw new Error('Faltan datos del comentario.');
    var t = String(texto == null ? '' : texto).trim().slice(0, 500);
    var lock = tomarLockUsuario_('No se pudo guardar el comentario (ocupado). Reintenta.');
    try {
      var sh = hoja_(ss), b = Datos.leerBloque_(sh, unidadId);
      // Se trabaja sobre el blob CRUDO (cifrado); solo se toca ESTA celda, así los
      // demás comentarios no se re-cifran innecesariamente.
      var items = parse_(b.json);
      if (t) {
        var fila = items[actividadId] || (items[actividadId] = {});
        fila[alumnoId] = Cripto.cifrarSobre(t, fila[alumnoId]);
      }
      else if (items[actividadId]) {
        delete items[actividadId][alumnoId];
        if (!Object.keys(items[actividadId]).length) delete items[actividadId];
      }
      if (t || b.fila > 0) Datos.escribirBloque_(sh, b, unidadId, JSON.stringify(items));
      return { ok: true };
    } finally {
      lock.releaseLock();
    }
  }

  /** Elimina la fila de comentarios de una unidad (al borrar la unidad). */
  function borrar_(ss, unidadId) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, unidadId);
    if (fila >= 0) sh.deleteRow(fila);
  }

  /** Fila cruda [unidadId, json, ~trozo…] de una unidad, o null (para la papelera). */
  function filaCruda_(ss, unidadId) {
    var b = Datos.leerBloque_(hoja_(ss), unidadId);
    return b.fila < 0 ? null : Datos.filaBloque_(unidadId, b.json);
  }
  /** Blob CRUDO (textos cifrados) de una unidad; {} si no tiene. */
  function crudo_(ss, unidadId) {
    return parse_(Datos.leerBloque_(hoja_(ss), unidadId).json);
  }

  /**
   * Pone los comentarios de varias actividades ({actividadId: com}) en el blob de
   * su unidad (restaurar desde la papelera, traspasar a otra clase). Trabaja con el blob CRUDO: los textos llegan
   * tal como se guardaron (cifrados) y no se re-cifran ni se exponen.
   */
  function reponerVarias_(ss, unidadId, mapa, conservar) {
    var lock = tomarLockUsuario_('Los comentarios están ocupados guardando otro cambio. Reinténtalo en un momento.');
    try {
      var sh = hoja_(ss), b = Datos.leerBloque_(sh, unidadId);
      var items = parse_(b.json);
      // `conservar`: como en Notas.reponerVarias_ (lo que ya haya gana).
      Object.keys(mapa || {}).forEach(function (id) {
        if (mapa[id] && Object.keys(mapa[id]).length) items[id] = conservar ? Object.assign({}, mapa[id], items[id] || {}) : mapa[id];
      });
      Datos.escribirBloque_(sh, b, unidadId, JSON.stringify(items));
    } finally {
      lock.releaseLock();
    }
  }

  /** Quita los comentarios de una actividad del blob de su unidad (borrado suelto). */
  function quitarActividad_(ss, unidadId, actividadId) {
    var lock = tomarLockUsuario_('Los comentarios están ocupados guardando otro cambio. Reinténtalo en un momento.');
    try {
      var sh = hoja_(ss), b = Datos.leerBloque_(sh, unidadId);
      var items = parse_(b.json);
      if (items[actividadId]) {
        delete items[actividadId];
        Datos.escribirBloque_(sh, b, unidadId, JSON.stringify(items));
      }
    } finally {
      lock.releaseLock();
    }
  }

  return {
    leer_: leer_, deUnidades_: deUnidades_, set_: set_, borrar_: borrar_, quitarActividad_: quitarActividad_,
    filaCruda_: filaCruda_, crudo_: crudo_, reponerVarias_: reponerVarias_
  };
})();
