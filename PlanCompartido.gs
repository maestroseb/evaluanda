/**
 * Planificación compartida entre compañeros de un mismo centro (modelo TRANSFER).
 *
 * PROBLEMA que resuelve: dos profes del mismo ciclo (p. ej. 3ºA y 3ºB) quieren
 * repartirse la programación —yo llevo Lengua, mi compañera Matemáticas— y
 * partir del trabajo del otro. El «Centro» ya permite PUBLICAR una programación
 * para que otros la VEAN (solo lectura); esto es un paso más: un banco de
 * sesiones al que cada uno SUBE su guion y del que cada uno BAJA lo que quiera a
 * SU propio planificador.
 *
 * No es co-edición en vivo dentro de un modal. Es una transferencia entre el
 * banco compartido y el cuaderno PERSONAL de cada profe:
 *   - SUBIR (sembrar_): copia el guion de MIS sesiones de un area+curso al banco,
 *     sin fechas ni clases, deduplicando por contenido. Es aportar al banco.
 *   - BAJAR (descargar_): vuelca una unidad del banco en MI planificador; yo le
 *     pongo mi clase y mis fechas (reparto por horario desde una fecha). Un
 *     vínculo origen↔local (_planSync) evita duplicar al re-bajar y permite
 *     actualizar. Puede volcarse a OTRA materia/curso como «fork» suelto (sin
 *     criterios ni vínculo) para proyectos interdisciplinares.
 *
 * Así nunca hay choques de fechas: el contenido es común, pero las fechas y las
 * clases viven SOLO en el cuaderno de cada profe.
 *
 * Dónde vive el banco: en el cuaderno del CENTRO (no en el Drive personal),
 * reutilizando su pertenencia, sus permisos y su lock de script. Así el dueño de
 * Evaluanda no custodia nada y el acceso lo concede el admin al invitar.
 *
 * Un «espacio» compartido es, implícitamente, la tripleta (area, curso,
 * cursoAcademico) dentro de un centro: existe en cuanto tiene ≥1 sesión.
 *
 * Todo el módulo va tras la bandera FLAGS.planCompartido Y requiere pertenecer a
 * un centro; quien no cumpla ambas cosas no ve nada.
 *
 * Funciones públicas (sin guion bajo) = invocables desde el frontend.
 */

/** ¿Puede este usuario usar la planificación compartida? (bandera + módulo centro). */
function planCompartidoDisponible() {
  var f = flagsDe_(Session.getActiveUser().getEmail());
  return !!(f.planCompartido && f.centro);
}

/**
 * Estado para el cliente: si está disponible, si hay centro activo, y los
 * espacios (area+curso) que YA tienen sesiones compartidas en el curso escolar
 * activo, con cuántas y quién ha colaborado. Lectura barata (cacheada).
 */
function planCompartidoEstado() {
  if (!planCompartidoDisponible()) {
    return { disponible: false, centroActivo: false, yo: '', cursoAcademico: '', espacios: [] };
  }
  return PlanCompartido.estado_();
}

/** Sesiones compartidas de un espacio (area+curso) del centro activo, con autores. */
function planCompartidoListar(area, curso) {
  PlanCompartido.exigirDisponible_();
  return PlanCompartido.listar_(area, curso);
}

/**
 * Revisión de la planificación compartida (contador que sube con cada cambio).
 * Vive en la caché de script COMPARTIDA por todo el centro, así que leerla no
 * abre la hoja: el cliente la mira cada poco para repintar cuando otro edita.
 */
function planCompartidoRev() {
  if (!planCompartidoDisponible()) return 0;
  return PlanCompartido.rev_();
}

/**
 * «Sembrar» un espacio con MIS sesiones de esa area+curso: copia el contenido
 * (sin fechas ni clases; solo el guion) desde mi planner personal al espacio
 * compartido, saltando las que ya estén (por contenido). 'unidades' = nombres
 * de unidad a subir (subida selectiva); vacío = todas. Devuelve cuántas se
 * añadieron.
 */
function planCompartidoSembrar(area, curso, unidades) {
  PlanCompartido.exigirDisponible_();
  return PlanCompartido.sembrar_(area, curso, unidades || []);
}

