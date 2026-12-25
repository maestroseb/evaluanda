/**
 * Notas por unidad. Cada unidad guarda TODAS sus notas como un único JSON en la
 * pestaña _notas: una fila [unidadId, items] con
 *     items = { actividadId: { alumnoId: valor } }
 *
 * Ventajas frente al antiguo modelo de una fila por nota (global):
 *   - guardar/leer toca SOLO esa unidad (coste independiente del total del
 *     cuaderno) → escala con los años sin degradarse;
 *   - no se reescribe nada de otras unidades → sin riesgo de corromper todo;
 *   - escritura serializada con LockService → sin condiciones de carrera.
 */

/** Guarda TODO el bloque de notas de una unidad (con bloqueo por usuario). */
function guardarNotasUnidad(unidadId, items, base) {
  // Sin base (pestaña abierta antes de la fusión por celda) se toma {}: sus
  // notas se aplican pero nunca borran las que no lleva (otro dispositivo).
  return Notas.guardar_(abrirCuaderno_(), unidadId, items, base || {});
}

/** Revisión de las notas de una unidad (sube con cada guardado): la consultan
 *  los dispositivos abiertos para saber si otro las ha cambiado. */
function revNotas(unidadId) {
  return Notas.rev_(unidadId);
}

var Notas = (function () {

  function hoja_(ss) { return ss.getSheetByName(HOJAS.NOTAS); }

  function leer_(ss, unidadId) {
    return descifrarTextos_(crudo_(ss, unidadId));
  }
  /** Bloque CRUDO (observaciones cifradas) de una unidad; {} si no tiene. */
  function crudo_(ss, unidadId) {
    return parse_(Datos.leerBloque_(hoja_(ss), unidadId).json);
  }

  /** Todos los bloques de notas indexados por unidadId (una sola lectura).
   *  `solo` (opcional, {unidadId: true}): descifra solo esas unidades. */
  function todas_(ss, solo) {
    var out = crudas_(ss, solo);
    Object.keys(out).forEach(function (id) { out[id] = descifrarTextos_(out[id]); });
    return out;
  }
  /** Como todas_ pero sin descifrar las observaciones: basta para saber qué casillas tienen nota. */
  function crudas_(ss, solo) {
    var sh = hoja_(ss), datos = Datos.filasDeBloques_(sh, solo) || sh.getDataRange().getValues();
    var out = {};
    for (var i = 1; i < datos.length; i++) {
      var id = datos[i][0];
      if (id && (!solo || solo[id])) out[id] = parse_(Datos.unirBloque_(datos[i]));
    }
    return out;
  }

  /**
   * Guarda el bloque de notas de una unidad. Con `base` (lo que el cliente leyó
   * del servidor) fusiona celda a celda: solo aplica las celdas que el cliente
   * cambió respecto a su base y conserva el resto tal como está guardado. Así un
   * bloque viejo (otro dispositivo, caché o cola sin conexión) no borra notas
   * puestas en otro sitio. Sin `base`, sustituye el bloque entero. Si la fusión
   * deja el bloque como estaba (reenvío de algo ya guardado: reintento, cola o
   * diario del navegador) no escribe ni sube la revisión.
   */
  function guardar_(ss, unidadId, items, base) {
    if (!unidadId) throw new Error('Falta la unidad.');
    var lock = tomarLockUsuario_('No se pudieron guardar las notas (ocupado). Reintenta.');
    try {
      var sh = hoja_(ss), b = Datos.leerBloque_(sh, unidadId);
      var mias = limpiar_(items), crudo = parse_(b.json);
      if (base) {
        var guardado = descifrarTextos_(crudo), antes = JSON.stringify(guardado);
        mias = fundir_(guardado, limpiar_(base), mias);
        if (b.fila > 0 && JSON.stringify(mias) === antes) {
          var igual = rev_(unidadId);
          return { ok: true, rev: igual, prev: igual };
        }
      }
      Datos.escribirBloque_(sh, b, unidadId, JSON.stringify(cifrarTextos_(mias, crudo)));
      // `prev` (la revisión que había): si es la que el cliente ya conocía, nadie
      // más ha guardado entre medias y no necesita releer la rejilla.
      var prev = rev_(unidadId);
      return { ok: true, rev: tocar_(unidadId, prev), prev: prev };
    } finally {
      lock.releaseLock();
    }
  }

  /** Elimina la fila de una unidad (al borrar la unidad). */
  function borrar_(ss, unidadId) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, unidadId);
    if (fila >= 0) sh.deleteRow(fila);
    // Limpieza: el antiguo mapa de revisiones (hoy van en la caché del usuario).
    if (propUsuario_('notasRev')) borrarPropUsuario_('notasRev');
  }

  /** Quita las notas de una actividad del bloque de su unidad (borrado suelto). */
  function quitarActividad_(ss, unidadId, actividadId) {
    var lock = tomarLockUsuario_('Las notas están ocupadas guardando otro cambio. Reinténtalo en un momento.');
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

  /**
   * Pone las notas de varias actividades ({actividadId: grades}) en el bloque de
   * su unidad (restaurar desde la papelera, traspasar a otra clase). Trabaja con
   * el blob CRUDO: las observaciones llegan tal como se guardaron (cifradas) y
   * no se re-cifran ni se exponen. Sube la revisión (otros dispositivos recargan).
   */
  function reponerVarias_(ss, unidadId, mapa, conservar) {
    var lock = tomarLockUsuario_('Las notas están ocupadas guardando otro cambio. Reinténtalo en un momento.');
    try {
      var sh = hoja_(ss), b = Datos.leerBloque_(sh, unidadId);
      var items = parse_(b.json);
      // `conservar` (reintento de una restauración a medias): lo que ya haya de
      // esa actividad gana, por alumno; solo se completa con la foto.
      Object.keys(mapa || {}).forEach(function (id) {
        items[id] = conservar ? Object.assign({}, mapa[id] || {}, items[id] || {}) : (mapa[id] || {});
      });
      Datos.escribirBloque_(sh, b, unidadId, JSON.stringify(items));
      tocar_(unidadId);
    } finally {
      lock.releaseLock();
    }
  }

  /**
   * Niveles de una rúbrica reordenados: en las columnas dadas ({unidadId: [actividadId…]}) cada
   * evaluación {indicador: posición} pasa a la posición nueva de su nivel (`orden[j]` = posición
   * antigua del nivel j, 1…n). Trabaja con el blob crudo (son números: nada que descifrar).
   */
  function recolocarNiveles_(ss, porUnidad, orden) {
    var nueva = {};
    orden.forEach(function (o, j) { nueva[Number(o)] = j + 1; });
    if (!Object.keys(porUnidad).length) return;
    var lock = tomarLockUsuario_('Las notas están ocupadas guardando otro cambio. Reinténtalo en un momento.');
    try {
      var sh = hoja_(ss);
      Object.keys(porUnidad).forEach(function (u) {
        var b = Datos.leerBloque_(sh, u), items = parse_(b.json), cambia = false;
        porUnidad[u].forEach(function (a) {
          var m = items[a] || {};
          Object.keys(m).forEach(function (al) {
            var v = m[al];
            if (!v || typeof v !== 'object') return;
            Object.keys(v).forEach(function (k) { var n = nueva[Math.round(v[k])]; if (n && n !== v[k]) { v[k] = n; cambia = true; } });
          });
        });
        if (cambia) { Datos.escribirBloque_(sh, b, u, JSON.stringify(items)); tocar_(u); }
      });
    } finally {
      lock.releaseLock();
    }
  }

  /** Fila cruda [unidadId, json, ~trozo…] de una unidad, o null (para la papelera). */
  function filaCruda_(ss, unidadId) {
    var b = Datos.leerBloque_(hoja_(ss), unidadId);
    return b.fila < 0 ? null : Datos.filaBloque_(unidadId, b.json);
  }

  // Revisión de las notas de cada unidad, en la caché del usuario (común a sus
  // dispositivos; se sube dentro del lock del guardado). Solo sirve para que un
  // dispositivo abierto note que otro ha guardado, así que no necesita durar
  // más que la caché: si caduca se reanuda desde la hora actual (siempre mayor
  // que cualquier revisión anterior: nunca coincide con una ya vista) y, como
  // mucho, el otro dispositivo relee la rejilla una vez de más.
  var REV_TTL_ = 21600; // 6 h, el máximo de CacheService
  function rev_(unidadId) {
    try { return Number(CacheService.getUserCache().get('nr:' + unidadId)) || 0; }
    catch (e) { return 0; }
  }
  function tocar_(unidadId, prev) {
    try {
      var n = prev === undefined ? rev_(unidadId) : prev;
      n = n ? n + 1 : Date.now();
      CacheService.getUserCache().put('nr:' + unidadId, String(n), REV_TTL_);
      return n;
    } catch (e) { return 0; } // nunca rompe un guardado
  }

  /** Fusión por celda: parte de lo guardado y aplica lo que difiere entre base y mías. */
  function fundir_(guardado, base, mias) {
    var out = guardado, acts = {};
    [base, mias].forEach(function (o) { Object.keys(o).forEach(function (a) { acts[a] = 1; }); });
    Object.keys(acts).forEach(function (a) {
      var b = base[a] || {}, m = mias[a] || {}, als = {};
      [b, m].forEach(function (o) { Object.keys(o).forEach(function (al) { als[al] = 1; }); });
      Object.keys(als).forEach(function (al) {
        if (JSON.stringify(b[al]) === JSON.stringify(m[al])) return;   // no la he tocado
        if (m[al] === undefined) { if (out[a]) delete out[a][al]; }
        else (out[a] || (out[a] = {}))[al] = m[al];
      });
      if (out[a] && !Object.keys(out[a]).length) delete out[a];
    });
    return out;
  }

  /** Normaliza: números como número, textos (observaciones) acotados, resto fuera. */
  function limpiar_(items) {
    var out = {};
    Object.keys(items || {}).forEach(function (actId) {
      var m = items[actId] || {}, mm = {};
      Object.keys(m).forEach(function (alId) {
        var v = m[alId];
        if (v == null) return;
        // Desglose por criterio: objeto {codigo: valor numérico}.
        if (typeof v === 'object') {
          var d = {};
          Object.keys(v).forEach(function (cod) {
            if (v[cod] === '' || v[cod] == null) return;
            var nd = Number(v[cod]);
            if (!isNaN(nd)) d[String(cod).slice(0, 40)] = nd;
          });
          if (Object.keys(d).length) mm[alId] = d;
          return;
        }
        if (typeof v === 'string' && !v.trim()) return; // '' o solo espacios
        var n = Number(v);
        if (!isNaN(n)) { mm[alId] = n; return; }
        mm[alId] = String(v).trim().slice(0, 500);
      });
      if (Object.keys(mm).length) out[actId] = mm;
    });
    return out;
  }

  function parse_(json) {
    if (!json) return {};
    try { return JSON.parse(json) || {}; } catch (e) { return {}; }
  }

  /**
   * Cifrado de las observaciones: los valores de TEXTO del blob se guardan
   * cifrados (como los nombres del alumnado); los números van tal cual.
   * quitarActividad_ trabaja con el blob crudo, así que no re-escribe en claro.
   */
  function mapaTextos_(items, fn) {
    var out = {};
    Object.keys(items || {}).forEach(function (actId) {
      var m = items[actId] || {}, mm = {};
      Object.keys(m).forEach(function (alId) {
        var v = m[alId];
        mm[alId] = (typeof v === 'string') ? fn(v, actId, alId) : v;
      });
      out[actId] = mm;
    });
    return out;
  }
  /** `antes` (si lo hay): el blob crudo al que sustituye; sus textos ilegibles se conservan. */
  function cifrarTextos_(items, antes) {
    return mapaTextos_(items, function (v, actId, alId) { return Cripto.cifrarSobre(v, ((antes || {})[actId] || {})[alId]); });
  }
  function descifrarTextos_(items) { return mapaTextos_(items, Cripto.descifrar); }
  /** JSON del blob con los textos en claro (para copias y traspasos). */
  function jsonEnClaro_(json) { return JSON.stringify(descifrarTextos_(parse_(json))); }

  return {
    leer_: leer_, crudo_: crudo_, todas_: todas_, crudas_: crudas_, guardar_: guardar_, borrar_: borrar_, rev_: rev_, tocar_: tocar_,
    quitarActividad_: quitarActividad_, reponerVarias_: reponerVarias_, recolocarNiveles_: recolocarNiveles_,
    filaCruda_: filaCruda_,
    cifrarTextos_: cifrarTextos_,
    jsonEnClaro_: jsonEnClaro_
  };
})();
