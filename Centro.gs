/**
 * Centro (claustro compartido) — identidad y pertenencia.  [rebanada 1 de 3]
 *
 * Un "centro" es un cuaderno común (hoja de cálculo) donde el profesorado de un
 * mismo cole publica sus programaciones para verlas entre sí, con un tablón de
 * ausencias del día. Este archivo cubre lo básico: crear el centro, invitar,
 * unirse, listar mis centros (multi-centro), roles y cambio de administrador.
 * PUBLICAR programaciones, la _agenda y el tablón de _ausencias vienen en las
 * rebanadas 2 y 3.
 *
 * Claves del diseño (ver la propuesta de arquitectura del proyecto):
 *  - El cuaderno del centro NO vive en tu Drive (el del dueño del código): vive
 *    en una Unidad compartida del cole si la hay, o en el Drive del admin del
 *    centro como plan B. Así el dueño de Evaluanda nunca custodia estos datos.
 *  - Como Evaluanda corre `executeAs: USER_ACCESSING`, cada llamada se ejecuta
 *    como el profe que entra. Para leer/escribir el cuaderno del centro basta el
 *    scope `spreadsheets` (que ya tenemos): NO está limitado por fichero como
 *    `drive.file`, así que abre por id cualquier hoja a la que la cuenta tenga
 *    acceso. El acceso lo concede el admin al invitar (Drive.Permissions).
 *  - Multi-centro: un interino puede pertenecer a varios coles. La lista de
 *    centros y cuál está activo viven en las propiedades del usuario, igual que
 *    `cuadernoId` o `cursoActivo`.
 *  - Solo programación: aquí nunca viaja alumnado ni notas (eso se blinda en la
 *    rebanada de publicación).
 */

/** Cabeceras de cada pestaña del cuaderno del CENTRO (distinto del personal). */
var CENTRO_ESQUEMA = {
  _meta: ['clave', 'valor'],
  // Quién pertenece y con qué rol. 'nombre' va en claro: es profesorado, no
  // alumnado (nada que cifrar). rol: admin | jefatura | miembro.
  // 'propuesto' = 'admin' si falta que alguien confirme ese cargo. 'firma': ver
  // CentroFirma.gs (una fila sin firma válida no da ningún permiso).
  _roster: ['email', 'nombre', 'rol', 'estado', 'unido', 'propuesto', 'firma'],
  // Programación de un área completa publicada por un profe (rebanada 2).
  // 'contenido' es JSON (unidades + sesiones + criterios; sin alumnado ni notas).
  _publicaciones: ['pubId', 'email', 'area', 'curso', 'cursoAcademico', 'titulo', 'contenido', 'actualizado', 'version'],
  // Agenda diaria para el tablón de ausencias (rebanada 3): una fila por
  // profe/día/franja con la sesión que toca (título/páginas/deberes).
  _agenda: ['email', 'fecha', 'hora', 'clase', 'sesion', 'actualizado'],
  // Ausencias del día, marcadas por admin o jefatura (rebanada 3).
  _ausencias: ['fecha', 'email', 'motivo', 'marcadoPor', 'creado']
  // NOTA: la pestaña de planificación compartida (_planCompartido) NO se define
  // aquí a propósito. La crea de forma perezosa PlanCompartido.gs (solo cuando
  // se usa la feature, tras su bandera), para que este esquema —que se asegura
  // para TODO el que abra un centro— no cambie para quien no la tiene.
};

/** Versión del esquema del cuaderno del centro (para migraciones futuras). */
var CENTRO_ESQUEMA_VERSION = 1;

// ---------------------------------------------------------------------------
// API que llama el cliente (google.script.run).
// ---------------------------------------------------------------------------

/** ¿Tiene este usuario acceso a la superficie del centro? (bandera de CONFIG). */
function centroDisponible() {
  return !!flagsDe_(Session.getActiveUser().getEmail()).centro;
}

/**
 * Estado del centro para el cliente: si la superficie está activa, mis centros
 * (multi-centro) y cuál está activo. No abre ningún cuaderno de centro: es una
 * lectura barata de propiedades, apta para el arranque.
 */
function centroEstado() {
  if (!centroDisponible()) return { disponible: false, centros: [], activo: '', yo: '' };
  return {
    disponible: true,
    centros: Centro.mios_(),
    activo: Centro.activo_(),
    yo: Session.getActiveUser().getEmail()
  };
}

/**
 * Vista completa del Centro en UNA sola llamada: estado, nombre, mi rol, roster,
 * ausencias de hoy y programaciones. Abre la hoja como mucho una vez (y con
 * caché compartida, a menudo ninguna). Sustituye a encadenar tres llamadas
 * (estado, ausencias de hoy y programaciones).
 */
function centroVista() {
  Centro.exigirDisponible_();
  return Centro.vista_();
}

/** Crea un centro nuevo. payload: { nombre, unidadCompartidaId? }. */
function centroCrear(payload) {
  Centro.exigirDisponible_();
  return Centro.crear_(payload || {});
}

/** Une al usuario a un centro por su código (id del cuaderno). */
function centroUnir(codigo) {
  Centro.exigirDisponible_();
  return Centro.unir_(codigo);
}

/** Sale de un centro (marca baja en el roster y lo quita de mis centros). */
function centroSalir(centroId) {
  Centro.exigirDisponible_();
  return Centro.salir_(centroId);
}

/** Fija cuál de mis centros está activo (multi-centro). */
function centroFijar(centroId) {
  Centro.exigirDisponible_();
  return Centro.fijar_(centroId);
}

/** Invita a varios correos (el admin comparte el cuaderno y los mete al roster). */
function centroInvitar(centroId, emails) {
  Centro.exigirDisponible_();
  exigirPermiso_('correo');
  return Centro.invitar_(centroId, emails || []);
}

/** Cambia el rol de un miembro (admin | jefatura | miembro). Solo admin. */
function centroCambiarRol(centroId, email, rol) {
  Centro.exigirDisponible_();
  return Centro.cambiarRol_(centroId, email, rol);
}

/** Traspasa la administración a otra persona (y la propiedad del fichero). */
function centroTraspasarAdmin(centroId, email) {
  Centro.exigirDisponible_();
  return Centro.traspasarAdmin_(centroId, email);
}

/** Roster de un centro (para las pantallas de gestión del admin). */
function centroRoster(centroId) {
  Centro.exigirDisponible_();
  return Centro.roster_(Centro.abrir_(centroId));
}

/** Elimina a un miembro del centro (admin): lo saca del roster y le quita acceso. */
function centroEliminarMiembro(centroId, email) {
  Centro.exigirDisponible_();
  return Centro.eliminar_(centroId, email);
}

/** Acepta o rechaza a quien está propuesto como administrador (el principal o jefatura). */
function centroConfirmarAdmin(centroId, email, si) {
  Centro.exigirDisponible_();
  return Centro.confirmarAdmin_(centroId, email, !!si);
}

/** Cargos y fichas con lo que alguien ha cambiado a mano en la hoja (administración). */
function centroRevision(centroId) {
  Centro.exigirDisponible_();
  return Centro.revision_(centroId);
}

/** Vuelve a firmar lo revisado. sel: { huella, roles: { correo: rol }, fichas: [fila] }; lo que falta queda fuera. */
function centroConfirmar(centroId, sel) {
  Centro.exigirDisponible_();
  return Centro.confirmar_(centroId, sel || {});
}

/** Reenvía el correo de invitación (con el código) a un miembro. */
function centroReenviar(centroId, email) {
  Centro.exigirDisponible_();
  return Centro.reenviar_(centroId, email);
}

// ---- publicar / ver programaciones (rebanada 2) ----

/** Publica (o actualiza) la programación de un área/curso en el centro activo. */
function centroPublicar(area, curso) {
  Centro.exigirDisponible_();
  return Centro.publicar_(area, curso);
}

/** Retira del centro mi programación de un área/curso. */
function centroDespublicar(area, curso) {
  Centro.exigirDisponible_();
  return Centro.despublicar_(area, curso);
}

/** Contenido completo de una programación publicada (para verla). */
function centroProgramacion(pubId) {
  Centro.exigirDisponible_();
  return Centro.programacion_(pubId);
}

/** Sesiones (de todas las programaciones) con fecha en [desde, hasta], para la vista semanal. */
function centroSemana(desde, hasta) {
  Centro.exigirDisponible_();
  return Centro.semana_(desde, hasta);
}

/** Datos del panel de publicar: áreas publicables + estado de la sync nocturna. */
function centroPublicarInfo() {
  Centro.exigirDisponible_();
  return { areas: Centro.publicables_(), autoSync: Centro.autoSyncEstado_().on };
}

/** Publica (o actualiza) de golpe TODAS mis áreas en el centro activo. */
function centroPublicarTodo() {
  Centro.exigirDisponible_();
  return Centro.publicarTodo_();
}

