/**
 * Planificador de sesiones (v16). Una sesión es contenido pedagógico
 * reutilizable (título, descripción, criterios trabajados) que se ASIGNA a una
 * o varias clases: el mismo guion sirve para 3ºA y 3ºB, y cada asignación
 * lleva su propia fecha y su propio estado (cada grupo avanza a su ritmo).
 *
 * Modelo de una sesión:
 *   - titulo, descripcion: el contenido compartido.
 *   - criterios: [codigo, …] criterios de evaluación que trabaja la sesión.
 *   - asignaciones: [{ evalId, fecha:'YYYY-MM-DD', estado }]
 *       estado ∈ pendiente | hecha | aplazada (= no se pudo dar: rayada). Sin asignaciones es
 *       un borrador del banco ("sin programar").
 *
 * Las sesiones son contenido pedagógico (no datos personales del alumnado),
 * así que se guardan en claro, sin cifrar.
 *
 * Todo el módulo vive tras la bandera FLAGS.planner (la interfaz no lo enseña
 * a quien no la tenga).
 *
 * Funciones públicas (sin guion bajo) = invocables desde el frontend.
 */

/**
 * Convierte un HTML autónomo en PDF (para compartir una planificación). Usa
 * Utilities (sin librerías ni permisos extra): el cliente arma el HTML con sus
 * datos y aquí solo se hace la conversión. Devuelve el PDF en base64.
 */
function generarPdf(html, nombre) {
  // Se conservan letras (con acentos) y números; el resto → «_». El flag u + las
  // clases \p{L}/\p{N} evitan que «José» acabe como «Jos_».
  nombre = String(nombre || 'planificacion').replace(/[^\p{L}\p{N} .\-]/gu, '_').slice(0, 90);
  var pdf = Utilities.newBlob(String(html || ''), 'text/html', nombre + '.html').getAs('application/pdf');
  return { b64: Utilities.base64Encode(pdf.getBytes()), nombre: nombre + '.pdf' };
}

/**
 * Serializa una escritura del planificador con el lock por usuario (igual que
 * Notas y Datos). Evita que dos llamadas en paralelo —dos pestañas, móvil + PC
 * o clics muy seguidos— lean y reescriban la misma fila a la vez y una pise a
 * la otra (Apps Script NO serializa las llamadas concurrentes). El cuaderno se
 * abre ANTES del lock: su creación ya va protegida por su propio lock, y así
 * no se anida. Como todos los módulos usan el MISMO lock de usuario, las
 * escrituras de notas y de planificador nunca se solapan entre sí.
 */
function conLockPlanner_(fn) {
  var lock = tomarLockUsuario_('El planificador está ocupado guardando otro cambio. Reinténtalo en un momento.');
  try { return fn(); }
  finally { lock.releaseLock(); }
}

/** payload: {titulo, descripcion, criterios:[codigos], asignaciones:[{evalId,fecha,estado}]} */
function crearSesion(payload, cursoAcademico) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () {
    var r = Planner.crear_(ss, payload, cursoAcademico);
    Planner.tocar_();
    return r;
  });
}

/**
 * Crea VARIAS sesiones de una vez (importador: texto pegado → sesiones). Se
 * escriben en una sola operación sobre la hoja, así importar 12 sesiones cuesta
 * lo mismo que crear una. Devuelve las sesiones creadas, ya normalizadas.
 */
function crearSesiones(payloads, cursoAcademico) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () {
    var r = Planner.crearVarias_(ss, payloads, cursoAcademico);
    Planner.tocar_();
    return r;
  });
}

/** Sesiones del curso activo (el cuaderno guarda todos los cursos; se filtra aquí). */
function listarSesiones() {
  return Planner.listarCurso_(abrirCuaderno_());
}

/**
 * Datos del planificador en UN solo viaje (antes eran hasta 6 llamadas en
 * paralelo, cada una abriendo el cuaderno). `faltan`: claves que el cliente no
 * tiene en caché (las mismas del planificador incrustado en el arranque). Una
 * parte que falla no tumba al resto: se devuelve en `errores`.
 */
function getPlannerDatos(faltan, cursoAcademico) {
  var ss = abrirCuaderno_(), out = { errores: [] };
  var lectores = {
    sesiones: function () { return Planner.listarCurso_(ss); },
    unidades: function () { return Planner.numerarU_(ss, Planner.listarUCurso_(ss)); },
    plantillas: function () { return Planner.listarPlantSes_(ss); },
    plantillasClases: function () { return Planner.mapaPlantClases_(); },
    criterios: function () { return criteriosEvaluados_(ss); },
    calendario: function () { return Calendario.obtener_(ss, cursoAcademico); }
  };
  (faltan || []).forEach(function (k) {
    if (!lectores.hasOwnProperty(k)) return;
    try { out[k] = lectores[k](); }
    catch (e) { out.errores.push(k); Logger.log('getPlannerDatos ' + k + ': ' + e); }
  });
  return out;
}

/**
 * Guarda una sesión. 'base' es cómo estaba cuando se abrió el editor: con ella
 * solo se escriben los campos que este dispositivo ha tocado de verdad, y lo
 * que haya cambiado entre tanto en otro dispositivo se conserva. Sin 'base'
 * (pestaña antigua, servidor MCP) se guarda la sesión completa, como siempre.
 */
function editarSesion(sesionId, payload, base) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () {
    var r = Planner.editar_(ss, sesionId, payload, base);
    Planner.tocar_();
    return r;
  });
}

/**
 * Marca (o desmarca) que una sesión de clase NO SE PUDO DAR en un grupo (un
 * evento imprevisto, una excursión…): su asignación pasa a 'aplazada' (o vuelve
 * a 'pendiente'). La sesión se queda en su sitio y se pinta rayada.
 */
function marcarSesionNoDada(sesionId, evalId, noDada) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () {
    var r = Planner.marcarEstado_(ss, sesionId, evalId, noDada ? 'aplazada' : 'pendiente');
    if (r.cambio) Planner.tocar_();
    return r.sesion;
  });
}

/**
 * Revisión de la planificación (contador que sube con cada cambio). Es la
 * llamada más barata del módulo: no abre la hoja de cálculo. El cliente la mira
 * cada poco para enterarse de lo que se cambie en otro dispositivo y repintar.
 */
function revPlanner() {
  return Planner.rev_();
}

/**
 * Escritura del planificador que además dice qué revisión ha dejado: devuelve
 * { r, rev, prev } (r = la respuesta de siempre de `fn`). Es lo que hace ya el
 * guardado de notas: si `prev` es la revisión que el cliente conocía, nadie más
 * ha escrito entre medias y no hace falta volver a traer las sesiones.
 * `rev`/`prev` solo van cuando la respuesta refleja TODO lo escrito: las que
 * devuelven la lista completa, o una sesión sin haber empujado a otras (si el
 * guardado recoloca otras sesiones, el cliente no las tiene y debe releer).
 * Las funciones de siempre no cambian (pestañas viejas y servidor MCP).
 */
function conRevPlanner(fn, args) {
  var FN = {
    editarSesion: editarSesion, duplicarSesion: duplicarSesion, eliminarSesion: eliminarSesion,
    intercambiarSesiones: intercambiarSesiones, moverSesion: moverSesion, desplazarSesion: desplazarSesion,
    borrarCategoriaPlan: borrarCategoriaPlan, fijarFechasSesiones: fijarFechasSesiones,
    marcarSesionNoDada: marcarSesionNoDada, fusionarPlanUnidad: fusionarPlanUnidad
  };
  // Devuelven el estado entero (lista de sesiones) o no recolocan nada.
  var COMPLETA = { eliminarSesion: 1, intercambiarSesiones: 1, moverSesion: 1, desplazarSesion: 1,
    borrarCategoriaPlan: 1 };
  if (!FN.hasOwnProperty(fn)) throw new Error('Función no admitida: ' + fn);
  Planner.reiniciarToque_();
  var out = { r: FN[fn].apply(null, args || []) }, t = Planner.toque_();
  if (t.rev != null && (COMPLETA[fn] || !t.otras)) { out.rev = t.rev; out.prev = t.prev; }
  return out;
}

/**
 * Fija de una vez la fecha de varias sesiones en un grupo (colocar, mover,
 * intercambiar, rellenar huecos y deshacerlo, desde la Secuencia):
 * cambios = [{sesionId, fecha}]; fecha '' quita la asignación de ese grupo.
 * Un solo bloqueo y una sola escritura: o entra todo o nada. Devuelve cuántas cambió.
 */
function fijarFechasSesiones(evalId, cambios) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () {
    var r = Planner.fijarFechas_(ss, evalId, cambios);
    Planner.tocar_();
    return r;
  });
}

function eliminarSesion(sesionId) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () {
    var r = Planner.eliminar_(ss, sesionId);
    Planner.tocar_();
    return r;
  });
}

/**
 * Duplica una sesión (mismo contenido, nuevo id). Con `fecha`, la copia hereda
 * las mismas clases del original programadas en esa fecha; sin ella, nace sin
 * asignaciones (para reprogramarla luego a mano).
 */
function duplicarSesion(sesionId, fecha) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () {
    var r = Planner.duplicar_(ss, sesionId, fecha);
    Planner.tocar_();
    return r;
  });
}

/**
 * Intercambia el día de dos sesiones de la MISMA clase (arrastrar una encima de
 * la otra). Devuelve la lista actualizada.
 */
function intercambiarSesiones(sesionIdA, sesionIdB, evalId) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () {
    var r = Planner.intercambiar_(ss, sesionIdA, sesionIdB, evalId);
    Planner.tocar_();
    return r;
  });
}

/** Mueve una asignación (arrastrar): de evalIdOrig/fecha a evalIdDest/fecha. */
function moverSesion(sesionId, evalIdOrig, evalIdDest, fecha, cursoAcademico) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () {
    var r = Planner.mover_(ss, sesionId, evalIdOrig, evalIdDest, fecha, cursoAcademico);
    Planner.tocar_();
    return r;
  });
}

/**
 * Adelanta (dir=+1) o retrasa (dir=-1) una sesión un día lectivo, empujando en
 * cascada las sesiones contiguas del mismo grupo. Salta findes y festivos del
 * curso académico dado. Si se pasa `grupos` (lista de evalId), solo se mueven
 * esos grupos; sin lista (o vacía), se mueven TODOS los de la sesión. Devuelve
 * la lista actualizada.
 */
function desplazarSesion(sesionId, dir, cursoAcademico, grupos) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () {
    var r = Planner.desplazar_(ss, sesionId, dir, cursoAcademico, grupos);
    Planner.tocar_();
    return r;
  });
}

/**
 * Crea (o reabre) el ACTA de un evento: un documento de Google con la plantilla
 * de reunión, guardado en el Drive del profe y enlazado desde el evento.
 * Devuelve { url, nueva }.
 */
function crearActaEvento(sesionId) {
  return Planner.crearActa_(abrirCuaderno_(), sesionId);
}

/** Desvincula el acta del evento (el documento NO se borra de Drive). */
function desvincularActaEvento(sesionId) {
  return Planner.desvincularActa_(abrirCuaderno_(), sesionId);
}

/**
 * Plantilla de acta del profe: qué documento se copia al crear un acta.
 * Devuelve { url, nombre } o { url: '' } si usa la plantilla de serie.
 */
function estadoPlantillaActa() {
  return Planner.estadoPlantilla_();
}

/** Crea un documento de plantilla editable y lo deja fijado como la suya. */
function crearPlantillaActa() {
  return Planner.crearPlantilla_();
}

/** Fija como plantilla un documento propio (se pega su enlace). */
function usarPlantillaActa(url) {
  return Planner.usarPlantilla_(url);
}

/** Vuelve a la plantilla de serie (el documento no se borra). */
function quitarPlantillaActa() {
  return Planner.quitarPlantilla_();
}

/**
 * Tipos de reunión y de evento del profe (personalizables). Devuelven SIEMPRE la
 * lista completa actualizada, para que el cliente refresque su catálogo de golpe.
 * (La lectura inicial del catálogo va incrustada en el arranque: getEstadoInicial.)
 */
// (Leer-modificar-escribir de una propiedad: con lock, dos dispositivos no se pisan el catálogo.)
function guardarCategoriaPlan(cat) { return conLockPlanner_(function () { return Planner.guardarCategoria_(cat); }); }
/**
 * Borra un tipo Y todos los eventos/reuniones que lo usaban (a la papelera), para
 * que no queden eventos huérfanos apuntando a un tipo inexistente. Devuelve el
 * catálogo actualizado y la lista de sesiones del curso ya sin los eventos borrados.
 */
function borrarCategoriaPlan(id) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () {
    var categorias = Planner.borrarCategoria_(id);
    Planner.borrarSesionesDeCategoria_(ss, id);
    Planner.tocar_();
    return { categorias: categorias, sesiones: Planner.listarCurso_(ss) };
  });
}
function restaurarCategoriasPlan() { return conLockPlanner_(function () { return Planner.restaurarCategorias_(); }); }
function reordenarCategoriasPlan(ids) { return conLockPlanner_(function () { return Planner.reordenarCategorias_(ids); }); }

/**
 * Tramos «sin clase» del horario (recreo, coordinaciones…). Preferencia del profe.
 * (Su lectura va incrustada en el arranque: getEstadoInicial.)
 */
function guardarTramosNoLectivos(lista) { return conLockPlanner_(function () { return Planner.guardarTramosNoLectivos_(lista); }); }

/** Plantilla de acta de un tipo de reunión concreto (documento de Google). */
function fijarPlantillaCategoria(id, url) { return conLockPlanner_(function () { return Planner.fijarPlantillaCat_(id, url); }); }
function crearPlantillaCategoria(id) { return Planner.crearPlantillaCat_(id); }
function quitarPlantillaCategoria(id) { return conLockPlanner_(function () { return Planner.quitarPlantillaCat_(id); }); }

/**
 * Crea una unidad de planificación. `numero` (0-999, opcional; sin él, el
 * siguiente de su materia y curso) no puede ser el de otra unidad suya.
 * `evalIds` (opcional): clases de esa materia y curso en las que crearla
 * también, con el mismo número. Devuelve la unidad (con `clases` si las hay).
 */
function crearPlanUnidad(nombre, area, curso, numero, evalIds) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () {
    var n = Planner.numeroLibreU_(ss, area, curso, numero, '', evalIds);
    var u = Planner.crearU_(ss, nombre, area, curso, n);
    u.numero = n;
    if ((evalIds || []).length) u.clases = evalIds.map(function (id) {
      return { evalId: id, unidad: Unidades.crearNumerada_(ss, id, u.nombre, n) };
    });
    return u;
  });
}
/**
 * Trae al planificador las unidades de las clases del curso activo (las que aún
 * no estén, por área + curso + nombre). Devuelve {creadas, unidades}.
 */
function traerUnidadesDeClases() {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () {
    var n = 0, filas = ss.getSheetByName(HOJAS.UNIDADES).getDataRange().getValues();
    for (var i = 1; i < filas.length; i++) {
      if (filas[i][0] && Planner.sincronizarUClase_(ss, filas[i][1], filas[i][2])) n++;
    }
    return { creadas: n, unidades: Planner.numerarU_(ss, Planner.listarUCurso_(ss)) };
  });
}
/** Edita una unidad; `numero` (opcional) con la misma regla que al crear. */
function editarPlanUnidad(unidadId, nombre, area, curso, numero) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () {
    var n = numero == null || numero === '' ? undefined : Planner.numeroLibreU_(ss, area, curso, numero, unidadId);
    return Planner.editarU_(ss, unidadId, nombre, area, curso, n);
  });
}
/**
 * Fusiona dos unidades de planificación (p. ej. la misma unidad creada dos
 * veces): las sesiones de `origenId` pasan a `destinoId` y `origenId` se borra.
 */
