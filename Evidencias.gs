/**
 * Evidencias: una foto (opcional) asociada a una CELDA de la rejilla —el trabajo
 * de un alumno/a en una actividad (columna) concreta de una unidad—, pensada
 * como PRUEBA a la hora de calificar (p. ej. una foto de un trabajo de Plástica).
 *
 * PRIVACIDAD (LOPD/RGPD). Igual que las fotos del alumnado (ver Fotos.gs):
 *   - Se guardan en el Drive DEL PROPIO PROFE, en una carpeta PRIVADA. El scope
 *     es 'drive.file' (la app solo ve lo que ella crea), así que nacen privadas y
 *     nunca se comparten.
 *   - NO se usan enlaces públicos: para mostrarlas, el servidor lee los bytes y
 *     los devuelve al cliente como data-URI (base64), solo al profe autenticado.
 *   - La imagen se comprime en el NAVEGADOR (canvas → JPEG) antes de subir:
 *     minimización de datos (no se guarda más resolución de la necesaria).
 *
 * En la hoja '_evidencias' solo va el ENLACE (fileId), indexado por la CELDA
 * exacta a la que pertenece: (unidadId, actividadId, alumnoId).
 *
 * A diferencia de las fotos del alumnado, la evidencia se carga BAJO DEMANDA (al
 * abrir la celda), no todas de golpe: al abrir la unidad solo viaja un índice
 * ligero de QUÉ celdas tienen evidencia (sin bytes), y la imagen se pide al tocar.
 *
 * Funciones públicas (sin guion bajo) = invocables desde el frontend.
 */

/** Guarda (o reemplaza) la evidencia de una celda. dataUrl: "data:image/…;base64,…". */
function guardarEvidencia(unidadId, actividadId, alumnoId, dataUrl) {
  return Evidencias.guardar_(abrirCuaderno_(), unidadId, actividadId, alumnoId, dataUrl);
}

/** Devuelve la evidencia de una celda como data-URI (bytes), o null si no hay. */
function getEvidencia(unidadId, actividadId, alumnoId) {
  return Evidencias.get_(abrirCuaderno_(), unidadId, actividadId, alumnoId);
}

/** Borra la evidencia de una celda (papelera del archivo + fila del índice). */
function borrarEvidencia(unidadId, actividadId, alumnoId) {
  return Evidencias.borrar_(abrirCuaderno_(), unidadId, actividadId, alumnoId);
}


