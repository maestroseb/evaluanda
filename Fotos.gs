/**
 * Fotos: miniatura (opcional) de cada alumno/a, para reconocerlos en la rejilla,
 * el resumen y la ficha del grupo.
 *
 * PRIVACIDAD (LOPD/RGPD). Las fotos son datos personales de menores, así que:
 *   - Se guardan en el Drive DEL PROPIO PROFE, en una carpeta PRIVADA. El scope
 *     es 'drive.file' (la app solo ve lo que ella crea), así que nacen privadas y
 *     nunca se comparten.
 *   - NO se usan enlaces públicos (drive.google.com/thumbnail, googleusercontent…):
 *     eso expondría caras de menores. Para mostrarlas, el servidor lee los bytes y
 *     los devuelve al cliente como data-URI en base64, solo al profe autenticado.
 *   - La imagen se comprime en el NAVEGADOR (canvas → JPEG pequeño) antes de subir:
 *     minimización de datos (no se guarda más resolución de la necesaria).
 *
 * En la hoja '_fotos' solo va el ENLACE (fileId), indexado por 'alumnoId' (id
 * estable del alumno): una baja y reincorporación con el mismo id recupera su foto.
 *
 * Funciones públicas (sin guion bajo) = invocables desde el frontend.
 */

/** Guarda (o reemplaza) la foto de un alumno. dataUrl: "data:image/jpeg;base64,…". */
function guardarFotoAlumno(claseId, alumnoId, dataUrl) {
  return Fotos.guardar_(abrirCuaderno_(), claseId, alumnoId, dataUrl);
}

/** Todas las fotos de un grupo en UNA llamada: { alumnoId: dataUrl }, y en `ajenas` las de su
 *  alumnado que solo están en otro grupo suyo: { alumnoId: { de: claseId, foto: dataUrl } }. */
function getFotosClase(claseId) {
  return Fotos.getDeClase_(abrirCuaderno_(), claseId);
}

/** Borra la foto de un alumno (papelera del archivo + fila del índice). */
function borrarFotoAlumno(claseId, alumnoId) {
  return Fotos.borrar_(abrirCuaderno_(), claseId, alumnoId);
}

/** Borra TODAS las fotos de un grupo (para conservación/derecho de supresión). */
function borrarFotosClase(claseId) {
  return Fotos.borrarDeClase_(abrirCuaderno_(), claseId);
}


