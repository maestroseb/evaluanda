/**
 * Tareas del profe (pestaña fija «Tareas» de las Notas): pendientes generales con
 * fecha de inicio y de vencimiento opcionales y, si se quiere, una clase. Viven
 * aparte de las notas (pestaña _tareas, una fila por tarea) para que se puedan
 * crear y marcar desde varios sitios sin reescribir el texto de ninguna nota.
 * Fila: [id, texto, inicio, fin, claseId, hecha, orden, creado, actualizado, sesionId].
 * El texto va CIFRADO (puede nombrar alumnado).
 */

/** Todas las tareas del profe. */
function getTareas() { return Tareas.listar_(abrirCuaderno_()); }
/** Crea o actualiza una tarea ({id, texto, inicio, fin, claseId, hecha, orden, creado, sesionId}). */
function guardarTarea(t) { return Tareas.guardar_(abrirCuaderno_(), t); }
/** Borra una tarea. */
function borrarTarea(id) { return Tareas.borrar_(abrirCuaderno_(), id); }

var Tareas = (function () {

  var MAX_TXT = 300, COLS = 10;
  var RE_ID = /^[\w-]{4,40}$/, RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;

  function hoja_(ss) { return ss.getSheetByName(HOJAS.TAREAS); }
  /** 'yyyy-MM-dd' o ''. Sheets convierte ese texto en una fecha real al
   *  escribirlo, así que al releer llega un Date: se vuelve a pasar a texto. */
  function fecha_(v) {
    v = textoFechaCelda_(v); return RE_FECHA.test(v) ? v : '';
  }
  /** Marca de tiempo ISO (también llega como Date al releer). */
  function iso_(v) { return v instanceof Date ? v.toISOString() : String(v || ''); }

  /** `valores` (opcional): la pestaña ya leída (cabecera incluida), p. ej. del batch del arranque. */
  function listar_(ss, valores) {
    var filas = valores ? valores.slice(1) : null;
    if (!filas) {
      var sh = hoja_(ss);
      if (!sh || sh.getLastRow() < 2) return [];
      filas = sh.getRange(2, 1, sh.getLastRow() - 1, COLS).getValues();
    }
    var out = [];
    filas.forEach(function (r) {
      if (!r[0]) return;
      out.push({
        id: String(r[0]), texto: String(Cripto.descifrar(r[1]) || ''),
        inicio: fecha_(r[2]), fin: fecha_(r[3]), claseId: String(r[4] || ''),
        hecha: r[5] === true || r[5] === 'TRUE', orden: Number(r[6]) || 0,
        creado: iso_(r[7]), t: iso_(r[8]), sesionId: String(r[9] || '')
      });
    });
    return out;
  }

  function guardar_(ss, t) {
    t = t || {};
    var id = String(t.id || '');
    if (!RE_ID.test(id)) throw new Error('Tarea no válida.');
    var texto = String(t.texto || '').trim().slice(0, MAX_TXT);
    var ahora = new Date().toISOString();
    // La fecha de creación la trae el cliente (sin releer la fila al guardar).
    var fila = [id, Cripto.cifrar(texto), fecha_(t.inicio), fecha_(t.fin),
      String(t.claseId || '').slice(0, 600), !!t.hecha, Number(t.orden) || 0, String(t.creado || ahora).slice(0, 40), ahora,
      String(t.sesionId || '').slice(0, 60)];
    return conLockUsuario_(function () {
      var sh = hoja_(ss);
      var n = Datos.filaDeId_(sh, id);
      if (n < 0) sh.appendRow(fila);
      else {
        if (texto === Cripto.DANADO) fila[1] = Cripto.cifrarSobre(texto, sh.getRange(n, 2).getValue());
        sh.getRange(n, 1, 1, COLS).setValues([fila]);
      }
      return { id: id, t: ahora };
    }, 'Guardar la tarea');
  }

  function borrar_(ss, id) {
    return conLockUsuario_(function () {
      var sh = hoja_(ss);
      var n = Datos.filaDeId_(sh, String(id || ''));
      if (n > 0) sh.deleteRow(n);
      return { ok: true };
    }, 'Borrar la tarea');
  }

  return { listar_: listar_, guardar_: guardar_, borrar_: borrar_ };
})();