var Evidencias = (function () {

  // A diferencia de las miniaturas del alumnado (~5-15 KB), la evidencia quiere
  // legibilidad, así que se permite un tope mayor. El cliente ya comprime a
  // ~1600px antes de subir; esto es solo una red defensiva.
  var MAX_BYTES = 3 * 1024 * 1024;

  function hoja_(ss) { return ss.getSheetByName(HOJAS.EVIDENCIAS); }

  /** Fila (1-based) de la evidencia de (unidad, actividad, alumno), o -1. */
  function fila_(sh, unidadId, actividadId, alumnoId) {
    var datos = sh.getDataRange().getValues();
    for (var i = 1; i < datos.length; i++) {
      if (datos[i][0] === unidadId && datos[i][1] === actividadId && datos[i][2] === alumnoId) {
        return i + 1;
      }
    }
    return -1;
  }

  function guardar_(ss, unidadId, actividadId, alumnoId, dataUrl) {
    if (!unidadId || !actividadId || !alumnoId) throw new Error('Faltan datos de la celda.');
    // El blob se prepara (y valida) FUERA del lock: no toca la hoja.
    var blob = blobDeDataUrl_(dataUrl, unidadId + '_' + actividadId + '_' + alumnoId, MAX_BYTES,
      'La imagen es demasiado grande. Elige una foto más ligera.');
    return conLockUsuario_(function () {
      var sh = hoja_(ss);
      var f = fila_(sh, unidadId, actividadId, alumnoId);
      // Alta con la API de Drive (respeta drive.file). El archivo nace privado,
      // dentro de la carpeta de la app, y solo la app puede leerlo (lo creó ella).
      var creado = Drive.Files.create({
        name: blob.getName(), // lleva la extensión real (.webp/.jpg/.png) según el tipo subido
        parents: [carpetaDrive_('evidenciasFolderId', CONFIG.NOMBRE_APP + ' — Evidencias')],
        description: 'Evaluanda — evidencia de evaluación (uso docente interno).'
      }, blob);
      var fileId = creado.id;
      if (f > 0) {
        var previo = sh.getRange(f, 4).getValue();
        sh.getRange(f, 4, 1, 2).setValues([[fileId, new Date().toISOString()]]);
        papelearDrive_(previo); // el archivo anterior, a la papelera (ya escrito el nuevo)
      } else {
        sh.appendRow([unidadId, actividadId, alumnoId, fileId, new Date().toISOString()]);
      }
      return { ok: true };
    }, 'Guardar la evidencia');
  }

  function get_(ss, unidadId, actividadId, alumnoId) {
    if (!unidadId || !actividadId || !alumnoId) return null;
    var sh = hoja_(ss);
    var f = fila_(sh, unidadId, actividadId, alumnoId);
    if (f < 0) return null;
    var fileId = sh.getRange(f, 4).getValue();
    if (!fileId) return null;
    var resp;
    try {
      resp = UrlFetchApp.fetch(urlMediaDrive_(fileId), {
        headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
        muteHttpExceptions: true
      });
    } catch (e) { return null; }
    if (!resp || resp.getResponseCode() !== 200) return null;
    var blob = resp.getBlob();
    var ct = String(blob.getContentType() || '');
    if (ct.indexOf('image/') !== 0) ct = 'image/jpeg';
    return 'data:' + ct + ';base64,' + Utilities.base64Encode(blob.getBytes());
  }

  function borrar_(ss, unidadId, actividadId, alumnoId) {
    if (!unidadId || !actividadId || !alumnoId) return { ok: true };
    return conLockUsuario_(function () {
      var sh = hoja_(ss);
      var f = fila_(sh, unidadId, actividadId, alumnoId);
      if (f < 0) return { ok: true };
      var fileId = sh.getRange(f, 4).getValue();
      sh.deleteRow(f);
      papelearDrive_(fileId);
      return { ok: true };
    }, 'Borrar la evidencia');
  }

  /**
   * Índice LIGERO (sin bytes) de qué celdas de una unidad tienen evidencia:
   *   { actividadId: { alumnoId: 1 } }
   * Lo consume la rejilla al abrir la unidad para señalar las celdas con prueba
   * sin descargar ninguna imagen (esas se piden al tocar la celda).
   */
  /** La hoja entera (una lectura; getClaseSinConexion la reparte entre unidades). */
  function datos_(ss) { return hoja_(ss).getDataRange().getValues(); }
  function indiceUnidad_(ss, unidadId, valores) {
    var out = {};
    if (!unidadId) return out;
    var datos = valores || datos_(ss);
    for (var i = 1; i < datos.length; i++) {
      if (datos[i][0] !== unidadId || !datos[i][3]) continue;
      var actId = datos[i][1], alId = datos[i][2];
      (out[actId] || (out[actId] = {}))[alId] = 1;
    }
    return out;
  }

  /** Filas crudas de la evidencia de una unidad (para guardarlas en la papelera). */
  function filasDeUnidad_(ss, unidadId) {
    var datos = hoja_(ss).getDataRange().getValues(), out = [];
    for (var i = 1; i < datos.length; i++) {
      if (datos[i][0] === unidadId && datos[i][3]) out.push(datos[i]);
    }
    return out;
  }

  /** Filas crudas de la evidencia de una actividad (para guardarlas en la papelera). */
  function filasDeActividad_(ss, actividadId) {
    var datos = hoja_(ss).getDataRange().getValues(), out = [];
    for (var i = 1; i < datos.length; i++) {
      if (datos[i][1] === actividadId && datos[i][3]) out.push(datos[i]);
    }
    return out;
  }

  /**
   * Quita del índice las filas de una unidad. NO manda los archivos de Drive a la
   * papelera: mientras el borrado esté en la papelera de la app (30 días), los
   * archivos siguen vivos para poder RESTAURAR la celda; solo se purgan cuando la
   * papelera los descarta (ver Papelera.gs). De abajo arriba (no descoloca).
   */
  function quitarUnidad_(ss, unidadId) {
    var sh = hoja_(ss);
    var datos = sh.getDataRange().getValues(), filas = [];
    for (var i = 1; i < datos.length; i++) if (datos[i][0] === unidadId) filas.push(i + 1);
    Datos.borrarFilas_(sh, filas);
  }

  /** Quita del índice las filas de una actividad (sin tocar Drive; ver quitarUnidad_). */
  function quitarActividad_(ss, actividadId) {
    var sh = hoja_(ss);
    var datos = sh.getDataRange().getValues(), filas = [];
    for (var i = 1; i < datos.length; i++) if (datos[i][1] === actividadId) filas.push(i + 1);
    Datos.borrarFilas_(sh, filas);
  }

  /**
   * Copia las fotos de evidencia de unas actividades a sus copias de `unidadId`
   * (mapa {actividadOrigen: actividadNueva}), duplicando cada archivo en Drive.
   * Una foto que ya no se pueda copiar se salta (no rompe el traspaso).
   */
  function copiarActividades_(ss, unidadId, mapa) {
    var sh = hoja_(ss), datos = sh.getDataRange().getValues(), nuevas = [], carpeta = null;
    for (var i = 1; i < datos.length; i++) {
      var f = datos[i], nuevo = mapa[f[1]];
      if (!nuevo || !f[3]) continue;
      try {
        carpeta = carpeta || carpetaDrive_('evidenciasFolderId', CONFIG.NOMBRE_APP + ' — Evidencias');
        var copia = Drive.Files.copy({ name: unidadId + '_' + nuevo + '_' + f[2], parents: [carpeta] }, f[3]);
        nuevas.push([unidadId, nuevo, f[2], copia.id, f[4] || new Date().toISOString()]);
      } catch (e) { Logger.log('Evidencias: no se pudo copiar ' + f[3] + ': ' + e); }
    }
    if (nuevas.length) sh.getRange(Datos.filaFinal_(sh, nuevas.length), 1, nuevas.length, 5).setValues(nuevas);
  }

  /**
   * Manda a la papelera de Drive los archivos de unas filas de evidencia. Lo usa
   * la papelera de la app al PURGAR/VACIAR (cuando el borrado ya no es
   * restaurable): así no quedan imágenes huérfanas en el Drive del profe. Nunca
   * rompe si un archivo ya no existe.
   */
  function papelearArchivosDe_(filas) {
    (filas || []).forEach(function (r) { papelearDrive_(r && r[3]); });
  }

  return {
    guardar_: guardar_, get_: get_, borrar_: borrar_,
    indiceUnidad_: indiceUnidad_, datos_: datos_,
    filasDeUnidad_: filasDeUnidad_, filasDeActividad_: filasDeActividad_,
    quitarUnidad_: quitarUnidad_, quitarActividad_: quitarActividad_, copiarActividades_: copiarActividades_,
    papelearArchivosDe_: papelearArchivosDe_
  };
})();
