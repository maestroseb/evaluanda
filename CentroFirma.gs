/**
 * Firma de los datos del centro que dan permisos: el claustro (_roster) y el
 * índice de fichas de diversidad (_diversidad).
 *
 * El cuaderno del centro lo puede EDITAR cualquier miembro (escribe ahí sus
 * programaciones), así que lo que diga una celda no prueba nada. La app firma
 * esas filas (HMAC) después de comprobar los permisos, con una clave que solo
 * vive en las propiedades del script: el profesorado no puede leerla, y una fila
 * tocada a mano en la hoja deja de valer.
 *
 * Contra volver a pegar una fila firmada ANTIGUA (de cuando era admin), cada
 * firma lleva una «época»: la del claustro sube con cada cambio de cargos y la
 * del índice, con cada cambio de una ficha. La última época y el correo del administrador PRINCIPAL se guardan en
 * las propiedades del script, fuera de la hoja.
 */
var CentroFirma = (function () {
  var PROP_CLAVE = 'CENTRO_CLAVE';
  var clave_ = null; // memo por ejecución

  function props_() { return PropertiesService.getScriptProperties(); }

  /** Clave de firma ('' si aún no hay). Con `crear` la genera: solo bajo el lock del centro. */
  function leerClave_(crear) {
    if (clave_) return clave_;
    var k = props_().getProperty(PROP_CLAVE);
    if (!k && crear) {
      k = Utilities.getUuid() + Utilities.getUuid();
      props_().setProperty(PROP_CLAVE, k);
    }
    return (clave_ = k || '');
  }

  /** { epoca, div, principal } del centro («epoca.div|principal»; div = época del índice de fichas), o null si no está firmado. */
  function estado_(cId) {
    var m = /^(\d+)(?:\.(\d+))?\|(.*)$/.exec(props_().getProperty('CENTRO_EP_' + cId) || '');
    return m ? { epoca: Number(m[1]), div: Number(m[2]) || 1, principal: m[3] } : null;
  }
  /** Guarda lo que venga en `cambios` y conserva lo demás. Bajo el lock del centro. */
  function ponerEstado_(cId, cambios) {
    var e = estado_(cId) || { epoca: 1, div: 1, principal: '' };
    Object.keys(cambios).forEach(function (k) { e[k] = cambios[k]; });
    props_().setProperty('CENTRO_EP_' + cId, e.epoca + '.' + e.div + '|' + e.principal);
  }

  function mac_(clave, tipo, cId, n, partes) {
    var txt = JSON.stringify([tipo, cId, n].concat(partes.map(String)));
    return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(txt, clave, Utilities.Charset.UTF_8));
  }

  /** Firma «época.mac» de una fila. Llamar solo con los permisos ya comprobados y bajo el lock. */
  function firmar_(tipo, cId, n, partes) { return n + '.' + mac_(leerClave_(true), tipo, cId, n, partes); }

  /** ¿La firma es de esta app, para estos datos, y no anterior a la época `minima`? */
  function vale_(firma, tipo, cId, minima, partes) {
    var m = /^(\d+)\.(.+)$/.exec(String(firma || '')), k = leerClave_(false);
    return !!(m && k && Number(m[1]) >= minima && m[2] === mac_(k, tipo, cId, Number(m[1]), partes));
  }

  /** Texto que Sheets devuelve tal cual se escribe (sin «=» ni apóstrofo inicial): si no, la firma no casaría. */
  function texto_(v) { return String(v == null ? '' : v).replace(/^['=\s]+/, '').trim(); }

  /** Escribe filas seguidas como TEXTO (Sheets convertiría «1-2» en una fecha y la firma no casaría). */
  function escribir_(sh, fila, filas) {
    sh.getRange(fila, 1, filas.length, filas[0].length).setNumberFormat('@').setValues(filas.map(sinFormulas_));
  }

  return { estado_: estado_, ponerEstado_: ponerEstado_, firmar_: firmar_, vale_: vale_, texto_: texto_, escribir_: escribir_ };
})();