function fusionarPlanUnidad(origenId, destinoId) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () {
    var r = Planner.fusionarU_(ss, origenId, destinoId);
    Planner.tocar_();
    return r;
  });
}
/** Elimina una unidad; las sesiones que la usaban quedan sin unidad. */
function eliminarPlanUnidad(unidadId) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () { return Planner.eliminarU_(ss, unidadId); });
}

// ---------- plantillas de sesión (contenido de partida) ----------
/** Lista las plantillas de sesión del profe (contenido "de partida"). */
function listarPlantillasSesion() {
  return Planner.listarPlantSes_(abrirCuaderno_());
}
/** Crea una plantilla de sesión. payload: {nombre, descripcion, criterios, paginas, deberes} */
function crearPlantillaSesion(payload) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () { return Planner.crearPlantSes_(ss, payload); });
}
/** Edita una plantilla de sesión (mismos campos que crear). */
function editarPlantillaSesion(plantillaId, payload) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () { return Planner.editarPlantSes_(ss, plantillaId, payload); });
}
/** Elimina una plantilla de sesión (no afecta a las sesiones ya creadas). */
function eliminarPlantillaSesion(plantillaId) {
  var ss = abrirCuaderno_();
  return conLockPlanner_(function () { return Planner.eliminarPlantSes_(ss, plantillaId); });
}

/** Fija (o quita, con plantillaId '') la plantilla por defecto de una clase. */
function asignarPlantillaSesionClase(evalId, plantillaId) {
  return conLockPlanner_(function () { return Planner.asignarPlantClase_(evalId, plantillaId); });
}