/**
 * Vuelca una unidad compartida en el planificador PERSONAL del usuario (crea/
 * actualiza la unidad y sus sesiones, respetando sus fechas). 'excluir' = ids de
 * sesiones compartidas deseleccionadas que no se bajan.
 */
function planCompartidoDescargar(area, curso, unidad, excluir, evalId, desde, destArea, destCurso) {
  PlanCompartido.exigirDisponible_();
  return PlanCompartido.descargar_(area, curso, unidad, excluir || [], evalId || '', desde || '',
    destArea || '', destCurso || '');
}

var PlanCompartido = (function () {

  var HOJA = '_planCompartido';
  // Columnas del tab (1-based al escribir rangos).
  //  1 sesionId | 2 area | 3 curso | 4 cursoAcademico | 5 titulo | 6 descripcion
  //  7 criterios(JSON) | 8 asignaciones(JSON) | 9 paginas | 10 deberes
  //  11 orden | 12 creado | 13 actualizado | 14 autor | 15 unidad(nombre)
  var COLS = ['sesionId', 'area', 'curso', 'cursoAcademico', 'titulo', 'descripcion',
    'criterios', 'asignaciones', 'paginas', 'deberes', 'orden', 'creado', 'actualizado', 'autor', 'unidad'];
  // Índice de la pestaña de VÍNCULOS de sincronización en el cuaderno PERSONAL
  // (origen compartido ↔ sesión local), para no duplicar al re-bajar y para la
  // fusión futura. Se crea al vuelo (no toca el esquema global del cuaderno).
  var HOJA_SYNC = '_planSync';
  var COLS_SYNC = ['origenId', 'localId', 'area', 'curso', 'unidad', 'firma', 'actualizado'];
  var MAX_SEMBRAR = 60;

  function exigirDisponible_() {
    if (!planCompartidoDisponible()) throw new Error('La planificación compartida no está disponible.');
  }
  function yo_() { return Session.getActiveUser().getEmail(); }

  // Año académico REAL ("AAAA-AAAA") del curso activo. OJO: aquí NO vale el id
  // opaco de Cursos.activo_() (es privado del cuaderno de cada profe); el banco
  // compartido se indexa por el AÑO real para que dos profes del mismo curso
  // escolar coincidan. Se resuelve una vez por ejecución (abre el cuaderno del
  // usuario) y se memoiza por id activo, que es lo único que puede cambiar.
  var _anioMemo = {};
  function anio_() {
    var id = String(Cursos.activo_() || '');
    if (/^\d{4}-\d{4}$/.test(id)) return id;           // ya es un año: nada que resolver
    if (_anioMemo.hasOwnProperty(id)) return _anioMemo[id];
    var an;
    try { an = Cursos.anioDe_(abrirCuaderno_(), id); }
    catch (e) { an = Cursos.actual_(); }               // sin cuaderno: año natural
    _anioMemo[id] = an;
    return an;
  }

  /**
   * Centro activo (id) o '' si no hay. La planificación compartida vive en el
   * cuaderno del centro, así que sin centro activo no hay nada que hacer.
   */
  function centroId_() { return Centro.activo_(); }

  /** Abre el cuaderno del centro activo (la pestaña _planCompartido la crea hoja_ al vuelo). */
  function abrirCentro_() {
    var cId = centroId_();
    if (!cId) throw new Error('Únete o activa un centro para compartir la planificación.');
    return Centro.abrir_(cId);
  }

  /**
   * Pestaña de la planificación compartida en el cuaderno del centro. Se crea
   * de forma PEREZOSA la primera vez (no se asegura en el esquema global del
   * centro, para no tocar a quien no usa la feature). El try/catch cubre la
   * carrera de que dos personas la creen a la vez (insertSheet lanza si el
   * nombre ya existe): en ese caso se reobtiene la que ya está.
   */
  function hoja_(ss) {
    var sh = ss.getSheetByName(HOJA);
    if (sh) { ensancharCab_(sh, COLS); return sh; }
    try {
      sh = ss.insertSheet(HOJA);
      sh.getRange(1, 1, 1, COLS.length).setValues([COLS]);
      sh.setFrozenRows(1);
      return sh;
    } catch (e) {
      var otra = ss.getSheetByName(HOJA);
      if (otra) { ensancharCab_(otra, COLS); return otra; }
      throw e;
    }
  }
  /** Añade las columnas nuevas del esquema a un tab ya existente (migración aditiva). */
  function ensancharCab_(sh, cols) {
    if (sh.getLastColumn() >= cols.length) return;
    var faltan = cols.slice(sh.getLastColumn());
    sh.getRange(1, sh.getLastColumn() + 1, 1, faltan.length).setValues([faltan]);
  }

  // ---- lock de escritura (varias personas tocan el mismo cuaderno) ----
  // Igual que las publicaciones del centro: lock DE SCRIPT (el de usuario solo
  // ordena las llamadas de una misma cuenta). El cuaderno abierto va ANTES del
  // lock (su apertura ya va protegida) para no anidar bloqueos.
  function conLock_(fn) {
    var lock = LockService.getScriptLock();
    try { lock.waitLock(20000); }
    catch (e) { throw new Error('La planificación compartida está ocupada guardando otro cambio. Reinténtalo.'); }
    try { return fn(); }
    finally { lock.releaseLock(); }
  }

  // ---- revisión + caché (compartidas por todo el centro, vía CacheService) ----
  function revKey_(cId) { return 'pc:rev:' + cId; }
  function listKey_(cId, area, curso) { return 'pc:list:' + cId + ':' + clave_(area, curso) + '|' + anio_(); }
  function clave_(area, curso) { return String(area || '') + '||' + String(curso || ''); }

  function rev_() {
    var cId = centroId_();
    if (!cId) return 0;
    try { return Number(CacheService.getScriptCache().get(revKey_(cId))) || 0; }
    catch (e) { return 0; }
  }
  /** Sube la revisión e invalida la lista cacheada de un espacio (tras escribir). */
  function tocar_(cId, area, curso) {
    try {
      var c = CacheService.getScriptCache();
      c.put(revKey_(cId), String((Number(c.get(revKey_(cId))) || 0) + 1), 21600);
      c.remove(listKey_(cId, area, curso));
      c.remove(estadoKey_(cId));
    } catch (e) { /* sin caché: se seguirá leyendo de la hoja */ }
  }

  // ---- utilidades de lectura ----
  function fecha_(v) {
    var s = String(v || '').trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
  }

  function parse_(json) {
    if (!json) return [];
    try { var v = JSON.parse(json); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }

  /** Objeto sesión desde una fila de la hoja. */
  function deFila_(f) {
    return {
      sesionId: f[0], area: f[1], curso: f[2], cursoAcademico: f[3],
      titulo: f[4], descripcion: f[5],
      criterios: parse_(f[6]), asignaciones: parse_(f[7]),
      paginas: f[8] || '', deberes: f[9] || '', orden: Number(f[10]) || 0,
      creado: f[11], actualizado: f[12], autor: f[13] || '', unidad: f[14] || '',
      // Constantes para que Planner.fundir_ pueda operar sobre la sesión.
      tipo: 'clase', unidadId: '', categoria: ''
    };
  }

  // ---- lecturas ----

  /** Todas las sesiones de un espacio (area+curso) del curso escolar activo. */
  function leerEspacio_(ss, area, curso) {
    var a = String(area || ''), c = String(curso || ''), an = anio_();
    var d = hoja_(ss).getDataRange().getValues();
    var out = [];
    for (var i = 1; i < d.length; i++) {
      var f = d[i];
      if (!f[0]) continue;
      if (String(f[1]) === a && String(f[2] || '') === c && String(f[3] || '') === an) {
        out.push(deFila_(f));
      }
    }
    out.sort(function (x, y) { return x.orden - y.orden; });
    return out;
  }

  function nombres_(ss) {
    var m = {};
    Centro.roster_(ss).forEach(function (r) { m[r.email] = r.nombre || r.email; });
    return m;
  }

  function estadoKey_(cId) { return 'pc:estado:' + cId + '|' + anio_(); }

  function estado_() {
    var out = { disponible: true, centroActivo: false, yo: yo_(), cursoAcademico: anio_(), espacios: [] };
    var cId = centroId_();
    if (!cId) return out;
    try { Centro.exigirMiembro_(cId); } catch (e) { return out; } // ex-miembro: nada de la caché
    out.centroActivo = true;
    // La lista de espacios (area/curso/nSesiones/autores) es COMÚN al centro, no
    // depende del usuario: se cachea (yo/cursoAcademico se rellenan en vivo, son
    // baratos). La invalida tocar_ al escribir en el banco.
    var ck = estadoKey_(cId);
    try {
      var cached = CacheService.getScriptCache().get(ck);
      if (cached) { out.espacios = JSON.parse(cached); return out; }
    } catch (e) { /* seguimos a la hoja */ }
    var ss;
    try { ss = Centro.abrir_(cId); } catch (e) { return out; }
    var an = anio_();
    var d = hoja_(ss).getDataRange().getValues();
    var mapa = {};
    for (var i = 1; i < d.length; i++) {
      var f = d[i];
      if (!f[0] || String(f[3] || '') !== an) continue;
      var k = clave_(f[1], f[2]);
      if (!mapa[k]) mapa[k] = { area: f[1] || '', curso: f[2] || '', nSesiones: 0, autores: {} };
      mapa[k].nSesiones++;
      if (f[13]) mapa[k].autores[f[13]] = true;
    }
    var nombres = nombres_(ss);
    out.espacios = Object.keys(mapa).map(function (k) {
      var e = mapa[k];
      return { area: e.area, curso: e.curso, nSesiones: e.nSesiones,
        autores: Object.keys(e.autores).map(function (em) { return nombres[em] || em; }) };
    }).sort(function (x, y) {
      if (x.area !== y.area) return x.area < y.area ? -1 : 1;
      return x.curso < y.curso ? -1 : x.curso > y.curso ? 1 : 0;
    });
    try { CacheService.getScriptCache().put(ck, JSON.stringify(out.espacios), 120); } catch (e) {}
    return out;
  }

  function listar_(area, curso) {
    var cId = centroId_();
    if (!cId) return { area: area, curso: curso, cursoAcademico: anio_(), sesiones: [], nombres: {} };
    Centro.exigirMiembro_(cId); // la caché compartida no pasa por el permiso de Drive
    // Caché COMPARTIDA por el centro (nunca guarda nada específico del usuario:
    // 'mía' se calcula en el cliente por sus propios evalId).
    var ck = listKey_(cId, area, curso);
    try {
      var cached = CacheService.getScriptCache().get(ck);
      if (cached) return JSON.parse(cached);
    } catch (e) { /* seguimos a la hoja */ }
    var ss = Centro.abrir_(cId);
    // El cliente marca «mía» cada sesión por sus propios evalId y agrupa por
    // unidad: no usa el roster de nombres, así que no lo leemos (era una lectura
    // de más en cada apertura de espacio). Los autores solo se muestran en la
    // lista de espacios (estado_).
    var res = { area: String(area || ''), curso: String(curso || ''), cursoAcademico: anio_(),
      sesiones: leerEspacio_(ss, area, curso), nombres: {} };
    try {
      var s = JSON.stringify(res);
      if (s.length < 95000) CacheService.getScriptCache().put(ck, s, 120);
    } catch (e) {}
    return res;
  }

  // ---- escrituras ----

  function siguienteOrden_(sesiones) {
    var max = 0;
    (sesiones || []).forEach(function (s) { if ((s.orden || 0) > max) max = s.orden; });
    return max + 1;
  }

  /**
   * Copia MIS sesiones de esa area+curso (del planner personal) al espacio
   * compartido, sin fechas ni clases (solo el guion), saltando las que ya
   * existan por título. Un único appendRow por bloque.
   */
  function sembrar_(area, curso, soloUnidades) {
    var a = String(area || '').trim();
    if (!a) throw new Error('Falta el área.');
    var c = String(curso || '').trim();
    // Filtro opcional por NOMBRE de unidad (subida selectiva). Vacío = todas.
    var soloSet = null;
    if (Array.isArray(soloUnidades) && soloUnidades.length) {
      soloSet = {};
      soloUnidades.forEach(function (n) { soloSet[String(n || '').trim().toLowerCase()] = true; });
    }
    var propia = abrirCuaderno_();
    // Unidades de MI planner de esa area+curso → sus sesiones de clase, en orden.
    var unidades = Planner.listarU_(propia).filter(function (u) {
      if (String(u.area || '') !== a || String(u.curso || '') !== c) return false;
      return !soloSet || soloSet[String(u.nombre || '').trim().toLowerCase()];
    });
    var idsUnidad = {}, nombreUnidad = {};
    unidades.forEach(function (u) { idsUnidad[u.unidadId] = true; nombreUnidad[u.unidadId] = u.nombre || ''; });
    var mias = Planner.listar_(propia).filter(function (s) {
      return s.tipo === 'clase' && s.unidadId && idsUnidad[s.unidadId];
    }).sort(function (x, y) { return x.orden - y.orden; });
    if (!mias.length) throw new Error('No tienes sesiones de planificación en esa área y curso para sembrar.');
    if (mias.length > MAX_SEMBRAR) mias = mias.slice(0, MAX_SEMBRAR);

    var cId = centroId_();
    var ss = abrirCentro_();
    return conLock_(function () {
      var sh = hoja_(ss);
      var existentes = leerEspacio_(ss, a, c);
      // Deduplicación por CONTENIDO completo, no por título: dos sesiones
      // distintas pueden compartir título (p. ej. «Repaso»), y antes se
      // colapsaban en una (de 15 solo llegaban 9). Solo se considera «ya está»
      // una sesión idéntica en título + descripción + páginas + deberes; así
      // reimportar no duplica, pero traer trae todas las que de verdad faltan.
      var porFirma = {};
      existentes.forEach(function (s) { porFirma[firmaSes_(s)] = s; });
      var orden = siguienteOrden_(existentes);
      var an = anio_(), ahora = new Date().toISOString(), autor = yo_();
      var filas = [], omitidas = 0, backfill = 0, filaDe = null;
      mias.forEach(function (s) {
        var f = firmaSes_(s), un = String(nombreUnidad[s.unidadId] || '');
        var ya = porFirma[f];
        if (ya) {
          omitidas++;
          // Backfill: si la fila ya presente no tenía unidad (subida antes de
          // existir la columna) y ahora la sabemos, se la rellenamos.
          if (un && !String(ya.unidad || '').trim()) {
            // Índice id→fila leído UNA vez (no una lectura por sesión entre escrituras).
            if (!filaDe) {
              filaDe = {};
              var nId = Math.max(0, sh.getLastRow() - 1);
              if (nId) sh.getRange(2, 1, nId, 1).getValues().forEach(function (r, i) { if (r[0]) filaDe[r[0]] = i + 2; });
            }
            var filaU = filaDe[ya.sesionId];
            if (filaU) { sh.getRange(filaU, 15).setValue(sinFormula_(un)); ya.unidad = un; backfill++; }
          }
          return;
        }
        porFirma[f] = s;
        filas.push([Datos.nuevoId_('pcs'), a, c, an, String(s.titulo || '').trim() || 'Sesión sin título',
          limpiarCompartir_(s.descripcion), JSON.stringify(s.criterios || []),
          JSON.stringify([]),  // sin asignaciones: cada profe engancha su clase
          String(s.paginas || ''), String(s.deberes || ''), orden++, ahora, ahora, autor,
          un]);  // unidad (nombre) de origen
      });
      if (filas.length) {
        sh.getRange(Datos.filaFinal_(sh, filas.length), 1, filas.length, filas[0].length).setValues(filas.map(sinFormulas_));
      }
      if (filas.length || backfill) {
        tocar_(cId, a, c);
      }
      return { ok: true, anadidas: filas.length, omitidas: omitidas };
    });
  }

  /**
   * Quita de una descripción las imágenes PRIVADAS de Drive (marcas
   * <img data-drive="…">): son del Drive del autor y no se comparten (además de
   * saturar). Las imágenes por URL (enlaces de Internet) sí viajan tal cual.
   */
  function limpiarCompartir_(desc) {
    return String(desc || '').replace(/<img\b[^>]*\bdata-drive="[^"]*"[^>]*>/gi, '');
  }

  /** Firma de una sesión por su CONTENIDO (para no duplicar al sembrar). Sobre la
   *  descripción ya SIN imágenes privadas: así firma igual que su copia compartida. */
  function firmaSes_(s) {
    return [String((s && s.titulo) || '').trim().toLowerCase(),
      limpiarCompartir_((s && s.descripcion)).trim(),
      String((s && s.paginas) || '').trim(),
      String((s && s.deberes) || '').trim()].join('');
  }

  // ---- vínculos de sincronización (cuaderno PERSONAL): origen↔local ----
  // Pestaña _planSync creada al vuelo (no toca el esquema global del cuaderno).
  // Guarda, por cada sesión bajada, de qué sesión compartida vino, para
  // ACTUALIZAR en vez de duplicar al re-bajar (y, en el futuro, fusionar).
  function hojaSync_(ss) {
    var sh = ss.getSheetByName(HOJA_SYNC);
    if (sh) { ensancharCab_(sh, COLS_SYNC); return sh; }
    try {
      sh = ss.insertSheet(HOJA_SYNC);
      sh.getRange(1, 1, 1, COLS_SYNC.length).setValues([COLS_SYNC]);
      sh.setFrozenRows(1);
      return sh;
    } catch (e) {
      var o = ss.getSheetByName(HOJA_SYNC);
      if (o) return o;
      throw e;
    }
  }
  /** Mapa origenId -> { localId } de los vínculos ya guardados. */
  function leerSync_(ss) {
    var d = hojaSync_(ss).getDataRange().getValues();
    var m = {};
    for (var i = 1; i < d.length; i++) {
      if (d[i][0]) m[String(d[i][0])] = { localId: String(d[i][1] || '') };
    }
    return m;
  }
  /** Registra/actualiza VARIOS vínculos de golpe (una lectura + una o dos escrituras). */
  function marcarSyncVarios_(ss, ups, area, curso, unidad) {
    if (!ups || !ups.length) return;
    var sh = hojaSync_(ss);
    var vals = sh.getDataRange().getValues();
    var idxByOrigen = {};
    for (var i = 1; i < vals.length; i++) { if (vals[i][0]) idxByOrigen[String(vals[i][0])] = i; }
    var ahora = new Date().toISOString(), nuevas = [], huboUpd = false;
    ups.forEach(function (u) {
      var fila = [u.origen, u.local, area, curso, unidad, u.firma || '', ahora];
      var idx = idxByOrigen[String(u.origen)];
      if (idx != null) { vals[idx] = fila; huboUpd = true; } else nuevas.push(fila);
    });
    if (huboUpd) sh.getRange(1, 1, vals.length, vals[0].length).setValues(vals.map(sinFormulas_));
    if (nuevas.length) sh.getRange(Datos.filaFinal_(sh, nuevas.length), 1, nuevas.length, COLS_SYNC.length).setValues(nuevas.map(sinFormulas_));
  }

  /**
   * VUELCA la unidad compartida (area+curso+unidad) en MI planificador personal:
   * crea/actualiza esa unidad y sus sesiones (el guion), RESPETANDO mis fechas y
   * estados. No duplica al re-bajar (vínculo origen↔local en _planSync). 'excluir'
   * = ids de sesiones compartidas que NO quiero bajar (deseleccionadas).
   */
  function descargar_(area, curso, unidadNombre, excluir, evalId, desde, destArea, destCurso) {
    var a = String(area || '').trim(), c = String(curso || '').trim();
    var un = String(unidadNombre || '').trim();
    var ev = String(evalId || '').trim(), d0 = fecha_(desde); // d0='' si no válida
    var ex = {}; (excluir || []).forEach(function (id) { ex[String(id)] = true; });
    // Destino: por defecto la MISMA materia+curso del espacio (copia vinculada,
    // se re-baja y se actualiza). Si el destino es OTRA materia/curso, es un
    // «fork»: copia suelta (sin vínculo de sync) y SIN criterios (no aplican en
    // otra asignatura). Pensado para proyectos interdisciplinares.
    var dA = String(destArea || '').trim() || a, dC = String(destCurso || '').trim() || c;
    var fork = (dA !== a || dC !== c);

    var ssC = abrirCentro_();
    var compartidas = leerEspacio_(ssC, a, c).filter(function (s) {
      return String(s.unidad || '') === un && !ex[String(s.sesionId)];
    }).sort(function (x, y) { return x.orden - y.orden; });
    if (!compartidas.length) return { ok: true, creadas: 0, actualizadas: 0, ubicadas: 0 };

    var ssP = abrirCuaderno_();
    return conLockUsuario_(function () {
      // Solo las unidades del curso ACTIVO: una homónima de otro año está oculta
      // (listarUCurso_ filtra por curso) y las sesiones colgarían de ella sin verse.
      var unidad = Planner.listarUCurso_(ssP).filter(function (u) {
        return String(u.area || '') === dA && String(u.curso || '') === dC &&
          String(u.nombre || '').trim().toLowerCase() === un.toLowerCase();
      })[0];
      if (!unidad) unidad = Planner.crearU_(ssP, un || 'Unidad', dA, dC);

      // En fork no hay vínculos (copia suelta); en copia vinculada, se leen.
      var vinc = fork ? {} : leerSync_(ssP);

      // Lectura ÚNICA de la hoja del planner (para escribir luego en BLOQUE, no
      // sesión a sesión). Índice id→fila y mayor 'orden' para las nuevas.
      var shP = ssP.getSheetByName(HOJAS.PLANNER);
      var valsP = shP.getDataRange().getValues();  // [cabecera, ...filas]; 15 cols
      var idxById = {}, maxOrden = 0, firmasDest = {};
      for (var i = 1; i < valsP.length; i++) {
        if (valsP[i][0]) idxById[String(valsP[i][0])] = i;
        var o = Number(valsP[i][6]) || 0; if (o > maxOrden) maxOrden = o;
        // En fork, firmas de contenido de la unidad destino: para no duplicar al re-copiar.
        if (fork && String(valsP[i][8] || '') === unidad.unidadId) {
          firmasDest[firmaSes_({ titulo: valsP[i][1], descripcion: valsP[i][2], paginas: valsP[i][9], deberes: valsP[i][10] })] = true;
        }
      }

      // REPARTO de fechas (si se eligió clase + fecha de inicio): por los huecos
      // del horario de la clase, desde 'd0', saltando los ya ocupados.
      var repartir = !!(ev && d0), horario, festSet, ocupadas, cursor, delBatch = {};
      var cursoP = Cursos.activo_(); // curso de las sesiones nuevas y clave de su calendario
      if (repartir) {
        compartidas.forEach(function (s) { var v = vinc[s.sesionId]; if (v && v.localId) delBatch[v.localId] = true; });
        horario = Planner.horarioDeEval_(ssP, ev);
        // El calendario se guarda por cursoId (el activo), no por año: con anio_()
        // un curso de id opaco no encontraba sus festivos y se repartía en ellos.
        festSet = Planner.festivosSet_(ssP, cursoP);
        ocupadas = {};
        for (var k = 1; k < valsP.length; k++) {
          var idk = String(valsP[k][0] || '');
          if (!idk || delBatch[idk]) continue; // las de este volcado liberan su día
          parse_(valsP[k][4]).forEach(function (as) { if (as && as.evalId === ev && as.fecha) ocupadas[as.fecha] = (ocupadas[as.fecha] || 0) + 1; });
        }
        cursor = diaAntes_(d0);
      }
      // Cada día admite tantas sesiones como tramos tenga la clase ese día (una
      // clase partida en dos medias horas recibe dos).
      var cursorUsable = false; // el primer cursor es el día ANTES del inicio
      function proximaFecha_() {
        var f = cursorUsable ? cursor : Planner.siguienteFechaClase_(cursor, horario, festSet), lim = 0;
        while ((ocupadas[f] || 0) >= Planner.capDia_(horario, f) && ++lim < 400) {
          f = Planner.siguienteFechaClase_(f, horario, festSet);
        }
        ocupadas[f] = (ocupadas[f] || 0) + 1; cursor = f; cursorUsable = true; return f;
      }

      // Columnas de _planner (15): 0 id,1 titulo,2 desc,3 criterios,4 asignaciones,
      // 5 creado,6 orden,7 tipo,8 unidadId,9 paginas,10 deberes,11 categoria,12 actaUrl,
      // 13 enlace, 14 cursoAcademico (sin él, la sesión se vería en TODOS los cursos).
      var ahora = new Date().toISOString();
      var nuevas = [], syncUps = [], creadas = 0, actualizadas = 0, ubicadas = 0, huboUpd = false;
      compartidas.forEach(function (s) {
        // Fork: sin criterios (otra asignatura) y sin duplicar por contenido.
        var criterios = fork ? [] : (s.criterios || []);
        if (fork) {
          var fir = firmaSes_(s);
          if (firmasDest[fir]) return; // ya está en la unidad destino
          firmasDest[fir] = true;
        }
        var v = vinc[s.sesionId];
        var idx = (v && v.localId && idxById[String(v.localId)] != null) ? idxById[String(v.localId)] : -1;
        var nuevaAsig = repartir
          ? { evalId: ev, fecha: proximaFecha_(), estado: 'pendiente', hora: '', observaciones: '' } : null;
        if (nuevaAsig) ubicadas++;
        if (idx >= 0) {
          var r = valsP[idx], asigs = parse_(r[4]);
          if (repartir) asigs = asigs.filter(function (x) { return x.evalId !== ev; }).concat([nuevaAsig]);
          // Solo el CONTENIDO (y la unidad); conserva creado/orden/tipo/categoria/acta y las asignaciones ajenas.
          r[1] = s.titulo || 'Sesión'; r[2] = s.descripcion || ''; r[3] = JSON.stringify(criterios);
          r[4] = JSON.stringify(asigs); r[8] = unidad.unidadId; r[9] = s.paginas || ''; r[10] = s.deberes || '';
          huboUpd = true; actualizadas++;
          syncUps.push({ origen: s.sesionId, local: String(r[0]), firma: firmaSes_(s) });
        } else {
          var id = Datos.nuevoId_('ses');
          nuevas.push([id, s.titulo || 'Sesión', s.descripcion || '', JSON.stringify(criterios),
            JSON.stringify(nuevaAsig ? [nuevaAsig] : []), ahora, ++maxOrden, 'clase', unidad.unidadId,
            s.paginas || '', s.deberes || '', '', '', '', cursoP]);
          creadas++;
          if (!fork) syncUps.push({ origen: s.sesionId, local: id, firma: firmaSes_(s) }); // fork: sin vínculo
        }
      });

      // Escrituras en BLOQUE: como mucho una para actualizar, una para las nuevas.
      if (huboUpd) shP.getRange(1, 1, valsP.length, valsP[0].length).setValues(valsP.map(sinFormulas_));
      if (nuevas.length) shP.getRange(Datos.filaFinal_(shP, nuevas.length), 1, nuevas.length, nuevas[0].length).setValues(nuevas.map(sinFormulas_));
      marcarSyncVarios_(ssP, syncUps, a, c, un);
      Planner.tocar_(); // sube la revisión del planner para que se repinte
      return { ok: true, creadas: creadas, actualizadas: actualizadas, ubicadas: ubicadas, unidad: unidad.nombre };
    }, 'La planificación');
  }

  /** ISO del día anterior (UTC), para que la fecha de inicio pueda ser el primer día. */
  function diaAntes_(iso) {
    var p = String(iso).split('-');
    var d = new Date(Date.UTC(+p[0], (+p[1]) - 1, +p[2]));
    d.setUTCDate(d.getUTCDate() - 1);
    return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
  }

  return {
    exigirDisponible_: exigirDisponible_,
    estado_: estado_, listar_: listar_,
    rev_: rev_, sembrar_: sembrar_, descargar_: descargar_
  };
})();
