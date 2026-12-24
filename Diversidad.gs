/**
 * Atención a la diversidad — coordinación entre profesionales (PT, AL, apoyo,
 * tutoría…) que trabajan con un mismo alumno.  [base, ficha, registro y PDF]
 *
 * Vive dentro de un CENTRO (reutiliza su pertenencia, roster y lock), pero con
 * una diferencia clave respecto al resto del centro: aquí SÍ hay datos de
 * alumnado (NEAE, especialmente sensibles). Por eso:
 *  - Cada alumno tiene SU PROPIO archivo (hoja de cálculo) en el Drive de quien
 *    lo crea, compartido SOLO con los profesionales elegidos y con
 *    administración/jefatura del centro. Lo protege Drive, no solo la app.
 *    (No se crea en la Unidad compartida del centro: suele verla todo el
 *    claustro, y eso rompería la confidencialidad.)
 *  - En el cuaderno común del centro solo hay un ÍNDICE ligero (pestaña
 *    _diversidad): iniciales, curso, quién interviene e id del archivo. Nada de
 *    nombres completos. El listado se pinta desde ese índice, sin abrir los
 *    archivos; solo se abre el de un alumno al entrar en su ficha.
 *  - La lista de papeles (PT, AL, Apoyo…) es por centro y la edita
 *    administración/jefatura (clave 'papelesDiversidad' en _meta).
 *
 * Todo va tras la bandera FLAGS.diversidad y exige pertenecer a un centro.
 * Funciones públicas (sin guion bajo) = invocables desde el frontend.
 */

/** ¿Puede este usuario usar Atención a la diversidad? (bandera + módulo centro). */
function diversidadDisponible() {
  var f = flagsDe_(Session.getActiveUser().getEmail());
  return !!(f.diversidad && f.centro);
}

/** Vista del módulo: alumnos visibles para mí, miembros, papeles y cursos. */
function diversidadVista() {
  Diversidad.exigirDisponible_();
  return Diversidad.vista_();
}

/** Crea un alumno (su archivo + su fila en el índice). datos: { nombre, iniciales, curso, profesionales }. */
function diversidadCrear(datos) {
  Diversidad.exigirDisponible_();
  return Diversidad.crear_(datos || {});
}

/** Ficha completa de un alumno (abre su archivo). */
function diversidadFicha(alumnoId) {
  Diversidad.exigirDisponible_();
  return Diversidad.ficha_(alumnoId);
}

/** Guarda datos y profesionales de un alumno (y ajusta con quién se comparte). */
function diversidadGuardar(alumnoId, datos) {
  Diversidad.exigirDisponible_();
  return Diversidad.guardar_(alumnoId, datos || {});
}

/** Quita un alumno del índice y manda su archivo a la papelera de Drive. */
function diversidadBorrar(alumnoId) {
  Diversidad.exigirDisponible_();
  return Diversidad.borrar_(alumnoId);
}

/** Guarda un apartado de texto de la ficha (observaciones | medidas | evaluacion). */
function diversidadGuardarApartado(alumnoId, clave, texto) {
  Diversidad.exigirDisponible_();
  return Diversidad.guardarApartado_(alumnoId, clave, texto);
}

/** Añade (o, con regId, edita) una entrada del registro de coordinación. */
function diversidadRegistrar(alumnoId, entrada) {
  Diversidad.exigirDisponible_();
  return Diversidad.registrar_(alumnoId, entrada || {});
}

/** Borra una entrada del registro de coordinación. */
function diversidadBorrarRegistro(alumnoId, regId) {
  Diversidad.exigirDisponible_();
  return Diversidad.borrarRegistro_(alumnoId, regId);
}

/** Guarda la lista de papeles del centro (administración/jefatura). */
function diversidadGuardarPapeles(lista) {
  Diversidad.exigirDisponible_();
  return Diversidad.guardarPapeles_(lista || []);
}

