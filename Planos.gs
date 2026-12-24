/**
 * Plano de clase de cada grupo: dónde se sienta cada alumno/a.
 *
 * Todo el plano de un grupo va en UNA fila de la pestaña _planos:
 *     [claseId, datos, actualizado]
 * con datos = JSON {v, act, planos:[{id, nombre, tipo, aula:{w,h}, items, asig, color}],
 * reglas:[{t:'sep'|'del', a, b?}], niv:{alumnoId:'A'|'M'|'B'},
 * soc:{alumnoId:{si:[≤3 ids], no:[≤2 ids]}}} (sociograma: preferencias para repartir).
 *
 * Son posiciones y códigos (sin nombres ni texto libre): no se cifran. El
 * cliente es quien entiende la estructura; el servidor solo valida que sea un
 * objeto JSON razonable y lo guarda/lee entero (un plano pesa unos KB).
 *
 * Funciones públicas (sin guion bajo) = invocables desde el frontend.
 */

/** Plano del grupo (objeto) o null si aún no tiene. */
function getPlanoGrupo(claseId) {
  return Planos.leer_(abrirCuaderno_(), claseId);
}

/** Guarda el plano entero del grupo. Devuelve {ok, actualizado}. */
function guardarPlanoGrupo(claseId, datos) {
  return Planos.guardar_(abrirCuaderno_(), claseId, datos);
}

var Planos = (function () {

  // Tope defensivo: un plano real ronda 5-20 KB; la celda admite 50.000 caracteres.
  var MAX_CHARS = 45000;

  function hoja_(ss) { return ss.getSheetByName(HOJAS.PLANOS); }

  function parse_(json) {
    if (!json) return null;
    try { var o = JSON.parse(json); return o && typeof o === 'object' ? o : null; } catch (e) { return null; }
  }

  function leer_(ss, claseId) {
    var sh = hoja_(ss);
    if (!sh || !claseId) return null; // cuaderno aún sin migrar a v51
    var fila = Datos.filaDeId_(sh, claseId);
    return fila < 0 ? null : parse_(sh.getRange(fila, 2).getValue());
  }

  /** Valida lo mínimo (forma y tamaño) y devuelve el JSON a guardar. */
  function serializar_(datos) {
    if (!datos || typeof datos !== 'object' || !Array.isArray(datos.planos)) throw new Error('Plano no válido.');
    var json = JSON.stringify(datos);
    if (json.length > MAX_CHARS) throw new Error('El plano es demasiado grande para guardarlo. Quita algún plano que no uses.');
    return json;
  }

  function guardar_(ss, claseId, datos) {
    if (!claseId) throw new Error('Falta el grupo.');
    var json = serializar_(datos), ahora = new Date().toISOString();
    return conLockUsuario_(function () {
      var sh = hoja_(ss), fila = Datos.filaDeId_(sh, claseId);
      if (fila < 0) sh.appendRow([claseId, json, ahora]);
      else sh.getRange(fila, 2, 1, 2).setValues([[json, ahora]]);
      return { ok: true, actualizado: ahora };
    }, 'El plano de clase');
  }

  /** Fila en crudo [claseId, datos, actualizado] (para la papelera) o null. */
  function filaCruda_(ss, claseId) {
    var sh = hoja_(ss);
    if (!sh) return null;
    var fila = Datos.filaDeId_(sh, claseId);
    return fila < 0 ? null : sh.getRange(fila, 1, 1, 3).getValues()[0];
  }

  /** Borra el plano de un grupo (al eliminar el grupo; la papelera guarda la copia). */
  function borrarDeClase_(ss, claseId) {
    var sh = hoja_(ss);
    if (!sh) return;
    var fila = Datos.filaDeId_(sh, claseId);
    if (fila > 0) sh.deleteRow(fila);
  }

  return { leer_: leer_, guardar_: guardar_, serializar_: serializar_, filaCruda_: filaCruda_, borrarDeClase_: borrarDeClase_ };
})();
