/**
 * Imágenes de sesión (Planificador): fotos que el profe adjunta DENTRO de la
 * descripción de una sesión, incrustadas en el editor de texto enriquecido.
 *
 * DOS clases de imagen, con dos comportamientos distintos:
 *   - De DRIVE (subidas por el profe): PRIVADAS. Se guardan en su Drive (scope
 *     'drive.file', igual que las fotos del alumnado y las evidencias) y en la
 *     descripción solo queda una marca ligera <img data-drive="fileId"> (nunca
 *     el base64, para no engordar la celda). Se resuelven a bytes (data-URI)
 *     solo al ABRIR la sesión y al exportar el PDF; NO viajan al compartir la
 *     programación con un compañero (se limpian en PlanCompartido).
 *   - Por URL (pegadas de Internet): <img src="https://…"> viaja tal cual y se
 *     ve en todas partes (es solo un enlace, no ocupa Drive). No pasa por aquí.
 *
 * A diferencia de Fotos/Evidencias, NO hay hoja índice: el fileId vive en la
 * propia descripción (col. 3 de '_planner'), su único registro. El ciclo de vida
 * se ata a la sesión: al quitar una imagen del texto o borrar la sesión, su
 * archivo va a la papelera (lo segundo, al PURGAR la papelera —no al borrar—,
 * para poder restaurar la sesión con sus imágenes; ver Papelera.gs); al duplicar,
 * se copia para que cada sesión sea dueña de los suyos.
 *
 * PRIVACIDAD y PERMISOS: idénticos a Fotos.gs/Evidencias.gs (API de Drive, no
 * DriveApp, para respetar 'drive.file'; nunca enlaces públicos; el navegador
 * comprime antes de subir → minimización de datos).
 *
 * Funciones públicas (sin guion bajo) = invocables desde el frontend.
 */

/** Sube una imagen de sesión al Drive del profe. dataUrl: "data:image/…;base64,…". Devuelve { ok, fileId }. */
function subirImagenSesion(dataUrl) { return Imagenes.subir_(dataUrl); }

/** Resuelve fileIds de imágenes de sesión a data-URI (bytes), en un solo lote: { fileId: dataUrl }. */
function getImagenesSesion(fileIds) { return Imagenes.get_(fileIds); }

/** Manda a la papelera de Drive unas imágenes de sesión (quitadas del texto o de una sesión abandonada). */
function borrarImagenesSesion(fileIds) { return Imagenes.papelear_(fileIds); }


// ---------- Drive privado de la app (compartido por Fotos, Evidencias, Imágenes y Respaldo) ----------
// Siempre con la API de Drive (servicio avanzado) y NO con DriveApp: DriveApp
// exige el scope amplio 'drive' (todo el Drive); la API respeta 'drive.file'
// (solo lo que crea la app), y el resto del Drive del profe le sigue siendo invisible.

var _carpetasDriveMemo = {}; // clave de propiedad → id ya comprobado en ESTA ejecución

/**
 * Id de una carpeta PRIVADA de la app en el Drive del profe. Perezosa: se crea
 * la primera vez y su id se recuerda en la propiedad de usuario `clave`; si se
 * borró, se recrea (ante otro fallo, lanza). La comprobación (un viaje a Drive) se hace una vez por
 * ejecución, no en cada archivo que se sube o se copia. Lanza si no puede crearla.
 */
function carpetaDrive_(clave, nombre, props) {
  if (_carpetasDriveMemo[clave]) return _carpetasDriveMemo[clave];
  props = props || PropertiesService.getUserProperties();
  var id = props.getProperty(clave);
  if (id) {
    try {
      var meta = Drive.Files.get(id, { fields: 'id,trashed' });
      if (meta && !meta.trashed) return (_carpetasDriveMemo[clave] = id);
    } catch (e) { // borrada o sin permiso sobre ella: otra. Un fallo pasajero no crea carpetas repetidas
      if (!noEncontrado_(e) && !/granted|permission|permiso/i.test(String(e))) throw e;
    }
  }
  var nueva = Drive.Files.create({ name: nombre, mimeType: 'application/vnd.google-apps.folder' });
  props.setProperty(clave, nueva.id);
  return (_carpetasDriveMemo[clave] = nueva.id);
}