var Diversidad = (function () {

  // ---- bloqueo ----
  // Todas las escrituras van con Centro.conLock_ (LockService.getScriptLock),
  // común a todo el profesorado. Se ha estudiado estrecharlo y NO se puede sin
  // riesgo de pisar datos que comparten varios profesionales:
  //  - El índice (_diversidad) y los papeles (_meta) están en el cuaderno del
  //    centro, que escriben personas distintas: el lock de usuario no las
  //    ordena entre sí (solo ordena las llamadas de una misma cuenta).
  //  - La ficha de un alumno es un archivo que escriben todos sus profesionales:
  //    editar o borrar una entrada del registro localiza la fila por su índice
  //    y un deleteRow concurrente la desplaza (se escribiría o borraría la de
  //    otra persona); un apartado nuevo se añade con appendRow y dos a la vez lo
  //    duplicarían (la lectura se queda con el último y el guardado con el primero).
  //  - LockService.getDocumentLock() solo existe en scripts ligados a un
  //    documento; esta Web App es independiente (sin contenedor) y devuelve
  //    null. Y aunque lo fuera, sería el documento contenedor, no la ficha.
  //  - Un «lock por archivo» hecho a mano (marca en CacheService) no es fiable:
  //    la caché puede expulsar la marca antes de tiempo y dos ejecuciones se
  //    creerían dueñas a la vez.
  // Las secciones críticas ya son mínimas (leer la columna o la fila y
  // escribir, sin abrir archivos ni compartir con Drive dentro del lock), y solo
  // las usan las escrituras de diversidad y de centro, que son infrecuentes.

  var HOJA = '_diversidad';
  // profesionales: JSON [{ email, papel }]. firma: ver CentroFirma.gs — el índice lo puede
  // editar cualquier miembro, y de él sale qué archivo se abre y quién lo ve.
  var COLS = ['alumnoId', 'iniciales', 'curso', 'fileId', 'profesionales', 'creadoPor', 'creado', 'actualizado', 'firma'];
  var PAPELES_DEF = ['PT', 'AL', 'Apoyo', 'Tutor/a', 'Orientación'];
  var META_PAPELES = 'papelesDiversidad';
  var HOJA_FICHA = '_ficha'; // en el archivo del alumno: clave | valor
  // Apartados de texto libre de la ficha (claves de _ficha) que puede rellenar
  // cualquier profesional del alumno.
  var APARTADOS = ['observaciones', 'medidas', 'evaluacion'];
  // Registro de coordinación (la tabla de la plantilla PT/AL): una fila por
  // intervención. La fecha se pone sola (hoy) y 'papel' es quién interviene.
  var HOJA_REG = '_registro';
  var REG_COLS = ['regId', 'fecha', 'autor', 'papel', 'area', 'contenido', 'intervencion',
    'apoyos', 'evaluacion', 'observaciones', 'creado'];
  var REG_TEXTOS = { papel: 40, area: 80, contenido: 2000, intervencion: 4000, apoyos: 2000,
    evaluacion: 2000, observaciones: 4000 };

  function exigirDisponible_() {
    if (!diversidadDisponible()) throw new Error('Atención a la diversidad no está disponible.');
  }
  function yo_() { return Session.getActiveUser().getEmail(); }
  function esGestion_(rol) { return rol === 'admin' || rol === 'jefatura'; }

  // ---- caché del índice (compartida por el centro; se borra al escribir) ----
  function ckey_(cId) { return 'divi:' + cId; }
  function fkey_(fileId) { return 'divf:' + fileId; }
  function cacheGet_(k) {
    try { var v = CacheService.getScriptCache().get(k); return v ? JSON.parse(v) : null; }
    catch (e) { return null; }
  }
  function cachePut_(k, obj) {
    try {
      var s = JSON.stringify(obj);
      if (s.length < 95000) CacheService.getScriptCache().put(k, s, 300);
    } catch (e) { /* sin caché: se lee de la hoja */ }
  }
  function cacheRemove_(k) { try { CacheService.getScriptCache().remove(k); } catch (e) {} }

  // ---- índice en el cuaderno del centro ----

  /** Pestaña del índice; se crea perezosamente (como _planCompartido). */
  function hoja_(ss) {
    var sh = ss.getSheetByName(HOJA);
    if (sh) {
      if (sh.getLastColumn() < COLS.length) sh.getRange(1, 1, 1, COLS.length).setValues([COLS]);
      return sh;
    }
    try {
      sh = ss.insertSheet(HOJA);
      sh.getRange(1, 1, 1, COLS.length).setValues([COLS]);
      sh.setFrozenRows(1);
      return sh;
    } catch (e) {
      var otra = ss.getSheetByName(HOJA); // carrera: otra persona la creó a la vez
      if (otra) return otra;
      throw e;
    }
  }

  function filaAObj_(r) {
    var prof = [];
    try { prof = JSON.parse(r[4] || '[]'); } catch (e) {}
    // La celda la puede tocar cualquiera: solo una lista de { email, papel }.
    prof = Array.isArray(prof) ? prof.filter(function (x) { return x && typeof x.email === 'string'; }) : [];
    return { alumnoId: String(r[0]), iniciales: String(r[1] || ''), curso: String(r[2] || ''),
      fileId: String(r[3] || ''), profesionales: prof, creadoPor: String(r[5] || ''),
      creado: textoFechaCelda_(r[6]), firma: String(r[8] || '') };
  }
  /** Lo que se firma de una fila: todo menos «actualizado». */
  function partes_(f) {
    return [f.alumnoId, f.iniciales, f.curso, f.fileId, JSON.stringify(f.profesionales || []), f.creadoPor, f.creado || ''];
  }
  /** Fila firmada (bajo el lock del centro y con los permisos ya comprobados). */
  function objAFila_(cId, f, n) {
    f.firma = CentroFirma.firmar_('div', cId, n, partes_(f));
    return partes_(f).concat(new Date().toISOString(), f.firma);
  }
  function epoca_(cId) { return (CentroFirma.estado_(cId) || { div: 1 }).div; }
  /** Filas del índice con su posición y si su firma vale. */
  function filas_(ss) {
    var sh = ss.getSheetByName(HOJA), cId = ss.getId(), vistos = {}, out = [], ep = epoca_(cId);
    if (!sh) return out;
    sh.getDataRange().getValues().forEach(function (r, i) {
      if (!i || !r[0]) return;
      var f = filaAObj_(r);
      f.fila = i + 1;
      f.ok = !vistos[f.alumnoId] && CentroFirma.vale_(f.firma, 'div', cId, ep, partes_(f));
      if (f.ok) vistos[f.alumnoId] = true;
      out.push(f);
    });
    return out;
  }

  /** Índice + papeles del centro: de caché o con UNA apertura de la hoja. */
  function indice_(cId) {
    var c = cacheGet_(ckey_(cId));
    if (c) return c;
    var ss = Centro.abrir_(cId);
    var todas = filas_(ss);
    var papeles = [];
    try { papeles = JSON.parse(Centro.getMeta_(ss, META_PAPELES) || '[]') || []; } catch (e) {}
    var out = { filas: todas.filter(function (f) { return f.ok; }),
      alteradas: todas.filter(function (f) { return !f.ok && f.firma !== FUERA; }).length,
      papeles: papeles.length ? papeles : PAPELES_DEF.slice() };
    cachePut_(ckey_(cId), out);
    return out;
  }

  /**
   * Cambia una ficha en el índice del centro, bajo su lock: fn(ficha) la modifica, o
   * devuelve false para borrarla. Solo si sigue como se leyó. Sube la época y vuelve
   * a firmar todas, para que pegar una fila antigua no sirva. Invalida la caché.
   */
  function editarIndice_(ctx, f, fn) {
    var ss = Centro.abrir_(ctx.cId);
    Centro.conLock_(function () {
      var lista = filas_(ss).filter(function (x) { return x.ok; });
      var g = lista.filter(function (x) { return x.alumnoId === f.alumnoId; })[0];
      if (!g) throw new Error('Ese alumno ya no está.');
      if (JSON.stringify(partes_(g)) !== JSON.stringify(partes_(f))) {
        cacheRemove_(ckey_(ctx.cId));
        throw new Error('Otra persona acaba de cambiar esta ficha. Vuelve a abrirla.');
      }
      var borrar = fn(g) === false;
      firmarFilas_(ss, lista, [], epoca_(ctx.cId) + 1);
      if (borrar) hoja_(ss).deleteRow(g.fila);
    }, 'Atención a la diversidad');
  }

  /** Reescribe esas fichas firmadas con la época `n`, marca las descartadas y fija la época. */
  function firmarFilas_(ss, lista, fuera, n) {
    var sh = hoja_(ss), cId = ss.getId();
    var todas = sh.getRange(1, 1, sh.getLastRow(), COLS.length).getValues();
    lista.forEach(function (f) { todas[f.fila - 1] = objAFila_(cId, f, n); });
    fuera.forEach(function (f) { todas[f.fila - 1][COLS.length - 1] = FUERA; });
    CentroFirma.escribir_(sh, 2, todas.slice(1));
    // La época, al final (como en Centro.firmarRoster_). Con 1 no hay nada que guardar.
    if (n > 1) { SpreadsheetApp.flush(); CentroFirma.ponerEstado_(cId, { div: n }); }
    cacheRemove_(ckey_(cId));
  }

  /** Contexto común: centro activo, roster (de la caché del centro) y mi rol. */
  function ctx_() {
    var cId = Centro.activo_();
    if (!cId) throw new Error('Únete o activa un centro para usar Atención a la diversidad.');
    var p = Centro.payload_(cId);
    var yo = yo_();
    var activos = (p.roster || []).filter(function (m) { return m.estado === 'activo'; });
    var rol = Centro.rolEn_(p, yo);
    if (!rol) throw new Error('No eres miembro activo de este centro.');
    return { cId: cId, payload: p, yo: yo, rol: rol, activos: activos };
  }

  function visible_(f, ctx) {
    return esGestion_(ctx.rol) || f.creadoPor === ctx.yo ||
      (f.profesionales || []).some(function (x) { return x.email === ctx.yo; });
  }
  function puedoGestionar_(f, ctx) { return esGestion_(ctx.rol) || f.creadoPor === ctx.yo; }

  /** Fila del índice visible para mí, o error. */
  function filaVisible_(ctx, alumnoId) {
    var f = indice_(ctx.cId).filas.filter(function (x) { return x.alumnoId === alumnoId; })[0];
    if (!f || !visible_(f, ctx)) throw new Error('Ese alumno ya no está o no tienes acceso.');
    return f;
  }

  function nombres_(ctx) {
    var n = {};
    (ctx.payload.roster || []).forEach(function (m) { n[m.email] = m.nombre || m.email; });
    return n;
  }
  function conNombres_(prof, nombres) {
    return (prof || []).map(function (x) { return { email: x.email, papel: x.papel, nombre: nombres[x.email] || x.email }; });
  }

  // ---- validación ----

  function texto_(v, max) { return String(v == null ? '' : v).trim().slice(0, max); }

  function inicialesDe_(nombre) {
    return nombre.split(/\s+/).filter(Boolean).map(function (p) { return p.charAt(0).toUpperCase() + '.'; })
      .join('').slice(0, 12);
  }

  /** Normaliza los profesionales: solo miembros activos, sin repetir correo. */
  function limpiarProf_(lista, ctx) {
    var ok = {}, vistos = {};
    ctx.activos.forEach(function (m) { ok[m.email] = true; });
    return (lista || []).map(function (x) {
      return { email: texto_(x && x.email, 200).toLowerCase(), papel: texto_(x && x.papel, 40) };
    }).filter(function (x) {
      if (!x.email || !ok[x.email] || vistos[x.email]) return false;
      vistos[x.email] = true;
      return true;
    });
  }

  function limpiarDatos_(datos, ctx) {
    var nombre = texto_(datos.nombre, 120);
    if (!nombre) throw new Error('Escribe el nombre del alumno o alumna.');
    return {
      nombre: nombre,
      iniciales: CentroFirma.texto_(texto_(datos.iniciales, 12)) || CentroFirma.texto_(inicialesDe_(nombre)),
      curso: CentroFirma.texto_(texto_(datos.curso, 60)),
      profesionales: limpiarProf_(datos.profesionales, ctx)
    };
  }

  // ---- acceso al archivo del alumno ----

  /**
   * Comparte en silencio con la API de Drive (como las invitaciones del centro);
   * si no se puede (drive.file solo cubre los archivos que la app creó para ESA
   * cuenta, p. ej. cuando gestiona jefatura), cae a la del propio Sheets.
   */
  function compartir_(ss, email) {
    try {
      Drive.Permissions.create({ type: 'user', role: 'writer', emailAddress: email }, ss.getId(),
        { supportsAllDrives: true, sendNotificationEmail: false });
    } catch (e) {
      try { ss.addEditor(email); } catch (e2) { Logger.log('Diversidad.compartir_ ' + email + ': ' + e2); }
    }
  }
  function descompartir_(ss, email) {
    try {
      var res = Drive.Permissions.list(ss.getId(), { supportsAllDrives: true, fields: 'permissions(id,emailAddress)' });
      (res.permissions || []).forEach(function (p) {
        if (String(p.emailAddress || '').toLowerCase() === email) {
          Drive.Permissions.remove(ss.getId(), p.id, { supportsAllDrives: true });
        }
      });
    } catch (e) {
      try { ss.removeEditor(email); } catch (e2) { Logger.log('Diversidad.descompartir_ ' + email + ': ' + e2); }
    }
  }

  /** Quién debe tener acceso al archivo: profesionales + administración/jefatura. */
  function accesos_(prof, ctx) {
    var s = {};
    (prof || []).forEach(function (x) { s[x.email] = true; });
    ctx.activos.forEach(function (m) { if (esGestion_(m.rol)) s[m.email] = true; });
    return s;
  }

  function abrirFicha_(fileId) {
    var ss;
    try { ss = SpreadsheetApp.openById(fileId); }
    catch (e) { throw new Error('No tienes acceso a la ficha de este alumno. Pide a quien la creó que te añada.'); }
    try { CacheService.getUserCache().put(akey_(fileId), '1', 300); } catch (e) { /* se comprobará otra vez */ }
    return ss;
  }
  /** Marca «esta cuenta ha abierto el archivo hace poco» (caché del USUARIO). */
  function akey_(fileId) { return 'diva:' + fileId; }
  function abiertaHacePoco_(fileId) {
    try { return CacheService.getUserCache().get(akey_(fileId)) === '1'; } catch (e) { return false; }
  }

  function escribirFicha_(ss, d, extra) {
    var sh = ss.getSheetByName(HOJA_FICHA);
    var filas = [['clave', 'valor'], ['nombre', d.nombre], ['iniciales', d.iniciales], ['curso', d.curso]];
    Object.keys(extra || {}).forEach(function (k) { filas.push([k, extra[k]]); });
    if (!sh) {
      sh = ss.insertSheet(HOJA_FICHA);
      sh.getRange(1, 1, filas.length, 2).setValues(filas.map(sinFormulas_));
      sh.setFrozenRows(1);
      return;
    }
    // Actualiza solo las claves dadas, celda a celda: la ficha es un archivo
    // compartido y reescribirla entera pisaba el apartado que otro profesional
    // guardase entre la lectura y la escritura.
    var claves = sh.getRange(1, 1, sh.getLastRow(), 1).getValues();
    filas.slice(1).forEach(function (par) {
      for (var i = 1; i < claves.length; i++) if (claves[i][0] === par[0]) { sh.getRange(i + 1, 2).setValue(sinFormula_(par[1])); return; }
      sh.appendRow(sinFormulas_(par));
    });
  }

  /** Pestaña del registro; en texto plano para que Sheets no convierta fechas ni números. */
  function hojaRegistro_(ss) {
    var sh = ss.getSheetByName(HOJA_REG);
    if (sh) return sh;
    sh = ss.insertSheet(HOJA_REG);
    sh.getRange(1, 1, sh.getMaxRows(), REG_COLS.length).setNumberFormat('@');
    sh.getRange(1, 1, 1, REG_COLS.length).setValues([REG_COLS]);
    sh.setFrozenRows(1);
    return sh;
  }

  /** Contenido del archivo del alumno: claves de _ficha + registro (más reciente primero). */
  function leerAlumno_(ss) {
    var o = {};
    var sh = ss.getSheetByName(HOJA_FICHA);
    if (sh) sh.getDataRange().getValues().slice(1).forEach(function (r) { if (r[0]) o[r[0]] = r[1]; });
    var reg = [];
    var shr = ss.getSheetByName(HOJA_REG);
    if (shr) {
      reg = shr.getDataRange().getValues().slice(1).filter(function (r) { return r[0]; }).map(function (r) {
        var e = {};
        REG_COLS.forEach(function (c, i) { e[c] = String(r[i] == null ? '' : r[i]); });
        e.fecha = textoFechaCelda_(r[1]);
        return e;
      }).sort(function (a, b) {
        if (a.fecha !== b.fecha) return a.fecha < b.fecha ? 1 : -1;
        return a.creado < b.creado ? 1 : -1;
      });
    }
    return { datos: o, registro: reg };
  }

  /**
   * Contenido del alumno, de caché o abriendo su archivo. La caché es común a todo
   * el profesorado: antes de servirla, esta cuenta tiene que haber podido abrir el
   * archivo en Drive.
   */
  function alumno_(f) {
    var ss = abiertaHacePoco_(f.fileId) ? null : abrirFicha_(f.fileId);
    var o = cacheGet_(fkey_(f.fileId));
    if (!o) { o = leerAlumno_(ss || abrirFicha_(f.fileId)); cachePut_(fkey_(f.fileId), o); }
    return o;
  }

  // ---- revisión del índice (la dirige Centro.revision_ / Centro.confirmar_) ----

  var FUERA = 'descartada'; // en «firma»: revisada y no aceptada (deja de avisarse)

  function porRevisar_(ss) {
    return filas_(ss).filter(function (f) { return f.firma !== FUERA; })
      .map(function (f) { f.partes = partes_(f); return f; });
  }

  /**
   * Fichas por revisar con lo que no cuadra: el archivo debe ser de quien consta
   * como autor y llevar dentro el mismo id de alumno. Abrirlos cuesta 1-2 s cada
   * uno: pasado un tiempo, el resto queda como «sin comprobar».
   */
  function avisos_(fichas, nombres) {
    var fin = Date.now() + 180000, ids = {};
    return validasPrimero_(fichas).map(function (f) {
      var aviso = '';
      if (ids[f.alumnoId]) aviso = 'Está repetida.';
      ids[f.alumnoId] = true;
      if (!aviso && !f.ok) {
        if (Date.now() > fin) aviso = 'Sin comprobar (demasiadas fichas).';
        else {
          try {
            var ss = SpreadsheetApp.openById(f.fileId), d = ss.getOwner(), sh = ss.getSheetByName(HOJA_FICHA);
            var id = sh && sh.getDataRange().getValues().filter(function (r) { return r[0] === 'alumnoId'; })[0];
            if (!id || String(id[1]) !== f.alumnoId) aviso = 'El archivo no es el de este alumno o alumna.';
            else if (!d || String(d.getEmail() || '').toLowerCase() !== f.creadoPor.toLowerCase()) {
              aviso = 'El archivo no pertenece a quien consta como autor.';
            }
          } catch (e) { aviso = 'No puedes abrir su archivo.'; }
        }
        if (!aviso) aviso = 'Alguien la ha cambiado a mano: comprueba quién consta en ella.';
      }
      return { fila: f.fila, iniciales: f.iniciales, curso: f.curso, ok: f.ok, aviso: aviso,
        autor: nombres[f.creadoPor] || f.creadoPor, profesionales: conNombres_(f.profesionales, nombres) };
    });
  }

  /** Centro de antes de las firmas: da por buenas las fichas que ya tenía. Bajo el lock del centro. */
  function firmarExistente_(ss) {
    if (!ss.getSheetByName(HOJA)) return;
    var fichas = filas_(ss);
    confirmar_(ss, fichas, fichas.map(function (f) { return f.fila; }), 1);
  }

  /** Firma las fichas aceptadas (por su fila) y descarta el resto. Bajo el lock del centro. */
  function confirmar_(ss, fichas, aceptadas, epoca) {
    if (!fichas.length) return;
    var ids = {}, si = [], no = [];
    validasPrimero_(fichas).forEach(function (f) {
      if (aceptadas.indexOf(f.fila) < 0 || ids[f.alumnoId]) { no.push(f); return; }
      ids[f.alumnoId] = true;
      f.iniciales = CentroFirma.texto_(f.iniciales); f.curso = CentroFirma.texto_(f.curso);
      si.push(f);
    });
    firmarFilas_(ss, si, no, epoca || epoca_(ss.getId()) + 1);
  }
  /** Las de firma válida, delante: una copia puesta a mano encima no le quita el sitio a la buena. */
  function validasPrimero_(fichas) {
    return fichas.slice().sort(function (a, b) { return (b.ok ? 1 : 0) - (a.ok ? 1 : 0) || a.fila - b.fila; });
  }

  // ---- operaciones ----

  function vista_() {
    var cId = Centro.activo_();
    if (!cId) return { centroActivo: false };
    var ctx = ctx_();
    var idx = indice_(cId);
    var nombres = nombres_(ctx);
    var cursos = {};
    (ctx.payload.programaciones || []).forEach(function (p) { if (p.curso) cursos[p.curso] = true; });
    var alumnos = idx.filas.filter(function (f) { return visible_(f, ctx); }).map(function (f) {
      if (f.curso) cursos[f.curso] = true;
      return { alumnoId: f.alumnoId, iniciales: f.iniciales, curso: f.curso,
        profesionales: conNombres_(f.profesionales, nombres) };
    }).sort(function (a, b) {
      if (a.curso !== b.curso) return a.curso < b.curso ? -1 : 1;
      return a.iniciales < b.iniciales ? -1 : a.iniciales > b.iniciales ? 1 : 0;
    });
    return {
      centroActivo: true, nombreCentro: ctx.payload.nombre, yo: ctx.yo,
      puedoPapeles: esGestion_(ctx.rol), papeles: idx.papeles,
      alteradas: ctx.rol === 'admin' ? idx.alteradas : 0,
      miembros: ctx.activos.map(function (m) { return { email: m.email, nombre: m.nombre || m.email }; })
        .sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }),
      cursos: Object.keys(cursos).sort(function (a, b) { return a.localeCompare(b, 'es'); }),
      alumnos: alumnos
    };
  }

  function crear_(datos) {
    var ctx = ctx_();
    var d = limpiarDatos_(datos, ctx);
    // Archivo en MI Drive (ver cabecera: nunca en la Unidad compartida).
    var file = Drive.Files.create({ name: CONFIG.NOMBRE_APP + ' — Diversidad — ' + d.iniciales,
      mimeType: 'application/vnd.google-apps.spreadsheet' });
    var ss = SpreadsheetApp.openById(file.id);
    var alumnoId = Datos.nuevoId_('alu');
    var ahora = new Date().toISOString();
    escribirFicha_(ss, d, { alumnoId: alumnoId, creadoPor: ctx.yo, creado: ahora });
    var defecto = ss.getSheets()[0];
    if (defecto && defecto.getName() !== HOJA_FICHA) ss.deleteSheet(defecto);
    var acc = accesos_(d.profesionales, ctx);
    Object.keys(acc).forEach(function (email) { if (email !== ctx.yo) compartir_(ss, email); });
    var fila = { alumnoId: alumnoId, iniciales: d.iniciales, curso: d.curso, fileId: file.id,
      profesionales: d.profesionales, creadoPor: ctx.yo, creado: ahora };
    var centroSs = Centro.abrir_(ctx.cId);
    Centro.conLock_(function () {
      var sh = hoja_(centroSs);
      CentroFirma.escribir_(sh, Datos.filaFinal_(sh, 1), [objAFila_(ctx.cId, fila, epoca_(ctx.cId))]);
    }, 'Atención a la diversidad');
    cacheRemove_(ckey_(ctx.cId));
    return { alumnoId: alumnoId };
  }

  function ficha_(alumnoId) {
    var ctx = ctx_();
    var f = filaVisible_(ctx, alumnoId);
    return respuestaFicha_(ctx, f, alumno_(f));
  }

  /** Tras escribir en el archivo del alumno (ya abierto): relee, recachea y responde, sin reabrirlo. */
  function releer_(ctx, f, ss) {
    var o = leerAlumno_(ss);
    cachePut_(fkey_(f.fileId), o);
    return respuestaFicha_(ctx, f, o);
  }

  /** Ficha para el cliente a partir de la fila del índice y el contenido del archivo. */
  function respuestaFicha_(ctx, f, o) {
    var nombres = nombres_(ctx);
    var gestiono = puedoGestionar_(f, ctx);
    var apartados = {};
    APARTADOS.forEach(function (k) { apartados[k] = String(o.datos[k] || ''); });
    var mio = (f.profesionales || []).filter(function (x) { return x.email === ctx.yo; })[0];
    return {
      alumnoId: f.alumnoId, nombre: String(o.datos.nombre || ''), iniciales: f.iniciales, curso: f.curso,
      profesionales: conNombres_(f.profesionales, nombres),
      creadoPor: nombres[f.creadoPor] || f.creadoPor, puedoGestionar: gestiono,
      apartados: apartados, miPapel: mio ? mio.papel : '',
      // Programaciones publicadas en el centro para el curso del alumno (enlace
      // a lo que se trabaja en clase; sus áreas sugieren el campo «Área»).
      programaciones: (ctx.payload.programaciones || []).filter(function (p) {
        return f.curso && String(p.curso || '').trim().toLowerCase() === f.curso.trim().toLowerCase();
      }).map(function (p) { return { pubId: p.pubId, area: p.area, autor: nombres[p.email] || p.email }; }),
      registro: o.registro.map(function (e) {
        return { regId: e.regId, fecha: e.fecha, autor: nombres[e.autor] || e.autor, papel: e.papel,
          area: e.area, contenido: e.contenido, intervencion: e.intervencion, apoyos: e.apoyos,
          evaluacion: e.evaluacion, observaciones: e.observaciones, puedoEditar: gestiono || e.autor === ctx.yo };
      })
    };
  }

  function guardarApartado_(alumnoId, clave, texto) {
    if (APARTADOS.indexOf(clave) < 0) throw new Error('Apartado no válido.');
    var ctx = ctx_();
    var f = filaVisible_(ctx, alumnoId);
    var ss = abrirFicha_(f.fileId);
    var v = texto_(texto, 20000);
    Centro.conLock_(function () {
      var sh = ss.getSheetByName(HOJA_FICHA);
      var d = sh.getDataRange().getValues();
      for (var i = 1; i < d.length; i++) if (d[i][0] === clave) { sh.getRange(i + 1, 2).setValue(sinFormula_(v)); return; }
      sh.appendRow([clave, sinFormula_(v)]);
    }, 'La ficha');
    // Actualiza la caché en sitio (el cliente ya tiene el texto; no hace falta releer).
    var o = cacheGet_(fkey_(f.fileId));
    if (o) { o.datos[clave] = v; cachePut_(fkey_(f.fileId), o); }
    return { ok: true };
  }

  function fechaValida_(v) {
    var t = texto_(v, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t :
      Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }

  function registrar_(alumnoId, entrada) {
    var ctx = ctx_();
    var f = filaVisible_(ctx, alumnoId);
    var e = { fecha: fechaValida_(entrada.fecha) };
    Object.keys(REG_TEXTOS).forEach(function (k) { e[k] = texto_(entrada[k], REG_TEXTOS[k]); });
    if (!e.contenido && !e.intervencion && !e.observaciones) {
      throw new Error('Escribe al menos el contenido, la intervención o una observación.');
    }
    var regId = texto_(entrada.regId, 40);
    var ss = abrirFicha_(f.fileId);
    Centro.conLock_(function () {
      var sh = hojaRegistro_(ss);
      if (!regId) {
        var nueva = { regId: Datos.nuevoId_('reg'), autor: ctx.yo, creado: new Date().toISOString() };
        sh.appendRow(sinFormulas_(REG_COLS.map(function (c) { return nueva[c] != null ? nueva[c] : e[c]; })));
        return;
      }
      var d = sh.getDataRange().getValues();
      for (var i = 1; i < d.length; i++) {
        if (String(d[i][0]) !== regId) continue;
        if (!puedoGestionar_(f, ctx) && d[i][2] !== ctx.yo) throw new Error('Solo puedes editar tus propias entradas.');
        sh.getRange(i + 1, 1, 1, REG_COLS.length).setValues([sinFormulas_(REG_COLS.map(function (c, j) {
          return e[c] != null ? e[c] : d[i][j];
        }))]);
        return;
      }
      throw new Error('Esa entrada ya no existe.');
    }, 'El registro');
    return releer_(ctx, f, ss);
  }

  function borrarRegistro_(alumnoId, regId) {
    var ctx = ctx_();
    var f = filaVisible_(ctx, alumnoId);
    var ss = abrirFicha_(f.fileId);
    Centro.conLock_(function () {
      var sh = ss.getSheetByName(HOJA_REG);
      var d = sh ? sh.getDataRange().getValues() : [];
      for (var i = d.length - 1; i >= 1; i--) {
        if (String(d[i][0]) !== regId) continue;
        if (!puedoGestionar_(f, ctx) && d[i][2] !== ctx.yo) throw new Error('Solo puedes borrar tus propias entradas.');
        sh.deleteRow(i + 1);
      }
    }, 'El registro');
    return releer_(ctx, f, ss);
  }

  function guardar_(alumnoId, datos) {
    var ctx = ctx_();
    var f = filaVisible_(ctx, alumnoId);
    if (!puedoGestionar_(f, ctx)) throw new Error('Solo quien creó la ficha o jefatura puede cambiarla.');
    var d = limpiarDatos_(datos, ctx);
    var ss = abrirFicha_(f.fileId);
    escribirFicha_(ss, d);
    // Ajusta el acceso: entra quien se añade; sale quien se quita (salvo el
    // creador y administración/jefatura, que siempre conservan el acceso).
    var antes = accesos_(f.profesionales, ctx), ahora = accesos_(d.profesionales, ctx);
    Object.keys(ahora).forEach(function (e) { if (!antes[e] && e !== f.creadoPor) compartir_(ss, e); });
    Object.keys(antes).forEach(function (e) { if (!ahora[e] && e !== f.creadoPor) descompartir_(ss, e); });
    editarIndice_(ctx, f, function (g) { g.iniciales = d.iniciales; g.curso = d.curso; g.profesionales = d.profesionales; });
    f.iniciales = d.iniciales; f.curso = d.curso; f.profesionales = d.profesionales;
    return releer_(ctx, f, ss);
  }

  function borrar_(alumnoId) {
    var ctx = ctx_();
    var f = filaVisible_(ctx, alumnoId);
    if (!puedoGestionar_(f, ctx)) throw new Error('Solo quien creó la ficha o jefatura puede eliminarla.');
    editarIndice_(ctx, f, function () { return false; });
    // A la papelera de Drive (recuperable 30 días). Solo puede quien lo creó
    // (drive.file); si lo borra jefatura, el archivo queda en el Drive del
    // creador, ya fuera del índice.
    try { Drive.Files.update({ trashed: true }, f.fileId, null, { supportsAllDrives: true }); }
    catch (e) { Logger.log('Diversidad.borrar_ papelera: ' + e); }
    cacheRemove_(fkey_(f.fileId));
    return { ok: true };
  }

  function guardarPapeles_(lista) {
    var ctx = ctx_();
    if (!esGestion_(ctx.rol)) throw new Error('Solo administración o jefatura puede cambiar los papeles.');
    var vistos = {};
    var limpia = lista.map(function (p) { return texto_(p, 40); }).filter(function (p) {
      var k = p.toLowerCase();
      if (!p || vistos[k]) return false;
      vistos[k] = true;
      return true;
    }).slice(0, 20);
    if (!limpia.length) throw new Error('Deja al menos un papel.');
    var centroSs = Centro.abrir_(ctx.cId);
    Centro.conLock_(function () { Centro.setMeta_(centroSs, META_PAPELES, JSON.stringify(limpia)); },
      'Atención a la diversidad');
    cacheRemove_(ckey_(ctx.cId));
    return { papeles: limpia };
  }

  return {
    exigirDisponible_: exigirDisponible_, porRevisar_: porRevisar_, avisos_: avisos_, confirmar_: confirmar_, firmarExistente_: firmarExistente_,
    vista_: vista_, crear_: crear_, ficha_: ficha_,
    guardar_: guardar_, borrar_: borrar_, guardarPapeles_: guardarPapeles_,
    guardarApartado_: guardarApartado_, registrar_: registrar_, borrarRegistro_: borrarRegistro_
  };
})();
