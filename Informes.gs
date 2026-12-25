/**
 * Textos que el profe rellena para el informe individual del alumnado
 * (comportamiento/actitud, recomendaciones/aspectos a mejorar y observaciones).
 *
 * Se guardan en la pestaña _informes: una fila por evaluación
 *     [evalId, datos]  con  datos = { alumnoId: { c, r, o, t } }
 * donde c=comportamiento, r=recomendaciones, o=observaciones y t=fecha (ms) del
 * último guardado (sin cifrar; avisa en pantalla de textos sin revisar). La
 * evaluación es la clase de todo el curso, así que los textos siguen de un
 * trimestre a otro. Igual que _notas
 * (un JSON por entidad): leer/guardar toca SOLO esa evaluación y no reescribe el
 * resto. Los textos van CIFRADOS (como las observaciones y los nombres): la hoja
 * nunca contiene el texto en claro; se descifra solo para mostrarlo.
 */

/** Devuelve { alumnoId: {c, r, o, t} } (textos en claro) de una evaluación. */
function getNotasInforme(evalId) {
  return Informes.leer_(abrirCuaderno_(), evalId);
}

/**
 * Guarda los textos del informe de UN alumno/a en una evaluación (con bloqueo).
 * `notas` = { c, r, o } (cualquiera opcional). Los campos vacíos se eliminan;
 * si el alumno/a se queda sin ningún texto, se quita del bloque.
 */
function guardarNotaInforme(evalId, alumnoId, notas) {
  return Informes.guardarAlumno_(abrirCuaderno_(), evalId, alumnoId, notas);
}

var Informes = (function () {

  var CAMPOS = ['c', 'r', 'o'];
  var MAX = 4000; // tope por campo (se recorta al guardar)

  function hoja_(ss) { return ss.getSheetByName(HOJAS.INFORMES); }

  function parse_(json) {
    if (!json) return {};
    try { return JSON.parse(json) || {}; } catch (e) { return {}; }
  }

  /** Aplica fn a cada campo de texto del bloque { alumnoId: {c,r,o,t} } (t se copia tal cual). */
  function mapa_(datos, fn) {
    var out = {};
    Object.keys(datos || {}).forEach(function (alId) {
      var m = datos[alId] || {}, mm = {};
      CAMPOS.forEach(function (k) {
        if (m[k] != null && m[k] !== '') mm[k] = fn(String(m[k]));
      });
      if (Object.keys(mm).length) { if (m.t) mm.t = m.t; out[alId] = mm; }
    });
    return out;
  }
  /**
   * Descifra un texto hasta dejarlo en claro. Guardar el informe de un alumno/a
   * volvía a cifrar los textos (ya cifrados) de TODOS los demás, así que en
   * datos antiguos puede haber varias capas; se pelan todas (con tope). Un texto
   * en claro no empieza por «enc», así que sale en la primera vuelta.
   */
  function descifrarTexto_(t) {
    for (var k = 0; k < 20 && /^enc2?:/.test(t); k++) t = String(Cripto.descifrar(t));
    return t;
  }
  function descifrar_(datos) { return mapa_(datos, descifrarTexto_); }

  function leer_(ss, evalId) {
    if (!evalId) return {};
    return descifrar_(parse_(Datos.leerBloque_(hoja_(ss), evalId).json));
  }

  function guardarAlumno_(ss, evalId, alumnoId, notas) {
    if (!evalId || !alumnoId) throw new Error('Falta la evaluación o el alumno/a.');
    var lock = tomarLockUsuario_('No se pudo guardar el informe (ocupado). Reintenta.');
    try {
      var sh = hoja_(ss), b = Datos.leerBloque_(sh, evalId);
      // Se trabaja sobre el bloque CRUDO (cifrado) y solo se cifra ESTE alumno/a.
      // Antes se pasaba todo el bloque por el cifrado, y los textos de los demás
      // —que ya venían cifrados de la hoja— se cifraban otra vez en cada guardado.
      var datos = parse_(b.json);
      // Limpia el registro del alumno/a: solo campos con texto, recortados.
      var reg = {}, antes = datos[alumnoId] || {};
      CAMPOS.forEach(function (k) {
        var v = notas && notas[k];
        if (v != null && String(v).trim() !== '') reg[k] = Cripto.cifrarSobre(String(v).trim().slice(0, MAX), antes[k]);
      });
      if (Object.keys(reg).length) { reg.t = Date.now(); datos[alumnoId] = reg; }
      else delete datos[alumnoId];
      // (Bloque troceable: una clase con textos largos pasa de los 50.000 caracteres de una celda.)
      Datos.escribirBloque_(sh, b, evalId, JSON.stringify(datos));
      return { ok: true };
    } finally {
      lock.releaseLock();
    }
  }

  return { leer_: leer_, guardarAlumno_: guardarAlumno_ };
})();