/**
 * Convierte una data-URI de imagen en un Blob, validando tipo y tamaño (tope
 * `maxBytes`). `grande`: texto del error si se pasa del tope.
 */
function blobDeDataUrl_(dataUrl, nombre, maxBytes, grande) {
  var m = /^data:([^;,]+);base64,(.*)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('Formato de imagen no válido.');
  var mime = m[1];
  if (mime.indexOf('image/') !== 0) throw new Error('El archivo debe ser una imagen.');
  var bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > maxBytes) throw new Error(grande || 'La imagen es demasiado grande. Elige una más ligera.');
  var ext = mime === 'image/png' ? '.png' : (mime === 'image/webp' ? '.webp' : '.jpg');
  return Utilities.newBlob(bytes, mime, nombre + ext);
}

/** URL de descarga (bytes) de un archivo de Drive. */
function urlMediaDrive_(fileId) {
  return 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?alt=media';
}

/** Manda un archivo a la papelera de Drive, sin romper si ya no existe. */
function papelearDrive_(fileId) {
  if (!fileId) return;
  try { Drive.Files.update({ trashed: true }, fileId); } catch (e) { /* ya no está */ }
}


var Imagenes = (function () {

  // El cliente ya comprime a ~1600px antes de subir; esto es solo una red
  // defensiva (una imagen de sesión quiere legibilidad, como una evidencia).
  var MAX_BYTES = 3 * 1024 * 1024;

  var DESCRIPCION_ARCHIVO = 'Evaluanda — imagen de una sesión del planificador (uso docente interno).';

  /**
   * Carpeta privada de las imágenes de las sesiones (separada de las de
   * fotos/evidencias para gestionarla —y borrarla— por su cuenta).
   */
  function carpetaImagenes_() {
    return carpetaDrive_('imgSesionesFolderId', CONFIG.NOMBRE_APP + ' — Imágenes de sesiones');
  }

  /** fileIds de Drive presentes en una descripción (marcas <img data-drive="…">). */
  function idsDeDescripcion_(html) {
    var out = [], re = /data-drive="([\w-]{6,})"/g, m;
    while ((m = re.exec(String(html || '')))) if (out.indexOf(m[1]) < 0) out.push(m[1]);
    return out;
  }

  /** Descarga los bytes de un archivo de Drive como Blob (o null si falla). */
  function blobDeFile_(fileId) {
    if (!fileId) return null;
    var resp;
    try {
      resp = UrlFetchApp.fetch(urlMediaDrive_(fileId), {
        headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
        muteHttpExceptions: true
      });
    } catch (e) { return null; }
    if (!resp || resp.getResponseCode() !== 200) return null;
    return resp.getBlob();
  }

  function subir_(dataUrl) {
    var blob = blobDeDataUrl_(dataUrl, 'sesion_' + Date.now(), MAX_BYTES);
    // El archivo nace privado, dentro de la carpeta de la app, y solo la app
    // puede leerlo (lo creó ella): scope 'drive.file'.
    var creado = Drive.Files.create({
      name: blob.getName(), // lleva la extensión real (.webp/.jpg/.png) según el tipo subido
      parents: [carpetaImagenes_()],
      description: DESCRIPCION_ARCHIVO
    }, blob);
    return { ok: true, fileId: creado.id };
  }

  function get_(fileIds) {
    var out = {};
    var ids = (Array.isArray(fileIds) ? fileIds : (fileIds ? [fileIds] : []))
      .filter(function (x) { return !!x; });
    if (!ids.length) return out;
    // Todas las descargas EN PARALELO con fetchAll (un viaje), como las fotos de
    // un grupo: abrir una sesión con varias imágenes cuesta una sola ronda.
    var token = ScriptApp.getOAuthToken();
    var peticiones = ids.map(function (id) {
      return { url: urlMediaDrive_(id), headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true };
    });
    var respuestas;
    try { respuestas = UrlFetchApp.fetchAll(peticiones); }
    catch (e) { return out; } // si falla el lote, la sesión se abre sin imágenes
    for (var j = 0; j < respuestas.length; j++) {
      try {
        var r = respuestas[j];
        if (!r || r.getResponseCode() !== 200) continue;
        var blob = r.getBlob();
        var ct = String(blob.getContentType() || '');
        if (ct.indexOf('image/') !== 0) ct = 'image/jpeg';
        out[ids[j]] = 'data:' + ct + ';base64,' + Utilities.base64Encode(blob.getBytes());
      } catch (e2) { /* esa imagen se omite */ }
    }
    return out;
  }

  function papelear_(fileIds) {
    var ids = Array.isArray(fileIds) ? fileIds : (fileIds ? [fileIds] : []);
    ids.forEach(function (id) { papelearDrive_(id); });
    return { ok: true };
  }

  /** Papelea los archivos de Drive referenciados en una o varias descripciones. */
  function papelearDeDescripciones_(htmls) {
    var arr = Array.isArray(htmls) ? htmls : [htmls];
    var ids = {};
    arr.forEach(function (h) { idsDeDescripcion_(h).forEach(function (id) { ids[id] = 1; }); });
    Object.keys(ids).forEach(function (id) { papelearDrive_(id); });
  }

  /** Papelea las imágenes que estaban en `antes` y ya no están en `despues` (al editar). */
  function papelearHuerfanas_(antes, despues) {
    var vivos = idsDeDescripcion_(despues);
    idsDeDescripcion_(antes).forEach(function (id) {
      if (vivos.indexOf(id) < 0) papelearDrive_(id);
    });
  }

  /**
   * Copia (a archivos nuevos del profe) las imágenes de Drive de una descripción y
   * devuelve el HTML con los data-drive reapuntados a las copias. Para DUPLICAR una
   * sesión: así cada copia es dueña de sus imágenes y borrar una no afecta a la
   * otra. Si una copia falla, esa <img> se quita del duplicado (nunca comparte
   * archivo con el original).
   */
  function duplicarEnHtml_(html) {
    var s = String(html || '');
    var ids = idsDeDescripcion_(s);
    if (!ids.length) return s;
    var carp = carpetaImagenes_();
    ids.forEach(function (id) {
      var blob = blobDeFile_(id);
      if (blob) {
        try {
          var copia = Drive.Files.create({
            name: 'sesion_' + Date.now() + '_copia', parents: [carp], description: DESCRIPCION_ARCHIVO
          }, blob);
          s = s.split('data-drive="' + id + '"').join('data-drive="' + copia.id + '"');
          return;
        } catch (e) { /* cae a quitar la imagen abajo */ }
      }
      // No se pudo copiar: se quita esa <img> del duplicado (evita compartir archivo).
      s = s.replace(new RegExp('<img\\b[^>]*\\bdata-drive="' + id + '"[^>]*>', 'gi'), '');
    });
    return s;
  }

  /** Blob de una imagen (de Drive por fileId, o de una URL https) para incrustarla en el PDF. */
  function blobParaPdf_(bloque) {
    if (!bloque) return null;
    if (bloque.fileId) return blobDeFile_(bloque.fileId);
    var url = String(bloque.url || '');
    if (!/^https:\/\//i.test(url)) return null;
    try {
      var resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
      if (!resp || resp.getResponseCode() !== 200) return null;
      var blob = resp.getBlob();
      if (String(blob.getContentType() || '').indexOf('image/') !== 0) return null;
      return blob;
    } catch (e) { return null; }
  }

  return {
    subir_: subir_, get_: get_, papelear_: papelear_,
    papelearHuerfanas_: papelearHuerfanas_, papelearDeDescripciones_: papelearDeDescripciones_,
    duplicarEnHtml_: duplicarEnHtml_, blobParaPdf_: blobParaPdf_
  };
})();