var Planner = (function () {

  var ESTADOS = { pendiente: true, hecha: true, aplazada: true };

  // Máximo de sesiones por importación (un pegado de más no llena la hoja).
  var MAX_IMPORT = 60;

  function hoja_(ss) { return ss.getSheetByName(HOJAS.PLANNER); }

  /** Fila cruda de _planner (16 columnas) → sesión. */
  function deFila_(f) {
    return {
      sesionId: f[0], titulo: f[1], descripcion: f[2],
      criterios: parse_(f[3]), asignaciones: parse_(f[4]),
      creado: f[5], orden: Number(f[6]) || 0, tipo: f[7] || 'clase', unidadId: f[8] || '',
      paginas: f[9] || '', deberes: f[10] || '',
      categoria: f[11] || '', actaUrl: f[12] || '', enlace: f[13] || '',
      cursoAcademico: f[14] || '', fechasPerdidas: parse_(f[15])
    };
  }
  /**
   * Fechas perdidas de una sesión de clase tras una edición: las de antes más
   * las que esta edición quita (grupo con fecha antes y sin ella ahora); las de
   * los grupos que vuelven a tener fecha se olvidan. Así, si al editar se
   * desmarca sin querer el grupo o la fecha, la sesión sabe dónde estaba.
   */
  function fechasPerdidas_(antes, ahora) {
    var con = {}, m = {};
    (ahora.asignaciones || []).forEach(function (a) { if (a.evalId && a.fecha) con[a.evalId] = 1; });
    (antes.fechasPerdidas || []).concat(antes.asignaciones || []).forEach(function (p) {
      if (p && p.evalId && p.fecha && !con[p.evalId]) m[p.evalId] = { evalId: p.evalId, fecha: p.fecha };
    });
    return Object.keys(m).map(function (k) { return m[k]; });
  }

  function listar_(ss, valores) {
    var datos = valores || hoja_(ss).getDataRange().getValues();
    var out = [];
    for (var i = 1; i < datos.length; i++) {
      if (datos[i][0]) out.push(deFila_(datos[i]));
    }
    out.sort(function (a, b) { return a.orden - b.orden; });
    return out;
  }

  /** Una sesión por id. `fila` (opcional) evita volver a buscarla si ya se conoce. */
  function obtener_(ss, sesionId, fila) {
    var sh = hoja_(ss);
    if (!fila) fila = Datos.filaDeId_(sh, sesionId);
    if (fila < 0) throw new Error('Sesión no encontrada.');
    return deFila_(sh.getRange(fila, 1, 1, 16).getValues()[0]);
  }

  /**
   * Escribe la columna de asignaciones (col 5) de las sesiones tocadas. Busca las
   * filas con UNA sola lectura de la columna de ids (antes, una por sesión) y no
   * intercala lecturas entre escrituras, así Sheets las agrupa en un solo envío.
   */
  function escribirAsigs_(sh, byId, tocadas, textos) {
    var sids = Object.keys(tocadas || {});
    if (!sids.length) return;
    var n = Math.max(0, sh.getLastRow() - 1);
    if (!n) return;
    var filas = {};
    sh.getRange(2, 1, n, 1).getValues().forEach(function (r, i) { if (r[0]) filas[r[0]] = i + 2; });
    sids.forEach(function (sid) {
      if (!filas[sid]) return;
      sh.getRange(filas[sid], 5).setValue(textos ? textos[sid] : textoAsigs_(byId[sid]));
      toque_.otras = true; // se han recolocado sesiones (ver conRevPlanner)
    });
  }

  /** Lo que se escribe en la col. 5 (asignaciones) de una sesión. */
  function textoAsigs_(s) { return JSON.stringify((s.asignaciones || []).map(mapAsig_)); }

  /**
   * Hace sitio a las sesiones recién creadas `anclas` (ids, en ese orden): por
   * cada una y cada asignación suya con clase y fecha, empuja a las que
   * ocupaban ese hueco (empujarDesde_). Calcado de llamar a empujarDesde_ por
   * cada asignación, pero leyendo la hoja, el calendario y los horarios UNA vez
   * y con UNA escritura al final: tras cada empuje, las sesiones movidas quedan
   * en memoria tal y como se habrían releído de la hoja (mismo texto JSON), así
   * que el resultado es exactamente el mismo.
   */
  function empujarAnclas_(ss, anclas, cursoAcademico) {
    // Como listar_, pero recordando la PRIMERA fila de cada id: es la que leía
    // obtener_ para la sesión recién creada (solo importa si hubiera ids repetidos).
    var datos = hoja_(ss).getDataRange().getValues(), sesiones = [], primera = {};
    for (var i = 1; i < datos.length; i++) {
      if (!datos[i][0]) continue;
      var o = deFila_(datos[i]);
      sesiones.push(o);
      if (!primera.hasOwnProperty(o.sesionId)) primera[o.sesionId] = o;
    }
    sesiones.sort(function (a, b) { return a.orden - b.orden; });
    var byId = {}, tocadas = {}, textos = {}, horarios = {};
    sesiones.forEach(function (s) { byId[s.sesionId] = s; });
    var cal = festivosCal_(ss, cursoAcademico);
    (anclas || []).forEach(function (anclaId) {
      var s = primera[anclaId];
      if (!s) return;
      (s.asignaciones || []).slice().forEach(function (a) {
        if (!(a.evalId && a.fecha)) return;
        var evalId = String(a.evalId || '').trim();
        if (!evalId) return;
        if (!horarios.hasOwnProperty(evalId)) horarios[evalId] = horarioDeEval_(ss, evalId);
        var ronda = {};
        hacerHueco_(evalId, a.fecha, mapaHuecos_(sesiones, evalId, anclaId), horarios[evalId],
          festivosSet_(ss, cursoAcademico, sesiones, cal), byId, ronda);
        // Como si se escribiera y se volviera a leer (empujarDesde_ relee cada vez).
        Object.keys(ronda).forEach(function (sid) {
          textos[sid] = textoAsigs_(byId[sid]);
          byId[sid].asignaciones = parse_(textos[sid]);
          tocadas[sid] = true;
        });
      });
    });
    escribirAsigs_(hoja_(ss), byId, tocadas, textos);
  }

  /**
   * Curso académico con el que se etiqueta una sesión NUEVA: las de tipo «clase»
   * llevan el curso activo (así se separan las de un año escolar de las de otro);
   * los eventos, reuniones y avisos son GENERALES (curso vacío) y se ven siempre.
   * `cursoAcademico` es el curso activo que pasa el cliente (puede venir vacío).
   */
  function cursoSesion_(tipo, cursoAcademico) {
    return (tipo === 'clase' || tipo === 'tramo') ? (cursoAcademico || Cursos.activo_()) : '';
  }

  function crear_(ss, payload, cursoAcademico) {
    var limpio = validarYNormalizar_(payload);
    var antes = listar_(ss); // una lectura: para el día no lectivo y para el orden
    if (limpio.tipo === 'clase') ajustarNoLectivos_(ss, limpio.asignaciones, cursoAcademico, antes); // no en día no lectivo
    var id = Datos.nuevoId_('ses');
    var orden = Datos.siguienteOrden_(antes);
    hoja_(ss).appendRow(sinFormulas_([
      id, limpio.titulo, limpio.descripcion, JSON.stringify(limpio.criterios),
      JSON.stringify(limpio.asignaciones), new Date().toISOString(), orden, limpio.tipo,
      limpio.unidadId, limpio.paginas, limpio.deberes, limpio.categoria, '', limpio.enlace,
      cursoSesion_(limpio.tipo, cursoAcademico)
    ]));
    // Tantas sesiones por día y grupo como tramos de horario: si su día ya estaba
    // lleno, empuja las otras.
    empujarAnclas_(ss, [id], cursoAcademico);
    // Evento bloqueante recién creado: empuja las clases de ese día. La
    // recolocación solo mueve sesiones de CLASE con grupo, nunca el propio evento,
    // así que la sesión leída aquí es ya la definitiva.
    var nueva = obtener_(ss, id);
    recolocarSiCambiaBloqueo_(ss, null, nueva, cursoAcademico);
    return nueva;
  }

  /**
   * Alta en bloque (importador). Un único setValues para todas las filas: el
   * coste no crece con el número de sesiones. Las sesiones salen consecutivas
   * en 'orden', que es lo que define la secuencia dentro de la unidad.
   */
  function crearVarias_(ss, payloads, cursoAcademico) {
    var lista = Array.isArray(payloads) ? payloads : [];
    if (!lista.length) return [];
    // Tope de cordura: un pegado accidental no puede llenar la hoja.
    if (lista.length > MAX_IMPORT) {
      throw new Error('Demasiadas sesiones de una vez (máximo ' + MAX_IMPORT + ').');
    }
    var orden = Datos.siguienteOrden_(listar_(ss));
    var creado = new Date().toISOString();
    var out = [], filas = lista.map(function (p) {
      var l = validarYNormalizar_(p);
      var id = Datos.nuevoId_('ses');
      var n = orden++;
      out.push({
        sesionId: id, titulo: l.titulo, descripcion: l.descripcion,
        criterios: l.criterios, asignaciones: l.asignaciones,
        creado: creado, orden: n, tipo: l.tipo, unidadId: l.unidadId,
        paginas: l.paginas, deberes: l.deberes, categoria: l.categoria, actaUrl: '', enlace: l.enlace
      });
      return [id, l.titulo, l.descripcion, JSON.stringify(l.criterios),
        JSON.stringify(l.asignaciones), creado, n, l.tipo, l.unidadId, l.paginas, l.deberes,
        l.categoria, '', l.enlace, cursoSesion_(l.tipo, cursoAcademico)];
    });
    var sh = hoja_(ss);
    sh.getRange(Datos.filaFinal_(sh, filas.length), 1, filas.length, filas[0].length).setValues(filas.map(sinFormulas_));
    // Tantas sesiones por día como tramos: cada nueva reclama su hueco empujando a las que
    // hubiera (incluidas otras recién creadas), con la fecha ACTUAL de cada una por si
    // una anterior ya la empujó. Una lectura y una escritura para todas (empujarAnclas_).
    empujarAnclas_(ss, out.map(function (o) { return o.sesionId; }), cursoAcademico);
    return out;
  }

  /**
   * Guarda una sesión FUSIONANDO por campos, no pisando la fila entera.
   *
   * El mismo profe tiene la app abierta en el móvil y en el ordenador; es lo
   * normal y no se puede evitar. Si el editor manda siempre todo lo que tiene
   * en pantalla, el dispositivo que guarda EL ÚLTIMO impone su foto completa,
   * incluida la parte que no tocó y que ya estaba anticuada: escribes la
   * descripción en el ordenador, el móvil (que la tenía abierta de antes)
   * autoguarda al cambiar de vista y te la borra sin que nadie se entere.
   *
   * 'base' es la sesión TAL Y COMO ESTABA cuando se abrió ese editor. Con ella
   * se sabe qué ha tocado de verdad este dispositivo: solo eso se escribe, y
   * el resto conserva lo que haya en la hoja (que puede ser más nuevo). Así
   * gana el último cambio de CADA campo, no el último guardado.
   *
   * Sin 'base' (una pestaña vieja, el servidor MCP) se comporta como antes:
   * escribe la sesión completa.
   */
  function editar_(ss, sesionId, payload, base) {
    var limpio = validarYNormalizar_(payload);
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, sesionId);
    if (fila < 0) throw new Error('Sesión no encontrada.');
    var antes = obtener_(ss, sesionId, fila); // estado previo (para detectar cambio de bloqueo)
    if (base) limpio = fundir_(antes, validarYNormalizar_(base), limpio);
    // Suelta las asignaciones a clases que ya no existen (una clase o grupo que se
    // borró): la fusión conserva lo guardado que el dispositivo no tenía en su
    // base, así que una asignación huérfana era «pegajosa» y no se limpiaba sola.
    if (limpio.tipo === 'clase') limpio.asignaciones = filtrarEvalsVivos_(ss, limpio.asignaciones);
    if (limpio.tipo === 'clase') ajustarNoLectivos_(ss, limpio.asignaciones, Cursos.activo_()); // no en día no lectivo
    // cols 2-5 = titulo, descripcion, criterios, asignaciones (no toca creado ni orden)
    sh.getRange(fila, 2, 1, 4).setValues([sinFormulas_([
      limpio.titulo, limpio.descripcion,
      JSON.stringify(limpio.criterios), JSON.stringify(limpio.asignaciones)
    ])]);
    // cols 8-12 = tipo, unidadId, paginas, deberes, categoria. La 13 (actaUrl)
    // NO se toca: la escribe solo crearActa_, y el editor no la conoce.
    sh.getRange(fila, 8, 1, 5).setValues([sinFormulas_([
      limpio.tipo, limpio.unidadId, limpio.paginas, limpio.deberes, limpio.categoria
    ])]);
    // col 14 = enlace (videollamada): sí lo edita el usuario (a diferencia del acta).
    sh.getRange(fila, 14).setValue(limpio.enlace);
    // col 16 = fechas perdidas (solo clases; se escribe solo si cambian).
    var perdidas = limpio.tipo === 'clase' ? fechasPerdidas_(antes, limpio) : [];
    if (JSON.stringify(perdidas) !== JSON.stringify(antes.fechasPerdidas || [])) {
      sh.getRange(fila, 16).setValue(perdidas.length ? JSON.stringify(perdidas) : '');
    }
    // Imágenes de Drive quitadas de la descripción en esta edición: a la papelera
    // de Drive (ya no las referencia nadie). Las que siguen, y las de URL, intactas.
    Imagenes.papelearHuerfanas_(antes.descripcion, limpio.descripcion);
    // Si el evento ha empezado/dejado de bloquear (o ha movido su día bloqueante),
    // empuja/tira las clases afectadas para reflejar el hueco (solo mueve
    // sesiones de clase con grupo, nunca esta: la leída aquí ya es la definitiva).
    var ahora = obtener_(ss, sesionId, fila);
    recolocarSiCambiaBloqueo_(ss, antes, ahora);
    return ahora;
  }

  /**
   * Fusiona tres versiones de una sesión: la GUARDADA (puede traer cambios de
   * otro dispositivo), la BASE con la que se abrió este editor y la MÍA.
   *
   *   campo igual en base y en la mía  → no lo he tocado → vale el guardado
   *   campo distinto                   → lo he tocado    → vale el mío
   *
   * Las fechas se fusionan clase a clase: cambiar la de 3ºA en el móvil no
   * puede deshacer la de 3ºB puesta en el ordenador hace un minuto.
   */
  function fundir_(guardado, base, mia) {
    var out = {}, cambioTipo = mia.tipo !== base.tipo;
    ['titulo', 'descripcion', 'tipo', 'unidadId', 'paginas', 'deberes', 'categoria', 'enlace']
      .forEach(function (k) {
        out[k] = (mia[k] === base[k]) ? guardado[k] : mia[k];
      });
    out.criterios = (clave_(mia.criterios) === clave_(base.criterios))
      ? guardado.criterios : mia.criterios;
    // Al cambiar de tipo (sesión ⇄ evento) las asignaciones no son comparables:
    // mandan las mías enteras.
    out.asignaciones = cambioTipo ? mia.asignaciones
      : fundirAsigs_(guardado.asignaciones, base.asignaciones, mia.asignaciones);
    return out;
  }
  /** Firma de una lista de criterios (el orden no cuenta). */
  function clave_(lista) { return (lista || []).slice().sort().join(','); }
  /** Firma de una asignación para saber si la he tocado (el estado no es del editor). */
  function claveA_(a) { return a ? (a.fecha || '') + '|' + (a.hora || '') + '|' + (a.observaciones || '') + '|' + (a.bloquea ? 1 : 0) : ''; }

  function fundirAsigs_(guardadas, base, mias) {
    var porEval = function (l) {
      var m = {};
      (l || []).forEach(function (a) { m[String(a.evalId || '')] = a; });
      return m;
    };
    var G = porEval(guardadas), B = porEval(base), M = porEval(mias), out = {};
    // De partida, lo guardado (incluye lo que haya puesto el otro dispositivo).
    Object.keys(G).forEach(function (k) { out[k] = G[k]; });
    Object.keys(M).forEach(function (k) {
      if (B[k] && claveA_(B[k]) === claveA_(M[k])) return;   // no la he tocado
      // El ESTADO (pendiente/hecha/aplazada) no se edita en este formulario: lo
      // cambia el botón de la tarjeta. Se conserva siempre el guardado.
      out[k] = { evalId: M[k].evalId, fecha: M[k].fecha, hora: M[k].hora,
        estado: (G[k] && G[k].estado) || M[k].estado, observaciones: M[k].observaciones,
        bloquea: !!M[k].bloquea }; // conserva el flag de bloqueo del evento al fusionar
    });
    // Clases que YO he desmarcado (estaban en mi base y ya no están): quitar.
    Object.keys(B).forEach(function (k) { if (!M[k]) delete out[k]; });
    return Object.keys(out).map(function (k) { return out[k]; });
  }

  /**
   * Revisión de la planificación: un contador que sube con cada cambio. Vive en
   * las propiedades del USUARIO, así que es el mismo para todos sus
   * dispositivos y leerlo no abre la hoja de cálculo — es la llamada más barata
   * que hay. Los clientes la consultan de vez en cuando: si no ha subido, no
   * hay nada que traer.
   */
  function propRev_() { return PropertiesService.getUserProperties(); }
  function rev_() { return Number(propRev_().getProperty('plannerRev') || 0); }
  // Revisiones que ha tocado esta ejecución ({prev, rev}: la de antes de la
  // primera subida y la última) y si se han recolocado sesiones (otras).
  var toque_ = { otras: false };
  function reiniciarToque_() { toque_ = { otras: false }; }
  function tocar_() {
    try {
      var prev = rev_();
      propRev_().setProperty('plannerRev', String(prev + 1));
      if (toque_.prev == null) toque_.prev = prev;
      toque_.rev = prev + 1;
    } catch (e) { /* nunca rompe un guardado */ }
  }

  /** Estado de la asignación de una sesión de clase en un grupo (ver marcarSesionNoDada). */
  function marcarEstado_(ss, sesionId, evalId, estado) {
    var sh = hoja_(ss), fila = Datos.filaDeId_(sh, sesionId);
    var s = obtener_(ss, sesionId, fila);
    var a = (s.asignaciones || []).filter(function (x) { return x.evalId === evalId; })[0];
    if (!a || !ESTADOS[estado]) throw new Error('La sesión ya no está programada en esa clase.');
    var cambio = a.estado !== estado;
    if (cambio) { a.estado = estado; sh.getRange(fila, 5).setValue(textoAsigs_(s)); }
    return { sesion: s, cambio: cambio };
  }

  /** Índice del día de la semana (0 = lunes) de un iso. */
  function diaSemUtc_(iso) { return (isoADate_(iso).getUTCDay() + 6) % 7; }
  /** Días (0=lunes) del horario de una clase (evalId), leídos de _evaluaciones. */
  function horarioDeEval_(ss, evalId) {
    var sh = ss.getSheetByName(HOJAS.EVALUACIONES);
    var fila = Datos.filaDeId_(sh, evalId);
    if (fila < 0) return [];
    var h = parse_(sh.getRange(fila, 11).getValue()); // col 11 = horario
    return (Array.isArray(h) ? h : []).map(function (x) { return x.dia; });
  }
  /**
   * Lector de horarios para VARIAS clases: lee _evaluaciones una sola vez (id +
   * horario) la primera vez que se pide uno y sirve el resto de memoria. Para los
   * bucles que recorren todas las clases (antes, dos lecturas por clase).
   */
  function lectorHorarios_(ss) {
    var mapa = null;
    return function (evalId) {
      if (!mapa) {
        mapa = {};
        var sh = ss.getSheetByName(HOJAS.EVALUACIONES), n = Math.max(0, sh.getLastRow() - 1);
        if (n) sh.getRange(2, 1, n, 11).getValues().forEach(function (r) { // col 11 = horario
          if (!r[0]) return;
          var h = parse_(r[10]);
          mapa[r[0]] = (Array.isArray(h) ? h : []).map(function (x) { return x.dia; });
        });
      }
      return mapa[evalId] || [];
    };
  }
  /** Siguiente fecha que le toca a la clase: por horario, o el siguiente lectivo. */
  function siguienteFechaClase_(iso, dias, festSet) {
    var d = isoADate_(iso), lim = 0;
    do {
      d.setUTCDate(d.getUTCDate() + 1);
      var it = dateAIso_(d);
      if (esLectivo_(it, festSet) && (!dias.length || dias.indexOf(diaSemUtc_(it)) >= 0)) return it;
    } while (++lim < 400);
    return dateAIso_(d);
  }

  /**
   * Huecos de clase de un grupo en un día: nº de tramos de su horario ese día
   * (mín. 1: sin horario, o fuera de él, el día admite una sesión). Una clase
   * PARTIDA (dos medias horas el mismo día) tiene 2 huecos: caben dos sesiones
   * sin que la segunda empuje a la primera al día siguiente.
   */
  function capDia_(dias, iso) {
    var wd = diaSemUtc_(iso), n = 0;
    (dias || []).forEach(function (d) { if (d === wd) n++; });
    return Math.max(1, n);
  }
  /** Hueco siguiente a {f, k}: otro tramo del mismo día si queda, o el primero del siguiente día de clase. */
  function sigHueco_(h, dias, festSet) {
    return h.k + 1 < capDia_(dias, h.f) ? { f: h.f, k: h.k + 1 }
      : { f: siguienteFechaClase_(h.f, dias, festSet), k: 0 };
  }
  function claveHueco_(h) { return h.f + '#' + h.k; }
  /**
   * Mapa hueco ('fecha#k') → sesionId de un grupo, en el orden de la secuencia
   * (listar_ ya viene por 'orden'). 'excluirId' deja fuera una sesión (la que se
   * está colocando).
   */
  function mapaHuecos_(sesiones, evalId, excluirId) {
    var mapa = {}, n = {};
    sesiones.forEach(function (s) {
      if (s.sesionId === excluirId) return;
      (s.asignaciones || []).forEach(function (a) {
        if (String(a.evalId || '').trim() !== evalId || !a.fecha) return;
        var k = n[a.fecha] || 0;
        n[a.fecha] = k + 1;
        mapa[a.fecha + '#' + k] = s.sesionId;
      });
    });
    return mapa;
  }
  /** Cambia la fecha de la asignación de 'ev' en la sesión sid (de 'de' a 'a'). */
  function moverAsig_(byId, sid, ev, de, a, tocadas) {
    if (de === a) return; // otro tramo del mismo día: la fecha no cambia
    (byId[sid].asignaciones || []).forEach(function (x) {
      if (String(x.evalId || '').trim() === ev && x.fecha === de) x.fecha = a;
    });
    tocadas[sid] = true;
  }

  function fijarFechas_(ss, evalId, cambios) {
    evalId = String(evalId || '');
    if (!evalId) throw new Error('Falta el grupo.');
    var byId = {}, tocadas = {};
    listar_(ss).forEach(function (s) { byId[s.sesionId] = s; });
    (Array.isArray(cambios) ? cambios : []).forEach(function (c) {
      var s = c && byId[c.sesionId], f = String((c && c.fecha) || '');
      if (!s || (s.tipo || 'clase') !== 'clase' || (f && !/^\d{4}-\d{2}-\d{2}$/.test(f))) return;
      var as = s.asignaciones || [], a = as.filter(function (x) { return x.evalId === evalId; })[0];
      if (!f) { if (!a) return; s.asignaciones = as.filter(function (x) { return x !== a; }); }
      else if (!a) { as.push({ evalId: evalId, fecha: f, estado: 'pendiente', observaciones: '' }); s.asignaciones = as; }
      else if (a.fecha === f) return;
      else a.fecha = f;
      tocadas[s.sesionId] = true;
    });
    escribirAsigs_(hoja_(ss), byId, tocadas);
    toque_.otras = false; // solo cambian las sesiones pedidas, que el cliente ya tiene así
    return Object.keys(tocadas).length;
  }

  function eliminar_(ss, sesionId) {
    Papelera.papelearSesion_(ss, sesionId); // a la papelera antes de borrar
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, sesionId);
    if (fila < 0) return { ok: true };
    sh.deleteRow(fila);
    return { ok: true };
  }

  /** Conjunto {evalId: true} de las clases (evaluaciones) que existen ahora mismo. */
  function evalsVivos_(ss) {
    var datos = ss.getSheetByName(HOJAS.EVALUACIONES).getDataRange().getValues();
    var vivos = {};
    for (var i = 1; i < datos.length; i++) {
      if (datos[i][0]) vivos[String(datos[i][0]).trim()] = true;
    }
    return vivos;
  }
  /** Deja solo las asignaciones cuyo evalId (no vacío) corresponde a una clase viva. */
  function filtrarEvalsVivos_(ss, asigs) {
    if (!asigs || !asigs.length) return asigs || []; // sin asignaciones: no leas la hoja
    var vivos = evalsVivos_(ss);
    return asigs.filter(function (a) {
      var k = String((a && a.evalId) || '').trim();
      return k && vivos[k];
    });
  }

  /**
   * Limpieza de la planificación al eliminar clases: recibe los evalId de las
   * clases borradas y las quita de las asignaciones de TODAS las sesiones de
   * clase. Las sesiones con clases de OTROS cursos conservan solo esas. Los
   * eventos y reuniones (sin evalId, son del centro) no se tocan.
   *
   * conservarSesiones=true (al borrar UNA clase o un grupo): una sesión que se
   * quede sin asignaciones se conserva vacía —su contenido (criterios, unidad,
   * descripción) es planificación reutilizable por materia—. Sin él (al borrar un
   * CURSO entero): la sesión que se quede vacía era propia de esas clases y se
   * elimina (pasa por la papelera).
   */
  /** Devuelve las asignaciones quitadas: {evalId: {sesionId: [asig]}}. */
  function purgarClases_(ss, evalIds, conservarSesiones) {
    var quitadas = {};
    if (!evalIds || !evalIds.length) return quitadas;
    var muertos = {};
    evalIds.forEach(function (e) { var k = String(e || '').trim(); if (k) muertos[k] = true; });
    var sh = hoja_(ss), sesiones = listar_(ss), aBorrar = [], huboCambio = false, byId = {}, tocadas = {};
    sesiones.forEach(function (s) {
      if (s.tipo !== 'clase') return; // eventos/reuniones son del centro, no de un curso
      var asigs = s.asignaciones || [];
      var quedan = asigs.filter(function (a) {
        var k = String(a.evalId || '').trim();
        if (!muertos[k]) return true;
        var q = quitadas[k] = quitadas[k] || {};
        (q[s.sesionId] = q[s.sesionId] || []).push(mapAsig_(a));
        return false;
      });
      if (quedan.length === asigs.length) return; // no toca ninguna clase borrada
      huboCambio = true;
      if (!quedan.length && !conservarSesiones) { aBorrar.push(s.sesionId); return; }
      s.asignaciones = quedan;
      byId[s.sesionId] = s;
      tocadas[s.sesionId] = true;
    });
    escribirAsigs_(sh, byId, tocadas);
    aBorrar.forEach(function (sid) { eliminar_(ss, sid); });
    if (huboCambio) tocar_();
    return quitadas;
  }

  /**
   * Devuelve a sus sesiones las asignaciones de una clase restaurada de la
   * papelera ({sesionId: [asig]}). Las sesiones que ya no existan se ignoran y
   * no se duplica una asignación que ya esté (misma clase y fecha).
   */
  function reponerAsigs_(ss, mapa) {
    if (!mapa || !Object.keys(mapa).length) return;
    var byId = {}, tocadas = {};
    listar_(ss).forEach(function (s) {
      var nuevas = mapa[s.sesionId];
      if (!nuevas) return;
      var asigs = s.asignaciones || [];
      nuevas.forEach(function (a) {
        if (!asigs.some(function (b) { return b.evalId === a.evalId && b.fecha === a.fecha; })) asigs.push(a);
      });
      s.asignaciones = asigs; byId[s.sesionId] = s; tocadas[s.sesionId] = true;
    });
    escribirAsigs_(hoja_(ss), byId, tocadas);
    tocar_();
  }

  function duplicar_(ss, sesionId, fecha) {
    var orig = obtener_(ss, sesionId);
    fecha = String(fecha || '').trim();
    // Con fecha: la copia hereda las MISMAS clases del original, todas en esa
    // fecha (estado «pendiente»), así queda programada al momento. Sin fecha:
    // nace sin asignaciones (para reprogramarla luego a mano).
    var asigns = [];
    if (fecha) {
      if (orig.tipo === 'clase') {
        asigns = (orig.asignaciones || [])
          .filter(function (a) { return a && a.evalId; })
          .map(function (a) { return { evalId: a.evalId, fecha: fecha, estado: 'pendiente' }; });
      } else {
        // Evento / reunión / aviso: una única asignación GENERAL (sin grupo). Se
        // conserva la hora (y el bloqueo, si era un evento) del original y se
        // reprograma en la nueva fecha. Sin esto, la copia quedaba «sin programar»
        // aunque se pusiera fecha (el guard de arriba solo cubría las clases).
        var g = (orig.asignaciones || [])[0] || {};
        asigns = [{ evalId: '', fecha: fecha, estado: 'pendiente', hora: g.hora || '', bloquea: !!g.bloquea }];
      }
    }
    return crear_(ss, {
      // Las imágenes de Drive se COPIAN (cada sesión, dueña de las suyas): así
      // borrar la copia no manda a la papelera las imágenes del original.
      titulo: orig.titulo + ' (copia)', descripcion: Imagenes.duplicarEnHtml_(orig.descripcion),
      criterios: orig.criterios, asignaciones: asigns, tipo: orig.tipo, unidadId: orig.unidadId,
      paginas: orig.paginas, deberes: orig.deberes, categoria: orig.categoria, enlace: orig.enlace
      // El acta NO se duplica: es de esa reunión concreta.
    }, Cursos.activo_());
  }

  /**
   * Mueve una asignación (arrastrar en la rejilla): la que apuntaba a
   * `evalIdOrig` pasa a `evalIdDest` con la nueva `fecha`. Si la sesión no tenía
   * asignación para ese origen (estaba suelta), crea una nueva. Si el destino ya
   * tenía asignación, se funden en una (la recién movida gana, sin duplicar
   * grupo). Conserva el estado y las observaciones de la asignación movida.
   */
  function mover_(ss, sesionId, evalIdOrig, evalIdDest, fecha, cursoAcademico) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, sesionId);
    if (fila < 0) throw new Error('Sesión no encontrada.');
    var f = fechaValida_(fecha);
    var orig = String(evalIdOrig || '').trim(), dest = String(evalIdDest || '').trim();
    if (dest) f = snapLectivo_(ss, dest, f, cursoAcademico); // una clase no cae en día no lectivo
    var asigs = parse_(sh.getRange(fila, 5).getValue()).map(mapAsig_);
    var idx = -1;
    for (var i = 0; i < asigs.length; i++) {
      if (String(asigs[i].evalId || '').trim() === orig) { idx = i; break; }
    }
    var movida;
    if (idx < 0) {
      movida = { evalId: dest, fecha: f, estado: 'pendiente', observaciones: '' };
      asigs.push(movida);
    } else {
      movida = asigs.splice(idx, 1)[0];
      movida.evalId = dest;
      movida.fecha = f;
      asigs.push(movida); // al final: gana en la fusión por evalId
    }
    // Funde por evalId (el último gana, es decir, la movida).
    var byEval = {};
    asigs.forEach(function (a) { byEval[String(a.evalId || '').trim()] = a; });
    var out = Object.keys(byEval).map(function (k) { return byEval[k]; });
    sh.getRange(fila, 5).setValue(JSON.stringify(out));
    // Si el destino (clase+día) ya estaba ocupado, empuja a la de ese día (y las
    // siguientes) al próximo hueco: una sesión por día y grupo. Devuelve la lista
    // completa porque el empuje puede haber recolocado otras sesiones.
    empujarDesde_(ss, dest, f, cursoAcademico, sesionId);
    return listar_(ss);
  }

  /**
   * Intercambia las fechas de la asignación de `evalId` en dos sesiones. Cada día
   * sigue teniendo una sola sesión de ese grupo, así que no hay que empujar nada.
   */
  function intercambiar_(ss, idA, idB, evalId) {
    var sh = hoja_(ss), ev = String(evalId || '').trim();
    if (!ev || idA === idB) throw new Error('Intercambio no válido.');
    var filaA = Datos.filaDeId_(sh, idA), filaB = Datos.filaDeId_(sh, idB);
    if (filaA < 0 || filaB < 0) throw new Error('Sesión no encontrada.');
    var asA = parse_(sh.getRange(filaA, 5).getValue()).map(mapAsig_);
    var asB = parse_(sh.getRange(filaB, 5).getValue()).map(mapAsig_);
    var de = function (l) { return l.filter(function (a) { return a.evalId === ev; })[0]; };
    var a = de(asA), b = de(asB);
    if (!a || !b || !a.fecha || !b.fecha) throw new Error('Las dos sesiones tienen que estar programadas en esa clase.');
    var f = a.fecha; a.fecha = b.fecha; b.fecha = f;
    sh.getRange(filaA, 5).setValue(JSON.stringify(asA));
    sh.getRange(filaB, 5).setValue(JSON.stringify(asB));
    return listar_(ss);
  }

  /**
   * UNA sesión por día en un grupo: si `fecha` del grupo `evalId` queda ocupada
   * por OTRA sesión distinta de `anclaId`, la empuja al siguiente hueco de ese
   * grupo (por su horario, o el siguiente día lectivo), en cascada. El ancla (la
   * recién movida o creada) se queda con su día. Escribe las filas que recoloca.
   */
  function empujarDesde_(ss, evalId, fecha, cursoAcademico, anclaId) {
    evalId = String(evalId || '').trim();
    if (!evalId || !fecha) return;
    var sesiones = listar_(ss), byId = {}, tocadas = {};
    var festSet = festivosSet_(ss, cursoAcademico, sesiones);
    sesiones.forEach(function (s) { byId[s.sesionId] = s; });
    hacerHueco_(evalId, fecha, mapaHuecos_(sesiones, evalId, anclaId), horarioDeEval_(ss, evalId),
      festSet, byId, tocadas);
    var sh = hoja_(ss);
    escribirAsigs_(sh, byId, tocadas);
  }


  /** Fecha que BLOQUEA un evento (o null si no es un evento bloqueante con fecha).
   *  Solo un EVENTO (salida, excursión…) bloquea; una reunión o un aviso no. */
  function bloqFecha_(s) {
    if (!s || s.tipo !== 'evento') return null;
    var a = (s.asignaciones || [])[0];
    return (a && a.bloquea && a.fecha) ? a.fecha : null;
  }

  /**
   * Tras crear/editar un EVENTO, si su bloqueo (día que bloquea) ha cambiado,
   * recoloca las clases: EMPUJA las sesiones del día recién bloqueado y TIRA a
   * la izquierda las del día que se ha liberado. Afecta a todos los grupos (un
   * bloqueo es de todo el centro), pero es no-op para los que no tengan sesión
   * en esas fechas.
   */
  function recolocarSiCambiaBloqueo_(ss, antes, ahora, cursoAcademico) {
    var da = bloqFecha_(antes), dn = bloqFecha_(ahora);
    if (da === dn) return; // sin cambio de bloqueo
    recolocarPorBloqueoBulk_(ss, cursoAcademico || Cursos.activo_(), da ? [da] : [], dn ? [dn] : []);
  }

  /**
   * Recolocación EN BLOQUE (empuja los días bloqueados, tira de los liberados)
   * para TODAS las clases, con UNA sola lectura de la hoja y del calendario, y
   * las escrituras de solo las sesiones que se mueven. Sustituye al bucle que
   * llamaba a empujar/tirar clase a clase (que releía la hoja cada
   * vez). La cascada se hace sobre mapas en memoria calcados de esas funciones.
   */
  function recolocarPorBloqueoBulk_(ss, curso, freed, blocked) {
    if ((!freed || !freed.length) && (!blocked || !blocked.length)) return;
    var sesiones = listar_(ss), byId = {}, byEval = {}, horarios = {}, horarioDe = lectorHorarios_(ss);
    var festSet = festivosSet_(ss, curso, sesiones);
    sesiones.forEach(function (s) { byId[s.sesionId] = s; });
    function ctxDe_(ev) {
      if (byEval[ev]) return byEval[ev];
      horarios[ev] = horarioDe(ev);
      return (byEval[ev] = { mapa: mapaHuecos_(sesiones, ev, null) });
    }
    var evalIds = {};
    sesiones.forEach(function (s) { (s.asignaciones || []).forEach(function (a) { if (a.evalId) evalIds[String(a.evalId)] = true; }); });
    var clases = Object.keys(evalIds), tocadas = {};
    (blocked || []).forEach(function (D) { clases.forEach(function (ev) { pushMem_(ev, D, ctxDe_(ev).mapa, horarios[ev], festSet, byId, tocadas); }); });
    (freed || []).forEach(function (D) { clases.forEach(function (ev) { pullMem_(ev, D, ctxDe_(ev).mapa, horarios[ev], festSet, byId, tocadas); }); });
    var sh = hoja_(ss);
    escribirAsigs_(sh, byId, tocadas);
  }
  /**
   * Cascada de empuje sobre el mapa hueco→sesión de un grupo: las sesiones de
   * 'cola' ({sid, de}) van ocupando huecos desde 'h'; la que hubiera en cada
   * hueco pasa al final de la cola. Termina cuando la cola se vacía.
   */
  function cascada_(ev, cola, h, mapa, dias, festSet, byId, tocadas) {
    var lim = 0;
    while (cola.length && lim++ < 400) {
      var clave = claveHueco_(h), ocupa = mapa[clave], it = cola.shift();
      moverAsig_(byId, it.sid, ev, it.de, h.f, tocadas);
      mapa[clave] = it.sid;
      if (ocupa) cola.push({ sid: ocupa, de: h.f });
      h = sigHueco_(h, dias, festSet);
    }
  }
  /**
   * Hace sitio a una sesión nueva/movida en 'fecha' (que no está en el mapa):
   * si al día le queda un tramo libre (clase partida), no se mueve nada; si
   * está lleno, la del último tramo (y las que la siguen) pasan al hueco siguiente.
   */
  function hacerHueco_(ev, fecha, mapa, dias, festSet, byId, tocadas) {
    var cap = capDia_(dias, fecha), k;
    for (k = 0; k < cap; k++) if (!mapa[fecha + '#' + k]) return;
    var ult = { f: fecha, k: cap - 1 }, sid = mapa[claveHueco_(ult)];
    delete mapa[claveHueco_(ult)];
    cascada_(ev, [{ sid: sid, de: fecha }], sigHueco_(ult, dias, festSet), mapa, dias, festSet, byId, tocadas);
  }
  /** Día recién BLOQUEADO: todas sus sesiones salen, en cascada, a los huecos siguientes. */
  function pushMem_(ev, fecha, mapa, dias, festSet, byId, tocadas) {
    var cola = Object.keys(mapa)
      .filter(function (c) { return c.split('#')[0] === fecha; })
      .sort(function (a, b) { return Number(a.split('#')[1]) - Number(b.split('#')[1]); })
      .map(function (c) { var sid = mapa[c]; delete mapa[c]; return { sid: sid, de: fecha }; });
    if (!cola.length) return;
    cascada_(ev, cola, { f: siguienteFechaClase_(fecha, dias, festSet), k: 0 }, mapa, dias, festSet, byId, tocadas);
  }
  /** Tirón a la izquierda en memoria: rellena el día liberado con las sesiones que lo siguen. */
  function pullMem_(ev, hueco, mapa, dias, festSet, byId, tocadas) {
    if (dias.length && dias.indexOf(diaSemUtc_(hueco)) < 0) return;
    if (!esLectivo_(hueco, festSet)) return;
    // Compacta hacia atrás: los tramos libres del día liberado se rellenan con
    // las sesiones que lo siguen; cada una deja libre su hueco para la siguiente.
    // Se detiene en el primer hueco vacío tras ese día (no cruza gaps intencionados).
    var p = { f: hueco, k: 0 }, libres = [], lim = 0;
    while (lim++ < 400) {
      var sid = mapa[claveHueco_(p)];
      if (sid) {
        if (libres.length) {
          var t = libres.shift();
          moverAsig_(byId, sid, ev, p.f, t.f, tocadas);
          delete mapa[claveHueco_(p)]; mapa[claveHueco_(t)] = sid;
          libres.push(p);
        }
      } else {
        if (p.f !== hueco) break;
        libres.push(p);
      }
      p = sigHueco_(p, dias, festSet);
    }
  }

  /**
   * Blindaje: reubica las asignaciones de CLASE que caigan en un día NO lectivo
   * (fin de semana, festivo o día bloqueado por un evento) al siguiente día de
   * clase. Es la red de seguridad del servidor (además del cliente): cubre el
   * MCP, dispositivos con versión vieja, etc. No-op si todas caen en día lectivo.
   */
  function ajustarNoLectivos_(ss, asignaciones, cursoAcademico, sesiones) {
    var conFecha = (asignaciones || []).filter(function (a) { return a.evalId && a.fecha; });
    if (!conFecha.length) return asignaciones;
    var festSet = festivosSet_(ss, cursoAcademico || Cursos.activo_(), sesiones), horarioDe = lectorHorarios_(ss);
    conFecha.forEach(function (a) {
      if (!esLectivo_(a.fecha, festSet)) a.fecha = siguienteFechaClase_(a.fecha, horarioDe(a.evalId), festSet);
    });
    return asignaciones;
  }
  /** Reubica UNA fecha de clase si cae en día no lectivo (para el arrastre). */
  function snapLectivo_(ss, evalId, fecha, cursoAcademico) {
    if (!evalId || !fecha) return fecha;
    var festSet = festivosSet_(ss, cursoAcademico);
    return esLectivo_(fecha, festSet) ? fecha : siguienteFechaClase_(fecha, horarioDeEval_(ss, evalId), festSet);
  }

  // ---------- adelantar / retrasar con cascada ----------
  function isoADate_(iso) { var p = String(iso).split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function dateAIso_(d) { return Utilities.formatDate(d, 'UTC', 'yyyy-MM-dd'); }
  function esLectivo_(iso, festSet) {
    var dow = isoADate_(iso).getUTCDay();
    return dow !== 0 && dow !== 6 && !festSet[iso];
  }
  /**
   * Siguiente (dir=+1) o anterior (dir=-1) día de CLASE a partir de iso: lectivo
   * y, si la clase tiene horario (`dias`), uno de sus días de la semana.
   */
  function pasoLectivo_(iso, dir, festSet, dias) {
    var d = isoADate_(iso), lim = 0, it;
    do {
      d.setUTCDate(d.getUTCDate() + dir);
      it = dateAIso_(d);
    } while (!(esLectivo_(it, festSet) && (!dias.length || dias.indexOf(diaSemUtc_(it)) >= 0)) && ++lim < 400);
    return it;
  }
  /**
   * Conjunto de días no lectivos (festivos y vacaciones) del curso académico.
   * `sesiones` (opcional): la lista ya leída, para no releer la hoja del planner.
   */
  function festivosSet_(ss, curso, sesiones, cal) {
    var set = {};
    var fc = cal || festivosCal_(ss, curso);
    Object.keys(fc).forEach(function (k) { set[k] = true; });
    // Días bloqueados por un EVENTO marcado «bloquea el día» (convivencia, salida
    // de todo el centro…): también hacen de no lectivos para colocar sesiones.
    try {
      (sesiones || listar_(ss)).forEach(function (s) {
        if (s.tipo !== 'evento') return; // solo un evento bloquea; reunión/aviso no
        (s.asignaciones || []).forEach(function (a) { if (a && a.bloquea && a.fecha) set[a.fecha] = true; });
      });
    } catch (e) {}
    return set;
  }
  /** Días de festivos y vacaciones del calendario del curso (parte fija de festivosSet_). */
  function festivosCal_(ss, curso) {
    var set = {};
    try {
      var cal = Calendario.obtener_(ss, curso);
      (cal.festivos || []).forEach(function (f) {
        if (!f.desde) return;
        var d = isoADate_(f.desde), fin = isoADate_(f.hasta || f.desde), lim = 0;
        while (d <= fin && lim++ < 400) { set[dateAIso_(d)] = true; d.setUTCDate(d.getUTCDate() + 1); }
      });
    } catch (e) {}
    return set;
  }
  /** Empuja en cascada dentro del mapa fecha→sesionId de un grupo. */
  function empujarGrupo_(mapa, fecha, sids, dir, festSet, dias) {
    // mapa: fecha → [sesionId] (varias si la clase está partida). Las sesiones
    // 'sids' pasan al día lectivo siguiente/anterior; si ahí ya había sesiones,
    // se desplazan antes todas ellas (en bloque, sin separar una clase partida).
    var destino = pasoLectivo_(fecha, dir, festSet, dias);
    if ((mapa[destino] || []).length) empujarGrupo_(mapa, destino, mapa[destino].slice(), dir, festSet, dias);
    mapa[fecha] = (mapa[fecha] || []).filter(function (x) { return sids.indexOf(x) < 0; });
    mapa[destino] = (mapa[destino] || []).concat(sids);
    return destino;
  }

  function desplazar_(ss, sesionId, dir, cursoAcademico, grupos) {
    dir = (Number(dir) < 0) ? -1 : 1;
    // Grupos a mover: si llega una lista no vacía, solo esos; si no, todos.
    var soloGrupos = null;
    if (grupos && grupos.length) {
      soloGrupos = {};
      grupos.forEach(function (g) { soloGrupos[String(g)] = true; });
    }
    var lista = listar_(ss);
    var objetivo = null, byId = {};
    lista.forEach(function (s) { byId[s.sesionId] = s; if (s.sesionId === sesionId) objetivo = s; });
    if (!objetivo) throw new Error('Sesión no encontrada.');
    var festSet = festivosSet_(ss, cursoAcademico, lista), horarioDe = lectorHorarios_(ss);
    var tocadas = {};
    (objetivo.asignaciones || []).forEach(function (a) {
      if (!a.evalId || !a.fecha) return;
      if (soloGrupos && !soloGrupos[String(a.evalId)]) return; // grupo no elegido
      var g = a.evalId;
      // Mapa fecha→[sesionId] de todas las sesiones de ESE grupo (varias el
      // mismo día si la clase está partida).
      var mapa = {}, fechaOrig = {};
      lista.forEach(function (s) {
        (s.asignaciones || []).forEach(function (x) {
          if (x.evalId === g && x.fecha) {
            (mapa[x.fecha] = mapa[x.fecha] || []).push(s.sesionId);
            fechaOrig[s.sesionId] = x.fecha;
          }
        });
      });
      empujarGrupo_(mapa, a.fecha, [sesionId], dir, festSet, horarioDe(g));
      // Reconstruye sesionId→fechaNueva y aplica los cambios de fecha del grupo.
      var nueva = {};
      Object.keys(mapa).forEach(function (f) { mapa[f].forEach(function (sid) { nueva[sid] = f; }); });
      Object.keys(nueva).forEach(function (sid) {
        if (nueva[sid] === fechaOrig[sid]) return;
        (byId[sid].asignaciones || []).forEach(function (x) { if (x.evalId === g) x.fecha = nueva[sid]; });
        tocadas[sid] = true;
      });
    });
    var sh = hoja_(ss);
    escribirAsigs_(sh, byId, tocadas);
    return listar_(ss);
  }

  // ---------- migración de clases provisionales (v18 → v19) ----------
  // Las provisionales dejan de existir como concepto aparte: cada una se
  // convierte en una clase real SIN grupo (conservando su nombre y su horario)
  // y sus sesiones se re-apuntan a la nueva clase. Idempotente: al vaciar la
  // pestaña, no se vuelve a ejecutar.

  function hojaProv_(ss) { return ss.getSheetByName(HOJAS.PROVISIONALES); }

  /** `valores` (opcional): la pestaña ya leída (batch del arranque). Con solo la
   *  cabecera no hay nada que migrar y ni se abre la hoja; si trae filas, se
   *  migra leyendo y escribiendo la hoja de verdad, como siempre. */
  function migrarProvisionales_(ss, valores) {
    if (valores && valores.length < 2) return;
    var sh = hojaProv_(ss);
    if (!sh || sh.getLastRow() < 2) return; // solo cabecera (o no existe): nada que migrar
    var datos = sh.getDataRange().getValues();
    var mapa = {}; // provId -> nuevo evalId
    for (var i = 1; i < datos.length; i++) {
      var r = datos[i];
      if (!r[0]) continue;
      var ev = Evaluaciones.crear_(ss, { nombre: r[1] }); // clase real sin grupo
      Evaluaciones.fusionarHorario_(ss, ev.evalId, parse_(r[2])); // conserva su horario
      mapa[r[0]] = ev.evalId;
    }
    // Re-apunta las asignaciones de las sesiones (prov → nueva clase).
    Object.keys(mapa).forEach(function (provId) { reasignar_(ss, provId, mapa[provId]); });
    // Vacía la pestaña: la migración no se repite.
    if (sh.getLastRow() > 1) {
      sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).clearContent();
    }
  }

  // ---------- separación por curso académico ----------
  // El cuaderno guarda TODOS los años escolares en una sola hoja. Cada sesión de
  // clase y cada unidad llevan su `cursoAcademico`; el servidor entrega al cliente
  // solo las del curso activo. Regla fail-safe: sin curso (fila antigua aún sin
  // migrar) se muestra siempre, nunca se oculta por error. Eventos, reuniones y
  // avisos son GENERALES (curso vacío) y se ven en cualquier curso.

  /** ¿La sesión es del curso `curso` (o general / aún sin migrar)? */
  function sesionDeCurso_(s, curso) {
    var t = s.tipo || 'clase';
    if (t !== 'clase' && t !== 'tramo') return true;  // eventos/reuniones/avisos: siempre
    var c = s.cursoAcademico || '';
    return !c || c === curso;                          // sin curso (fail-safe) o del activo
  }
  /** ¿La unidad es del curso `curso` (o aún sin migrar)? */
  function unidadDeCurso_(u, curso) {
    var c = u.cursoAcademico || '';
    return !c || c === curso;
  }
  /** Sesiones del curso activo (lo que ve el cliente). */
  function listarCurso_(ss, valores) {
    var curso = Cursos.activo_();
    return listar_(ss, valores).filter(function (s) { return sesionDeCurso_(s, curso); });
  }
  /** Unidades del curso activo (lo que ve el cliente). */
  function listarUCurso_(ss, valores) {
    var curso = Cursos.activo_();
    return listarU_(ss, valores).filter(function (u) { return unidadDeCurso_(u, curso); });
  }

  /**
   * Añade `numero` a las unidades de planificación: el de la unidad de CLASE con
   * su mismo nombre en su materia y nivel (curso activo). No se guarda aparte:
   * el número vive en la unidad de la clase y aquí solo se copia para pintar
   * «UD01 · …». Si dos grupos la numeran distinto, vale el menor. `evals` y
   * `filas` (opcionales): las clases del curso activo y _unidades ya leídas.
   */
  function numerarU_(ss, unidades, evals, filas) {
    var activo = Cursos.activo_(), ev = {}, cand = {};
    (evals || Cursos.filtrar_(Evaluaciones.listar_(ss), activo)).forEach(function (e) { ev[e.evalId] = e; });
    filas = filas || ss.getSheetByName(HOJAS.UNIDADES).getDataRange().getValues();
    for (var i = 1; i < filas.length; i++) {
      var e = filas[i][0] && ev[filas[i][1]];
      if (!e) continue;
      var p = partesNombreU_(filas[i][2]), k = (e.area || '') + '|' + (e.curso || '') + '|' + p.k;
      (cand[k] = cand[k] || []).push({ n: p.n, num: Number(filas[i][3]) || 0 });
    }
    (unidades || []).forEach(function (u) {
      var p = partesNombreU_(u.nombre), min = null;
      (cand[u.area + '|' + u.curso + '|' + p.k] || []).forEach(function (c) {
        if ((p.n == null || c.n == null || p.n === c.n) && (min == null || c.num < min)) min = c.num;
      });
      if (min != null) { u.numero = min; u.enClases = true; }
    });
    return unidades;
  }

  /** Mapa evalId -> cursoAcademico de su grupo (para deducir el curso de una sesión). */
  function mapaCursosEval_(ss) {
    var m = {};
    Evaluaciones.listar_(ss).forEach(function (e) { m[e.evalId] = e.cursoAcademico || ''; });
    return m;
  }
  /** Primer cursoAcademico deducible de las asignaciones de una sesión ('' si ninguno). */
  function cursoDeAsigs_(asigs, mapa) {
    var c = '';
    (asigs || []).some(function (a) {
      if (a.evalId && mapa[a.evalId]) { c = mapa[a.evalId]; return true; }
      return false;
    });
    return c;
  }

  /**
   * Migración perezosa (una vez por usuario, guardada con un flag): estampa el
   * cursoAcademico en las sesiones y unidades antiguas que aún no lo tienen.
   *   · Sesión de clase → el curso de su grupo (por el evalId de sus asignaciones).
   *   · Unidad          → el curso de alguna de sus sesiones.
   *   · Indeducible     → el curso activo (fail-safe: se ve, no se pierde).
   * Idempotente y barata en arranques posteriores (el flag corta antes de leer).
   */
  function migrarCursos_(ss) {
    if (propUsuario_('backfillPlanner') === '1') return;
    var activo = Cursos.activo_();
    var mapaEval = null;      // evalId -> cursoAcademico (se lee solo si hace falta)
    var cursoDeUnidad = {};   // unidadId -> curso (de sus sesiones, para el paso 2)

    // 1) Sesiones (col 15 = cursoAcademico).
    var sh = hoja_(ss);
    if (sh && sh.getLastRow() >= 2) {
      var n = sh.getLastRow() - 1;
      var datos = sh.getRange(2, 1, n, 15).getValues();
      var col = [], cambios = false;
      for (var i = 0; i < n; i++) {
        var f = datos[i];
        var curso = f[14] || '';
        if (f[0] && (f[7] || 'clase') === 'clase' && !curso) {
          if (!mapaEval) mapaEval = mapaCursosEval_(ss);
          curso = cursoDeAsigs_(parse_(f[4]), mapaEval) || activo;
          cambios = true;
        }
        col.push([curso]);
        if (f[0] && f[8] && curso && !cursoDeUnidad[f[8]]) cursoDeUnidad[f[8]] = curso;
      }
      if (cambios) sh.getRange(2, 15, n, 1).setValues(col);
    }

    // 2) Unidades (col 7 = cursoAcademico): de sus sesiones, o el activo.
    var shU = hojaU_(ss);
    if (shU && shU.getLastRow() >= 2) {
      var nU = shU.getLastRow() - 1;
      var ids = shU.getRange(2, 1, nU, 1).getValues();
      var cursos = shU.getRange(2, 7, nU, 1).getValues();
      var cambiosU = false;
      for (var j = 0; j < nU; j++) {
        if (ids[j][0] && !cursos[j][0]) {
          cursos[j][0] = cursoDeUnidad[ids[j][0]] || activo;
          cambiosU = true;
        }
      }
      if (cambiosU) shU.getRange(2, 7, nU, 1).setValues(cursos);
    }

    ponerPropUsuario_('backfillPlanner', '1');
  }
  /** Invalida el flag de la migración: el próximo arranque vuelve a estampar. */
  function invalidarBackfillPlanner_() {
    borrarPropUsuario_('backfillPlanner');
  }

  /**
   * Reescribe las asignaciones de TODAS las sesiones: las que apuntaban a `id`
   * pasan a `nuevoId` (o desaparecen si es null). Si la sesión ya estaba
   * asignada al destino, no se duplica (se conserva la existente).
   */
  function reasignar_(ss, id, nuevoId) {
    var sh = hoja_(ss);
    var n = Math.max(0, sh.getLastRow() - 1);
    if (!n) return;
    var rango = sh.getRange(2, 5, n, 1); // col 5 = asignaciones
    var vals = rango.getValues();
    var cambiado = false;
    for (var i = 0; i < n; i++) {
      var asigs = parse_(vals[i][0]);
      if (!asigs.some(function (a) { return a.evalId === id; })) continue;
      var out = [], vistos = {};
      asigs.forEach(function (a) {
        var destino = (a.evalId === id) ? nuevoId : a.evalId;
        if (!destino || vistos[destino]) return;
        vistos[destino] = true;
        out.push({ evalId: destino, fecha: a.fecha || '', estado: a.estado,
          observaciones: a.observaciones || '' });
      });
      vals[i][0] = JSON.stringify(out);
      cambiado = true;
    }
    if (cambiado) rango.setValues(vals);
  }

  // ---------- validación / normalización ----------

  /**
   * Deja el payload en forma canónica y valida lo imprescindible: título y
   * asignaciones bien formadas (evalId sin duplicar, fecha ISO o vacía, estado
   * conocido). Blinda tipos para que la hoja no guarde basura del cliente.
   */
  // 'reunion' (v29) es un evento con acta: claustro, ciclo, tutoría… 'aviso' es
  // legado (recordatorio de la semana); ya no se ofrece al crear.
  // 'tramo' es la anotación de un día en un tramo SIN clase del horario (refuerzo,
  // coordinación…) marcado «Permitir anotar»: categoria = id del tramo; la
  // asignación, general, lleva su fecha y hora. No es una sesión que se programe:
  // no empuja ni se recoloca (no tiene evalId).
  var TIPOS = { clase: true, evento: true, reunion: true, aviso: true, tramo: true };

  function mapAsig_(a) {
    return {
      evalId: String((a && a.evalId) || '').trim(),
      fecha: fechaValida_(a && a.fecha),
      estado: ESTADOS[a && a.estado] ? a.estado : 'pendiente',
      // Nota corta del desvío en ESE grupo (la plantilla es compartida).
      observaciones: String((a && a.observaciones) || '').slice(0, 2000)
    };
  }

  /**
   * Hora en formato HH:MM, o '' si no la lleva. Solo la usan los eventos y las
   * reuniones: la hora de una sesión de clase sale del horario de la clase, que
   * es donde tiene que estar (si no, habría dos fuentes que se contradicen).
   */
  function horaValida_(v) {
    var s = String(v || '').trim();
    if (!/^\d{1,2}:\d{2}$/.test(s)) return '';
    var p = s.split(':'), h = Number(p[0]), m = Number(p[1]);
    if (h > 23 || m > 59) return '';
    return ('0' + h).slice(-2) + ':' + ('0' + m).slice(-2);
  }

  function validarYNormalizar_(payload) {
    var titulo = String((payload && payload.titulo) || '').trim();
    if (!titulo) throw new Error('Falta el título de la sesión.');

    var tipo = (payload && TIPOS[payload.tipo]) ? payload.tipo : 'clase';
    var raw = Array.isArray(payload.asignaciones) ? payload.asignaciones : [];
    var asignaciones;
    if (tipo === 'clase') {
      // Una asignación por grupo (evalId real, sin duplicar).
      var vistos = {};
      asignaciones = raw.map(mapAsig_).filter(function (a) {
        if (!a.evalId || vistos[a.evalId]) return false;
        vistos[a.evalId] = true;
        return true;
      });
    } else {
      // Evento / reunión / aviso: una única asignación "general" (sin grupo).
      // 'bloquea' (opcional) SOLO se admite en un EVENTO (convivencia, salida de
      // centro…), que hace de día no lectivo y las clases no se programan ese día.
      // Una reunión o un aviso nunca bloquean, aunque llegue el flag (dato antiguo).
      var a0 = raw.length ? mapAsig_(raw[0]) : { fecha: '', estado: 'pendiente', observaciones: '' };
      var bloquea = tipo === 'evento' && !!(raw.length && raw[0] && raw[0].bloquea);
      asignaciones = [{ evalId: '', fecha: a0.fecha, estado: a0.estado, observaciones: '',
        hora: horaValida_(raw.length ? raw[0].hora : ''), bloquea: bloquea }];
    }

    return {
      titulo: titulo,
      tipo: tipo,
      descripcion: descripcion_(payload),
      // Los criterios solo tienen sentido en una sesión de clase.
      criterios: tipo === 'clase' ? codigos_(payload && payload.criterios) : [],
      asignaciones: asignaciones,
      // Unidad de planificación a la que pertenece (opcional).
      unidadId: String((payload && payload.unidadId) || '').trim(),
      // Campos rápidos (opcionales): páginas y deberes/ejercicios.
      paginas: String((payload && payload.paginas) || '').slice(0, 200),
      deberes: String((payload && payload.deberes) || '').slice(0, 200),
      // Categoría del evento (claustro, ciclo, tutoría, plazo…). Solo tiene
      // sentido fuera de una sesión de clase; el catálogo lo pone el cliente.
      categoria: tipo === 'clase' ? '' : String((payload && payload.categoria) || '').slice(0, 30),
      // Enlace de la videollamada (reunión/evento telemático). Solo fuera de una
      // clase; se normaliza (añade https:// si falta) para que sea clicable.
      enlace: tipo === 'clase' ? '' : normalizarEnlace_(payload && payload.enlace)
    };
  }

  /**
   * Descripción (HTML) de una sesión o plantilla. Antes se CORTABA en silencio a
   * 8000 caracteres: con un texto largo (la programación de un curso pegada) se
   * guardaba solo el principio, y el resto se perdía sin aviso. Ahora se admite
   * hasta cerca del tope de una celda de Sheets (50 000) y, si se pasa, se
   * rechaza con un error claro: el cliente no cierra y no se pierde nada.
   */
  var MAX_DESC = 45000;
  function descripcion_(payload) {
    var d = String((payload && payload.descripcion) || '');
    if (d.length > MAX_DESC) throw new Error('La descripción es demasiado larga para guardarla. Divídela en varias sesiones.');
    return d;
  }

  /**
   * Normaliza un enlace: recorta, limita el tamaño y, si trae algo parecido a un
   * dominio sin esquema (meet.google.com/…), le antepone https:// para que valga
   * como href y en el calendario. Vacío si no hay nada aprovechable.
   */
  function normalizarEnlace_(v) {
    var s = String(v || '').trim().slice(0, 500);
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) {
      // Solo lo asumimos URL si parece un dominio (tiene un punto y sin espacios).
      if (/^[^\s]+\.[^\s]+$/.test(s)) s = 'https://' + s; else return '';
    }
    return s;
  }

  // ---------- acta del evento (documento de Google) ----------
  /**
   * El acta es un Doc CREADO POR LA APP, así que el scope acotado drive.file
   * basta: la app solo ve los archivos que ella misma crea, nunca el resto del
   * Drive del profe. El enlace se guarda en la columna 13 del evento.
   *
   * Si el evento ya tiene acta se devuelve la que hay (el botón pasa a ser
   * «Abrir acta»): nunca se crean dos actas de la misma reunión.
   */
  function crearActa_(ss, sesionId) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, sesionId);
    if (fila < 0) throw new Error('Evento no encontrado.');
    var ses = obtener_(ss, sesionId);
    if (ses.tipo === 'clase') throw new Error('El acta es para reuniones, no para sesiones de clase.');
    if (ses.actaUrl) return { url: ses.actaUrl, nueva: false };

    var fecha = (ses.asignaciones[0] && ses.asignaciones[0].fecha) || '';
    var doc = DocumentApp.create(nombreActa_(ses.titulo, fecha));
    var campos = camposActa_(ses, fecha);
    // Plantilla en cascada: la del TIPO de reunión (claustro, tutoría…) si la
    // tiene; si no, la plantilla por defecto del profe; si tampoco, la de serie.
    var cat = catPorId_(ses.categoria);
    var plantillaId = (cat && cat.plantillaId) || propPlantilla_().getProperty('plantillaActaId');
    var copiada = false;
    if (plantillaId) {
      // Si la plantilla del profe falla (borrada, renombrada, sin acceso) no se
      // pierde el acta: se cae a la de serie y el profe se entera al abrirla.
      try { copiarCuerpo_(DocumentApp.openById(plantillaId).getBody(), doc.getBody()); copiada = true; }
      catch (e) { copiada = false; }
    }
    if (!copiada) plantillaActa_(doc.getBody(), campos);
    sustituirCampos_(doc.getBody(), campos);
    doc.saveAndClose();
    var url = doc.getUrl();
    sh.getRange(fila, 13).setValue(url);
    return { url: url, nueva: true };
  }

  function desvincularActa_(ss, sesionId) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, sesionId);
    if (fila < 0) throw new Error('Evento no encontrado.');
    sh.getRange(fila, 13).setValue('');
    return { ok: true };
  }

  /** «Acta — Claustro de septiembre (2026-09-01)», sin caracteres raros. */
  function nombreActa_(titulo, fecha) {
    var t = String(titulo || 'Reunión').replace(/[^\p{L}\p{N} .,;:()\-]/gu, ' ').trim().slice(0, 80);
    return 'Acta — ' + (t || 'Reunión') + (fecha ? ' (' + fecha + ')' : '');
  }

  var SECCIONES_ACTA = ['Asistentes', 'Orden del día', 'Desarrollo', 'Acuerdos', 'Tareas y plazos'];

  /** Valores que se sustituyen en la plantilla (y que usa la de serie). */
  function camposActa_(ses, fecha) {
    var quien = '';
    try { quien = nombreDe_() || Session.getActiveUser().getEmail(); } catch (e) {}
    var hora = (ses.asignaciones[0] && ses.asignaciones[0].hora) || '';
    return {
      titulo: ses.titulo || 'Reunión',
      fecha: fecha ? (hora ? fecha + ' · ' + hora : fecha) : '',
      categoria: etiquetaCategoria_(ses.categoria),
      docente: quien,
      convocatoria: textoPlano_(ses.descripcion)
    };
  }

  /**
   * Plantilla de serie. Deliberadamente sobria y editable: la app la crea, el
   * profe la rellena. No se vuelve a tocar desde aquí (no hay sincronización:
   * el documento es suyo a partir de ese momento).
   */
  function plantillaActa_(body, c) {
    body.appendParagraph('Acta — ' + c.titulo).setHeading(DocumentApp.ParagraphHeading.TITLE);
    var meta = [c.categoria, c.fecha, c.docente].filter(function (x) { return !!x; });
    if (meta.length) {
      body.appendParagraph(meta.join('  ·  ')).setForegroundColor('#6b7280').setFontSize(10);
    }
    if (c.convocatoria) {
      body.appendParagraph('Convocatoria').setHeading(DocumentApp.ParagraphHeading.HEADING2);
      body.appendParagraph(c.convocatoria);
    }
    SECCIONES_ACTA.forEach(function (t) {
      body.appendParagraph(t).setHeading(DocumentApp.ParagraphHeading.HEADING2);
      body.appendListItem('').setGlyphType(DocumentApp.GlyphType.BULLET);
    });
  }

  /** Sustituye los marcadores {{campo}} en todo el cuerpo del acta. */
  function sustituirCampos_(body, c) {
    Object.keys(c).forEach(function (k) {
      // replaceText usa expresión regular: las llaves se escapan.
      body.replaceText('\\{\\{' + k + '\\}\\}', c[k] || '');
    });
  }

  /**
   * Copia el cuerpo de la plantilla en el acta nueva, elemento a elemento.
   * DriveApp.makeCopy() sería más corto, pero DriveApp exige el permiso amplio
   * sobre TODO el Drive; copiando así basta con el de documentos.
   *
   * El párrafo vacío que trae de fábrica un Doc nuevo se elimina al final (si se
   * quitara antes, el cuerpo se quedaría sin ningún hijo y Docs protesta).
   */
  function copiarCuerpo_(origen, destino) {
    var n = origen.getNumChildren();
    for (var i = 0; i < n; i++) {
      var el = origen.getChild(i).copy();
      var t = el.getType();
      if (t === DocumentApp.ElementType.PARAGRAPH) destino.appendParagraph(el.asParagraph());
      else if (t === DocumentApp.ElementType.LIST_ITEM) destino.appendListItem(el.asListItem());
      else if (t === DocumentApp.ElementType.TABLE) destino.appendTable(el.asTable());
      else if (t === DocumentApp.ElementType.INLINE_IMAGE) destino.appendImage(el.asInlineImage());
      else if (t === DocumentApp.ElementType.HORIZONTAL_RULE) destino.appendHorizontalRule();
      else if (t === DocumentApp.ElementType.PAGE_BREAK) destino.appendPageBreak();
    }
    if (destino.getNumChildren() > n) destino.removeChild(destino.getChild(0));
  }

  // ---------- plantilla de acta propia ----------
  /**
   * El profe puede usar SU documento como plantilla: el acta nace como copia de
   * él, con los marcadores sustituidos. Se guarda solo el id en sus propiedades.
   *
   * Marcadores admitidos en la plantilla: {{titulo}}, {{fecha}}, {{categoria}},
   * {{docente}} y {{convocatoria}} (la descripción del evento).
   */
  function propPlantilla_() { return PropertiesService.getUserProperties(); }

  /**
   * Estado de la plantilla SIN abrir el documento. DocumentApp.openById() carga
   * y analiza el documento entero: para pintar un enlace es carísimo (segundos)
   * y el modal se quedaba en blanco mientras tanto. El nombre se guarda al
   * fijarla y la URL se compone del id.
   *
   * Si la plantilla ya no existe, se descubre al crear el acta: crearActa_ cae
   * a la de serie en vez de fallar.
   */
  function estadoPlantilla_() {
    var props = propPlantilla_();
    var id = props.getProperty('plantillaActaId');
    if (!id) return { url: '', nombre: '' };
    var nombre = props.getProperty('plantillaActaNombre');
    if (!nombre) {
      // Plantillas fijadas antes de guardar el nombre: se resuelve una vez.
      try {
        nombre = DocumentApp.openById(id).getName();
        props.setProperty('plantillaActaNombre', nombre);
      } catch (e) {
        props.deleteProperty('plantillaActaId');
        return { url: '', nombre: '' };
      }
    }
    return { url: urlDeDoc_(id), nombre: nombre };
  }

  function urlDeDoc_(id) { return 'https://docs.google.com/document/d/' + id + '/edit'; }

  function crearPlantilla_() {
    var doc = DocumentApp.create('Evaluanda — Plantilla de acta');
    escribirPlantillaEditable_(doc.getBody());
    doc.saveAndClose();
    propPlantilla_().setProperties({
      plantillaActaId: doc.getId(), plantillaActaNombre: doc.getName()
    });
    return { url: doc.getUrl(), nombre: doc.getName() };
  }

  /**
   * Cuerpo de una plantilla de acta editable con los marcadores ya puestos. Lo
   * comparten la plantilla por defecto y la de cada tipo de reunión.
   */
  function escribirPlantillaEditable_(body) {
    body.appendParagraph('Acta — {{titulo}}').setHeading(DocumentApp.ParagraphHeading.TITLE);
    body.appendParagraph('{{categoria}}  ·  {{fecha}}  ·  {{docente}}')
      .setForegroundColor('#6b7280').setFontSize(10);
    body.appendParagraph('Convocatoria').setHeading(DocumentApp.ParagraphHeading.HEADING2);
    body.appendParagraph('{{convocatoria}}');
    SECCIONES_ACTA.forEach(function (t) {
      body.appendParagraph(t).setHeading(DocumentApp.ParagraphHeading.HEADING2);
      body.appendListItem('').setGlyphType(DocumentApp.GlyphType.BULLET);
    });
    var p = body.appendParagraph(
      'Edita este documento a tu gusto: cada acta nueva nacerá como una copia. ' +
      'Los textos entre llaves se sustituyen solos; puedes borrar los que no uses. ' +
      'Borra este párrafo cuando lo tengas listo.');
    p.setForegroundColor('#9aa0ab').setItalic(true).setFontSize(9);
  }

  function usarPlantilla_(url) {
    var id = idDeDoc_(url);
    if (!id) throw new Error('No reconozco ese enlace. Pega la dirección completa del documento.');
    var doc;
    try { doc = DocumentApp.openById(id); doc.getBody(); }
    catch (e) { throw new Error('No puedo abrir ese documento. ¿Es un documento de Google tuyo?'); }
    propPlantilla_().setProperties({ plantillaActaId: id, plantillaActaNombre: doc.getName() });
    return { url: doc.getUrl(), nombre: doc.getName() };
  }

  function quitarPlantilla_() {
    var props = propPlantilla_();
    props.deleteProperty('plantillaActaId');
    props.deleteProperty('plantillaActaNombre');
    return { ok: true };
  }

  /** Id de documento a partir de su URL (o del propio id si ya lo es). */
  function idDeDoc_(url) {
    var s = String(url || '').trim();
    var m = s.match(/\/document\/d\/([a-zA-Z0-9_-]{20,})/);
    if (m) return m[1];
    return /^[a-zA-Z0-9_-]{20,}$/.test(s) ? s : '';
  }

  // ---------- catálogo de tipos (categorías) del profe ----------
  /**
   * Los tipos de reunión y de evento son PERSONALIZABLES por cada profe. La
   * lista «de serie» es el punto de partida; en cuanto el profe la retoca
   * (añade, edita, borra o le asigna una plantilla) se guarda ENTERA en sus
   * propiedades de usuario. Mientras no la toque, hereda las mejoras de serie.
   *
   * Cada tipo: { id, etq, color, tipo:'reunion'|'evento', plantillaId, plantillaNombre }.
   * plantillaId/Nombre solo tienen sentido en las reuniones: el documento del
   * acta que se copia para ESE tipo (claustro, tutoría…). El id es lo que se
   * guarda en cada sesión, así que los de serie se conservan por compatibilidad.
   */
  var CATEGORIAS_SERIE = [
    // Reuniones (llevan acta)
    { id: 'claustro',   etq: 'Claustro',             color: '#3b82f6', tipo: 'reunion' },
    { id: 'ciclo',      etq: 'Equipo de ciclo',      color: '#d97706', tipo: 'reunion' },
    { id: 'docente',    etq: 'Equipo docente',       color: '#059669', tipo: 'reunion' },
    { id: 'evaluacion', etq: 'Sesión de evaluación', color: '#7c3aed', tipo: 'reunion' },
    { id: 'tutoria',    etq: 'Tutoría',              color: '#8b5cf6', tipo: 'reunion' },
    { id: 'familias',   etq: 'Reunión con familias', color: '#db2777', tipo: 'reunion' },
    { id: 'formacion',  etq: 'Formación',            color: '#64748b', tipo: 'reunion' },
    { id: 'otro',       etq: 'Otra reunión',         color: '#6b7280', tipo: 'reunion' },
    // Eventos (sin acta)
    { id: 'plazo',      etq: 'Plazo / entrega',      color: '#dc2626', tipo: 'evento' },
    { id: 'salida',     etq: 'Salida o excursión',   color: '#0891b2', tipo: 'evento' },
    { id: 'examen',     etq: 'Examen',               color: '#ea580c', tipo: 'evento' },
    { id: 'guardia',    etq: 'Guardia',              color: '#0d9488', tipo: 'evento' },
    { id: 'otroEv',     etq: 'Otro',                 color: '#6b7280', tipo: 'evento' }
  ];

  var PROP_CATS = 'categoriasPlan';
  // Memo por ejecución: evita releer y re-parsear las propiedades en cada acta o
  // en cada evento de la sincronización de agenda. Apps Script instancia el
  // script por petición, así que nunca queda obsoleto entre peticiones.
  var _catsMemo = null;

  /** Copia de la lista de serie (con los campos de plantilla vacíos). */
  function serieCats_() {
    return CATEGORIAS_SERIE.map(function (c) {
      return { id: c.id, etq: c.etq, color: c.color, tipo: c.tipo,
               plantillaId: '', plantillaNombre: '' };
    });
  }

  function colorValido_(x) { return /^#[0-9a-fA-F]{6}$/.test(String(x || '')); }

  /** Normaliza un tipo venido de fuera (propiedades o cliente). '' si no vale. */
  function normalizarCat_(c) {
    if (!c || !c.id) return null;
    var tipo = c.tipo === 'evento' ? 'evento' : 'reunion';
    return {
      id: String(c.id).slice(0, 30),
      etq: (String(c.etq || '').trim().slice(0, 40)) || 'Sin nombre',
      color: colorValido_(c.color) ? c.color : '#6b7280',
      tipo: tipo,
      // Solo las reuniones guardan plantilla de acta.
      plantillaId: tipo === 'reunion' ? String(c.plantillaId || '') : '',
      plantillaNombre: tipo === 'reunion' ? String(c.plantillaNombre || '') : ''
    };
  }

  /**
   * Catálogo del profe. Sin propiedad guardada → la de serie (sin persistir, así
   * hereda mejoras). Con propiedad → la suya, normalizada. Una propiedad rota o
   * que no sea una lista se ignora y cae a la de serie (nunca se queda sin tipos
   * por un dato corrupto); una lista vacía sí se respeta (el profe la vació).
   */
  function listarCategorias_() {
    if (_catsMemo) return _catsMemo;
    var json = propUsuario_(PROP_CATS);
    if (!json) return (_catsMemo = serieCats_());
    var v;
    try { v = JSON.parse(json); } catch (e) { v = null; }
    if (!Array.isArray(v)) return (_catsMemo = serieCats_());
    _catsMemo = v.map(normalizarCat_).filter(function (c) { return !!c; });
    return _catsMemo;
  }

  function guardarCats_(lista) {
    var json = JSON.stringify(lista);
    if (json.length > 8500) throw new Error('Hay demasiados tipos de evento: borra alguno que no uses.');
    ponerPropUsuario_(PROP_CATS, json);
    _catsMemo = lista;
    return lista;
  }

  function catPorId_(id) {
    if (!id) return null;
    var todas = listarCategorias_();
    for (var i = 0; i < todas.length; i++) if (todas[i].id === id) return todas[i];
    return null;
  }

  /** Etiqueta visible de una categoría por su id ('' si no se reconoce). */
  function etiquetaCategoria_(id) {
    var c = catPorId_(id);
    if (c) return c.etq;
    // Id de una categoría ya borrada, aún referenciada por sesiones viejas: se
    // recupera su etiqueta de serie para que la reunión no quede «sin nombre».
    for (var i = 0; i < CATEGORIAS_SERIE.length; i++) {
      if (CATEGORIAS_SERIE[i].id === id) return CATEGORIAS_SERIE[i].etq;
    }
    return '';
  }

  /** Id corto y único para un tipo nuevo (no choca con los ya usados). */
  function nuevoIdCat_(lista) {
    var usados = {};
    lista.forEach(function (c) { usados[c.id] = true; });
    var id;
    do {
      id = 'c' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
    } while (usados[id]);
    return id;
  }

  /**
   * Alta o edición de un tipo. Sin id → alta con id nuevo. Con id → edición: se
   * conservan tipo (reunión/evento es estructural) y plantilla ya asignada.
   * Devuelve la lista completa actualizada.
   */
  function guardarCategoria_(cat) {
    cat = cat || {};
    var etq = String(cat.etq || '').trim().slice(0, 40);
    if (!etq) throw new Error('Ponle un nombre al tipo.');
    var color = colorValido_(cat.color) ? cat.color : '#6b7280';
    var tipo = cat.tipo === 'evento' ? 'evento' : 'reunion';
    var id = String(cat.id || '').slice(0, 30);
    var lista = listarCategorias_();
    if (id) {
      var encontrado = false;
      lista = lista.map(function (c) {
        if (c.id !== id) return c;
        encontrado = true;
        return { id: c.id, etq: etq, color: color, tipo: c.tipo,
                 plantillaId: c.plantillaId, plantillaNombre: c.plantillaNombre };
      });
      if (!encontrado) throw new Error('Ese tipo ya no existe.');
    } else {
      lista = lista.slice();
      lista.push({ id: nuevoIdCat_(lista), etq: etq, color: color, tipo: tipo,
                   plantillaId: '', plantillaNombre: '' });
    }
    return guardarCats_(lista);
  }

  /** Borra un tipo del catálogo del profe. */
  function borrarCategoria_(id) {
    var lista = listarCategorias_().filter(function (c) { return c.id !== id; });
    return guardarCats_(lista);
  }

  /**
   * Borra (a la papelera) TODOS los eventos y reuniones que usaban la categoría
   * `id`. Se llama al borrar el tipo: así no quedan eventos «huérfanos» apuntando
   * a un tipo que ya no existe. Devuelve cuántos se borraron.
   */
  function borrarSesionesDeCategoria_(ss, id) {
    if (!id) return 0;
    var n = 0;
    // Snapshot antes de borrar: eliminar_ re-localiza cada fila por su id, así que
    // borrar durante el recorrido de esta lista es seguro.
    listar_(ss).forEach(function (s) {
      var tipo = s.tipo || 'clase';
      if ((tipo === 'evento' || tipo === 'reunion') && s.categoria === id) {
        eliminar_(ss, s.sesionId);
        n++;
      }
    });
    return n;
  }

  /** Vuelve a los tipos de serie (borra la personalización del profe). */
  function restaurarCategorias_() {
    borrarPropUsuario_(PROP_CATS);
    _catsMemo = null;
    return serieCats_();
  }

  /**
   * Reordena el catálogo para seguir el orden de `ids` (el del arrastre, que solo
   * trae los de UN grupo: reunión o evento). Los que no vengan en la lista se
   * conservan detrás, en su orden. Como el catálogo se filtra por tipo tanto en
   * el gestor como en el selector, el orden entre grupos es indiferente; el que
   * importa —el de dentro de cada grupo— se respeta. Devuelve la lista completa.
   */
  function reordenarCategorias_(ids) {
    ids = Array.isArray(ids) ? ids : [];
    var lista = listarCategorias_();
    var by = {};
    lista.forEach(function (c) { by[c.id] = c; });
    var out = [], vistos = {};
    ids.forEach(function (id) {
      if (by[id] && !vistos[id]) { out.push(by[id]); vistos[id] = true; }
    });
    lista.forEach(function (c) { if (!vistos[c.id]) { out.push(c); vistos[c.id] = true; } });
    return guardarCats_(out);
  }

  // ---------- tramos «sin clase» del horario (recreo, coordinaciones…) ----------
  // Preferencia por usuario (no tocan hojas ni el alumnado): solo sirven para
  // pintar el horario semanal con sus huecos no lectivos. NO aparecen en «Clases»
  // ni se evalúan. Cada tramo: {id, dia 0-6, hora HH:MM, fin HH:MM, etiqueta,
  // recreo}. «recreo:true» se pinta como banda horizontal que parte la jornada.
  var PROP_TRAMOS_NL = 'tramosNoLectivos';

  function nuevoIdTramoNL_(usados) {
    var id;
    do { id = 't' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }
    while (usados[id]);
    return id;
  }

  /** Un tramo sin clase en forma canónica, o null si no es válido. */
  function normalizarTramoNL_(t, usados) {
    if (!t) return null;
    var dia = Number(t.dia);
    if (!(dia >= 0 && dia <= 6) || dia % 1 !== 0) return null;
    var hora = String(t.hora || '').trim();
    if (!/^\d{2}:\d{2}$/.test(hora)) hora = '';
    var fin = String(t.fin || '').trim();
    if (!/^\d{2}:\d{2}$/.test(fin)) fin = '';
    if (fin && hora && fin <= hora) fin = '';
    var id = String(t.id || '').slice(0, 30);
    if (!id || usados[id]) id = nuevoIdTramoNL_(usados);
    usados[id] = true;
    return {
      id: id, dia: dia, hora: hora, fin: fin,
      etiqueta: (String(t.etiqueta || '').trim().slice(0, 40)) || 'Sin clase',
      color: colorValido_(t.color) ? t.color : '#6b7280',
      recreo: !!t.recreo,
      // «Permitir anotar»: el tramo admite una nota por día (refuerzos, coordinaciones…).
      anotable: !t.recreo && !!t.anotable
    };
  }

  function listarTramosNoLectivos_() {
    var json = propUsuario_(PROP_TRAMOS_NL);
    if (!json) return [];
    var v;
    try { v = JSON.parse(json); } catch (e) { v = null; }
    if (!Array.isArray(v)) return [];
    var usados = {}, ordenTipo = {}, n = 0;
    var lista = v.map(function (t) { return normalizarTramoNL_(t, usados); })
                 .filter(function (t) { return !!t; });
    // El orden de los TIPOS (etiquetas) es el que dejó el profe al reordenarlos
    // (orden de primera aparición en lo guardado); dentro de cada tipo, por día y hora.
    lista.forEach(function (t) { if (!(t.etiqueta in ordenTipo)) ordenTipo[t.etiqueta] = n++; });
    return lista.sort(function (a, b) {
              if (a.etiqueta !== b.etiqueta) return ordenTipo[a.etiqueta] - ordenTipo[b.etiqueta];
              if (a.dia !== b.dia) return a.dia - b.dia;
              return (a.hora || '99:99') < (b.hora || '99:99') ? -1
                : (a.hora || '99:99') > (b.hora || '99:99') ? 1 : 0;
            });
  }

  function guardarTramosNoLectivos_(lista) {
    var usados = {};
    var out = (Array.isArray(lista) ? lista : [])
      .map(function (t) { return normalizarTramoNL_(t, usados); })
      .filter(function (t) { return !!t; });
    var json = JSON.stringify(out);
    if (json.length > 8500) throw new Error('Hay demasiados tramos sin clase: quita alguno.');
    ponerPropUsuario_(PROP_TRAMOS_NL, json);
    return out;
  }

  // ---------- plantilla de acta POR tipo de reunión ----------
  /** Fija/quita el documento de plantilla de un tipo. Devuelve {plantillaId, plantillaNombre}. */
  function setPlantillaCat_(id, docId, nombre) {
    var encontrado = false;
    var lista = listarCategorias_().map(function (c) {
      if (c.id !== id) return c;
      encontrado = true;
      return { id: c.id, etq: c.etq, color: c.color, tipo: c.tipo,
               plantillaId: docId, plantillaNombre: nombre };
    });
    if (!encontrado) throw new Error('Ese tipo ya no existe.');
    guardarCats_(lista);
    return { plantillaId: docId, plantillaNombre: nombre };
  }

  function fijarPlantillaCat_(id, url) {
    var cat = catPorId_(id);
    if (!cat) throw new Error('Ese tipo ya no existe.');
    if (cat.tipo !== 'reunion') throw new Error('Solo las reuniones llevan acta.');
    var docId = idDeDoc_(url);
    if (!docId) throw new Error('No reconozco ese enlace. Pega la dirección completa del documento.');
    var doc;
    try { doc = DocumentApp.openById(docId); doc.getBody(); }
    catch (e) { throw new Error('No puedo abrir ese documento. ¿Es un documento de Google tuyo?'); }
    return setPlantillaCat_(id, docId, doc.getName());
  }

  function crearPlantillaCat_(id) {
    var cat = catPorId_(id);
    if (!cat) throw new Error('Ese tipo ya no existe.');
    if (cat.tipo !== 'reunion') throw new Error('Solo las reuniones llevan acta.');
    var doc = DocumentApp.create('Evaluanda — Plantilla de acta · ' + cat.etq);
    escribirPlantillaEditable_(doc.getBody());
    doc.saveAndClose();
    setPlantillaCat_(id, doc.getId(), doc.getName());
    return { url: doc.getUrl(), nombre: doc.getName() };
  }

  function quitarPlantillaCat_(id) {
    return setPlantillaCat_(id, '', '');
  }

  /**
   * HTML de la descripción → texto plano para el Doc.
   *
   * Las entidades se descodifican SIEMPRE, también cuando no hay etiquetas: el
   * editor produce «Lengua &amp; Literatura» sin ninguna etiqueta, y si se
   * saltara este paso el profe se encontraría el &amp; literal en el acta.
   */
  function textoPlano_(html) {
    var t = String(html || '');
    if (/<[a-z][\s\S]*>/i.test(t)) {
      // El <li> ya abre la viñeta; su cierre NO añade salto (si no, sale una
      // línea en blanco entre elemento y elemento).
      t = t.replace(/<li[^>]*>/gi, '\n• ')
        .replace(/<\/(p|div|h[1-6])>/gi, '\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, '');
    }
    return t.replace(/&nbsp;/g, ' ')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&')   // el último: si no, «&amp;lt;» se descodifica dos veces
      .replace(/\n{3,}/g, '\n\n').trim();
  }

  // ---------- unidades de planificación (por materia/área) ----------
  function hojaU_(ss) { return ss.getSheetByName(HOJAS.PLAN_UNIDADES); }

  function listarU_(ss, valores) {
    var datos = valores || hojaU_(ss).getDataRange().getValues();
    var out = [];
    for (var i = 1; i < datos.length; i++) {
      var f = datos[i];
      if (!f[0]) continue;
      out.push({ unidadId: f[0], area: f[1] || '', nombre: textoNombreCelda_(f[2]),
        orden: Number(f[3]) || 0, creado: f[4], curso: f[5] || '',
        cursoAcademico: f[6] || '', numero: numeroU_(f[7]) });
    }
    out.sort(function (a, b) { return a.orden - b.orden; });
    return out;
  }

  /**
   * Nombre de una unidad partido para compararla con otra: `k`, sin mayúsculas,
   * espacios de más ni el número escrito delante («U1 · », «UD01 -», «Tema 3:»,
   * «2. »…), y `n`, ese número (null si no lo lleva). En Clases el número va
   * aparte y mucha gente lo escribía en el nombre. Misma regla en cliente.html.
   */
  function partesNombreU_(x) {
    var s = String(x == null ? '' : x).trim().toLowerCase().replace(/\s+/g, ' ');
    var m = /^(?:(?:u|ud|uds|unidad|tema|t|sda|sa)\s*\.?\s*(\d{1,3})(?:\s*[·•.:)\-–—]\s*|\s+)|(\d{1,3})\s*[·•.:)\-–—]\s+)/.exec(s);
    return m ? { k: s.slice(m[0].length), n: Number(m[1] || m[2]) } : { k: s, n: null };
  }
  /** ¿Son la misma unidad? Mismo nombre sin el número; si los dos lo llevan, también el número. */
  function mismaUnidadU_(a, b) {
    var pa = partesNombreU_(a), pb = partesNombreU_(b);
    return !!pa.k && pa.k === pb.k && (pa.n == null || pb.n == null || pa.n === pb.n);
  }

  /** Número guardado de una unidad (col 8): 0-999 o null si no lo lleva. */
  function numeroU_(v) {
    if (v === '' || v == null) return null;
    var n = Math.floor(Number(v));
    return isNaN(n) || n < 0 || n > 999 ? null : n;
  }

  function crearU_(ss, nombre, area, curso, numero) {
    var n = String(nombre || '').trim().slice(0, 120);
    if (!n) throw new Error('Pon nombre a la unidad de planificación.');
    var a = String(area || '').trim(), c = String(curso || '').trim();
    // `curso` es el nivel (p. ej. «3º EP»); el año escolar va aparte (col 7) para
    // separar unidades de un curso académico de otro. Una unidad nace en el activo.
    // `numero` (col 8): el suyo mientras no esté en ninguna clase (allí manda el de la clase).
    var ca = Cursos.activo_(), num = numeroU_(numero);
    var id = Datos.nuevoId_('pu');
    var orden = Datos.siguienteOrden_(listarU_(ss));
    hojaU_(ss).appendRow(sinFormulas_([id, a, n, orden, new Date().toISOString(), c, ca, num == null ? '' : num]));
    return { unidadId: id, area: a, nombre: n, orden: orden, curso: c, cursoAcademico: ca, numero: num };
  }

  function editarU_(ss, unidadId, nombre, area, curso, numero) {
    var sh = hojaU_(ss);
    var fila = Datos.filaDeId_(sh, unidadId);
    if (fila < 0) throw new Error('Unidad de planificación no encontrada.');
    var n = String(nombre || '').trim().slice(0, 120);
    if (!n) throw new Error('Pon nombre a la unidad de planificación.');
    var a = String(area || '').trim(), c = String(curso || '').trim();
    sh.getRange(fila, 2, 1, 2).setValues([sinFormulas_([a, n])]); // col 2 = area, col 3 = nombre
    sh.getRange(fila, 6).setValue(sinFormula_(c)); // col 6 = curso
    var r = { unidadId: unidadId, area: a, nombre: n, curso: c };
    if (numero !== undefined) { r.numero = numeroU_(numero); sh.getRange(fila, 8).setValue(r.numero == null ? '' : r.numero); }
    return r;
  }

  /**
   * Número para una unidad de `area`+`curso`: el pedido (0-999) o, sin él, el
   * siguiente al mayor. Falla si ya lo usa otra unidad de esa materia y curso:
   * en el planificador (salvo `excluirId`) o en una de las
   * clases `evalIds` donde también se va a crear.
   */
  function numeroLibreU_(ss, area, curso, numero, excluirId, evalIds) {
    var a = String(area || '').trim(), c = String(curso || '').trim();
    var filasU = ss.getSheetByName(HOJAS.UNIDADES).getDataRange().getValues();
    var mias = numerarU_(ss, listarUCurso_(ss), null, filasU).filter(function (u) {
      return u.area === a && u.curso === c && u.unidadId !== excluirId && u.numero != null;
    });
    var ocupado = {};
    mias.forEach(function (u) { ocupado[u.numero] = '«' + u.nombre + '»'; });
    var evs = {};
    (evalIds || []).forEach(function (id) { evs[id] = 1; });
    for (var i = 1; i < filasU.length; i++) {
      if (filasU[i][0] && evs[filasU[i][1]]) ocupado[Number(filasU[i][3]) || 0] = '«' + textoNombreCelda_(filasU[i][2]) + '» (en tus clases)';
    }
    if (numero === '' || numero == null) {
      var max = 0;
      Object.keys(ocupado).forEach(function (k) { max = Math.max(max, Number(k)); });
      return Object.keys(ocupado).length ? max + 1 : 1;
    }
    var n = numeroU_(numero);
    if (n == null) throw new Error('El número va de 0 a 999.');
    if (ocupado[n]) throw new Error('El número ' + n + ' ya lo tiene ' + ocupado[n] + '. Elige otro.');
    return n;
  }

  // ---------- unidades de las clases → unidades de planificación ----------
  // Una unidad creada en una clase aparece en el planificador de su área + curso
  // (el mismo nombre en dos grupos del mismo nivel = UNA unidad). Solo en ese
  // sentido y nunca borra: el planificador puede tener sesiones en ella.
  var syncMemo_ = null; // por ejecución: clases y unidades de planificación leídas una vez
  /**
   * Asegura la unidad de planificación de una unidad de clase (curso activo).
   * Al renombrar (anterior), renombra la del planificador si ningún otro grupo
   * usa ya el nombre antiguo; si no, crea la nueva. Devuelve true si crea.
   */
  function sincronizarUClase_(ss, evalId, nombre, anterior) {
    // Una clase recién creada en esta misma ejecución aún no está en la memoria:
    // se relee (una vez por id; las que no existen se recuerdan en `falta`).
    if (!syncMemo_ || (!syncMemo_.evs[evalId] && !syncMemo_.falta[evalId])) {
      var evs = {};
      Evaluaciones.listar_(ss).forEach(function (e) { evs[e.evalId] = e; });
      syncMemo_ = { evs: evs, falta: (syncMemo_ && syncMemo_.falta) || {},
        us: (syncMemo_ && syncMemo_.us) || listarUCurso_(ss) };
      if (!evs[evalId]) syncMemo_.falta[evalId] = 1;
    }
    var ev = syncMemo_.evs[evalId], activo = Cursos.activo_();
    // Misma regla que Cursos.filtrar_: sin curso anotado = curso natural (no
    // «cualquiera»). Si no, las clases antiguas sin curso traían sus unidades
    // al planificador del curso activo.
    if (!ev || (ev.cursoAcademico || Cursos.actual_()) !== activo) return false;
    var area = ev.area || '', curso = ev.curso || '';
    var de = function (n) {
      return syncMemo_.us.filter(function (u) {
        return u.area === area && u.curso === curso && mismaUnidadU_(u.nombre, n);
      })[0];
    };
    if (!partesNombreU_(nombre).k || de(nombre)) return false;
    var vieja = anterior && de(anterior);
    if (vieja && !claseUsaNombre_(ss, area, curso, anterior)) {
      vieja.nombre = editarU_(ss, vieja.unidadId, nombre, area, curso).nombre;
      return false;
    }
    syncMemo_.us.push(crearU_(ss, nombre, area, curso));
    return true;
  }
  /** ¿Alguna clase del área + curso (curso activo) tiene una unidad con ese nombre? */
  function claseUsaNombre_(ss, area, curso, nombre) {
    var activo = Cursos.activo_();
    var filas = ss.getSheetByName(HOJAS.UNIDADES).getDataRange().getValues();
    return filas.some(function (f, i) {
      var ev = i && syncMemo_.evs[f[1]];
      return ev && (ev.area || '') === area && (ev.curso || '') === curso &&
        (ev.cursoAcademico || Cursos.actual_()) === activo && mismaUnidadU_(f[2], nombre);
    });
  }

  function eliminarU_(ss, unidadId) {
    desligarUnidad_(ss, unidadId); // las sesiones que la usaban quedan sin unidad
    var sh = hojaU_(ss);
    var fila = Datos.filaDeId_(sh, unidadId);
    if (fila >= 0) sh.deleteRow(fila);
    return { ok: true };
  }

  /**
   * Fusiona la unidad `origenId` en `destinoId`: sus sesiones pasan a la de
   * destino (que hereda su número si no tiene) y la de origen se borra.
   * Devuelve cuántas sesiones se movieron.
   */
  function fusionarU_(ss, origenId, destinoId) {
    if (!origenId || origenId === destinoId) throw new Error('Elige otra unidad con la que fusionarla.');
    var us = listarU_(ss), o = null, d = null;
    us.forEach(function (u) { if (u.unidadId === origenId) o = u; if (u.unidadId === destinoId) d = u; });
    if (!o || !d) throw new Error('Unidad de planificación no encontrada.');
    var n = desligarUnidad_(ss, origenId, destinoId);
    var shU = hojaU_(ss);
    if (d.numero == null && o.numero != null) shU.getRange(Datos.filaDeId_(shU, destinoId), 8).setValue(o.numero);
    var fO = Datos.filaDeId_(shU, origenId); // sus sesiones ya están en destino
    if (fO >= 0) shU.deleteRow(fO);
    return { sesiones: n };
  }

  /**
   * Cambia la columna unidadId (col 9) de las sesiones que apuntaban a la unidad
   * por `nueva` (vacía si no se da). Devuelve cuántas cambió.
   */
  function desligarUnidad_(ss, unidadId, nueva) {
    var sh = hoja_(ss);
    var n = Math.max(0, sh.getLastRow() - 1);
    if (!n) return 0;
    var rango = sh.getRange(2, 9, n, 1);
    var vals = rango.getValues();
    var cambiadas = 0;
    for (var i = 0; i < n; i++) {
      if (vals[i][0] === unidadId) { vals[i][0] = nueva || ''; cambiadas++; }
    }
    if (cambiadas) rango.setValues(vals);
    return cambiadas;
  }

  // ---------- plantillas de sesión (contenido de partida reutilizable) ----------
  // Una plantilla es contenido pedagógico "de partida" (descripción, criterios,
  // páginas, deberes) que se vuelca sobre una sesión al editarla, para no
  // empezar de cero cada vez (una plantilla de "Música", de "Lectura"…). NO
  // lleva fechas ni clases: eso es propio de cada sesión. (No confundir con la
  // plantilla de ACTA, que es un Doc de Google para las reuniones.)
  function hojaP_(ss) { return ss.getSheetByName(HOJAS.PLAN_PLANTILLAS); }

  function listarPlantSes_(ss, valores) {
    var datos = valores || hojaP_(ss).getDataRange().getValues();
    var out = [];
    for (var i = 1; i < datos.length; i++) {
      var f = datos[i];
      if (!f[0]) continue;
      out.push({ plantillaId: f[0], nombre: f[1] || '', descripcion: f[2] || '',
        criterios: parse_(f[3]), paginas: f[4] || '', deberes: f[5] || '',
        creado: f[6], orden: Number(f[7]) || 0 });
    }
    out.sort(function (a, b) { return a.orden - b.orden; });
    return out;
  }

  /** Normaliza el contenido de una plantilla (mismos topes que una sesión). */
  function normPlantSes_(payload) {
    var nombre = String((payload && payload.nombre) || '').trim().slice(0, 120);
    if (!nombre) throw new Error('Pon nombre a la plantilla.');
    return {
      nombre: nombre,
      descripcion: descripcion_(payload),
      criterios: codigos_(payload && payload.criterios),
      paginas: String((payload && payload.paginas) || '').slice(0, 200),
      deberes: String((payload && payload.deberes) || '').slice(0, 200)
    };
  }

  function crearPlantSes_(ss, payload) {
    var l = normPlantSes_(payload);
    var id = Datos.nuevoId_('pl');
    var orden = Datos.siguienteOrden_(listarPlantSes_(ss));
    hojaP_(ss).appendRow(sinFormulas_([id, l.nombre, l.descripcion, JSON.stringify(l.criterios),
      l.paginas, l.deberes, new Date().toISOString(), orden]));
    return { plantillaId: id, nombre: l.nombre, descripcion: l.descripcion,
      criterios: l.criterios, paginas: l.paginas, deberes: l.deberes, orden: orden };
  }

  function editarPlantSes_(ss, plantillaId, payload) {
    var sh = hojaP_(ss);
    var fila = Datos.filaDeId_(sh, plantillaId);
    if (fila < 0) throw new Error('Plantilla no encontrada.');
    var l = normPlantSes_(payload);
    // cols 2-6 = nombre, descripcion, criterios, paginas, deberes (no toca creado ni orden)
    sh.getRange(fila, 2, 1, 5).setValues([sinFormulas_([l.nombre, l.descripcion,
      JSON.stringify(l.criterios), l.paginas, l.deberes])]);
    return { plantillaId: plantillaId, nombre: l.nombre, descripcion: l.descripcion,
      criterios: l.criterios, paginas: l.paginas, deberes: l.deberes };
  }

  function eliminarPlantSes_(ss, plantillaId) {
    var sh = hojaP_(ss);
    var fila = Datos.filaDeId_(sh, plantillaId);
    if (fila >= 0) sh.deleteRow(fila);
    // Las clases que la tenían por defecto quedan sin plantilla (no apuntando a
    // una borrada, que ya no existe).
    var m = mapaPlantClases_(), cambiado = false;
    Object.keys(m).forEach(function (k) {
      if (m[k] === plantillaId) { delete m[k]; cambiado = true; }
    });
    if (cambiado) guardarMapaPlantClases_(m);
    return { ok: true };
  }

  // ---------- plantilla por defecto de cada clase (mapa en propiedades) ----------
  // {evalId: plantillaId}: al crear una sesión NUEVA desde el hueco de esa clase,
  // el cliente arranca con la descripción de esa plantilla ya volcada. Vive en las
  // propiedades del usuario (no en hoja): es un dato de preferencia, ligero, y se
  // lee en el arranque sin abrir el cuaderno.
  var PROP_PLANT_CLASES = 'plantillasClases';

  function mapaPlantClases_() {
    var json = propUsuario_(PROP_PLANT_CLASES);
    if (!json) return {};
    var v; try { v = JSON.parse(json); } catch (e) { v = null; }
    return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  }

  function guardarMapaPlantClases_(m) {
    ponerPropUsuario_(PROP_PLANT_CLASES, JSON.stringify(m || {}));
    return m || {};
  }

  function asignarPlantClase_(evalId, plantillaId) {
    var id = String(evalId || '').trim();
    if (!id) throw new Error('Falta la clase.');
    var m = mapaPlantClases_();
    var pl = String(plantillaId || '').trim();
    if (pl) m[id] = pl; else delete m[id];
    return guardarMapaPlantClases_(m);
  }

  /** Fecha en formato YYYY-MM-DD, o '' (asignada sin fecha aún). */
  function fechaValida_(v) {
    var s = String(v || '').trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
  }

  /** Lista de códigos de criterio: strings recortados, sin vacíos ni duplicados. */
  function codigos_(lista) {
    var out = [], vistos = {};
    (Array.isArray(lista) ? lista : []).forEach(function (c) {
      var cod = String(c || '').trim();
      if (cod && !vistos[cod]) { vistos[cod] = true; out.push(cod); }
    });
    return out;
  }

  function parse_(json) {
    if (!json) return [];
    try { var v = JSON.parse(json); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }

  return {
    listar_: listar_, crear_: crear_, crearVarias_: crearVarias_,
    editar_: editar_, fundir_: fundir_, rev_: rev_, tocar_: tocar_,
    reiniciarToque_: reiniciarToque_, toque_: function () { return toque_; },
    eliminar_: eliminar_, purgarClases_: purgarClases_, reponerAsigs_: reponerAsigs_,
    duplicar_: duplicar_, mover_: mover_, intercambiar_: intercambiar_,
    desplazar_: desplazar_, fijarFechas_: fijarFechas_,
    crearActa_: crearActa_, desvincularActa_: desvincularActa_,
    etiquetaCategoria_: etiquetaCategoria_, horaValida_: horaValida_,
    estadoPlantilla_: estadoPlantilla_, crearPlantilla_: crearPlantilla_,
    usarPlantilla_: usarPlantilla_, quitarPlantilla_: quitarPlantilla_,
    listarCategorias_: listarCategorias_, guardarCategoria_: guardarCategoria_,
    borrarCategoria_: borrarCategoria_, borrarSesionesDeCategoria_: borrarSesionesDeCategoria_,
    restaurarCategorias_: restaurarCategorias_,
    reordenarCategorias_: reordenarCategorias_,
    listarTramosNoLectivos_: listarTramosNoLectivos_, guardarTramosNoLectivos_: guardarTramosNoLectivos_,
    fijarPlantillaCat_: fijarPlantillaCat_, crearPlantillaCat_: crearPlantillaCat_,
    quitarPlantillaCat_: quitarPlantillaCat_,
    migrarProvisionales_: migrarProvisionales_, migrarCursos_: migrarCursos_,
    invalidarBackfillPlanner_: invalidarBackfillPlanner_,
    listarCurso_: listarCurso_, listarUCurso_: listarUCurso_, numerarU_: numerarU_, textoPlano_: textoPlano_,
    listarU_: listarU_, crearU_: crearU_, editarU_: editarU_, eliminarU_: eliminarU_,
    numeroLibreU_: numeroLibreU_, marcarEstado_: marcarEstado_, fusionarU_: fusionarU_,
    sincronizarUClase_: sincronizarUClase_,
    listarPlantSes_: listarPlantSes_, crearPlantSes_: crearPlantSes_,
    editarPlantSes_: editarPlantSes_, eliminarPlantSes_: eliminarPlantSes_,
    mapaPlantClases_: mapaPlantClases_, asignarPlantClase_: asignarPlantClase_,

    // Helpers de fechas reutilizados por la planificación compartida (volcado):
    horarioDeEval_: horarioDeEval_, siguienteFechaClase_: siguienteFechaClase_, capDia_: capDia_,
    festivosSet_: festivosSet_
  };
})();