/** Activa/desactiva la sincronización nocturna (crea o borra el trigger). */
function centroAutoSyncActivar(on) {
  Centro.exigirDisponible_();
  if (on) exigirPermiso_('tareas');
  return Centro.autoSyncActivar_(!!on);
}

/**
 * Handler del trigger diario (se ejecuta como el usuario que lo creó). No exige
 * la bandera ni lanza nunca: solo refresca la publicación si el usuario la dejó
 * activada. Debe existir como función global para que ScriptApp lo encuentre.
 */
function centroSyncNocturno() {
  Centro.syncNocturno_();
}

// ---- ausencias del día + agenda (rebanada 3) ----

/** Marca una ausencia (admin o jefatura). fecha vacía = hoy. */
function centroMarcarAusencia(email, fecha, motivo) {
  Centro.exigirDisponible_();
  return Centro.marcarAusencia_(email, fecha, motivo);
}

/** Quita una ausencia (admin o jefatura). fecha vacía = hoy. */
function centroQuitarAusencia(email, fecha) {
  Centro.exigirDisponible_();
  return Centro.quitarAusencia_(email, fecha);
}

/** Agenda publicada de un docente para un día (para el tablón de ausencias). */
function centroAgendaDia(email, fecha) {
  Centro.exigirDisponible_();
  return Centro.agendaDia_(email, fecha);
}