var Fotos = (function () {

  // Tope defensivo: el cliente sube miniaturas (~5-15 KB); si algo llega mucho
  // mayor, se rechaza (no es una miniatura o viene sin comprimir).
  var MAX_BYTES = 400 * 1024;

  function hoja_(ss) { return ss.getSheetByName(HOJAS.FOTOS); }

  /** Fila (1-based) de la foto de (claseId, alumnoId), o -1 si no hay. */
  function fila_(sh, claseId, alumnoId) {
    var datos = sh.getDataRange().getValues();
    for (var i = 1; i < datos.length; i++) {
      if (datos[i][0] === claseId && datos[i][1] === alumnoId) return i + 1;
    }
    return -1;
  }

  /** Convierte una respuesta de descarga OK en data-URI (base64), o null. */
  function respADataUrl_(resp) {
    if (!resp || resp.getResponseCode() !== 200) return null;
    var blob = resp.getBlob();
    var ct = String(blob.getContentType() || '');
    if (ct.indexOf('image/') !== 0) ct = 'image/jpeg';
    return 'data:' + ct + ';base64,' + Utilities.base64Encode(blob.getBytes());
  }

  function guardar_(ss, claseId, alumnoId, dataUrl) {
    if (!claseId || !alumnoId) throw new Error('Faltan datos del alumno/a.');
    // El blob se prepara (y valida) FUERA del lock: no toca la hoja.
    var blob = blobDeDataUrl_(dataUrl, claseId + '_' + alumnoId, MAX_BYTES,
      'La imagen es demasiado grande. Elige una foto más ligera.');
    return conLockUsuario_(function () {
      var sh = hoja_(ss);
      var f = fila_(sh, claseId, alumnoId);
      // Alta con la API de Drive (respeta drive.file). El archivo nace privado,
      // dentro de la carpeta de la app, y solo la app puede leerlo (lo creó ella).
      var creado = Drive.Files.create({
        name: blob.getName(), // lleva la extensión real (.webp/.jpg/.png) según el tipo subido
        parents: [carpetaDrive_('fotosFolderId', CONFIG.NOMBRE_APP + ' — Fotos')],
        description: 'Evaluanda — foto de alumnado (uso docente interno).'
      }, blob);
      var fileId = creado.id;
      if (f > 0) {
        var previo = sh.getRange(f, 3).getValue();
        sh.getRange(f, 3, 1, 2).setValues([[fileId, new Date().toISOString()]]);
        papelearDrive_(previo); // el archivo anterior, a la papelera (ya escrito el nuevo)
      } else {
        sh.appendRow([claseId, alumnoId, fileId, new Date().toISOString()]);
      }
      return { ok: true };
    }, 'Guardar la foto');
  }

  function getDeClase_(ss, claseId) {
    var out = {};
    if (!claseId) return out;
    var datos = hoja_(ss).getDataRange().getValues();
    // Se reúnen las descargas del grupo y se piden TODAS EN PARALELO con
    // fetchAll (un viaje), en vez de una tras otra: la primera apertura de un
    // grupo con muchas fotos pasa de varios segundos a ~una descarga.
    var filas = datos.slice(1).filter(function (f) { return f[1] && f[2]; }), vistos = {};
    var elegidas = filas.filter(function (f) { return f[0] === claseId && (vistos[f[1]] = true); });
    // Sin foto aquí: la de otro grupo suyo (optativas). Solo se leen los grupos si hay otras fotos.
    if (elegidas.length < filas.length) {
      var idsDe = {};
      Clases.listar_(ss).forEach(function (c) { idsDe[c.claseId] = c.ids; });
      var aqui = idsDe[claseId] || [];
      filas.forEach(function (f) {
        if (vistos[f[1]] || !idsDe[f[0]] || aqui.indexOf(f[1]) < 0) return;
        vistos[f[1]] = true; elegidas.push(f);
      });
    }
    var token = ScriptApp.getOAuthToken();
    var peticiones = elegidas.map(function (f) {
      return { url: urlMediaDrive_(f[2]), headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true };
    });
    if (!peticiones.length) return out;
    var respuestas;
    try { respuestas = UrlFetchApp.fetchAll(peticiones); }
    catch (e) { return out; } // si falla el lote, se muestran iniciales
    for (var j = 0; j < respuestas.length; j++) {
      try {
        var d = respADataUrl_(respuestas[j]);
        var de = elegidas[j][0], alId = elegidas[j][1];
        if (d && de === claseId) out[alId] = d;
        else if (d) (out.ajenas || (out.ajenas = {}))[alId] = { de: de, foto: d };
      } catch (e2) { /* esa foto se omite (mostrará iniciales) */ }
    }
    return out;
  }

  function borrar_(ss, claseId, alumnoId) {
    if (!claseId || !alumnoId) return { ok: true };
    return conLockUsuario_(function () {
      var sh = hoja_(ss);
      var f = fila_(sh, claseId, alumnoId);
      if (f < 0) return { ok: true };
      var fileId = sh.getRange(f, 3).getValue();
      sh.deleteRow(f);
      papelearDrive_(fileId);
      return { ok: true };
    }, 'Borrar la foto');
  }

  function borrarDeClase_(ss, claseId) {
    if (!claseId) return { ok: true };
    return conLockUsuario_(function () {
      var sh = hoja_(ss);
      var datos = sh.getDataRange().getValues();
      // De abajo arriba: borrar filas no descoloca los índices de las de arriba.
      for (var i = datos.length - 1; i >= 1; i--) {
        if (datos[i][0] !== claseId) continue;
        papelearDrive_(datos[i][2]);
        sh.deleteRow(i + 1);
      }
      return { ok: true };
    }, 'Borrar las fotos del grupo');
  }

  return {
    guardar_: guardar_, getDeClase_: getDeClase_,
    borrar_: borrar_, borrarDeClase_: borrarDeClase_
  };
})();
