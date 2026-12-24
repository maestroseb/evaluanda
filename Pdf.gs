/**
 * Generación de PDF con Google Docs.
 *
 * El conversor HTML→PDF de Apps Script descarta los rellenos de color, así que
 * para conseguir las bandas de color (estilo Planboard) usamos un Google Doc
 * con celdas de tabla con color de fondo nativo —que sí se exportan a PDF y
 * paginan solas—. Se reutiliza un único Doc «borrador» por profesor (se limpia
 * y reescribe) y se exporta por la URL de descarga de Docs.
 *
 * El cliente envía un `payload` con la estructura ya resuelta (colores, textos),
 * de modo que este módulo solo maqueta. Pensado para reutilizarse en informes.
 *
 * Solo necesita el scope documents (crear/editar el Doc) + drive.file (que ya
 * usa la app); NO usa el permiso amplio de Drive ni la Drive API REST.
 */
function generarPdfDoc(payload, nombre) {
  exigirPermisosPdf_();
  return Pdf.generarDoc_(payload || {}, nombre);
}

var Pdf = (function () {
  var BLANCO = '#ffffff';

  function san_(n) {
    return String(n || 'planificacion').replace(/[^\p{L}\p{N} .\-]/gu, '_').slice(0, 90);
  }

  /** Estilo de un párrafo (color, negrita, cursiva, tamaño, alineación, espaciado). */
  function styleP_(p, o) {
    o = o || {};
    var t = p.editAsText();
    if (o.color) t.setForegroundColor(o.color);
    if (o.hi) t.setBackgroundColor(o.hi); // resaltado del texto (highlight)
    if (o.bold != null) t.setBold(o.bold);
    if (o.italic) t.setItalic(true);
    if (o.size) t.setFontSize(o.size);
    if (o.align) p.setAlignment(o.align);
    p.setSpacingBefore(o.sb != null ? o.sb : 0).setSpacingAfter(o.sa != null ? o.sa : 0);
    return p;
  }

  /** Id del PDF con ese nombre en la carpeta (creado por la app), o '' si no hay. */
  function pdfEnCarpeta_(folderId, nombreArchivo) {
    var q = "name = '" + nombreArchivo.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "' and '" +
      folderId + "' in parents and trashed = false";
    var r = Drive.Files.list({ q: q, fields: 'files(id)', pageSize: 1 });
    return (r && r.files && r.files.length) ? r.files[0].id : '';
  }

  /**
   * Guarda un PDF (Blob) como `nombre`.pdf en la carpeta; con `reemplazar`, si ya
   * hay uno con ese nombre se sustituye su contenido (conserva enlace y permisos).
   * Servicio avanzado de Drive (no DriveApp): basta el scope drive.file sobre la
   * carpeta creada por la app. Con reintento por si Drive da un error transitorio.
   */
  function guardarEnCarpeta_(pdfBlob, nombre, folderId, reemplazar) {
    pdfBlob.setName(nombre + '.pdf');
    var file = null, ultErrD = '';
    for (var iD = 0; iD < 3 && !file; iD++) {
      if (iD) Utilities.sleep(700 * iD);
      try {
        var previo = reemplazar ? pdfEnCarpeta_(folderId, nombre + '.pdf') : '';
        file = previo
          ? Drive.Files.update({}, previo, pdfBlob, { fields: 'id,webViewLink' })
          : Drive.Files.create({ name: nombre + '.pdf', parents: [folderId] }, pdfBlob, { fields: 'id,webViewLink' });
      } catch (eD) { ultErrD = (eD && eD.message) || String(eD); }
    }
    if (!file) return { ok: false, error: 'drive: ' + ultErrD };
    return { ok: true, fileId: file.id, url: file.webViewLink || '', nombre: nombre + '.pdf' };
  }

  /** Reescribe el Doc «borrador» con el contenido del payload y lo guarda. Devuelve su id. */
  function pintarDoc_(payload) {
    // Un único Doc «borrador» reutilizable por profesor: así no hay que borrar
    // un temporal en cada exportación (borrar exigiría el permiso amplio de
    // Drive). Se limpia y se reescribe.
    var doc = docBorrador_();
    var body = doc.getBody().clear();
    body.setMarginTop(26).setMarginBottom(26).setMarginLeft(30).setMarginRight(30);
    // La rejilla decide su orientación («auto») y anchos según su contenido.
    var maq = payload.tipo === 'rejilla' ? maquetaRejilla_(payload) : null;
    // Sesión: una tabla alumno × materia por grupo; apaisado si alguna lo pide.
    var maqs = payload.tipo === 'sesion' ? (payload.grupos || []).map(function (g) { return g.tabla ? maquetaRejilla_(g.tabla) : null; }) : null;
    var apaisado = maqs ? maqs.some(function (m) { return m && m.orientacion === 'landscape'; })
      : (maq ? maq.orientacion : payload.orientacion) === 'landscape';
    // Orientación explícita cada vez (el Doc se reutiliza): A4 vertical/apaisado.
    if (apaisado) { body.setPageWidth(842).setPageHeight(595); }
    else { body.setPageWidth(595).setPageHeight(842); }
    // El Doc «borrador» se reutiliza: se quitan encabezado/pie de una generación
    // anterior (el informe individual pone los suyos; el planificador, ninguno).
    try { var hPrev = doc.getHeader(); if (hPrev) hPrev.removeFromParent(); } catch (eHd) {}
    try { var fPrev = doc.getFooter(); if (fPrev) fPrev.removeFromParent(); } catch (eFt) {}
    // Se quita el párrafo vacío inicial para no dejar un hueco arriba.
    var vacio = body.getChild(0);
    if (payload.tipo === 'informe' || payload.tipo === 'ficha' || payload.tipo === 'clase') {
      encabezadoPie_(doc, payload); // fecha + docente arriba, «Evaluanda» abajo
      if (payload.tipo === 'ficha') ficha_(body, payload);
      else if (payload.tipo === 'clase') clase_(body, payload);
      else informe_(body, payload);
    } else {
      styleP_(body.appendParagraph(payload.titulo || ''), { bold: true, size: 18, color: '#111111', sa: 2 });
      if (payload.meta) styleP_(body.appendParagraph(payload.meta), { size: 10, color: '#6b7280', sa: 6 });
      body.appendHorizontalRule();
      avisos_(body, payload.avisos || []);
      if (payload.tipo === 'semana') semana_(body, payload);
      else if (payload.tipo === 'unidades') unidades_(body, payload.unidades || []);
      else if (payload.tipo === 'diversidad') diversidad_(body, payload);
      else if (payload.tipo === 'rejilla') rejilla_(body, payload, maq);
      else if (payload.tipo === 'sesion') sesion_(body, payload, maqs);
      else dia_(body, payload.tarjetas || []);
      body.editAsText().setFontFamily('Arial'); // si no, el PDF salía con una serif
    }
    try {
      if (vacio.getType() === DocumentApp.ElementType.PARAGRAPH && vacio.asParagraph().getText() === '') {
        body.removeChild(vacio);
      }
    } catch (e0) {}
    var id = doc.getId();
    doc.saveAndClose();
    return id;
  }

  /**
   * Export por la URL de descarga de Google Docs/Sheets (la del menú «Descargar
   * como»): va con el token del usuario y NO usa la Drive API REST (no hay que
   * habilitarla) ni DriveApp.getFileById (que exige el permiso amplio de Drive).
   * Basta con documents/spreadsheets + drive.file sobre el propio archivo.
   * `ctEsperado`: trozo que debe traer el Content-Type de la respuesta ('pdf', 'sheet').
   *
   * Al generar muchos seguidos (bloque), la exportación devuelve a veces un error
   * transitorio (throttling): se reintenta con espera creciente antes de darla por
   * fallida, para que no caiga ningún informe por un tropiezo.
   */
  function exportarUrl_(url, ctEsperado) {
    var ultErr = '';
    for (var it = 0; it < 4; it++) {
      if (it) Utilities.sleep(600 * it); // 0, 600, 1200, 1800 ms
      try {
        var resp = UrlFetchApp.fetch(url,
          { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
            muteHttpExceptions: true, followRedirects: true });
        var ct = String(resp.getHeaders()['Content-Type'] || resp.getHeaders()['content-type'] || '');
        if (resp.getResponseCode() === 200 && ct.indexOf(ctEsperado) >= 0) return { blob: resp.getBlob() };
        ultErr = 'export ' + resp.getResponseCode() + ' ct=' + ct + ' ' + resp.getContentText().slice(0, 120);
      } catch (eF) { ultErr = 'fetch: ' + ((eF && eF.message) || String(eF)); }
    }
    return { blob: null, error: ultErr };
  }

  /**
   * Los «borradores» (Doc y hoja) son únicos por profesor: dos generaciones a la
   * vez se pisarían (contenido duplicado). Se serializan con un bloqueo por usuario.
   */
  function conBloqueo_(fn) {
    var lock;
    try { lock = tomarLockUsuario_('pdf/ocupado', 25000); }
    catch (eLock) { return { ok: false, error: 'pdf/ocupado: reintenta en un momento' }; }
    try { return fn(); } finally { lock.releaseLock(); }
  }

  /**
   * `folderId`: guarda el PDF en esa carpeta en vez de devolver sus bytes.
   * `reemplazar`: si ya hay uno con el mismo nombre, se sustituye su contenido
   * (mismo archivo: conserva su enlace y con quién está compartido).
   */
  function generarDoc_(payload, nombre, folderId, reemplazar) {
    nombre = san_(nombre);
    return conBloqueo_(function () { return generarDocBloqueado_(payload, nombre, folderId, reemplazar); });
  }
  function generarDocBloqueado_(payload, nombre, folderId, reemplazar) {
    var paso = 'crear';
    try {
      var id = pintarDoc_(payload);
      paso = 'export';
      var ex = exportarUrl_('https://docs.google.com/document/d/' + id + '/export?format=pdf', 'pdf'),
        pdfBlob = ex.blob;
      if (!pdfBlob) return { ok: false, error: ex.error || 'export sin PDF' };
      // Con carpeta (bloque de informes, «Guardar en Drive»): en vez de devolver
      // los bytes al cliente, el PDF se guarda en ella (guardarEnCarpeta_).
      if (folderId) { paso = 'drive'; return guardarEnCarpeta_(pdfBlob, nombre, folderId, reemplazar); }
      return { ok: true, b64: Utilities.base64Encode(pdfBlob.getBytes()), nombre: nombre + '.pdf' };
    } catch (e) {
      // El prefijo «pdf6/paso» confirma qué versión corre y en qué punto falló.
      return { ok: false, error: 'pdf6/' + paso + ': ' + ((e && e.message) || String(e)) };
    }
  }

  /**
   * Doc «borrador» reutilizable por profesor (id en las propiedades del usuario).
   * Reutilizarlo evita tener que borrar un temporal en cada exportación —borrar
   * exigiría el permiso amplio de Drive—. Si el guardado se perdió (el profe lo
   * borró), se crea de nuevo.
   */
  function docBorrador_() {
    var props = PropertiesService.getUserProperties();
    var id = props.getProperty('pdfBorradorId');
    if (id) {
      try { var d = DocumentApp.openById(id); d.getBody(); return d; } catch (e) {}
    }
    var doc = DocumentApp.create('Evaluanda — PDF (borrador, no borrar)');
    props.setProperty('pdfBorradorId', doc.getId());
    return doc;
  }

  /** Nombre válido de carpeta/archivo de Drive (sin barras ni saltos de línea). */
  function sanNombre_(n) {
    return String(n == null ? '' : n).replace(/[\\/\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  }

  /**
   * Crea (o reutiliza) la carpeta padre «Evaluanda — Informes» del profesor y, dentro,
   * una carpeta nueva para este lote. Devuelve el id y la URL de esa subcarpeta.
   * Usa el servicio avanzado de Drive: solo crea carpetas propias, así que basta con
   * el scope drive.file (no el permiso amplio de Drive).
   */
  function crearCarpetaLote_(nombreLote) {
    try {
      var parentId = carpetaDrive_('informesParentId', 'Evaluanda — Informes');
      var sub = Drive.Files.create(
        { name: sanNombre_(nombreLote) || 'Informes', mimeType: 'application/vnd.google-apps.folder', parents: [parentId] },
        null, { fields: 'id,webViewLink' });
      return { ok: true, folderId: sub.id, url: sub.webViewLink || ('https://drive.google.com/drive/folders/' + sub.id) };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  }

  /** Primer párrafo de una celda creada con texto (getChild(0) ya existe). */
  function pCelda_(cell) { return cell.getChild(0).asParagraph(); }

  function avisos_(body, avisos) {
    if (!avisos.length) return;
    var t = body.appendTable(); t.setBorderWidth(0);
    // Celda creada CON texto: así trae su párrafo (una celda vacía no lo tiene).
    var cell = t.appendTableRow().appendTableCell('No olvidar');
    cell.setBackgroundColor('#fff8e1')
      .setPaddingTop(7).setPaddingBottom(7).setPaddingLeft(11).setPaddingRight(11);
    styleP_(pCelda_(cell), { bold: true, size: 11, color: '#8a6d10' });
    avisos.forEach(function (av) {
      styleP_(cell.appendParagraph('• ' + (av.titulo || 'Aviso') + (av.texto ? ' — ' + av.texto : '')),
        { size: 11, color: '#7a5f10' });
    });
    styleP_(body.appendParagraph(''), { size: 6 });
  }

  /** Vista Día: una tarjeta por sesión con banda de color (título + hora) y descripción. */
  function dia_(body, tarjetas) {
    tarjetas.forEach(function (c) {
      var col = c.color || '#5b5bd6';
      var t = body.appendTable(); t.setBorderWidth(0);
      var row = t.appendTableRow();
      // La CLASE en grande y, debajo, el título de la sesión más pequeño.
      var principal = c.clase || c.titulo || 'Sin título';
      var secundario = c.clase ? c.titulo : '';
      var cA = row.appendTableCell(principal);
      var cB = row.appendTableCell(c.hora || ' ');
      cA.setBackgroundColor(col).setPaddingTop(7).setPaddingBottom(7).setPaddingLeft(12).setPaddingRight(6);
      cB.setBackgroundColor(col).setPaddingTop(7).setPaddingBottom(7).setPaddingLeft(6).setPaddingRight(12);
      styleP_(pCelda_(cA), { bold: true, size: 13, color: BLANCO });
      if (secundario) styleP_(cA.appendParagraph(secundario), { size: 10, color: BLANCO });
      styleP_(pCelda_(cB), { bold: true, size: 11, color: BLANCO, align: DocumentApp.HorizontalAlignment.RIGHT });
      try { t.setColumnWidth(1, 96); } catch (e) {}
      pintarRt_(body, c.bloques, c.desc, { size: 11, color: '#333333', sb: 4, imgMax: 340 });
      if (c.obs) styleP_(body.appendParagraph('Obs.: ' + c.obs),
        { bold: false, size: 10, color: '#666666', italic: true });
      styleP_(body.appendParagraph(''), { size: 6 });
    });
  }

  /**
   * Programación de unidades (vista Unidades): cada unidad con su cabecera
   * (nombre si van varias —cada una en página nueva—, materia, sesiones, fechas
   * y criterios programados) y sus sesiones como las tarjetas del Día.
   */
  function unidades_(body, unidades) {
    unidades.forEach(function (u, i) {
      if (i) body.appendPageBreak();
      if (unidades.length > 1) styleP_(body.appendParagraph(u.nombre || ''), { bold: true, size: 16, color: '#111111', sa: 2 });
      if (u.sub) styleP_(body.appendParagraph(u.sub), { size: 10, color: '#6b7280', sa: 4 });
      if (u.crit) styleP_(body.appendParagraph(u.crit), { size: 10, color: '#374151', sa: 10 });
      dia_(body, u.tarjetas || []);
    });
  }

  /**
   * Informe individual del alumno/a, sobrio y para la familia. El cliente manda
   * el payload ya resuelto (colores, notas formateadas) y qué secciones incluir
   * en `p.sec`. Solo se pinta una sección si está activada Y tiene contenido, así
   * el documento no queda con huecos en blanco. Secciones (en orden):
   *   - cabecera con la nota final;
   *   - notas por competencia (barras) — opcional;
   *   - criterios trabajados con su etiqueta de color según la nota;
   *   - comportamiento y actitud / recomendaciones / observaciones (texto tuyo).
   */
  function informe_(body, p) {
    var col = p.color || '#5b5bd6';
    var sec = p.sec || {};

    cabeceraInf_(body, p, col);

    // Indicadores (actividades superadas, media, rango y asistencia), como en la app.
    if (sec.estadisticas !== false) kpis_(body, p.kpis);
    // Lo que mejor lleva / A reforzar, en dos columnas.
    if (sec.crit !== false) mejorReforzar_(body, p.mejor, p.reforzar);

    // Notas por competencia. Si vienen como IMAGEN (p.imagenes con barras), se
    // pinta ahí (en el bloque de gráficos) y no se duplica la versión nativa (barra_).
    var hayImgBarras = (p.imagenes || []).some(function (g) { return g && g.barras; });
    if (sec.comp !== false && !hayImgBarras && (p.comps || []).length) {
      tituloInf_(body, 'Notas por competencia');
      p.comps.forEach(function (c) { barra_(body, c); });
    }

    // Gráficos del informe como imagen (notas por competencia, radar, evolución,
    // distribución).
    graficos_(body, p.imagenes);

    // Criterios trabajados: código + texto + etiqueta de color con la nota (el
    // «semáforo» de la app: verde/ámbar/rojo/gris). Es lo que pidió el claustro.
    if (sec.crit !== false && (p.crits || []).length) {
      tituloInf_(body, 'Criterios trabajados');
      tablaNotas_(body, p.crits);
    }

    // Criterios pendientes de evaluar (aplican al alumno/a pero aún sin nota).
    // DESACTIVADO por defecto: en un ciclo es normal repartir criterios entre
    // cursos, y una lista de «pendientes» puede malinterpretarse (por eso es
    // opt-in, se activa en el menú «Informes»).
    if (sec.pendientes && (p.pend || []).length) {
      tituloInf_(body, 'Criterios pendientes de evaluar (' + p.pend.length + ')');
      styleP_(body.appendParagraph(p.pend.join('   ·   ')), { size: 10, color: '#555555' });
    }

    // Comparación con la media de la clase (nota final y por competencia).
    vsClase_(body, p);

    // Actividades por unidad (una tabla por unidad, en vertical). La media de la
    // clase solo si está activada la comparación con la clase.
    if (sec.actividades !== false) actividades_(body, p.actividades, sec.vsclase !== false);
    // Seguimiento (tareas, faltas…): por serie, lo negativo con sus fechas y, con
    // varias unidades, su desglose. Ya viene resuelto del cliente.
    if (sec.seguimiento !== false) seguimiento_(body, p.seguimiento);

    // Bloques de texto que rellena el profe. Se pintan solo si vienen con texto.
    cajaTexto_(body, sec.comportamiento !== false, 'Comportamiento y actitud', p.comportamiento, true);
    cajaTexto_(body, sec.recomendaciones !== false, 'Recomendaciones y aspectos a mejorar', p.recomendaciones, true);
    cajaTexto_(body, sec.observaciones !== false, 'Observaciones', p.observaciones, true);
    // La fecha de generación y el docente van ahora en el encabezado de página, y
    // «Evaluanda» en el pie (encabezadoPie_), así que aquí no se repiten.
  }

  /**
   * Barra horizontal de un valor (nota por competencia, % de aprobados…): su
   * PROPIA mini-tabla de una fila [código | tramo a color | tramo gris | valor];
   * el ancho del tramo de color es `frac` del total (los rellenos de color y el
   * ancho de columna sí los exporta Docs). `det`: línea pequeña debajo.
   */
  function barra_(body, c) {
    var DER = DocumentApp.HorizontalAlignment.RIGHT, CEN = DocumentApp.VerticalAlignment.CENTER, GRIS_BARRA = '#e0e3ec';
    var COD_W = 64, NOTA_W = 56, ANCHO = 384;  // ancho total de la barra (pt)
    var frac = Math.max(0, Math.min(1, Number(c.frac) || 0));
    var fillW = Math.round(ANCHO * frac), emptyW = ANCHO - fillW;
    var colFill = c.color || '#9aa0b0', colEmpty = GRIS_BARRA;
    if (fillW < 1) { fillW = 1; colFill = GRIS_BARRA; }  // 0/nula: todo gris
    if (emptyW < 1) { emptyW = 1; colEmpty = colFill; }  // lleno: todo a color
    var t = body.appendTable(); t.setBorderWidth(0);
    var r = t.appendTableRow();
    var cCod = r.appendTableCell(c.cod || ''), cFill = r.appendTableCell(''), cEmpty = r.appendTableCell(''), cNota = r.appendTableCell(c.nota || '—');
    [cCod, cFill, cEmpty, cNota].forEach(function (x) { x.setVerticalAlignment(CEN); });
    cCod.setPaddingTop(2).setPaddingBottom(2).setPaddingLeft(0).setPaddingRight(6);
    cNota.setPaddingTop(2).setPaddingBottom(2).setPaddingLeft(6).setPaddingRight(0);
    [cFill, cEmpty].forEach(function (x) { x.setPaddingTop(0).setPaddingBottom(0).setPaddingLeft(0).setPaddingRight(0); });
    cFill.setBackgroundColor(colFill);
    cEmpty.setBackgroundColor(colEmpty);
    // Párrafos vacíos con fuente pequeña: dan a la banda su grosor (~11 pt).
    styleP_(pCelda_(cFill), { size: 9, color: colFill });
    styleP_(pCelda_(cEmpty), { size: 9, color: colEmpty });
    styleP_(pCelda_(cCod), { bold: true, size: 10, color: '#555555' });
    styleP_(pCelda_(cNota), { bold: true, size: 11, color: c.color || '#555555', align: DER });
    try { t.setColumnWidth(0, COD_W); t.setColumnWidth(1, fillW); t.setColumnWidth(2, emptyW); t.setColumnWidth(3, NOTA_W); } catch (e) {}
    if (c.det) styleP_(body.appendParagraph(c.det), { size: 8, color: '#8a8f9c', sb: 1 }).setIndentStart(COD_W);
    styleP_(body.appendParagraph(''), { size: 4 });  // separación entre barras
  }

  /**
   * Tabla [código | texto | etiqueta de color con la nota] (el «semáforo» de la
   * app: fondo suave del tramo y la nota en su color). Criterios trabajados del
   * informe; criterios y alumnado del informe de la clase.
   */
  function tablaNotas_(body, filas) {
    var CEN = DocumentApp.VerticalAlignment.CENTER;
    var ts = body.appendTable(); ts.setBorderWidth(0);
    filas.forEach(function (s) {
      var r = ts.appendTableRow();
      var a = r.appendTableCell(s.cod || ''), b2 = r.appendTableCell(s.texto || ''), c3 = r.appendTableCell(s.nota || '—');
      [a, b2, c3].forEach(function (x) { x.setVerticalAlignment(CEN); });
      a.setPaddingTop(3).setPaddingBottom(3).setPaddingLeft(0).setPaddingRight(6);
      b2.setPaddingTop(3).setPaddingBottom(3).setPaddingLeft(0).setPaddingRight(6);
      c3.setBackgroundColor(s.fondo || '#eef0f5').setPaddingTop(3).setPaddingBottom(3).setPaddingLeft(8).setPaddingRight(8);
      styleP_(pCelda_(a), { bold: true, size: 10, color: '#555555' });
      styleP_(pCelda_(b2), { size: 10, color: '#333333' });
      styleP_(pCelda_(c3), { bold: true, size: 11, color: s.color || '#4b5563', align: DocumentApp.HorizontalAlignment.CENTER });
    });
    // Se fija también el ancho de la columna del texto: sin ello Docs estira la
    // tabla a toda la página y la nota queda flotando en el margen derecho.
    var sinCod = !filas.some(function (s) { return s.cod; });
    try { ts.setColumnWidth(0, sinCod ? 1 : 70); ts.setColumnWidth(1, sinCod ? 484 : 415); ts.setColumnWidth(2, 50); } catch (e) {}
  }

  /**
   * Informe de la clase: % de aprobados de la asignatura (cabecera), indicadores,
   * % de aprobados por área/competencia/unidad, la distribución (imagen), los
   * criterios con más suspensos y quién está por debajo de 5. Datos ya resueltos
   * en el cliente (datosInformeClase_).
   */
  function clase_(body, p) {
    cabeceraInf_(body, p, p.color || '#5b5bd6');
    kpis_(body, p.kpis);
    (p.bloques || []).forEach(function (b) {
      tituloInf_(body, b.tit + ' · % de aprobados');
      b.filas.forEach(function (f) { barra_(body, f); });
      if (b.sin) styleP_(body.appendParagraph('Sin evaluar aún: ' + b.sin), { size: 9, color: '#8a8f9c' });
    });
    graficos_(body, p.imagenes);
    if ((p.crits || []).length) { tituloInf_(body, 'Criterios con más suspensos · % de aprobados'); tablaNotas_(body, p.crits); }
    if ((p.bajo || []).length) { tituloInf_(body, 'Por debajo de 5 (' + p.bajo.length + ')'); tablaNotas_(body, p.bajo); }
  }

  /**
   * Sesión de evaluación: por grupo, % de aprobados por materia, reparto de
   * suspensos y (con 2+ materias) la tabla alumno × materia. Datos del cliente.
   */
  function sesion_(body, p, maqs) {
    (p.grupos || []).forEach(function (g, i) {
      tituloSec_(body, g.nombre);
      if ((g.materias || []).length) tablaNotas_(body, g.materias);
      (g.avisos || []).forEach(function (t) { styleP_(body.appendParagraph(t), { size: 9, color: '#8a8f9c' }); });
      if (g.reparto) styleP_(body.appendParagraph(g.reparto), { size: 10, color: '#374151', sb: 6, sa: 6 });
      if (g.tabla) rejilla_(body, g.tabla, maqs[i]);
    });
  }

  /** Cabecera del informe y de la ficha (rótulo, nombre, nota y su comparación, línea de color). */
  function cabeceraInf_(body, p, col) {
    // Cabecera limpia (como en la app): rótulo en el color de la clase, nombre y
    // área a la izquierda; nota final grande en su color y, si procede, su
    // distancia a la media de la clase. Debajo, una línea fina del color de la clase.
    var DER = DocumentApp.HorizontalAlignment.RIGHT;
    var th = body.appendTable(); th.setBorderWidth(0);
    var rh = th.appendTableRow();
    var cL = rh.appendTableCell(p.rotulo || 'INFORME DE EVALUACIÓN');
    var cR = rh.appendTableCell(p.notaLbl || 'Nota global');
    cL.setPaddingTop(0).setPaddingBottom(10).setPaddingLeft(0).setPaddingRight(8);
    cR.setPaddingTop(0).setPaddingBottom(10).setPaddingLeft(8).setPaddingRight(0);
    styleP_(pCelda_(cL), { size: 8, bold: true, color: col });
    styleP_(cL.appendParagraph(p.nombre || ''), { size: 21, bold: true, color: '#111827', sb: 3 });
    if (p.sub) styleP_(cL.appendParagraph(p.sub), { size: 10, color: '#6b7280', sb: 2 });
    styleP_(pCelda_(cR), { size: 9, color: '#6b7280', align: DER });
    styleP_(cR.appendParagraph(p.notaGlobal || '—'), { size: 34, bold: true, color: p.notaColor || '#111827', align: DER });
    [p.delta, p.notaEv].forEach(function (x) { // distancia a la media y nota de evaluación (Séneca)
      if (x) styleP_(cR.appendParagraph(x.texto), { size: 9, bold: true, color: x.color || '#6b7280', align: DER, sb: 2 });
    });
    try { th.setColumnWidth(1, 170); } catch (e1) {}
    var linea = body.appendTable(); linea.setBorderWidth(0);
    var cLin = linea.appendTableRow().appendTableCell('');
    cLin.setBackgroundColor(col).setPaddingTop(0).setPaddingBottom(0).setPaddingLeft(0).setPaddingRight(0);
    styleP_(pCelda_(cLin), { size: 2, color: col });

  }

  /**
   * Ficha para la familia: todas las clases del docente con ese alumno/a. Cabecera
   * e indicadores como el informe; una fila por clase (nota, competencias y
   * unidades), lo mejor / a reforzar y las anotaciones de cada clase.
   */
  function ficha_(body, p) {
    var col = p.color || '#5b5bd6', DER = DocumentApp.HorizontalAlignment.RIGHT, CEN = DocumentApp.VerticalAlignment.CENTER;
    cabeceraInf_(body, p, col);
    kpis_(body, p.kpis);
    tituloInf_(body, 'Por clase');
    (p.clases || []).forEach(function (c, i) {
      var t = body.appendTable(); t.setBorderWidth(0);
      var r = t.appendTableRow();
      var cCol = r.appendTableCell(''), cTxt = r.appendTableCell(c.nombre || ''), cNota = r.appendTableCell(c.nota || '—');
      cCol.setBackgroundColor(c.color || col).setPaddingTop(0).setPaddingBottom(0).setPaddingLeft(0).setPaddingRight(0);
      styleP_(pCelda_(cCol), { size: 2, color: c.color || col });
      [cTxt, cNota].forEach(function (x) { x.setBackgroundColor('#f5f6fa').setVerticalAlignment(CEN).setPaddingTop(8).setPaddingBottom(8); });
      cTxt.setPaddingLeft(12).setPaddingRight(8); cNota.setPaddingLeft(8).setPaddingRight(12);
      styleP_(pCelda_(cTxt), { bold: true, size: 12, color: '#111827' });
      if (c.comps) styleP_(cTxt.appendParagraph(c.comps), { size: 8.5, color: '#4b5563', sb: 3 });
      if (c.unidades) styleP_(cTxt.appendParagraph(c.unidades), { size: 8.5, color: '#8a8f9c', sb: 2 });
      styleP_(pCelda_(cNota), { bold: true, size: 20, color: c.notaColor || '#111827', align: DER });
      if (c.delta) styleP_(cNota.appendParagraph(c.delta), { size: 7.5, bold: true, color: '#6b7280', align: DER, sb: 2 });
      if (c.notaEv) styleP_(cNota.appendParagraph(c.notaEv.texto), { size: 7.5, bold: true, color: c.notaEv.color, align: DER, sb: 2 });
      try { t.setColumnWidth(0, 5); t.setColumnWidth(1, 420); t.setColumnWidth(2, 110); } catch (e) {}
      styleP_(body.appendParagraph(''), { size: 4 });
    });
    mejorReforzar_(body, p.mejor, p.reforzar);
    (p.notas || []).forEach(function (n) {
      cajaTexto_(body, true, n.clase, (n.textos || []).map(function (t) { return t[0] + ': ' + t[1]; }).join('\n'), true);
    });
  }

  /**
   * Encabezado y pie del informe (se repiten en cada página). Encabezado: nombre
   * del docente y fecha de generación; pie: «Evaluanda» centrado. Se reutiliza el
   * párrafo que ya trae cada sección para no dejar líneas en blanco.
   *
   * Nota: Apps Script no permite insertar en el Doc un campo de número de página
   * que se actualice solo, así que el pie no lleva numeración automática.
   */
  function encabezadoPie_(doc, p) {
    var head = doc.addHeader();
    var ph = head.getChild(0).asParagraph();
    var partes = [];
    if (p.docente) partes.push(String(p.docente));
    if (p.fecha) partes.push('Generado el ' + p.fecha);
    ph.setText(partes.join('   ·   '));
    styleP_(ph, { size: 9, color: '#8a8f9c' });

    var foot = doc.addFooter();
    var pf = foot.getChild(0).asParagraph();
    pf.setText('Evaluanda');
    styleP_(pf, { size: 8, color: '#b0b4bd', align: DocumentApp.HorizontalAlignment.CENTER });
  }

  /**
   * Comparación alumno vs media de la clase (nota final y por competencia). Tabla
   * sobria: [etiqueta | alumno (a color) | clase (gris)]. Ayuda a las familias a
   * ver si el aprendizaje va acompasado con el grupo aunque la nota apruebe.
   */
  function vsClase_(body, p) {
    if (!(p.sec && p.sec.vsclase !== false) || !p.vs) return;
    var DER = DocumentApp.HorizontalAlignment.RIGHT;
    var CEN = DocumentApp.VerticalAlignment.CENTER;
    tituloInf_(body, 'Comparación con la media de la clase');
    var t = body.appendTable(); t.setBorderWidth(0);
    var rh = t.appendTableRow();
    rh.appendTableCell(' ');
    var h1 = rh.appendTableCell('Alumno/a');
    var h2 = rh.appendTableCell('Clase');
    [h1, h2].forEach(function (x) { x.setPaddingTop(0).setPaddingBottom(3); });
    styleP_(pCelda_(h1), { size: 8, color: '#999999', align: DER });
    styleP_(pCelda_(h2), { size: 8, color: '#999999', align: DER });
    var iFila = 0;
    var fila = function (lbl, al, alColor, clase, bold) {
      var r = t.appendTableRow();
      var a = r.appendTableCell(lbl || '');
      var b = r.appendTableCell(al || '—');
      var c = r.appendTableCell(clase || '—');
      // Zebra: filas pares en gris muy tenue, para seguir cada fila (etiqueta →
      // alumno/a → clase) sin saltar de columna.
      var zebra = iFila % 2 === 1 ? '#f4f6fb' : null;
      [a, b, c].forEach(function (x) {
        x.setVerticalAlignment(CEN).setPaddingTop(2).setPaddingBottom(2);
        if (zebra) x.setBackgroundColor(zebra);
      });
      styleP_(pCelda_(a), { size: 10, color: '#333333', bold: !!bold });
      styleP_(pCelda_(b), { size: 11, bold: true, color: alColor || '#555555', align: DER });
      styleP_(pCelda_(c), { size: 10, color: '#777777', align: DER });
      iFila++;
    };
    fila('Nota final', p.vs.final.al, p.vs.final.alColor, p.vs.final.clase, true);
    (p.vs.comps || []).forEach(function (x) { fila(x.cod, x.al, x.alColor, x.clase, false); });
    // Se fija también el ancho de la etiqueta: sin ello Docs la estira a toda la
    // página y las cifras quedaban pegadas al margen derecho, con un hueco enorme.
    try { t.setColumnWidth(0, 395); t.setColumnWidth(1, 70); t.setColumnWidth(2, 70); } catch (e) {}
  }

  /**
   * Indicadores del informe y de la ficha: tarjetas en una fila (valor grande en
   * su color, rótulo y detalle), separadas por columnas blancas estrechas.
   */
  function kpis_(body, lista) {
    if (!lista || !lista.length) return;
    styleP_(body.appendParagraph(''), { size: 6 });
    var t = body.appendTable(); t.setBorderWidth(0);
    var r = t.appendTableRow(), ANCHO = 535, HUECO = 8;
    var w = Math.floor((ANCHO - HUECO * (lista.length - 1)) / lista.length);
    lista.forEach(function (k, i) {
      if (i) styleP_(pCelda_(r.appendTableCell('').setPaddingTop(0).setPaddingBottom(0).setPaddingLeft(0).setPaddingRight(0)), { size: 2 });
      var c = r.appendTableCell('');
      c.setVerticalAlignment(DocumentApp.VerticalAlignment.TOP).setBackgroundColor('#f5f6fa')
        .setPaddingTop(9).setPaddingBottom(9).setPaddingLeft(11).setPaddingRight(8);
      var p0 = pCelda_(c);
      p0.setText(k.val || '—');
      styleP_(p0, { bold: true, size: 17, color: k.color || '#1f2937' });
      styleP_(c.appendParagraph(k.lbl || ''), { bold: true, size: 8, color: '#4b5563', sb: 3 });
      if (k.sub) styleP_(c.appendParagraph(k.sub), { size: 8, color: '#8a8f9c', sb: 1 });
    });
    try { for (var i = 0; i < r.getNumCells(); i++) t.setColumnWidth(i, i % 2 ? HUECO : w); } catch (e) {}
  }

  /** «Lo que mejor lleva» y «A reforzar» en dos columnas: código, criterio y nota a color. */
  function mejorReforzar_(body, mejor, reforzar) {
    mejor = mejor || []; reforzar = reforzar || [];
    if (!mejor.length && !reforzar.length) return;
    styleP_(body.appendParagraph(''), { size: 6 });
    var t = body.appendTable(); t.setBorderWidth(0);
    var r = t.appendTableRow();
    var bloque = function (titulo, color, items, vacio) {
      var c = r.appendTableCell('');
      c.setVerticalAlignment(DocumentApp.VerticalAlignment.TOP).setBackgroundColor('#f5f6fa')
        .setPaddingTop(9).setPaddingBottom(9).setPaddingLeft(11).setPaddingRight(11);
      var p0 = pCelda_(c);
      p0.setText('●  ' + titulo.toUpperCase());
      styleP_(p0, { bold: true, size: 8, color: '#6b7280', sa: 4 });
      p0.editAsText().setForegroundColor(0, 0, color);
      if (!items.length) { styleP_(c.appendParagraph(vacio), { size: 9, color: '#8a8f9c' }); return c; }
      var ti = c.appendTable(); ti.setBorderWidth(0);
      items.forEach(function (it) {
        var fr = ti.appendTableRow();
        var a = fr.appendTableCell(it.cod || ''), b = fr.appendTableCell(it.texto || ' '), n = fr.appendTableCell(it.nota || '—');
        [a, b, n].forEach(function (x) { x.setPaddingTop(2).setPaddingBottom(2).setPaddingLeft(0).setPaddingRight(4); });
        styleP_(pCelda_(a), { bold: true, size: 8, color: '#6b7280' });
        styleP_(pCelda_(b), { size: 9, color: '#1f2937' });
        styleP_(pCelda_(n), { bold: true, size: 10, color: it.color || '#1f2937', align: DocumentApp.HorizontalAlignment.RIGHT });
      });
      try { ti.setColumnWidth(0, 52); ti.setColumnWidth(1, 150); ti.setColumnWidth(2, 28); } catch (e) {}
      return c;
    };
    bloque('Lo que mejor lleva', '#2e6b1f', mejor, 'Aún sin criterios aprobados.');
    styleP_(pCelda_(r.appendTableCell('').setPaddingTop(0).setPaddingBottom(0).setPaddingLeft(0).setPaddingRight(0)), { size: 2 });
    bloque('A reforzar', '#b23227', reforzar, 'Ningún criterio por debajo de 5.');
    try { t.setColumnWidth(0, 263); t.setColumnWidth(1, 9); t.setColumnWidth(2, 263); } catch (e) {}
  }

  /**
   * Gráficos del informe como IMAGEN (PNG generado en el cliente): DOS por fila,
   * en una tabla sin bordes, cada uno con su título encima. Las dos columnas se
   * reparten el ancho útil del A4 para que la fila llegue a los márgenes (cada
   * gráfico lo más grande posible sin dejar aire). Si una imagen falla, se omite.
   */
  function graficos_(body, imgs) {
    if (!imgs || !imgs.length) return;
    var CENT = DocumentApp.HorizontalAlignment.CENTER;
    var COLW = 267, IMGW = COLW - 4; // ancho de columna y de imagen (dos llenan el A4)
    styleP_(body.appendParagraph(''), { size: 8 }); // separación
    var t = body.appendTable(); t.setBorderWidth(0);
    var row = null;
    imgs.forEach(function (g, i) {
      if (i % 2 === 0) row = t.appendTableRow();
      var cell = row.appendTableCell('');
      cell.setPaddingTop(4).setPaddingBottom(8).setPaddingLeft(2).setPaddingRight(2);
      var p0 = pCelda_(cell);
      p0.setText(g.titulo || '');
      styleP_(p0, { bold: true, size: 9, color: '#555555', align: CENT });
      try {
        var blob = Utilities.newBlob(Utilities.base64Decode(g.b64), 'image/png', 'g.png');
        var pImg = cell.appendParagraph('');
        pImg.setAlignment(CENT);
        var im = pImg.appendInlineImage(blob);
        var w = IMGW, h = Math.round((Number(g.h) || 1) / (Number(g.w) || 1) * w);
        im.setWidth(w).setHeight(h);
      } catch (e) { /* una imagen mala no tumba el PDF */ }
    });
    // Fila impar: se completa con una celda vacía para no descuadrar la tabla.
    if (imgs.length % 2 === 1) styleP_(pCelda_(row.appendTableCell(' ')), { size: 9 });
    try { t.setColumnWidth(0, COLW); t.setColumnWidth(1, COLW); } catch (e) {}
  }

  /**
   * Actividades por unidad: una tabla por unidad con su cabecera (nombre + nota
   * del alumno/a [+ media de clase]) y una fila por actividad [nombre | nota
   * (| media)]. La columna «media de clase» solo si `conMedia` (comparación con
   * la clase activada).
   */
  function actividades_(body, unidades, conMedia) {
    if (!unidades || !unidades.length) return;
    var DER = DocumentApp.HorizontalAlignment.RIGHT;
    var CEN = DocumentApp.VerticalAlignment.CENTER;
    tituloInf_(body, 'Actividades');
    unidades.forEach(function (u) {
      var t = body.appendTable(); t.setBorderWidth(0);
      var rh = t.appendTableRow();
      var hA = rh.appendTableCell(u.nombre || 'Unidad');
      var hN = rh.appendTableCell(u.notaU || '—');
      var hM = conMedia ? rh.appendTableCell(u.mediaU || '—') : null;
      [hA, hN, hM].forEach(function (x) {
        if (!x) return;
        x.setVerticalAlignment(CEN).setBackgroundColor('#eef1f8')
          .setPaddingTop(3).setPaddingBottom(3).setPaddingLeft(6).setPaddingRight(6);
      });
      styleP_(pCelda_(hA), { bold: true, size: 10, color: '#333333' });
      styleP_(pCelda_(hN), { bold: true, size: 10, color: u.notaUColor || '#333333', align: DER });
      if (hM) styleP_(pCelda_(hM), { bold: true, size: 10, color: '#777777', align: DER });
      (u.items || []).forEach(function (a, iF) {
        var r = t.appendTableRow();
        var cA = r.appendTableCell(a.nombre || '');
        var cN = r.appendTableCell(a.nota || '—');
        var cM = conMedia ? r.appendTableCell(a.media || '—') : null;
        // Zebra: las filas pares se tiñen de un gris muy tenue para seguir cada
        // actividad de un vistazo (nombre → nota → media clase) sin perderse.
        var zebra = iF % 2 === 1 ? '#f4f6fb' : null;
        [cA, cN, cM].forEach(function (x) {
          if (!x) return;
          x.setVerticalAlignment(CEN).setPaddingTop(2).setPaddingBottom(2).setPaddingLeft(6).setPaddingRight(6);
          if (zebra) x.setBackgroundColor(zebra);
        });
        styleP_(pCelda_(cA), { size: 10, color: '#333333' });
        styleP_(pCelda_(cN), { bold: true, size: 10, color: a.color || '#333333', align: DER });
        if (cM) styleP_(pCelda_(cM), { size: 10, color: '#777777', align: DER });
      });
      // La 1ª columna (nombre de actividad) con ancho fijo: sin ello Docs la
      // estira a toda la página y las notas quedaban lejísimos, a la derecha.
      // A todo el ancho útil, alineada con la cabecera y los indicadores.
      try { t.setColumnWidth(0, conMedia ? 395 : 465); t.setColumnWidth(1, 70); if (conMedia) t.setColumnWidth(2, 70); } catch (e) {}
      styleP_(body.appendParagraph(''), { size: 4 });
    });
  }

  /** Sección «Seguimiento» del informe: [{nombre, total, neg: [{cod, nombre, n, fechas}], uds: [{nombre, txt}]}]. */
  function seguimiento_(body, series) {
    if (!series || !series.length) return;
    tituloInf_(body, 'Seguimiento');
    series.forEach(function (se) {
      var nNeg = (se.neg || []).reduce(function (t, x) { return t + x.n; }, 0);
      var par = body.appendParagraph(se.nombre + '   ');
      styleP_(par, { bold: true, size: 10, color: '#333333', sa: 2 });
      var res = nNeg ? nNeg + ' de ' + se.total : 'Todo bien (' + se.total + ')';
      par.appendText(res).setBold(false).setForegroundColor(nNeg ? '#b23227' : '#2e6b1f');
      (se.neg || []).forEach(function (x) {
        var q = body.appendParagraph(x.cod + ' ' + x.nombre + ' ×' + x.n + ':  ');
        styleP_(q, { size: 10, color: '#333333', sa: 1 });
        q.setIndentStart(12);
        q.appendText(x.fechas).setForegroundColor('#666666');
      });
      (se.uds || []).forEach(function (u) {
        var r = body.appendParagraph(u.nombre + ': ' + u.txt);
        styleP_(r, { size: 9, color: '#777777', sa: 1 });
        r.setIndentStart(12);
      });
      styleP_(body.appendParagraph(''), { size: 4 });
    });
  }

  /** Título de sección del informe. */
  /**
   * Ficha de Atención a la diversidad con el formato de la plantilla de
   * coordinación PT/AL: datos (alumno, tutoría, especialistas), apartados de
   * texto y la tabla del registro. p.cabecera: [[etiqueta, valor]];
   * p.apartados: [[título, texto]]; p.columnas + p.registro: filas de texto.
   */
  function diversidad_(body, p) {
    var cab = body.appendTable((p.cabecera || []).map(function (r) { return [r[0] + ':', r[1] || '']; }));
    cab.setBorderWidth(0);
    for (var i = 0; i < cab.getNumRows(); i++) {
      styleP_(pCelda_(cab.getCell(i, 0)), { bold: true, size: 10, color: '#333333' });
      styleP_(pCelda_(cab.getCell(i, 1)), { size: 10, color: '#333333' });
      cab.getCell(i, 0).setWidth(110);
    }
    (p.apartados || []).forEach(function (a) { cajaTexto_(body, true, a[0], a[1]); });
    tituloSec_(body, 'Registro de coordinación');
    var filas = p.registro || [];
    if (!filas.length) {
      styleP_(body.appendParagraph('Sin registros.'), { size: 10, color: '#6b7280' });
      return;
    }
    // Celdas nunca vacías (dar estilo a un texto vacío puede fallar).
    var t = body.appendTable([p.columnas || []].concat(filas).map(function (f) {
      return f.map(function (x) { return String(x || '') || ' '; });
    }));
    t.setBorderColor('#d7dbe6');
    for (var r = 0; r < t.getNumRows(); r++) {
      var fila = t.getRow(r);
      for (var c = 0; c < fila.getNumCells(); c++) {
        var cell = fila.getCell(c);
        cell.setPaddingTop(4).setPaddingBottom(4).setPaddingLeft(5).setPaddingRight(5);
        if (!r) cell.setBackgroundColor('#eef0f6');
        // Todo el texto de la celda (puede tener varias líneas/párrafos).
        cell.editAsText().setFontSize(9).setBold(!r).setForegroundColor('#222222');
      }
    }
  }

  function tituloSec_(body, txt) {
    styleP_(body.appendParagraph(txt), { bold: true, size: 13, color: '#222222', sb: 16, sa: 4 });
  }
  /** Título de sección del informe, como en la app: versalitas pequeñas en gris. */
  function tituloInf_(body, txt) {
    styleP_(body.appendParagraph(String(txt).toUpperCase()), { bold: true, size: 9, color: '#6b7280', sb: 18, sa: 7 });
  }

  /**
   * Caja de texto del profe (comportamiento/recomendaciones/observaciones): una
   * celda con fondo tenue. Se omite si la sección está desactivada o vacía, para
   * no dejar huecos en blanco en el documento.
   */
  function cajaTexto_(body, activa, titulo, texto, enInforme) {
    if (!activa) return;
    texto = String(texto == null ? '' : texto).trim();
    if (!texto) return;
    (enInforme ? tituloInf_ : tituloSec_)(body, titulo);
    var t = body.appendTable(); t.setBorderWidth(0);
    var cell = t.appendTableRow().appendTableCell(' ');
    cell.setBackgroundColor('#f6f7fb')
      .setPaddingTop(8).setPaddingBottom(8).setPaddingLeft(11).setPaddingRight(11);
    var lineas = texto.split(/\r?\n/);
    var p0 = pCelda_(cell);
    p0.setText(lineas[0]);
    styleP_(p0, { size: 11, color: '#333333' });
    lineas.slice(1).forEach(function (ln) {
      styleP_(cell.appendParagraph(ln), { size: 11, color: '#333333' });
    });
  }

  /**
   * Descripción con formato. El cliente manda BLOQUES (párrafos y elementos de
   * lista, con los tramos en negrita/cursiva/subrayado marcados por posición)
   * porque Docs no entiende HTML: aquí se traducen a párrafos y viñetas reales.
   *
   * Si no vienen bloques —una exportación de una versión anterior— se cae al
   * texto plano de siempre, que es lo que había.
   */
  function pintarRt_(cont, bloques, plano, est) {
    if (!bloques || !bloques.length) {
      if (plano) styleP_(cont.appendParagraph(plano), aplanar_(est));
      return;
    }
    bloques.forEach(function (b) {
      if (b.tipo === 'img') { imagenRt_(cont, b, est); return; }
      var el;
      if (b.tipo === 'ul' || b.tipo === 'ol') {
        el = cont.appendListItem(b.texto || '');
        el.setGlyphType(b.tipo === 'ol'
          ? DocumentApp.GlyphType.NUMBER : DocumentApp.GlyphType.BULLET);
        // El símbolo (viñeta/número) sigue al estilo del PÁRRAFO, no al del texto:
        // sin esto salía a 11 pt junto a un texto de 6–8.
        var at = {}; at[DocumentApp.Attribute.FONT_SIZE] = aplanar_(est).size;
        el.setAttributes(at);
      } else {
        el = cont.appendParagraph(b.texto || '');
      }
      styleP_(el, aplanar_(est));
      marcar_(el, b.marcas);
    });
  }

  /**
   * Incrusta una imagen de la descripción en el PDF. Las de Drive las lee el
   * servidor por su fileId (respeta drive.file); las de URL las descarga. Se
   * escala a un ancho máximo (est.imgMax) para no desbordar la celda o la página.
   * Un fallo (imagen borrada, URL caída, CORS) se traga: nunca tumba el PDF.
   */
  function imagenRt_(cont, b, est) {
    try {
      var blob = Imagenes.blobParaPdf_(b);
      if (!blob) return;
      var im = cont.appendParagraph('').appendInlineImage(blob);
      var maxW = (est && est.imgMax) || 200;
      // Ancho elegido por el profe (px del editor → puntos del Doc, ~0,75), sin
      // pasar del máximo de la columna/página.
      if (b.w > 0) maxW = Math.min(maxW, Math.round(b.w * 0.75));
      var w = im.getWidth(), h = im.getHeight();
      if (w && w > maxW) { im.setWidth(maxW); im.setHeight(Math.max(1, Math.round(h * maxW / w))); }
      // Vídeo (miniatura de YouTube): clicable, y con su enlace debajo por si el
      // lector de PDF no abre los enlaces de las imágenes.
      if (b.link) {
        im.setLinkUrl(b.link);
        var pl = cont.appendParagraph('▶ Ver el vídeo');
        styleP_(pl, aplanar_(est));
        pl.editAsText().setLinkUrl(b.link).setForegroundColor('#1a73e8').setUnderline(true);
      }
    } catch (e) { /* una imagen rara no puede tumbar el PDF entero */ }
  }

  function aplanar_(est) {
    var e = est || {};
    return { bold: false, size: e.size || 11, color: e.color || '#333333', sb: e.sb };
  }

  /**
   * Aplica los tramos con formato. Docs formatea por RANGOS de caracteres
   * (inicio y fin inclusive), que es justo por lo que el cliente manda
   * posiciones en vez de HTML.
   */
  function marcar_(el, marcas) {
    if (!marcas || !marcas.length) return;
    var txt = el.editAsText();
    var n = txt.getText().length;
    marcas.forEach(function (m) {
      var ini = Math.max(0, Number(m.ini) || 0);
      var fin = Math.min(n - 1, (Number(m.fin) || 0) - 1);
      if (fin < ini) return;
      try {
        if (m.b) txt.setBold(ini, fin, true);
        if (m.i) txt.setItalic(ini, fin, true);
        if (m.u) txt.setUnderline(ini, fin, true);
        // El enlace tiene que llegar CLICABLE al PDF: es lo que hace útil
        // compartir la programación con un compañero.
        if (m.url) {
          txt.setLinkUrl(ini, fin, m.url);
          txt.setForegroundColor(ini, fin, '#1a73e8');
          txt.setUnderline(ini, fin, true);
        }
      } catch (e) { /* un rango raro no puede tumbar el PDF entero */ }
    });
  }

  /** Vista Semana: rejilla clases × días con celdas de color por sesión. */
  /**
   * Rejilla semanal. Se genera UNA TABLA POR CLASE (más la de cabecera) en vez
   * de una sola tabla con todo: en Google Docs una fila de tabla no se parte
   * entre páginas, así que con descripciones largas la última fila se cortaba al
   * llegar al final de la hoja y ese texto no aparecía en el PDF. Con una tabla
   * por clase, el salto de página cae ENTRE clases y no se pierde nada.
   *
   * Los anchos de columna se fijan igual en todas, así siguen alineadas.
   */
  function semana_(body, p) {
    var anchos = anchosSemana_(p);
    // Cabecera de días, en su propia tabla.
    var th = body.appendTable();
    th.setBorderWidth(1).setBorderColor('#ffffff');
    var hr = th.appendTableRow();
    styleP_(pCelda_(hr.appendTableCell(' ')), { size: 9 });
    (p.dias || []).forEach(function (d) {
      var c = hr.appendTableCell(d || ' ');
      c.setPaddingTop(3).setPaddingBottom(6).setPaddingLeft(5).setPaddingRight(5);
      styleP_(pCelda_(c), { bold: true, size: 9, color: '#374151' });
    });
    aplicarAnchos_(th, anchos);

    // Cada clase ocupa DOS filas: la de arriba con la cabecera de color (título)
    // y la de abajo, en blanco, con la descripción. Así el color va a todo el
    // ancho de la celda (una celda de Docs solo admite un color de fondo).
    (p.filas || []).forEach(function (fila) {
      var t = body.appendTable();
      t.setBorderWidth(1).setBorderColor('#ffffff');
      var rT = t.appendTableRow(); // fila de títulos (con color)
      var rD = t.appendTableRow(); // fila de descripciones (en blanco)
      var clT = rT.appendTableCell(fila.etq || ' ');
      clT.setPaddingTop(5).setPaddingBottom(2).setPaddingLeft(4).setPaddingRight(6);
      styleP_(pCelda_(clT), { bold: true, size: 9, color: '#111111' });
      var clD = rD.appendTableCell(' ');
      clD.setPaddingTop(0).setPaddingBottom(5).setPaddingLeft(4).setPaddingRight(6);
      (fila.celdas || []).forEach(function (cards) {
        var tiene = cards && cards.length;
        // Fila 1: título con fondo de color (banda a todo el ancho de la celda).
        var cT = rT.appendTableCell(tiene ? (cards[0].titulo || 'Sin título') : '');
        cT.setPaddingTop(4).setPaddingBottom(4).setPaddingLeft(6).setPaddingRight(6);
        if (tiene) {
          cT.setBackgroundColor(cards[0].color || '#5b5bd6');
          styleP_(pCelda_(cT), { bold: true, size: 9, color: BLANCO });
          cards.slice(1).forEach(function (cd) {
            styleP_(cT.appendParagraph(cd.titulo || 'Sin título'), { bold: true, size: 9, color: BLANCO });
          });
        }
        // Fila 2: descripción en texto normal sobre blanco.
        // La celda nace con un párrafo vacío (una celda sin texto no lo tiene);
        // se rellena con los bloques con formato y luego se quita ese primero.
        var cD = rD.appendTableCell(' ');
        cD.setPaddingTop(0).setPaddingBottom(4).setPaddingLeft(6).setPaddingRight(6);
        var puso = false;
        if (tiene) {
          cards.forEach(function (cd) {
            if (!cd.bloques && !cd.desc) return;
            pintarRt_(cD, cd.bloques, cd.desc, { size: 8, color: '#333333', imgMax: 96 });
            puso = true;
          });
        }
        if (puso && cD.getNumChildren() > 1) cD.removeChild(cD.getChild(0));
        else if (!puso) styleP_(pCelda_(cD), { size: 8 });
      });
      aplicarAnchos_(t, anchos);
    });
  }

  /**
   * Anchos de columna: la 1ª al ancho (mínimo) del nombre de clase más largo;
   * las de día se reparten el resto de la página a partes iguales.
   */
  function anchosSemana_(p) {
    var nDias = (p.dias || []).length;
    if (!nDias) return null;
    var maxCh = 6;
    (p.filas || []).forEach(function (f) { maxCh = Math.max(maxCh, String(f.etq || '').length); });
    var ancho = (p.orientacion === 'landscape' ? 842 : 595) - 60; // menos márgenes (30+30)
    var w0 = Math.min(170, Math.max(70, Math.round(maxCh * 5.4) + 14));
    return { w0: w0, wd: Math.max(60, Math.floor((ancho - w0) / nDias)), n: nDias };
  }

  function aplicarAnchos_(t, a) {
    if (!a) return;
    try {
      t.setColumnWidth(0, a.w0);
      for (var i = 1; i <= a.n; i++) t.setColumnWidth(i, a.wd);
    } catch (e) { /* si Docs se queja, se queda con el reparto automático */ }
  }

  // ---------- rejilla de una unidad (PDF y Excel) ----------
  // El cliente manda la tabla ya resuelta: cols [{nombre, grupo, color, gcolor, obs}],
  // filas [{sep} | {n, nombre, c: [[texto, número|null, color de texto]]}],
  // pie (textos del resumen o null), comentarios [{f, c, al, col, txt}] y
  // orientacion ('auto' | 'portrait' | 'landscape').
  var GRIS_CAB = '#eef1f8', GRIS_SEP = '#f1f3f7', CEBRA = '#f8f9fc';

  /** Color de texto legible sobre un fondo HEX (blanco sobre fondos oscuros). */
  function tintaSobre_(hex) {
    var m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
    if (!m) return '#222222';
    var l = 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16);
    return l < 140 ? BLANCO : '#222222';
  }
  /** ¿Hay columnas en carpeta? Entonces va una fila de cabecera con su nombre. */
  function filaGrupos_(cols) {
    if (!cols.some(function (c) { return c.grupo; })) return null;
    return cols.map(function (c, j) { return c.grupo && (!j || cols[j - 1].grupo !== c.grupo) ? c.grupo : ''; });
  }
  /** Fondo de una cabecera: en la fila de grupos, el de la carpeta; si no, el de la columna. */
  function fondoCab_(col, r, gr) {
    return (gr && r === 0 ? (col.grupo ? col.gcolor : '') : col.color) || GRIS_CAB;
  }
  /** Tabla de texto: cabecera(s), alumnado (y separadores de nivel) y pie. */
  function matrizRejilla_(p, valor) {
    var cols = p.cols || [], vacias = cols.map(function () { return ''; }), m = [];
    var gr = filaGrupos_(cols);
    if (gr) m.push(['', ''].concat(gr));
    m.push(['#', 'Alumno/a'].concat(cols.map(function (c) { return c.nombre; })));
    (p.filas || []).forEach(function (f) {
      m.push(f.sep ? ['', f.sep].concat(vacias) : [f.n, f.nombre].concat(f.c.map(valor)));
    });
    if (p.pie) m.push(['', 'Resumen'].concat(p.pie));
    return { m: m, nCab: gr ? 2 : 1 };
  }

  /** Unidades de ancho de un texto (≈ em de Arial): mayúsculas y cifras, más anchas. */
  function unidadesTxt_(s, negrita) {
    var u = 0;
    String(s == null ? '' : s).split('').forEach(function (ch) { u += /[A-ZÁÉÍÓÚÑ0-9]/.test(ch) ? 0.68 : 0.52; });
    return negrita ? u * 1.08 : u;
  }
  /** Ancho (pt) de `u` unidades a `tam` puntos, con el relleno de la celda (+5 %: mejor sobrar que partir). */
  function ptDe_(u, tam) { return u * tam * 1.05 + 10; }
  /** Palabra más larga de un texto: lo que mide una cabecera partida en líneas. */
  function palabraLarga_(t) {
    return String(t == null ? '' : t).split(/\s+/).reduce(function (a, b) { return b.length > a.length ? b : a; }, '');
  }
  // El nombre del alumno/a no se parte: su columna mide el nombre más largo y,
  // si pasa de este tope (o la tabla no cabe), se elige una letra menor.
  var TOPE_NOMBRE = 300;
  /**
   * Medidas de la rejilla independientes de la letra (se recorre el contenido
   * UNA vez): por columna, las unidades de la cabecera (entera y partida, con el
   * pie) y de su celda más larga; y las del nombre más largo.
   */
  function medidasRejilla_(p) {
    var cols = p.cols || [], filas = p.filas || [], pie = p.pie || [], max = Math.max;
    var med = {
      num: unidadesTxt_(filas.length),
      nom: max(unidadesTxt_('Alumno/a', true), p.pie ? unidadesTxt_('Resumen', true) : 0),
      cols: cols.map(function (c, j) {
        return { obs: c.obs, cel: 0,
          cab: max(unidadesTxt_(c.nombre, true), unidadesTxt_(pie[j], true)),
          cabP: max(unidadesTxt_(palabraLarga_(c.nombre), true), unidadesTxt_(palabraLarga_(pie[j]), true)) };
      })
    };
    filas.forEach(function (f) {
      med.nom = max(med.nom, unidadesTxt_(f.sep || f.nombre, !!f.sep));
      (f.c || []).forEach(function (x, j) { med.cols[j].cel = max(med.cols[j].cel, unidadesTxt_(x[0], !!x[2])); });
    });
    return med;
  }
  /** Anchos (pt) a `tam` puntos: cada columna, lo que mide su contenido más largo
   *  hasta un tope (lo que pase se parte en líneas). `partir`: la cabecera cuenta
   *  solo por su palabra más larga (va en varias líneas). */
  function anchosRejilla_(med, tam, partir) {
    var w = [Math.max(18, Math.min(30, ptDe_(med.num, tam))), ptDe_(med.nom, tam)];
    med.cols.forEach(function (c) {
      var tope = (c.obs ? 200 : 110) * tam / 8;
      w.push(Math.max(18, Math.min(tope, ptDe_(Math.max(partir ? c.cabP : c.cab, c.cel), tam))));
    });
    return w;
  }
  /**
   * Letra, anchos (pt) y orientación de la rejilla. La letra es la MAYOR (14 a 6)
   * con la que la tabla cabe a lo ancho (partiendo cabeceras si hace falta), sin
   * estirarla a toda la página; si así no cabe en una sola hoja pero con algo
   * menos (sin bajar de 8) sí, se reduce. En «auto», vertical si cabe con letra
   * de 8 o más; si no, apaisada. Si no cabe ni con 6, las columnas de datos se encogen.
   */
  function maquetaRejilla_(p) {
    var med = medidasRejilla_(p);
    var suma = function (w) { return w.reduce(function (a, b) { return a + b; }, 0); };
    // Ancho/alto útil de A4 menos márgenes (30 pt a los lados; 26 arriba/abajo y ~50 del título).
    var UTIL = { portrait: [535, 740], landscape: [782, 493] };
    // Mayor letra que cabe a lo ancho: primero con las cabeceras en una línea y,
    // si no, partiéndolas (antes que bajar la letra).
    var cabe = function (w, ori) { return w[1] <= TOPE_NOMBRE && suma(w) <= UTIL[ori][0]; };
    var mayorQueCabe = function (ori) {
      for (var t = 14; t > 6; t--) {
        if (cabe(anchosRejilla_(med, t), ori)) return { tam: t, partir: false };
        if (cabe(anchosRejilla_(med, t, true), ori)) return { tam: t, partir: true };
      }
      return { tam: 6, partir: true };
    };
    var forzada = p.orientacion === 'portrait' || p.orientacion === 'landscape' ? p.orientacion : '';
    var ori = forzada || 'portrait', elec = mayorQueCabe(ori);
    if (!forzada && elec.tam < 8) { ori = 'landscape'; elec = mayorQueCabe(ori); }
    var tam = elec.tam;
    // Alto: filas (cabecera, a dos líneas) × (línea + relleno + borde).
    var nFilas = (p.filas || []).length + (p.pie ? 1 : 0) + 2 * (filaGrupos_(p.cols || []) ? 2 : 1);
    var pad = function (t) { return t >= 12 ? 3 : t >= 10 ? 2 : 1; }; // relleno vertical de celda
    var alto = function (t) { return nFilas * (t * 1.2 + 2 * pad(t) + 1); };
    if (alto(tam) > UTIL[ori][1]) {
      for (var t2 = tam - 1; t2 >= 8; t2--) if (alto(t2) <= UTIL[ori][1]) { tam = t2; break; }
    }
    var w = anchosRejilla_(med, tam, elec.partir), util = UTIL[ori][0];
    w[1] = Math.min(w[1], TOPE_NOMBRE); // solo con letra mínima: ahí sí se parte
    var total = suma(w);
    if (total > util) {
      var fijo = w[0] + w[1], k = (util - fijo) / (total - fijo);
      for (var j = 2; j < w.length; j++) w[j] = Math.max(16, w[j] * k);
    }
    return { tam: tam, anchos: w.map(Math.floor), orientacion: ori, pad: pad(tam) };
  }

  function rejilla_(body, p, maq) {
    var cols = p.cols || [], filas = p.filas || [];
    var CEN = DocumentApp.HorizontalAlignment.CENTER;
    var mt = matrizRejilla_(p, function (x) { return x[0]; }), nCab = mt.nCab;
    var t = body.appendTable(mt.m.map(function (r) { return r.map(String); }));
    t.setBorderColor('#d0d5e0').setBorderWidth(0.5);
    t.editAsText().setFontSize(maq.tam).setForegroundColor('#222222');
    var gr = nCab === 2 ? filaGrupos_(cols) : null;
    // Relleno y fondo de cada celda en UNA llamada (setAttributes): las tablas anchas
    // (p. ej. la de notas del Resumen) tienen más de mil celdas y cada llamada a Docs cuenta.
    var A = DocumentApp.Attribute, PAD = {};
    PAD[A.PADDING_TOP] = PAD[A.PADDING_BOTTOM] = maq.pad;
    PAD[A.PADDING_LEFT] = PAD[A.PADDING_RIGHT] = maq.pad + 1;
    for (var r = 0; r < t.getNumRows(); r++) {
      var row = t.getRow(r), f = filas[r - nCab], esPie = !!p.pie && r === t.getNumRows() - 1;
      var fondo = r < nCab || esPie ? GRIS_CAB : (f && f.sep ? GRIS_SEP : ((f && f.n % 2 === 0) ? CEBRA : null));
      for (var j = 0; j < row.getNumCells(); j++) {
        var cell = row.getCell(j), col = cols[j - 2], bg = fondo, par = pCelda_(cell);
        if (col && r < nCab) {
          bg = fondoCab_(col, r, gr);
          par.editAsText().setForegroundColor(tintaSobre_(bg));
        }
        var at = Object.assign({}, PAD);
        if (bg) at[A.BACKGROUND_COLOR] = bg;
        cell.setAttributes(at);
        if (r < nCab || esPie || (f && f.sep)) par.editAsText().setBold(true);
        if (j >= 2) par.setAlignment(CEN);
        var x = f && f.c && f.c[j - 2];
        if (x && x[2]) par.editAsText().setForegroundColor(x[2]).setBold(true);
      }
    }
    try { maq.anchos.forEach(function (a, j) { t.setColumnWidth(j, a); }); } catch (eW) {}
    var coms = p.comentarios || [];
    if (coms.length) {
      tituloSec_(body, 'Comentarios');
      coms.forEach(function (c) {
        var q = styleP_(body.appendParagraph(c.al + ' · ' + c.col + ': ' + c.txt), { size: 9, color: '#333333', sa: 2 });
        q.editAsText().setBold(0, (c.al + ' · ' + c.col).length - 1, true);
      });
    }
  }

  /** Hoja «borrador» reutilizable por profesor para exportar a Excel (como el Doc). */
  function hojaBorrador_() {
    var props = PropertiesService.getUserProperties();
    var id = props.getProperty('xlsxBorradorId');
    if (id) { try { return SpreadsheetApp.openById(id); } catch (e) {} }
    var ss = SpreadsheetApp.create('Evaluanda — Excel (borrador, no borrar)');
    props.setProperty('xlsxBorradorId', ss.getId());
    return ss;
  }
  /** Texto para setValues sin que Sheets lo convierta (fechas, fórmulas…). */
  function textoLiteral_(t) { t = String(t == null ? '' : t); return /^[\d=+\-@]/.test(t) ? "'" + t : t; }

  /** Rejilla → .xlsx: se escribe en la hoja borrador (una pestaña nueva) y se exporta. */
  function generarXlsx_(p, nombre) {
    nombre = san_(nombre);
    return conBloqueo_(function () {
      var paso = 'hoja';
      try {
        var ss = hojaBorrador_(), sh = ss.insertSheet();
        ss.getSheets().forEach(function (o) { if (o.getSheetId() !== sh.getSheetId()) ss.deleteSheet(o); });
        sh.setName(p.hoja || 'Rejilla');
        var cols = p.cols || [], filas = p.filas || [];
        var mt = matrizRejilla_(p, function (x) { return x[1] != null ? x[1] : textoLiteral_(x[0]); });
        var m = mt.m, nCab = mt.nCab, R = m.length, C = cols.length + 2;
        // Cabeceras, separadores y pie: texto literal (un «3/5» no es una fecha).
        m = m.map(function (fila, r) {
          var f = filas[r - nCab];
          return (r < nCab || r === R - 1 && p.pie || f && f.sep) ? fila.map(textoLiteral_) : fila;
        });
        // Tamaño justo: sin filas/columnas sobrantes en el .xlsx.
        if (C > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), C - sh.getMaxColumns());
        else if (C < sh.getMaxColumns()) sh.deleteColumns(C + 1, sh.getMaxColumns() - C);
        if (R < sh.getMaxRows()) sh.deleteRows(R + 1, sh.getMaxRows() - R);
        var rg = sh.getRange(1, 1, R, C).setValues(m).setFontSize(10).setVerticalAlignment('middle');
        var bgs = [], tintas = [], negrita = [], notas = [];
        var gr = nCab === 2 ? filaGrupos_(cols) : null;
        m.forEach(function (fila, r) {
          var f = filas[r - nCab], esPie = !!p.pie && r === R - 1, b = [], tn = [], ng = [], nt = [];
          var fondo = r < nCab || esPie ? GRIS_CAB : (f && f.sep ? GRIS_SEP : null);
          fila.forEach(function (v, j) {
            var col = cols[j - 2], bg = fondo, x = f && f.c && f.c[j - 2];
            if (col && r < nCab) bg = fondoCab_(col, r, gr);
            b.push(bg || null);
            tn.push(x && x[2] ? x[2] : (bg ? tintaSobre_(bg) : '#222222'));
            ng.push(r < nCab || esPie || (f && f.sep) || (x && x[2]) ? 'bold' : 'normal');
            nt.push('');
          });
          bgs.push(b); tintas.push(tn); negrita.push(ng); notas.push(nt);
        });
        (p.comentarios || []).forEach(function (c) { notas[nCab + c.f][c.c + 2] = c.txt; });
        rg.setBackgrounds(bgs).setFontColors(tintas).setFontWeights(negrita).setNotes(notas);
        if (C > 2) sh.getRange(1, 3, R, C - 2).setHorizontalAlignment('center');
        sh.getRange(1, 1, nCab, C).setWrap(true);
        // Fila de grupos: cada carpeta combinada sobre sus columnas.
        if (gr) gr.forEach(function (g, j) {
          if (!g) return;
          var k = j + 1;
          while (k < cols.length && !gr[k] && cols[k].grupo === g) k++;
          if (k - j > 1) sh.getRange(1, j + 3, 1, k - j).merge();
        });
        sh.setFrozenRows(nCab); sh.setFrozenColumns(2);
        sh.autoResizeColumns(1, C);
        for (var j = 1; j <= C; j++) if (sh.getColumnWidth(j) > 260) sh.setColumnWidth(j, 260);
        SpreadsheetApp.flush();
        paso = 'export';
        var ex = exportarUrl_('https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export?format=xlsx', 'sheet');
        if (!ex.blob) return { ok: false, error: ex.error || 'export sin archivo' };
        return { ok: true, b64: Utilities.base64Encode(ex.blob.getBytes()), nombre: nombre + '.xlsx' };
      } catch (e) {
        return { ok: false, error: 'xlsx/' + paso + ': ' + ((e && e.message) || String(e)) };
      }
    });
  }

  return { generarDoc_: generarDoc_, generarXlsx_: generarXlsx_, guardarEnCarpeta_: guardarEnCarpeta_, san_: san_,
    crearCarpetaLote_: crearCarpetaLote_ };
})();

/** Rejilla de una unidad → Excel (.xlsx), montada en una hoja «borrador» del profe. */
function exportarRejillaXlsx(payload, nombre) {
  exigirPermiso_('externo'); // la descarga del .xlsx va por URL (UrlFetchApp)
  return Pdf.generarXlsx_(payload || {}, nombre);
}

/** Los PDF se montan en un Doc y se exportan por URL: Docs + servicios externos. */
function exigirPermisosPdf_() { exigirPermiso_('docs'); exigirPermiso_('externo'); }

/** Crea la carpeta del lote de informes en Drive y devuelve su id + URL. */
function crearCarpetaLoteInformes(nombreLote) {
  exigirPermisosPdf_(); // el lote genera un Doc→PDF por alumno: mejor avisar antes de empezar
  return Pdf.crearCarpetaLote_(nombreLote);
}

/**
 * Guarda un PDF del planificador en la carpeta «Evaluanda — Planificador» del
 * profe (se crea la primera vez). Mismo nombre = se sustituye: si comparte la
 * carpeta o el archivo en Drive, el enlace sigue valiendo y muestra lo último.
 */
function guardarPdfPlannerDrive(payload, nombre) {
  if (!(payload && payload.pdfB64)) exigirPermisosPdf_(); // sin PDF del navegador se monta con Docs
  try {
    var folderId = carpetaDrive_('plannerCarpetaId', CONFIG.NOMBRE_APP + ' — Planificador');
    payload = payload || {};
    // `pdfB64`: PDF ya montado en el navegador (la semana dibujada); si no, el Doc.
    var r = payload.pdfB64
      ? Pdf.guardarEnCarpeta_(Utilities.newBlob(Utilities.base64Decode(payload.pdfB64), 'application/pdf'),
          Pdf.san_(nombre), folderId, true)
      : Pdf.generarDoc_(payload, nombre, folderId, true);
    if (r && r.ok) r.carpeta = 'https://drive.google.com/drive/folders/' + folderId;
    return r;
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
}

/** Genera el informe de un alumno/a y lo guarda como PDF en la carpeta indicada. */
function generarInformeLoteDrive(payload, nombre, folderId) {
  exigirPermisosPdf_();
  return Pdf.generarDoc_(payload || {}, nombre, folderId);
}