var Centro = (function () {

  // ---- disponibilidad y estado por usuario ----

  function exigirDisponible_() {
    if (!centroDisponible()) throw new Error('La función de centro no está disponible para tu cuenta.');
  }

  function yo_() { return Session.getActiveUser().getEmail(); }

  /** Mis centros: [{ id, nombre, rol }], desde las propiedades del usuario. */
  function mios_() {
    try {
      var v = JSON.parse(propUsuario_('centros') || '[]');
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }

  function perteneceo_(id) { return mios_().some(function (c) { return c.id === id; }); }

  /** Mapa curso escolar → centro enlazado, desde las propiedades del usuario. */
  function mapaCursoCentro_() {
    try {
      var v = JSON.parse(propUsuario_('centrosPorCurso') || '{}');
      return (v && typeof v === 'object') ? v : {};
    } catch (e) { return {}; }
  }
  function guardarMapaCursoCentro_(m) { ponerPropUsuario_('centrosPorCurso', JSON.stringify(m)); }

  /**
   * Centro del CURSO ESCOLAR activo (no un «centro activo» global): cada curso
   * recuerda su centro. Migra el antiguo `centroActivo` global atándolo al curso
   * actual la primera vez. Devuelve '' si este curso no tiene centro enlazado.
   */
  function activo_() {
    var curso = Cursos.activo_();
    var m = mapaCursoCentro_();
    var id = m[curso] || '';
    if (!id) {
      var legacy = propUsuario_('centroActivo');
      if (legacy && perteneceo_(legacy)) {
        m[curso] = legacy; guardarMapaCursoCentro_(m);
        borrarPropUsuario_('centroActivo');
        id = legacy;
      }
    }
    return (id && perteneceo_(id)) ? id : '';
  }

  /** Enlaza el curso escolar activo a un centro al que perteneces. */
  function fijar_(centroId) {
    if (!perteneceo_(centroId)) throw new Error('No perteneces a ese centro.');
    var m = mapaCursoCentro_();
    m[Cursos.activo_()] = centroId;
    guardarMapaCursoCentro_(m);
    return centroEstado();
  }

  /** Añade (o actualiza) un centro en mi lista y lo enlaza al curso actual. */
  function recordar_(ficha) {
    var lista = mios_().filter(function (c) { return c.id !== ficha.id; });
    lista.push({ id: ficha.id, nombre: ficha.nombre, rol: ficha.rol });
    ponerPropUsuario_('centros', JSON.stringify(lista));
    var m = mapaCursoCentro_();
    m[Cursos.activo_()] = ficha.id;
    guardarMapaCursoCentro_(m);
  }

  function olvidar_(centroId) {
    var lista = mios_().filter(function (c) { return c.id !== centroId; });
    ponerPropUsuario_('centros', JSON.stringify(lista));
    // Deshace el enlace de cualquier curso que apuntara a ese centro.
    var m = mapaCursoCentro_(), cambiado = false;
    Object.keys(m).forEach(function (k) { if (m[k] === centroId) { delete m[k]; cambiado = true; } });
    if (cambiado) guardarMapaCursoCentro_(m);
  }

  // ---- Drive: crear el fichero en la ubicación adecuada ----

  /**
   * Crea la hoja de cálculo del centro y devuelve { id, ubicacion }.
   * Intenta la Unidad compartida indicada (fichero de la organización, sobrevive
   * a que el admin se vaya); si no se puede, cae al Drive del usuario (plan B).
   * Se usa la API de Drive (servicio avanzado), que respeta `drive.file`.
   */
  function crearFichero_(nombre, unidadCompartidaId) {
    var recurso = { name: nombre, mimeType: 'application/vnd.google-apps.spreadsheet' };
    if (unidadCompartidaId) {
      try {
        var enUC = Drive.Files.create(
          { name: nombre, mimeType: recurso.mimeType, parents: [unidadCompartidaId] },
          null,
          { supportsAllDrives: true }
        );
        return { id: enUC.id, ubicacion: 'unidadCompartida' };
      } catch (e) {
        // Sin permiso en la Unidad compartida (política del dominio): plan B.
        Logger.log('Centro.crearFichero_: Unidad compartida no disponible: ' + e);
      }
    }
    var propio = Drive.Files.create(recurso);
    return { id: propio.id, ubicacion: 'driveAdmin' };
  }

  /** ¿El fichero vive en una Unidad compartida? (para decidir el traspaso). */
  function enUnidadCompartida_(id) {
    try {
      var meta = Drive.Files.get(id, { fields: 'driveId', supportsAllDrives: true });
      return !!(meta && meta.driveId);
    } catch (e) { return false; }
  }

  // ---- esquema del cuaderno del centro ----

  function inicializar_(ss, nombre) {
    var defecto = ss.getSheets()[0];
    Object.keys(CENTRO_ESQUEMA).forEach(function (n) { crearHoja_(ss, n, CENTRO_ESQUEMA[n]); });
    setMeta_(ss, 'esquemaVersion', CENTRO_ESQUEMA_VERSION);
    setMeta_(ss, 'centroId', ss.getId());
    setMeta_(ss, 'nombre', nombre);
    setMeta_(ss, 'adminEmail', yo_());
    setMeta_(ss, 'rev', 0);
    setMeta_(ss, 'creado', new Date().toISOString());
    if (defecto && CENTRO_ESQUEMA[defecto.getName()] === undefined) ss.deleteSheet(defecto);
  }

  /** Garantiza que un centro ya creado tiene todas las pestañas/columnas. */
  function asegurar_(ss) {
    Object.keys(CENTRO_ESQUEMA).forEach(function (n) {
      var sh = ss.getSheetByName(n);
      if (!sh) { crearHoja_(ss, n, CENTRO_ESQUEMA[n]); return; }
      var cab = CENTRO_ESQUEMA[n];
      if (sh.getLastColumn() < cab.length) {
        var faltan = cab.slice(sh.getLastColumn());
        sh.getRange(1, sh.getLastColumn() + 1, 1, faltan.length).setValues([faltan]);
      }
    });
  }

  function crearHoja_(ss, nombre, cabeceras) {
    var sh = ss.getSheetByName(nombre) || ss.insertSheet(nombre);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, cabeceras.length).setValues([cabeceras]);
      sh.setFrozenRows(1);
    }
    return sh;
  }

  function setMeta_(ss, clave, valor) {
    var sh = ss.getSheetByName('_meta');
    var datos = sh.getDataRange().getValues();
    for (var i = 1; i < datos.length; i++) {
      if (datos[i][0] === clave) { sh.getRange(i + 1, 2).setValue(sinFormula_(valor)); return; }
    }
    sh.appendRow([clave, sinFormula_(valor)]);
  }

  function getMeta_(ss, clave) {
    var sh = ss.getSheetByName('_meta');
    var datos = sh.getDataRange().getValues();
    for (var i = 1; i < datos.length; i++) if (datos[i][0] === clave) return datos[i][1];
    return '';
  }

  /** Sube el contador 'rev' (invalida la caché de los miembros). */
  function subirRev_(ss) {
    var n = Number(getMeta_(ss, 'rev')) || 0;
    setMeta_(ss, 'rev', n + 1);
    cacheRemove_('vf', ss.getId()); // cualquier escritura invalida la vista cacheada
    return n + 1;
  }

  // ---- caché compartida (CacheService) para no reabrir la hoja en cada lectura ----
  // La parte pesada es abrir la HdC del centro (1-2 s). Guardamos el «payload» ya
  // montado (roster + programaciones + ausencias de hoy) en la caché de script,
  // COMPARTIDA por todo el claustro: el primer miembro tras un cambio paga la
  // apertura; el resto lee de caché. Se borra sola al escribir (subirRev_) y con
  // un TTL corto (por si cambia el día). Nunca se cachea nada específico de un
  // usuario: el rol/«mía» se calcula encima del payload compartido.
  function cacheGet_(tipo, id) {
    try { var v = CacheService.getScriptCache().get('c:' + tipo + ':' + id); return v ? JSON.parse(v) : null; }
    catch (e) { return null; }
  }
  function cachePut_(tipo, id, obj, ttl) {
    try {
      var s = JSON.stringify(obj);
      if (s.length < 95000) CacheService.getScriptCache().put('c:' + tipo + ':' + id, s, ttl || 300);
    } catch (e) { /* sin caché: se seguirá leyendo de la hoja */ }
  }
  function cacheRemove_(tipo, id) {
    try { CacheService.getScriptCache().remove('c:' + tipo + ':' + id); } catch (e) {}
  }

  /**
   * Payload COMPARTIDO del centro (todo lo que no depende del usuario): nombre,
   * roster, programaciones (ligeras) y ausencias de hoy. De caché o, si falla,
   * con UNA sola apertura de la hoja.
   */
  function payloadCentro_(cId) {
    var cached = cacheGet_('vf', cId);
    if (cached) return cached;
    var ss = abrir_(cId);
    var pubs = leerPublicaciones_(ss).map(function (p) {
      return { pubId: p.pubId, email: p.email, area: p.area, curso: p.curso,
        cursoAcademico: p.cursoAcademico, titulo: p.titulo, actualizado: p.actualizado };
    });
    var hoy = hoyIso_();
    var da = ss.getSheetByName('_ausencias').getDataRange().getValues();
    var aus = [];
    for (var i = 1; i < da.length; i++) {
      if (fechaCelda_(da[i][0]) === hoy && da[i][1]) aus.push({ email: da[i][1], motivo: da[i][2] || '' });
    }
    var r = leerRoster_(ss);
    var payload = { nombre: getMeta_(ss, 'nombre'), roster: miembrosDe_(r), principal: r.principal,
      alteradas: r.filas.filter(function (x) { return !x.ok; }).length,
      programaciones: pubs, ausencias: aus, fecha: hoy };
    cachePut_('vf', cId, payload, 300);
    return payload;
  }

  /** Mi rol en el payload del centro ('' si no soy miembro activo). */
  function rolEn_(p, yo) {
    return ((p.roster || []).filter(function (r) { return r.email === yo && r.estado === 'activo'; })[0] || {}).rol || '';
  }

  /**
   * Payload del centro SOLO si soy miembro activo; si no, lanza. Las lecturas
   * que tiran de la caché compartida (CacheService de script, común a todos)
   * no pasan por el permiso de Drive: sin esto, alguien eliminado del centro
   * seguiría leyendo lo que otros miembros mantienen en caché.
   */
  function exigirMiembro_(cId) {
    var p = payloadCentro_(cId);
    if (!rolEn_(p, yo_())) throw new Error('No eres miembro activo de este centro.');
    return p;
  }

  /** Vista completa del Centro para el usuario, en UNA llamada. */
  function vista_() {
    var yo = yo_();
    var estado = { disponible: true, centros: mios_(), activo: activo_(), yo: yo };
    var vacia = { estado: estado, nombre: '', rol: '', roster: [],
      ausencias: { fecha: hoyIso_(), ausentes: [], puedoMarcar: false }, programaciones: [] };
    if (!estado.activo) return vacia;
    var p = payloadCentro_(estado.activo);
    var miRol = rolEn_(p, yo);
    // Sin ser miembro activo (eliminado, de baja) no se sirve NADA del centro:
    // el payload puede venir de la caché compartida, que no pasa por Drive.
    if (!miRol) return vacia;
    var nombres = {};
    (p.roster || []).forEach(function (m) { nombres[m.email] = m.nombre || m.email; });
    var ausentes = (p.ausencias || []).map(function (a) {
      return { email: a.email, nombre: nombres[a.email] || a.email, motivo: a.motivo };
    });
    var progs = (p.programaciones || []).map(function (x) {
      return { pubId: x.pubId, area: x.area, curso: x.curso, cursoAcademico: x.cursoAcademico,
        titulo: x.titulo, actualizado: x.actualizado, autor: nombres[x.email] || x.email, mia: x.email === yo };
    }).sort(function (a, b) {
      if (a.autor !== b.autor) return a.autor < b.autor ? -1 : 1;
      return a.titulo < b.titulo ? -1 : a.titulo > b.titulo ? 1 : 0;
    });
    return {
      estado: estado, nombre: p.nombre, rol: miRol, roster: p.roster,
      principal: p.principal,
      // Propuestos como admin que YO puedo confirmar (nunca uno mismo).
      porConfirmar: p.principal === yo || miRol === 'jefatura' ? p.roster.filter(function (m) {
        return m.propuesto === 'admin' && m.email !== yo && m.estado !== 'baja';
      }).map(function (m) { return { email: m.email, nombre: nombres[m.email] }; }) : [],
      alteradas: miRol === 'admin' ? p.alteradas || 0 : 0,
      ausencias: { fecha: p.fecha, ausentes: ausentes, puedoMarcar: miRol === 'admin' || miRol === 'jefatura' },
      programaciones: progs
    };
  }

  // ---- roster ----

  /** Claustro leído: { epoca, principal, filas: [{ fila, …, ok }] }. Solo cuentan las filas con firma válida. */
  function leerRoster_(ss) {
    var cId = ss.getId(), e = CentroFirma.estado_(cId) || { epoca: 1, principal: '' }, vistos = {}, filas = [];
    ss.getSheetByName('_roster').getDataRange().getValues().forEach(function (r, i) {
      if (!i || !r[0]) return;
      var m = { fila: i + 1, email: String(r[0]), nombre: String(r[1]), rol: String(r[2]), estado: String(r[3]), unido: r[4],
        propuesto: String(r[5] || '') };
      m.ok = !vistos[m.email] && CentroFirma.vale_(r[6], 'roster', cId, e.epoca, partesRoster_(m));
      if (m.ok) vistos[m.email] = true;
      filas.push(m);
    });
    return { epoca: e.epoca, principal: e.principal, filas: filas };
  }
  function partesRoster_(m) { return [m.email, m.nombre, m.rol, m.estado, m.propuesto || '']; }

  /** Miembros que cuentan. El principal lo es siempre, aunque le hayan tocado o borrado la fila. */
  function miembrosDe_(r) {
    var out = r.filas.filter(function (m) { return m.ok; }).map(function (m) {
      return { email: m.email, nombre: m.nombre, rol: m.rol, estado: m.estado, unido: m.unido, propuesto: m.propuesto };
    });
    if (r.principal && !out.some(function (m) { return m.email === r.principal; })) {
      out.push({ email: r.principal, nombre: '', rol: 'admin', estado: 'activo', unido: '', propuesto: '' });
    }
    return out;
  }

  function roster_(ss) { return miembrosDe_(leerRoster_(ss)); }

  function deEmail_(r, email) { return r.filas.filter(function (m) { return m.ok && m.email === email; })[0]; }

  /**
   * Primera vez que se abre un centro creado antes de las firmas: se dan por
   * confirmados los cargos y las fichas que ya tenía, tal como están. Desde ahí,
   * lo que se toque a mano en la hoja no vale. Principal: el propietario del
   * archivo si administra; si no, el admin anotado en _meta o el primero que haya.
   */
  function firmarExistente_(ss) {
    var cId = ss.getId();
    conLockCentro_(function () {
      if (CentroFirma.estado_(cId)) return; // otra persona acaba de hacerlo
      var vistos = {}, lista = leerRoster_(ss).filas.filter(function (m) {
        m.propuesto = '';
        return !vistos[m.email] && (vistos[m.email] = true);
      });
      var admins = lista.filter(function (m) { return m.rol === 'admin' && m.estado === 'activo'; }).map(function (m) { return m.email; });
      var dueno = '';
      try { dueno = String(ss.getOwner().getEmail() || ''); } catch (e) { /* Unidad compartida: no tiene */ }
      var principal = [dueno, String(getMeta_(ss, 'adminEmail') || '')].filter(function (x) { return admins.indexOf(x) >= 0; })[0] || admins[0] || dueno;
      Diversidad.firmarExistente_(ss);
      firmarRoster_(ss, lista, 1, principal);
      subirRev_(ss);
    }, 'El centro');
  }

  /** Valores de la fila de un miembro, firmada con la época `n`. */
  function valoresRoster_(cId, m, n) {
    m.nombre = CentroFirma.texto_(m.nombre);
    return [m.email, m.nombre, m.rol, m.estado, m.unido instanceof Date ? m.unido.toISOString() : String(m.unido || ''),
      m.propuesto || '', CentroFirma.firmar_('roster', cId, n, partesRoster_(m))];
  }

  /** Alta o cambio de UNA fila que no retira permisos a nadie (bajo el lock). */
  function ponerRoster_(ss, r, m) {
    var sh = ss.getSheetByName('_roster');
    CentroFirma.escribir_(sh, m.fila || Datos.filaFinal_(sh, 1), [valoresRoster_(ss.getId(), m, r.epoca)]);
  }

  /**
   * Cambio de cargos o baja: exigir(ss) comprueba quién puede y devuelve el claustro;
   * fn(miembros, r) modifica la lista (o marca `quitar`, o cambia r.principal). Sube la
   * época y vuelve a firmar a todos, para que ninguna fila anterior sirva.
   */
  function cambiarRoster_(ss, exigir, fn) {
    return conLockCentro_(function () {
      var r = exigir(ss), lista = r.filas.filter(function (m) { return m.ok; });
      fn(lista, r);
      firmarRoster_(ss, lista, r.epoca + 1, r.principal);
      subirRev_(ss);
      return miembrosDe_(leerRoster_(ss));
    }, 'Los miembros');
  }

  /** Reescribe esas filas firmadas con la época `n`, borra las marcadas y fija época y principal. */
  function firmarRoster_(ss, lista, n, principal) {
    var sh = ss.getSheetByName('_roster'), cId = ss.getId();
    var todas = sh.getRange(1, 1, sh.getLastRow(), CENTRO_ESQUEMA._roster.length).getValues();
    lista.forEach(function (m) { if (!m.quitar) todas[m.fila - 1] = valoresRoster_(cId, m, n); });
    if (todas.length > 1) CentroFirma.escribir_(sh, 2, todas.slice(1));
    lista.filter(function (m) { return m.quitar; }).map(function (m) { return m.fila; })
      .sort(function (a, b) { return b - a; }).forEach(function (f) { sh.deleteRow(f); });
    // Al final: si algo falla antes, las filas nuevas ya valen y nadie se queda fuera.
    SpreadsheetApp.flush();
    CentroFirma.ponerEstado_(cId, { epoca: n, principal: principal });
  }

  function rolDe_(ss, email) { return rolEn_({ roster: roster_(ss) }, email); }

  /** Exige ser administrador. Devuelve el claustro leído. */
  function exigirAdmin_(ss) {
    var r = leerRoster_(ss);
    if (rolEn_({ roster: miembrosDe_(r) }, yo_()) !== 'admin') throw new Error('Solo el administrador del centro puede hacer esto.');
    return r;
  }

  // ---- revisar lo cambiado a mano ----

  /** Claustro y fichas a revisar y su huella (si cambia algo mientras se revisa, no se firma). */
  function porRevisar_(ss) {
    var r = exigirAdmin_(ss), vistos = {}, miembros = [];
    // Un correo repetido cuenta una vez: su fila firmada, si la hay.
    r.filas.slice().sort(function (a, b) { return (b.ok ? 1 : 0) - (a.ok ? 1 : 0) || a.fila - b.fila; }).forEach(function (m) {
      if (vistos[m.email] || (m.ok && m.estado === 'baja')) return;
      vistos[m.email] = true;
      miembros.push(m);
    });
    miembros.sort(function (a, b) { return a.fila - b.fila; });
    var fichas = Diversidad.porRevisar_(ss);
    var txt = JSON.stringify([r.epoca, miembros.map(function (m) { return partesRoster_(m).concat(m.ok, m.fila); }),
      fichas.map(function (f) { return [f.partes, f.ok, f.fila]; })]);
    return { r: r, miembros: miembros, fichas: fichas, huella: Utilities.base64Encode(
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, txt, Utilities.Charset.UTF_8)) };
  }

  function revision_(centroId) {
    var ss = abrir_(centroId), x = porRevisar_(ss), nombres = {};
    x.miembros.forEach(function (m) { nombres[m.email] = m.nombre || m.email; });
    return {
      huella: x.huella, yo: yo_(), principal: x.r.principal,
      miembros: x.miembros.map(function (m) { return { email: m.email, nombre: m.nombre, rol: m.rol, estado: m.estado, ok: m.ok }; }),
      fichas: Diversidad.avisos_(x.fichas, nombres)
    };
  }

  function confirmar_(centroId, sel) {
    var ss = abrir_(centroId), yo = yo_(), roles = sel.roles || {}, fuera = [];
    conLockCentro_(function () {
      var x = porRevisar_(ss), principal = x.r.principal, hay = false;
      if (x.huella !== sel.huella) throw new Error('El centro ha cambiado mientras lo revisabas. Vuelve a abrir la revisión.');
      x.miembros.forEach(function (m) {
        if (m.email === principal) { hay = true; m.rol = 'admin'; m.estado = 'activo'; m.propuesto = ''; return; }
        if (m.email === yo) return; // mi propia fila ya vale
        var rol = roles[m.email];
        if (['admin', 'jefatura', 'miembro'].indexOf(rol) < 0) { m.quitar = true; fuera.push(m.email); return; }
        if (!m.ok) { m.propuesto = ''; m.rol = m.rol === 'admin' ? 'miembro' : m.rol; }
        if (m.estado !== 'invitado') m.estado = 'activo';
        darRol_(m, rol, yo === principal);
      });
      // Repetidas y bajas: fuera de la hoja (volver exige una invitación nueva).
      x.r.filas.forEach(function (m) { if (x.miembros.indexOf(m) < 0) { m.quitar = true; x.miembros.push(m); } });
      if (principal && !hay) {
        var sh = ss.getSheetByName('_roster'), fila = Datos.filaFinal_(sh, 1);
        sh.getRange(fila, 1).setValue(principal);
        x.miembros.push({ fila: fila, email: principal, nombre: principal === yo ? nombreDe_() : '', rol: 'admin', estado: 'activo', unido: new Date() });
      }
      Diversidad.confirmar_(ss, x.fichas, sel.fichas || []);
      firmarRoster_(ss, x.miembros, x.r.epoca + 1, principal);
      subirRev_(ss);
      // Quitar una fila repetida («LUIS@…») no echa a quien sigue dentro con el mismo correo.
      var dentro = {};
      x.miembros.forEach(function (m) { if (!m.quitar) dentro[m.email.toLowerCase()] = true; });
      fuera = fuera.filter(function (email) { return !dentro[email.toLowerCase()]; });
    }, 'El centro');
    fuera.forEach(function (email) { revocarAcceso_(centroId, email); });
    return { ok: true };
  }

  // ---- abrir un centro (por id), comprobando pertenencia ----

  /**
   * Abre el cuaderno del centro por id. Requiere que la cuenta tenga acceso
   * (concedido por el admin al invitar); si no, `openById` lanza y damos un
   * mensaje claro. Asegura el esquema para centros antiguos.
   */
  function abrir_(centroId) {
    if (!centroId) throw new Error('Falta el centro.');
    var ss;
    try { ss = SpreadsheetApp.openById(centroId); }
    catch (e) {
      throw new Error('No se puede abrir ese centro. Comprueba el código o pide al ' +
        'administrador que te invite.');
    }
    asegurar_(ss);
    if (!CentroFirma.estado_(centroId)) {
      try { firmarExistente_(ss); }
      catch (e) { // p. ej. pestañas protegidas en la hoja
        Logger.log('Centro.firmarExistente_: ' + e);
        throw new Error('No se han podido preparar los cargos del centro. Pide a quien lo administra que entre en «Centro» una vez.');
      }
    }
    return ss;
  }

  function ficha_(ss) {
    return {
      id: ss.getId(),
      nombre: getMeta_(ss, 'nombre'),
      adminEmail: getMeta_(ss, 'adminEmail'),
      rol: rolDe_(ss, yo_()),
      ubicacion: enUnidadCompartida_(ss.getId()) ? 'unidadCompartida' : 'driveAdmin'
    };
  }

  // ---- operaciones ----

  function crear_(payload) {
    var nombre = String(payload.nombre || '').trim().slice(0, 100);
    if (!nombre) throw new Error('Ponle un nombre al centro (p. ej. «CEIP …»).');
    var creado = crearFichero_(nombre, String(payload.unidadCompartidaId || '').trim());
    var ss = SpreadsheetApp.openById(creado.id);
    inicializar_(ss, nombre);
    // Recién creado por la app: nace firmado.
    conLockCentro_(function () {
      CentroFirma.escribir_(ss.getSheetByName('_roster'), 2,
        [valoresRoster_(ss.getId(), { email: yo_(), nombre: nombreDe_(), rol: 'admin', estado: 'activo', unido: new Date() }, 1)]);
      SpreadsheetApp.flush();
      CentroFirma.ponerEstado_(ss.getId(), { principal: yo_() });
    }, 'El centro');
    var f = ficha_(ss);
    f.ubicacion = creado.ubicacion; // el fichero recién creado ya sabe dónde nació
    recordar_(f);
    return { ficha: f, codigo: creado.id, estado: centroEstado() };
  }

  function unir_(codigo) {
    var id = String(codigo || '').trim();
    var ss = abrir_(id);
    conLockCentro_(function () {
      var r = leerRoster_(ss), m = deEmail_(r, yo_());
      if (!m) {
        throw new Error('Aún no te han invitado a este centro. Pide al administrador que ' +
          'te añada con tu correo.');
      }
      if (m.estado === 'activo' && m.nombre) return;
      // Invitado o de baja: vuelve a activo.
      m.estado = 'activo';
      m.nombre = m.nombre || nombreDe_();
      ponerRoster_(ss, r, m);
      // Unirse ES un cambio en el roster (invitado→activo): hay que subir la
      // revisión para INVALIDAR la vista cacheada del centro. Si no, el admin (y el
      // resto del claustro) seguiría viendo el roster viejo hasta que caducara la
      // caché (TTL 5 min) — de ahí el «he tenido que refrescar varias veces».
      subirRev_(ss);
    }, 'El centro');
    var f = ficha_(ss);
    recordar_(f);
    return { ficha: f, estado: centroEstado() };
  }

  function salir_(centroId) {
    var ss;
    try { ss = abrir_(centroId); }
    catch (e) { olvidar_(centroId); return centroEstado(); } // sin acceso: solo olvidarlo

    // Un centro no puede quedarse sin administrador principal.
    var yo = yo_();
    if (leerRoster_(ss).principal === yo) {
      throw new Error('Eres el administrador principal del centro. Cede la administración a otra persona antes de salir.');
    }
    try {
      conLockCentro_(function () {
        var r = leerRoster_(ss), m = deEmail_(r, yo);
        if (m) { m.estado = 'baja'; ponerRoster_(ss, r, m); }
        subirRev_(ss);
      }, 'El centro');
    } catch (e) { /* si falla la escritura, al menos lo olvidamos localmente */ }
    olvidar_(centroId);
    return centroEstado();
  }

  function invitar_(centroId, emails) {
    var ss = abrir_(centroId);
    exigirAdmin_(ss);
    var limpios = (emails || []).map(function (e) { return String(e || '').trim().toLowerCase(); })
      .filter(function (e) { return e && e.indexOf('@') > 0; });
    if (!limpios.length) throw new Error('Añade al menos un correo válido.');
    var nombreCentro = getMeta_(ss, 'nombre') || 'tu centro';
    var añadidos = [];
    limpios.forEach(function (email) {
      // Acceso de edición: cada miembro escribe (más adelante) solo SUS filas de
      // programación. Se comparte con la API de Drive (respeta drive.file: es un
      // fichero que creó la app) EN SILENCIO: el aviso lo mandamos nosotros con
      // MailApp, con la marca de la app y sin enseñar la hoja de cálculo.
      try {
        Drive.Permissions.create(
          { type: 'user', role: 'writer', emailAddress: email },
          centroId,
          { supportsAllDrives: true, sendNotificationEmail: false }
        );
      } catch (e) {
        Logger.log('Centro.invitar_: no se pudo compartir con ' + email + ': ' + e);
      }
      // «invitado»: tiene acceso pero aún no ha entrado. Pasa a «activo» cuando
      // se une con el código (unir_). Así el admin ve quién falta por entrar.
      var esNuevo = conLockCentro_(function () {
        var r = exigirAdmin_(ss);
        if (deEmail_(r, email)) return false;
        ponerRoster_(ss, r, { email: email, nombre: '', rol: 'miembro', estado: 'invitado', unido: new Date() });
        return true;
      }, 'Los miembros');
      if (esNuevo) {
        enviarInvitacion_(email, nombreCentro, centroId);
        añadidos.push(email);
      }
    });
    subirRev_(ss);
    return { añadidos: añadidos, roster: roster_(ss) };
  }

  /**
   * Envía el correo de invitación con la marca de la app (MailApp): solo el
   * código y los pasos, sin hoja de cálculo. Sale a nombre de quien invita
   * (correo del admin), con el nombre visible de la app. Requiere el scope
   * script.send_mail. Nunca lanza: si el correo falla, la invitación sigue
   * valiendo (el admin puede reenviar o dar el código a mano).
   */
  function enviarInvitacion_(email, nombreCentro, codigo) {
    var app = CONFIG.NOMBRE_APP;
    var quien = nombreDe_() || yo_();
    var asunto = 'Te han invitado al Centro «' + nombreCentro + '» de ' + app;
    var cuerpo =
      quien + ' te ha invitado al Centro «' + nombreCentro + '» de ' + app + '.\n\n' +
      'Para entrar:\n' +
      '  1) Abre ' + app + ' con tu cuenta.\n' +
      '  2) Pulsa el botón de editar el curso escolar (arriba).\n' +
      '  3) «Centro del cole» → «Unirme con un código».\n' +
      '  4) Pega este código:\n\n' +
      '     ' + codigo + '\n\n' +
      'Tus datos siguen siendo tuyos; no tienes que abrir ninguna hoja de cálculo.';
    try {
      MailApp.sendEmail({ to: email, subject: asunto, body: cuerpo, name: app });
    } catch (e) {
      Logger.log('Centro.enviarInvitacion_: ' + e);
    }
  }

  /** Reenvía el correo de invitación (con el código) a alguien ya invitado. */
  function reenviar_(centroId, email) {
    var ss = abrir_(centroId);
    exigirAdmin_(ss);
    var nombreCentro = getMeta_(ss, 'nombre') || 'tu centro';
    // Reasegura el acceso en silencio (por si se había revocado) y reenvía.
    try {
      Drive.Permissions.create(
        { type: 'user', role: 'writer', emailAddress: email },
        centroId,
        { supportsAllDrives: true, sendNotificationEmail: false }
      );
    } catch (e) { Logger.log('Centro.reenviar_ share: ' + e); }
    enviarInvitacion_(email, nombreCentro, centroId);
    return { ok: true };
  }

  /** Quita el permiso de Drive de un correo sobre el cuaderno del centro. */
  function revocarAcceso_(fileId, email) {
    try {
      var res = Drive.Permissions.list(fileId,
        { supportsAllDrives: true, fields: 'permissions(id,emailAddress)' });
      (res.permissions || []).forEach(function (p) {
        if (p.emailAddress && p.emailAddress.toLowerCase() === String(email).toLowerCase()) {
          try { Drive.Permissions.remove(fileId, p.id, { supportsAllDrives: true }); }
          catch (e) { Logger.log('revocarAcceso_ remove: ' + e); }
        }
      });
    } catch (e) { Logger.log('revocarAcceso_: ' + e); }
  }

  /** Elimina a un miembro: lo saca del roster y le retira el acceso al cuaderno. */
  function eliminar_(centroId, email) {
    var ss = abrir_(centroId);
    exigirAdmin_(ss);
    if (email === yo_()) throw new Error('Para salir tú, usa «Salir».');
    var roster = cambiarRoster_(ss, exigirAdmin_, function (lista, r) {
      noPrincipal_(r, email);
      lista.forEach(function (m) { if (m.email === email) m.quitar = true; });
    });
    revocarAcceso_(centroId, email);
    return { roster: roster };
  }

  function noPrincipal_(r, email) {
    if (email === r.principal) throw new Error('Es el administrador principal: antes tiene que ceder la administración.');
  }
  function buscar_(lista, email) {
    var m = lista.filter(function (x) { return x.email === email; })[0];
    if (!m) throw new Error('Esa persona no está en el centro.');
    return m;
  }

  /**
   * Da un cargo. Admin solo lo da por sí mismo el administrador principal; si lo
   * pide otro admin, queda propuesto hasta que lo confirme el principal o jefatura.
   */
  function darRol_(m, rol, soyPrincipal) {
    if (rol === 'admin' && m.rol !== 'admin' && !soyPrincipal) { m.propuesto = 'admin'; return; }
    m.rol = rol;
    m.propuesto = '';
  }

  function cambiarRol_(centroId, email, rol) {
    if (['admin', 'jefatura', 'miembro'].indexOf(rol) < 0) throw new Error('Rol no válido.');
    var propuesto = false;
    var roster = cambiarRoster_(abrir_(centroId), exigirAdmin_, function (lista, r) {
      noPrincipal_(r, email);
      if (email === yo_()) throw new Error('Tu propio cargo lo tiene que cambiar otra persona.'); // si no, podría confirmar a quien propuso
      var m = buscar_(lista, email);
      darRol_(m, rol, r.principal === yo_());
      propuesto = !!m.propuesto;
    });
    return { roster: roster, propuesto: propuesto };
  }

  /** El principal o jefatura (nunca la propia persona) acepta o rechaza a un admin propuesto. */
  function confirmarAdmin_(centroId, email, si) {
    var yo = yo_();
    return { roster: cambiarRoster_(abrir_(centroId), function (ss) {
      var r = leerRoster_(ss);
      if (email === yo || (r.principal !== yo && rolEn_({ roster: miembrosDe_(r) }, yo) !== 'jefatura')) {
        throw new Error('Un cargo de administrador lo confirma el administrador principal o jefatura.');
      }
      return r;
    }, function (lista) {
      var m = buscar_(lista, email);
      if (m.propuesto !== 'admin') throw new Error('Esa persona ya no está propuesta como administradora.');
      if (si) m.rol = 'admin';
      m.propuesto = '';
    }) };
  }

  /**
   * Traspasa la administración a otra persona. Además del rol, si el cuaderno
   * vive en el Drive de una persona (no en Unidad compartida), transfiere la
   * PROPIEDAD del fichero para que el centro no dependa de la cuenta anterior.
   */
  function traspasarAdmin_(centroId, email) {
    var ss = abrir_(centroId);
    // El nuevo principal pasa a admin; quien traspasa queda como miembro.
    cambiarRoster_(ss, exigirAdmin_, function (lista, r) {
      var yo = yo_(), m = buscar_(lista, email);
      if (r.principal !== yo) throw new Error('Solo el administrador principal puede ceder la administración.');
      if (m.estado !== 'activo' || email === yo) throw new Error('Esa persona todavía no se ha unido al centro.');
      lista.forEach(function (x) { if (x.email === yo) x.rol = 'miembro'; });
      m.rol = 'admin'; m.propuesto = '';
      r.principal = email;
    });
    setMeta_(ss, 'adminEmail', email);

    if (!enUnidadCompartida_(centroId)) {
      // En Drive personal: cede la propiedad del fichero (mismo dominio).
      try {
        Drive.Permissions.create(
          { type: 'user', role: 'owner', emailAddress: email },
          centroId,
          { transferOwnership: true, sendNotificationEmail: true }
        );
      } catch (e) {
        Logger.log('Centro.traspasarAdmin_: no se pudo transferir la propiedad: ' + e);
      }
    }
    subirRev_(ss);
    // Actualiza mi rol en mi lista local.
    recordar_(ficha_(ss));
    return { ficha: ficha_(ss), roster: roster_(ss) };
  }

  // ---- publicar / ver programaciones ----

  /**
   * Escrituras al cuaderno del centro (compartido): serializadas con el lock DE
   * SCRIPT, no el de usuario. El cuaderno lo tocan varias personas, y el lock de
   * usuario solo ordena las llamadas de una misma cuenta. Ningún otro punto de la
   * app usa el script lock, así que esto solo serializa entre sí las escrituras
   * de centro (infrecuentes: publicar), sin frenar el resto.
   */
  var enLock_ = false; // ya lo tiene esta ejecución: soltarlo dentro dejaría sin bloqueo a quien lo pidió antes
  function conLockCentro_(fn, contexto) {
    if (enLock_) return fn();
    var lock = LockService.getScriptLock();
    try { lock.waitLock(20000); }
    catch (e) { throw new Error((contexto || 'El centro') + ' está ocupado guardando otro cambio. Reinténtalo.'); }
    enLock_ = true;
    try {
      SpreadsheetApp.flush();
      var r = fn();
      SpreadsheetApp.flush(); // escrito de verdad antes de soltarlo: quien espera calcula su fila con esto
      return r;
    } finally { enLock_ = false; lock.releaseLock(); }
  }

  // Tope real de Sheets: 50 000 caracteres por celda. Dejamos margen.
  var LIMITE_CELDA = 45000;

  /** Parte una cadena larga en trozos de como mucho `limite` caracteres. */
  function partirTexto_(txt, limite) {
    txt = String(txt || '');
    if (txt.length <= limite) return [txt];
    var partes = [];
    for (var i = 0; i < txt.length; i += limite) partes.push(txt.substr(i, limite));
    return partes;
  }

  /**
   * Reconstruye el 'contenido' de una fila de _publicaciones: la celda
   * 'contenido' (índice 6) más las columnas de continuación (índice 9 en
   * adelante), donde se derrama el JSON cuando supera el tope de celda.
   */
  function contenidoDeFila_(r) {
    var s = String(r[6] == null ? '' : r[6]);
    for (var i = 9; i < r.length; i++) s += String(r[i] == null ? '' : r[i]);
    return s;
  }

  /**
   * Normaliza una celda de fecha a 'yyyy-MM-dd'. Sheets convierte las cadenas
   * tipo fecha en valores Date al escribirlas en columnas con formato
   * automático, así que al leer pueden venir como Date; esto las devuelve
   * siempre como texto comparable (y repara datos ya guardados).
   */
  function fechaCelda_(v) {
    return textoFechaCelda_(v).slice(0, 10);
  }

  function leerPublicaciones_(ss, conContenido) {
    var sh = ss.getSheetByName('_publicaciones');
    var d = sh.getDataRange().getValues();
    return d.slice(1).filter(function (r) { return r[0]; }).map(function (r) {
      var o = {
        pubId: idSeguro_(r[0]), // la hoja la edita cualquier miembro y el id va en atributos HTML
        email: r[1], area: r[2], curso: r[3], cursoAcademico: r[4],
        titulo: r[5], actualizado: r[7], version: Number(r[8]) || 0
      };
      // El contenido puede ser grande (una programación entera): solo se reúne
      // cuando de verdad hace falta, para no cargarlo en las vistas de listado.
      if (conContenido) o.contenido = contenidoDeFila_(r);
      return o;
    });
  }

  /**
   * Extrae la programación de un área/curso del cuaderno PROPIO: unidades de
   * planificación + sus sesiones de clase (título, descripción, criterios,
   * páginas, deberes), en orden. SIN asignaciones, fechas, grupos, alumnado ni
   * notas: al centro nunca viaja nada de eso.
   */
  function contenidoArea_(ss, area, curso) {
    var a = String(area || ''), c = String(curso || '');
    var unidades = Planner.listarU_(ss).filter(function (u) {
      return String(u.area || '') === a && String(u.curso || '') === c;
    });
    var porUnidad = {};
    Planner.listar_(ss).forEach(function (s) {
      if (s.tipo === 'clase' && s.unidadId) {
        (porUnidad[s.unidadId] || (porUnidad[s.unidadId] = [])).push(s);
      }
    });
    return {
      area: a, curso: c,
      unidades: unidades.map(function (u) {
        var ses = (porUnidad[u.unidadId] || []).sort(function (x, y) { return x.orden - y.orden; });
        return {
          nombre: u.nombre, orden: u.orden,
          sesiones: ses.map(function (s) {
            return {
              titulo: s.titulo, descripcion: s.descripcion, criterios: s.criterios || [],
              paginas: s.paginas || '', deberes: s.deberes || '', orden: s.orden,
              // Fecha en que se imparte (la más temprana de sus asignaciones).
              // Sí viaja al centro: es planificación, no dato sensible.
              fecha: fechaSesion_(s)
            };
          })
        };
      })
    };
  }

  /**
   * Sesiones de TODAS las programaciones del centro con fecha en [desde, hasta]
   * (aplanadas), para la vista semanal. Ligero: título + área/curso + autor.
   */
  function semana_(desde, hasta) {
    var cId = activo_();
    if (!cId) return [];
    exigirMiembro_(cId); // la caché es compartida: no se sirve a quien ya no es miembro
    var yo = yo_();
    var ck = cId + ':' + desde + ':' + hasta; // el rango (día/semana/mes) forma la clave
    // La caché es COMPARTIDA entre todo el centro: nunca guarda nada específico
    // del usuario. Por eso almacena 'email' del autor (no el flag 'mia'), y 'mia'
    // se calcula por-usuario al devolver, fuera de la caché.
    var base = cacheGet_('sem', ck);
    if (!base) {
      var ss = abrir_(cId);
      var nombres = {};
      roster_(ss).forEach(function (m) { nombres[m.email] = m.nombre || m.email; });
      base = [];
      leerPublicaciones_(ss, true).forEach(function (p) {
        var cont;
        try { cont = JSON.parse(p.contenido || '{}') || {}; } catch (e) { cont = {}; }
        (cont.unidades || []).forEach(function (u) {
          (u.sesiones || []).forEach(function (s) {
            var f = String(s.fecha || '');
            if (f && f >= desde && f <= hasta) {
              base.push({ fecha: f, titulo: s.titulo || '', area: p.area || '', curso: p.curso || '',
                autor: nombres[p.email] || p.email, email: p.email, pubId: p.pubId });
            }
          });
        });
      });
      cachePut_('sem', ck, base, 120);
    }
    return base.map(function (r) {
      return { fecha: r.fecha, titulo: r.titulo, area: r.area, curso: r.curso,
        autor: r.autor, mia: r.email === yo, pubId: r.pubId };
    });
  }

  /** Fecha más temprana de las asignaciones de una sesión (o '' si no tiene). */
  function fechaSesion_(s) {
    var f = '';
    (s.asignaciones || []).forEach(function (a) {
      if (a.fecha && (!f || a.fecha < f)) f = a.fecha;
    });
    return f;
  }

  function publicables_() {
    var ss = abrirCuaderno_();
    var combos = {};
    Planner.listarU_(ss).forEach(function (u) {
      var k = String(u.area || '') + '||' + String(u.curso || '');
      if (!combos[k]) combos[k] = { area: u.area || '', curso: u.curso || '', nUnidades: 0 };
      combos[k].nUnidades++;
    });
    // Marca cuáles ya he publicado yo en el centro activo (para ofrecer «actualizar»).
    var cId = activo_();
    if (cId) {
      try {
        leerPublicaciones_(abrir_(cId)).forEach(function (p) {
          if (p.email !== yo_()) return;
          var k = String(p.area || '') + '||' + String(p.curso || '');
          if (combos[k]) combos[k].publicado = p.actualizado;
        });
      } catch (e) { /* sin centro accesible: se ofrecen sin marca */ }
    }
    return Object.keys(combos).map(function (k) { return combos[k]; })
      .sort(function (x, y) {
        if (x.area !== y.area) return x.area < y.area ? -1 : 1;
        return x.curso < y.curso ? -1 : x.curso > y.curso ? 1 : 0;
      });
  }

  function publicar_(area, curso) {
    var cId = activo_();
    if (!cId) throw new Error('No tienes un centro activo.');
    var contenido = contenidoArea_(abrirCuaderno_(), area, curso);
    if (!contenido.unidades.length) {
      throw new Error('No hay unidades de planificación en esa área y curso para publicar.');
    }
    var anioAcad = Cursos.activo_();
    var titulo = String(area || 'Área') + (curso ? ' · ' + curso : '');
    var contenidoJson = JSON.stringify(contenido);
    // Diagnóstico: cuántas sesiones llevan fecha (para saber si el planner las
    // tiene asignadas a un día). Se devuelve al cliente.
    var conFecha = 0, totalSes = 0;
    contenido.unidades.forEach(function (u) {
      (u.sesiones || []).forEach(function (s) { totalSes++; if (s.fecha) conFecha++; });
    });
    return conLockCentro_(function () {
      var ss = abrir_(cId);
      var sh = ss.getSheetByName('_publicaciones');
      var d = sh.getDataRange().getValues();
      var fila = -1;
      for (var i = 1; i < d.length; i++) {
        if (d[i][1] === yo_() && String(d[i][2]) === String(area) &&
            String(d[i][3] || '') === String(curso || '') && String(d[i][4] || '') === anioAcad) {
          fila = i + 1; break;
        }
      }
      // Ya publicada y con contenido IDÉNTICO: no se reescribe (ni sube versión,
      // ni cambia "actualizado", ni invalida cachés). Evita gasto inútil en
      // «Publicar todas» y en la sync nocturna con áreas que no han cambiado.
      if (fila > 0 && contenidoDeFila_(d[fila - 1]) === contenidoJson) {
        return { ok: true, sinCambios: true, pubId: idSeguro_(d[fila - 1][0]), conFecha: conFecha, totalSes: totalSes };
      }
      var version = fila > 0 ? (Number(d[fila - 1][8]) || 0) + 1 : 1;
      var pubId = fila > 0 ? d[fila - 1][0] : Datos.nuevoId_('pub');
      // El JSON puede superar el tope de 50 000 caracteres por celda: se parte en
      // la celda 'contenido' (col 7) + columnas de continuación al final (col 10+).
      var trozos = partirTexto_(contenidoJson, LIMITE_CELDA);
      var valores = [pubId, yo_(), area, curso || '', anioAcad, titulo,
        trozos[0] || '', new Date().toISOString(), version];
      for (var t = 1; t < trozos.length; t++) valores.push(trozos[t]);
      if (fila > 0) {
        // Si la versión anterior ocupaba más columnas (contenido más largo), hay
        // que sobrescribir también las sobrantes para no dejar trozos viejos.
        var ancho = Math.max(valores.length, d[fila - 1].length);
        while (valores.length < ancho) valores.push('');
        sh.getRange(fila, 1, 1, ancho).setValues([sinFormulas_(valores)]);
      } else {
        sh.appendRow(sinFormulas_(valores));
      }
      subirRev_(ss);
      pubId = idSeguro_(pubId); // el mismo que dan los listados y usa la clave de la caché
      cacheRemove_('pub', cId + ':' + pubId); // el contenido cambió
      return { ok: true, pubId: pubId, version: version, conFecha: conFecha, totalSes: totalSes };
    }, 'La publicación');
  }

  function despublicar_(area, curso) {
    var cId = activo_();
    if (!cId) throw new Error('No tienes un centro activo.');
    var anioAcad = Cursos.activo_();
    return conLockCentro_(function () {
      var ss = abrir_(cId);
      var sh = ss.getSheetByName('_publicaciones');
      var d = sh.getDataRange().getValues();
      for (var i = d.length - 1; i >= 1; i--) {
        if (d[i][1] === yo_() && String(d[i][2]) === String(area) &&
            String(d[i][3] || '') === String(curso || '') && String(d[i][4] || '') === anioAcad) {
          cacheRemove_('pub', cId + ':' + idSeguro_(d[i][0]));
          sh.deleteRow(i + 1);
        }
      }
      subirRev_(ss);
      return { ok: true };
    }, 'La publicación');
  }

  function programacion_(pubId) {
    var cId = activo_();
    if (!cId) throw new Error('No tienes un centro activo.');
    // Pertenencia: soy miembro activo y el pubId está en MI centro (desde el
    // payload, sin abrir la hoja si está cacheado). Evita servir contenido
    // cacheado a un ex-miembro o de otro centro por un id manipulado.
    var meta = exigirMiembro_(cId).programaciones.filter(function (x) { return x.pubId === pubId; })[0];
    if (!meta) throw new Error('Esa programación ya no está publicada.');
    var cached = cacheGet_('pub', cId + ':' + pubId);
    if (cached) return cached;
    var ss = abrir_(cId);
    var p = leerPublicaciones_(ss, true).filter(function (x) { return x.pubId === pubId; })[0];
    if (!p) throw new Error('Esa programación ya no está publicada.');
    var nombres = {};
    roster_(ss).forEach(function (m) { nombres[m.email] = m.nombre || m.email; });
    var contenido = {};
    try { contenido = JSON.parse(p.contenido || '{}') || {}; } catch (e) {}
    var result = {
      pubId: p.pubId, autor: nombres[p.email] || p.email,
      titulo: p.titulo, area: p.area, curso: p.curso, cursoAcademico: p.cursoAcademico,
      actualizado: p.actualizado, contenido: contenido
    };
    cachePut_('pub', cId + ':' + pubId, result, 21600); // contenido: TTL largo; se borra al republicar
    return result;
  }

  // ---- publicar todo + sincronización nocturna automática ----

  function publicarTodo_() {
    if (!activo_()) throw new Error('No tienes un centro activo.');
    var lista = publicables_();
    var n = 0;
    lista.forEach(function (c) {
      try { publicar_(c.area, c.curso); n++; }
      catch (e) { Logger.log('publicarTodo_: ' + c.area + '/' + c.curso + ': ' + e); }
    });
    // Además de las programaciones, comparte la agenda próxima (para el tablón
    // de ausencias). Nunca hace fallar la publicación principal.
    try { publicarAgenda_(14); } catch (e) { Logger.log('publicarTodo_ agenda: ' + e); }
    return { publicadas: n };
  }

  // ---- agenda diaria (horario + sesión de cada día) y ausencias ----

  function hoyIso_() {
    return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }

  /**
   * Agenda de los próximos `dias` días desde el cuaderno propio. Combina dos
   * fuentes para no depender del horario:
   *   1) Clases con horario ese día → salen con su hora (y su sesión si la hay).
   *   2) Sesiones ASIGNADAS a esa fecha aunque la clase no tenga horario ese día
   *      → salen igual, sin hora (van al final). Así, quien tiene la
   *      programación hecha pero sin horario dispuesto también aparece.
   * SIN alumnado ni notas: solo hora, nombre de la clase y título/páginas/deberes.
   */
  function agendaProxima_(ss, dias) {
    var activoCurso = Cursos.activo_();
    var evals = Evaluaciones.listar_(ss).filter(function (ev) {
      return !ev.archivado && !ev.grupoArchivado && ev.cursoAcademico === activoCurso;
    });
    var evById = {};
    evals.forEach(function (ev) { evById[ev.evalId] = ev; });
    var porClaseFecha = {};
    Planner.listar_(ss).forEach(function (s) {
      if (s.tipo && s.tipo !== 'clase') return;
      (s.asignaciones || []).forEach(function (a) {
        if (a.evalId && a.fecha) porClaseFecha[a.evalId + '|' + a.fecha] = s;
      });
    });
    var out = [];
    var hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    var tz = Session.getScriptTimeZone();
    for (var d = 0; d < dias; d++) {
      var f = new Date(hoy.getTime() + d * 86400000);
      var iso = Utilities.formatDate(f, tz, 'yyyy-MM-dd');
      var dow = (f.getDay() + 6) % 7; // 0 = lunes (como el horario)
      var entradas = {}; // evalId -> { hora, sesion }
      // 1) clases con horario ese día
      evals.forEach(function (ev) {
        (ev.horario || []).forEach(function (h) {
          if (Number(h.dia) === dow && entradas[ev.evalId] === undefined) {
            entradas[ev.evalId] = { hora: String(h.hora || ''), sesion: porClaseFecha[ev.evalId + '|' + iso] || null };
          }
        });
      });
      // 2) sesiones asignadas a esa fecha aunque la clase no tenga horario ese día
      Object.keys(porClaseFecha).forEach(function (k) {
        var sep = k.lastIndexOf('|');
        if (k.slice(sep + 1) !== iso) return;
        var evalId = k.slice(0, sep);
        if (evById[evalId] && entradas[evalId] === undefined) {
          entradas[evalId] = { hora: '', sesion: porClaseFecha[k] };
        }
      });
      Object.keys(entradas).forEach(function (evalId) {
        var e = entradas[evalId], ev = evById[evalId] || {}, s = e.sesion;
        out.push([yo_(), iso, e.hora, String(ev.nombre || ev.area || ''),
          s ? JSON.stringify({ titulo: s.titulo || '', paginas: s.paginas || '', deberes: s.deberes || '' }) : '',
          new Date().toISOString()]);
      });
    }
    return out;
  }

  function publicarAgenda_(dias) {
    var cId = activo_();
    if (!cId) return;
    var filas = agendaProxima_(abrirCuaderno_(), dias || 14);
    conLockCentro_(function () {
      var ss = abrir_(cId);
      var sh = ss.getSheetByName('_agenda');
      var all = sh.getDataRange().getValues();
      var header = all[0];
      var otras = all.slice(1).filter(function (r) { return r[0] && r[0] !== yo_(); });
      var nuevas = otras.concat(filas);
      sh.clearContents();
      sh.getRange(1, 1, 1, header.length).setValues([header]);
      if (nuevas.length) sh.getRange(2, 1, nuevas.length, header.length).setValues(nuevas.map(sinFormulas_));
      subirRev_(ss);
    }, 'La agenda');
  }

  function puedeMarcar_(ss) {
    var r = rolDe_(ss, yo_());
    return r === 'admin' || r === 'jefatura';
  }

  function marcarAusencia_(email, fecha, motivo) {
    var cId = activo_();
    if (!cId) throw new Error('No tienes un centro activo.');
    var f = fecha || hoyIso_();
    return conLockCentro_(function () {
      var ss = abrir_(cId);
      if (!puedeMarcar_(ss)) throw new Error('Solo administración o jefatura puede marcar ausencias.');
      var sh = ss.getSheetByName('_ausencias');
      var d = sh.getDataRange().getValues();
      for (var i = 1; i < d.length; i++) {
        if (fechaCelda_(d[i][0]) === f && d[i][1] === email) return { ok: true }; // ya marcada
      }
      sh.appendRow(sinFormulas_([f, email, String(motivo || ''), yo_(), new Date().toISOString()]));
      subirRev_(ss);
      return { ok: true };
    }, 'Las ausencias');
  }

  function quitarAusencia_(email, fecha) {
    var cId = activo_();
    if (!cId) throw new Error('No tienes un centro activo.');
    var f = fecha || hoyIso_();
    return conLockCentro_(function () {
      var ss = abrir_(cId);
      if (!puedeMarcar_(ss)) throw new Error('Solo administración o jefatura puede marcar ausencias.');
      var sh = ss.getSheetByName('_ausencias');
      var d = sh.getDataRange().getValues();
      for (var i = d.length - 1; i >= 1; i--) {
        if (fechaCelda_(d[i][0]) === f && d[i][1] === email) sh.deleteRow(i + 1);
      }
      subirRev_(ss);
      return { ok: true };
    }, 'Las ausencias');
  }

  function agendaDia_(email, fecha) {
    var cId = activo_();
    if (!cId) return [];
    exigirMiembro_(cId); // ídem: caché compartida
    var f = fecha || hoyIso_();
    var ckey = cId + ':' + email + ':' + f;
    var cached = cacheGet_('ag', ckey);
    if (cached) return cached;
    var ss = abrir_(cId);
    var d = ss.getSheetByName('_agenda').getDataRange().getValues();
    var out = [];
    for (var i = 1; i < d.length; i++) {
      if (d[i][0] === email && fechaCelda_(d[i][1]) === f) {
        var ses = null;
        try { ses = d[i][4] ? JSON.parse(d[i][4]) : null; } catch (e) {}
        out.push({ hora: d[i][2] || '', clase: d[i][3] || '', sesion: ses });
      }
    }
    // Por hora; las sesiones sin hora (clase sin horario) van al final.
    out.sort(function (a, b) {
      var ha = a.hora || '', hb = b.hora || '';
      if (!ha && hb) return 1;
      if (ha && !hb) return -1;
      return ha < hb ? -1 : ha > hb ? 1 : 0;
    });
    cachePut_('ag', ckey, out, 90); // agenda del día: TTL corto (cambia poco)
    return out;
  }

  function autoSyncEstado_() {
    return { on: propUsuario_('centroAutoSync') === '1' };
  }

  /**
   * Crea (o borra) un trigger diario POR USUARIO. En un web app «ejecutar como
   * el usuario que accede», el trigger nace bajo su cuenta y se ejecuta como él,
   * con su autorización: lee su cuaderno y escribe en sus centros. Requiere el
   * scope script.scriptapp (ya presente). Primero borra los previos del mismo
   * handler para no duplicarlos.
   */
  function autoSyncActivar_(on) {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === 'centroSyncNocturno') ScriptApp.deleteTrigger(t);
    });
    if (on) {
      ScriptApp.newTrigger('centroSyncNocturno').timeBased().atHour(3).everyDays(1).create();
      ponerPropUsuario_('centroAutoSync', '1');
    } else {
      borrarPropUsuario_('centroAutoSync');
    }
    return autoSyncEstado_();
  }

  function syncNocturno_() {
    try {
      if (propUsuario_('centroAutoSync') !== '1') return;
      if (!activo_()) return;               // este curso no tiene centro enlazado
      if (fueraDeCurso_()) return;          // el curso ya terminó (o aún no empieza)
      publicarTodo_();
    } catch (e) { Logger.log('syncNocturno_: ' + e); }
  }

  /**
   * ¿Estamos fuera del curso escolar activo? Usa las fechas de inicio/fin del
   * calendario del curso (las pone el docente en «Editar curso»). Si el fin está
   * vacío, el curso se toma como abierto y no se suspende. Así la sincronización
   * nocturna se para sola al llegar la fecha de fin y se reanuda al curso
   * siguiente, sin tocar nada.
   */
  function fueraDeCurso_() {
    try {
      var cal = Calendario.obtener_(abrirCuaderno_(), Cursos.activo_());
      var hoy = hoyIso_();
      if (cal && cal.fin && hoy > String(cal.fin)) return true;
      if (cal && cal.inicio && hoy < String(cal.inicio)) return true;
      return false;
    } catch (e) { return false; }
  }

  return {
    mios_: mios_, activo_: activo_, fijar_: fijar_, exigirDisponible_: exigirDisponible_,
    abrir_: abrir_, roster_: roster_, vista_: vista_, payload_: payloadCentro_, rolEn_: rolEn_, exigirMiembro_: exigirMiembro_,
    getMeta_: getMeta_, setMeta_: setMeta_, conLock_: conLockCentro_,
    crear_: crear_, unir_: unir_, salir_: salir_,
    revision_: revision_, confirmar_: confirmar_, confirmarAdmin_: confirmarAdmin_,
    invitar_: invitar_, cambiarRol_: cambiarRol_, traspasarAdmin_: traspasarAdmin_,
    eliminar_: eliminar_, reenviar_: reenviar_,
    publicables_: publicables_, publicar_: publicar_, despublicar_: despublicar_,
    programacion_: programacion_, semana_: semana_,
    publicarTodo_: publicarTodo_, autoSyncEstado_: autoSyncEstado_,
    autoSyncActivar_: autoSyncActivar_, syncNocturno_: syncNocturno_,
    marcarAusencia_: marcarAusencia_,
    quitarAusencia_: quitarAusencia_, agendaDia_: agendaDia_
  };
})();
