/**
 * Calendario de cada curso académico: fecha de inicio y fin del curso y los
 * festivos (días no lectivos). Lo edita el profe desde el planificador y sirve
 * para sugerir fechas saltando findes y festivos y para señalar los días no
 * lectivos en las vistas.
 *
 * Una fila por curso académico (p. ej. "2025-2026"). 'festivos' es un JSON
 * [{desde, hasta, nombre}]: un festivo de un solo día lleva desde == hasta.
 * 'evaluaciones' (v53) es un JSON con el último día de la 1.ª y la 2.ª
 * evaluación ('' = sin fijar: el cliente lo deduce de Navidad y Semana Santa).
 */

/** Calendario del curso académico dado (vacío si aún no se ha configurado). */
function getCalendario(cursoAcademico) {
  return Calendario.obtener_(abrirCuaderno_(), cursoAcademico);
}

/**
 * Guarda SOLO el calendario (inicio/fin/festivos) del curso ACTIVO, desde el
 * configurador del planificador. Serializado con el lock de usuario para no
 * pisarse con otras escrituras. Devuelve el calendario ya normalizado.
 * (También se guarda dentro de guardarCurso, con la misma clave cursoId, cuando
 * se crea o edita un curso.)
 */
function guardarCalendario(payload) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () {
    return Calendario.guardar_(ss, Cursos.activo_(), payload);
  }, 'El calendario');
}

var Calendario = (function () {

  function hoja_(ss) { return ss.getSheetByName(HOJAS.CALENDARIO); }

  function obtener_(ss, curso, valores) {
    curso = String(curso || '').trim();
    var datos = valores || hoja_(ss).getDataRange().getValues();
    for (var i = 1; i < datos.length; i++) {
      if (datos[i][0] === curso) {
        return { cursoAcademico: curso, inicio: aFechaStr_(datos[i][1]), fin: aFechaStr_(datos[i][2]),
          festivos: parse_(datos[i][3]).map(function (f) {
            return { desde: aFechaStr_(f && f.desde), hasta: aFechaStr_(f && f.hasta),
              nombre: (f && f.nombre) || '' };
          }), evaluaciones: evals_(parse_(datos[i][4])) };
      }
    }
    return { cursoAcademico: curso, inicio: '', fin: '', festivos: [], evaluaciones: ['', ''] };
  }

  function guardar_(ss, curso, payload) {
    curso = String(curso || '').trim();
    if (!curso) throw new Error('Falta el curso académico.');
    var inicio = fecha_(payload && payload.inicio);
    var fin = fecha_(payload && payload.fin);
    if (inicio && fin && fin < inicio) throw new Error('El fin del curso es anterior al inicio.');
    var festivos = (Array.isArray(payload && payload.festivos) ? payload.festivos : [])
      .map(function (f) {
        var d1 = fecha_(f && f.desde), d2 = fecha_(f && f.hasta) || d1;
        return { desde: d1, hasta: (d2 && d2 >= d1 ? d2 : d1), nombre: String((f && f.nombre) || '').slice(0, 80) };
      })
      .filter(function (f) { return f.desde; })
      // Orden cronológico, se añadan cuando se añadan.
      .sort(function (a, b) { return a.desde < b.desde ? -1 : a.desde > b.desde ? 1 : 0; });
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, curso); // col 1 = cursoAcademico (hace de id)
    // Sin `evaluaciones` en el payload (p. ej. al editar el curso) se conservan las guardadas.
    var evs = Array.isArray(payload && payload.evaluaciones) ? evals_(payload.evaluaciones)
      : (fila < 0 ? ['', ''] : evals_(parse_(sh.getRange(fila, 5).getValue())));
    var vals = [curso, inicio, fin, JSON.stringify(festivos), JSON.stringify(evs)];
    if (fila < 0) sh.appendRow(vals);
    else sh.getRange(fila, 1, 1, 5).setValues([vals]);
    return obtener_(ss, curso);
  }

  function fecha_(v) {
    var s = String(v || '').trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
  }
  /**
   * Normaliza a 'YYYY-MM-DD'. Al escribir 'YYYY-MM-DD' con setValues, Sheets
   * convierte la celda en una fecha real, así que al releer llega un objeto Date
   * (que serializado a JSON sería un ISO con hora y zona, ilegible para
   * <input type=date>). Lo reconvertimos a texto con la zona del script.
   */
  function aFechaStr_(v) {
    return fecha_(textoFechaCelda_(v));
  }
  /** Fin de la 1.ª y 2.ª evaluación, normalizados ('' si falta o no es fecha). */
  function evals_(l) { return [fecha_(l && l[0]), fecha_(l && l[1])]; }
  function parse_(j) {
    if (!j) return [];
    try { var v = JSON.parse(j); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }

  return { obtener_: obtener_, guardar_: guardar_ };
})();
