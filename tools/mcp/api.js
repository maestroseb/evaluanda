// ===========================================================================
// Capa de la API del conector de IA. Va DENTRO del paquete generado
// (construir.js), junto a los módulos reales de la app: aquí solo se decide qué
// se expone y se traduce entre el formato de la IA y el de la app. Toda la
// lógica (validar, numerar, adaptar criterios, rúbricas…) es la de la app.
//
// Reglas:
//   · NADA de alumnado ni calificaciones en ninguna respuesta. Algunos módulos
//     los leen por dentro (p. ej. Evaluaciones.obtener_ trae el grupo para
//     adaptar criterios a niveles y ACS); nunca salen de aquí.
//   · NO se borra nada. Tampoco por la puerta de atrás: editar es fundir los
//     cambios con lo que hay (un campo que no se envía se queda como está) y las
//     carpetas se crean o cambian, nunca se quitan.
// ===========================================================================

var ACCIONES_ = {
  /** Definición de las herramientas (la pide el servidor MCP al arrancar). */
  herramientas: function () { return { version: MCP_CONFIG_.funcional || '', herramientas: HERRAMIENTAS_ }; },
  ping: function (ss) {
    PropertiesService.getUserProperties().getProperty('cifKey'); // sin CIF_KEY, avisa ya al configurar
    return { app: 'Evaluanda', cuaderno: ss.getName(), version: MCP_CONFIG_.funcional || '' };
  },

  // ---- Clases y planificación ----
  listar_clases: function (ss) { return clasesVivas_(ss).map(claseSalida_); },
  listar_unidades: function (ss, d) {
    return Planner.numerarU_(ss, Planner.listarUCurso_(ss)).filter(function (u) {
      return (!d.area || u.area === d.area) && (!d.curso || u.curso === d.curso);
    }).map(function (u) {
      return { unidadId: u.unidadId, nombre: u.nombre, area: u.area || '', curso: u.curso || '', orden: Number(u.orden) || 0 };
    });
  },
  listar_sesiones: function (ss, d) {
    return Planner.listarCurso_(ss).filter(function (s) {
      return (s.tipo || 'clase') === 'clase' && (!d.unidadId || s.unidadId === d.unidadId);
    }).map(sesionSalida_);
  },
  crear_sesion: function (ss, d) { return sesionSalida_(crearSesion(sesionNueva_(ss, d.sesion || d))); }, // (2.x: envuelto)
  /**
   * Varias sesiones en UNA petición, en su orden. Cada una con las reglas de crear
   * una (salta días no lectivos, empuja las del día si está lleno): se validan
   * todas antes de crear ninguna.
   */
  crear_sesiones: function (ss, d) {
    var lista = Array.isArray(d.sesiones) ? d.sesiones : [];
    if (!lista.length) throw new Error('No hay sesiones que crear.');
    if (lista.length > 30) throw new Error('Como mucho 30 sesiones de una vez.');
    var ps = lista.map(function (x) { return sesionNueva_(ss, x); });
    return ps.map(function (p) { return sesionSalida_(crearSesion(p)); });
  },
  editar_sesion: function (ss, d) {
    var id = requerido_(d.sesionId, 'Falta el sesionId.');
    var base = Planner.listar_(ss).filter(function (s) { return s.sesionId === id; })[0];
    if (!base || (base.tipo || 'clase') !== 'clase') throw new Error('No encuentro esa sesión de clase (las reuniones y eventos se editan en la app).');
    var c = d.cambios || d, p = JSON.parse(JSON.stringify(base));
    if (c.titulo != null) p.titulo = texto_(c.titulo, 'El título no puede quedar vacío.');
    if (c.descripcion != null) {
      if (!Md_.editable(base.descripcion)) {
        // No debería pasar (todo el formato del editor tiene su Markdown): es la red
        // por si el editor empieza a guardar algo que aquí no se conoce.
        throw new Error('Esta descripción tiene un formato que la IA aún no sabe reescribir sin perderlo. ' +
          'Cámbiala desde la app.');
      }
      p.descripcion = Md_.aHtml(c.descripcion);
    }
    if (c.criterios != null) p.criterios = codigos_(c.criterios);
    if (c.unidadId != null) p.unidadId = existe_(ss, HOJAS.PLAN_UNIDADES, String(c.unidadId), 'unidad de planificación');
    if (c.fechas != null) p.asignaciones = fundirFechas_(ss, base.asignaciones, c.fechas);
    // Con «base», la app escribe solo lo que cambia (ver Planner.editar_).
    return sesionSalida_(editarSesion(base.sesionId, p, base));
  },
  listar_eventos: function (ss, d) {
    return Planner.listarCurso_(ss)
      .filter(function (s) { return (s.tipo || 'clase') !== 'clase' && s.tipo !== 'tramo'; })
      .map(function (s) {
        var a = (s.asignaciones || [])[0] || {};
        return { sesionId: s.sesionId, tipo: s.tipo, titulo: s.titulo, fecha: a.fecha || '', hora: a.hora || '' };
      })
      .filter(function (e) {
        return (!d.desde || (e.fecha && e.fecha >= d.desde)) && (!d.hasta || (e.fecha && e.fecha <= d.hasta));
      })
      .sort(function (a, b) { var x = a.fecha + a.hora, y = b.fecha + b.hora; return x < y ? -1 : x > y ? 1 : 0; });
  },

  // ---- Tareas del profe ----
  listar_tareas: function (ss, d) {
    return Tareas.listar_(ss).map(tareaSalida_).filter(function (t) {
      var f = t.vence || t.inicio;
      if (d.desde && (!f || f < d.desde)) return false;
      if (d.hasta && (!f || f > d.hasta)) return false;
      if (d.claseId && t.clases.indexOf(d.claseId) < 0) return false;
      return !(d.pendientes && t.hecha);
    }).sort(function (a, b) { var x = a.vence || '9', y = b.vence || '9'; return x < y ? -1 : x > y ? 1 : 0; });
  },
  crear_tarea: function (ss, d) {
    var t = d.tarea || d, ahora = new Date();
    var nueva = { id: 't_' + ahora.getTime().toString(36) + Math.random().toString(36).slice(2, 6),
      texto: texto_(t.texto, 'La tarea necesita un texto.'), hecha: false, orden: ahora.getTime(),
      inicio: fecha_(t.inicio, 'inicio') || Utilities.formatDate(ahora, Session.getScriptTimeZone(), 'yyyy-MM-dd'),
      fin: fecha_(t.vence, 'vencimiento'), claseId: clases_(ss, t.clases).join(','),
      sesionId: existe_(ss, HOJAS.PLANNER, String(t.sesionId || ''), 'sesión o reunión') };
    Tareas.guardar_(ss, nueva);
    return tareaSalida_(nueva);
  },
  editar_tarea: function (ss, d) {
    var id = String(requerido_(d.tareaId, 'Falta el tareaId.'));
    var t = Tareas.listar_(ss).filter(function (x) { return x.id === id; })[0], c = d.cambios || d;
    if (!t) throw new Error('No encuentro esa tarea.');
    if (c.texto != null) t.texto = texto_(c.texto, 'El texto no puede quedar vacío (las tareas se borran desde la app).');
    if (c.inicio != null) t.inicio = fecha_(c.inicio, 'inicio');
    if (c.vence != null) t.fin = fecha_(c.vence, 'vencimiento');
    if (c.clases != null) t.claseId = clases_(ss, c.clases).join(',');
    if (c.sesionId != null) t.sesionId = existe_(ss, HOJAS.PLANNER, String(c.sesionId), 'sesión o reunión');
    if (c.hecha != null) t.hecha = !!c.hecha;
    Tareas.guardar_(ss, t);
    return tareaSalida_(t);
  },

  // ---- Unidades de evaluación (las del cuaderno, con sus actividades) ----
  listar_unidades_clase: function (ss, d) {
    var cuenta = Actividades.idsPorUnidad_(ss); // sin construir cada actividad (ni las de cálculo)
    return Unidades.listar_(ss, claseId_(ss, d.claseId)).map(function (u) {
      return { unidadId: u.unidadId, nombre: u.nombre, numero: Number(u.orden) || 0,
        carpetas: u.carpetas.map(carpetaSalida_), actividades: (cuenta[u.unidadId] || []).length };
    });
  },
  ver_unidad: function (ss, d) {
    var u = unidad_(ss, d.unidadId), ev = Evaluaciones.obtener_(ss, u.evalId);
    var acts = Actividades.listar_(ss, u.unidadId), ids = {};
    acts.forEach(function (a) { if (a.rubricaId) ids[a.rubricaId] = true; });
    var rubs = Rubricas.porIds_(ss, ids), usados = {};
    acts.forEach(function (a) { (a.criterios || []).forEach(function (c) { usados[c] = true; }); });
    var crits = criteriosClase_(ss, ev);
    return {
      unidadId: u.unidadId, nombre: u.nombre, numero: Number(u.orden) || 0, clase: claseSalida_(ev),
      carpetas: u.carpetas.map(carpetaSalida_), actividades: acts.map(actividadSalida_),
      rubricas: Object.keys(rubs).map(function (id) { return { rubricaId: id, nombre: rubs[id].nombre }; }),
      // Cobertura: los criterios de la clase que esta unidad aún no recoge.
      criteriosSinActividad: crits.filter(function (c) { return !usados[c.codigo]; }).map(function (c) { return c.codigo; })
    };
  },
  cobertura_criterios: function (ss, d) {
    var ev = clase_(ss, d.claseId), uds = Unidades.listar_(ss, ev.evalId), todas = Actividades.porUnidad_(ss), uso = {};
    uds.forEach(function (u) {
      (todas[u.unidadId] || []).forEach(function (a) {
        (a.criterios || []).forEach(function (c) {
          (uso[c] = uso[c] || []).push({ unidad: u.nombre, unidadId: u.unidadId, actividad: a.nombre });
        });
      });
    });
    return criteriosClase_(ss, ev).map(function (c) {
      return { codigo: c.codigo, texto: c.texto, actividades: uso[c.codigo] || [] };
    });
  },
  crear_unidad: function (ss, d) {
    var u = crearUnidad(claseId_(ss, d.claseId), texto_(d.nombre, 'Falta el nombre de la unidad.'),
      d.numero == null ? '' : d.numero);
    return { unidadId: u.unidadId, nombre: u.nombre, numero: u.orden, desplazadas: u.desplazadas };
  },
  editar_unidad: function (ss, d) {
    var u = unidad_(ss, d.unidadId);
    var r = editarUnidad(u.unidadId, d.nombre == null ? u.nombre : texto_(d.nombre, 'El nombre no puede quedar vacío.'),
      d.numero == null ? '' : d.numero);
    return { unidadId: u.unidadId, numero: r.orden, desplazadas: r.desplazadas };
  },
  clonar_unidad: function (ss, d) {
    var u = unidad_(ss, d.unidadId);
    var destinos = listaIds_(d.claseIds);
    if (!destinos.length) {
      var n = clonarUnidad(u.unidadId);
      return { unidadId: n.unidadId, nombre: n.nombre, claseId: n.evalId };
    }
    var r = clonarUnidadEnClases(u.unidadId, destinos.map(function (id) { return claseId_(ss, id); }));
    return { clases: r.clases.map(function (c) { return { claseId: c.evalId, unidad: c.unidad }; }),
      criteriosAdaptados: r.remapeados, criteriosSinEquivalente: r.sinMapear,
      otraMateria: r.areaDistinta, otraEtapa: r.otraEtapa };
  },

  // ---- Carpetas de columnas (se crean y se cambian; quitarlas, desde la app) ----
  crear_carpeta: function (ss, d) {
    var u = unidad_(ss, d.unidadId), c = { id: 'cp_' + Utilities.getUuid().slice(0, 8) };
    fundirCarpeta_(c, d);
    if (!c.nombre) throw new Error('La carpeta necesita un nombre.');
    var asignar = {};
    listaIds_(d.actividadIds).forEach(function (id) { asignar[id] = c.id; });
    return guardarCarpetasUnidad(u.unidadId, u.carpetas.concat([c]), asignar, null).map(carpetaSalida_);
  },
  editar_carpeta: function (ss, d) {
    var u = unidad_(ss, d.unidadId), c = u.carpetas.filter(function (x) { return x.id === d.carpetaId; })[0];
    if (!c) throw new Error('No encuentro esa carpeta en la unidad.');
    fundirCarpeta_(c, d);
    return guardarCarpetasUnidad(u.unidadId, u.carpetas, {}, null).map(carpetaSalida_);
  },
  mover_a_carpeta: function (ss, d) {
    var u = unidad_(ss, d.unidadId), id = String(d.carpetaId || '');
    if (id && !u.carpetas.some(function (c) { return c.id === id; })) throw new Error('No encuentro esa carpeta en la unidad.');
    var asignar = {};
    listaIds_(d.actividadIds).forEach(function (a) { asignar[a] = id; });
    guardarCarpetasUnidad(u.unidadId, u.carpetas, asignar, null);
    return Actividades.listar_(ss, u.unidadId).map(actividadSalida_);
  },

  // ---- Actividades (columnas de la rejilla) ----
  crear_actividades: function (ss, d) {
    var u = unidad_(ss, d.unidadId), lista = d.actividades || [];
    if (!lista.length) throw new Error('No hay actividades que crear.');
    if (lista.length > 40) throw new Error('Como mucho 40 actividades de una vez.');
    var ps = lista.map(function (a) { return comprobarActividad_(ss, u, actividadEntrada_({}, a)); });
    return crearActividades(u.unidadId, ps).map(actividadSalida_);
  },
  editar_actividad: function (ss, d) {
    // El actividadId de fuera manda: un «actividadId» dentro de los cambios no cambia de actividad.
    return ACCIONES_.editar_actividades(ss, { cambios: [Object.assign({}, d.cambios || d, { actividadId: d.actividadId })] })[0];
  },
  /**
   * Varias actividades (de una o varias unidades) en UNA petición: se leen todas
   * las actividades una vez y se comprueban TODOS los cambios antes de escribir
   * ninguno (un error no deja la mitad hecha).
   */
  editar_actividades: function (ss, d) {
    var lista = Array.isArray(d.cambios) ? d.cambios : [];
    if (!lista.length) throw new Error('No hay cambios.');
    if (lista.length > 60) throw new Error('Como mucho 60 actividades de una vez.');
    var porId = {}, uds = {}, notas = {};
    var todas = Actividades.porUnidad_(ss);
    Object.keys(todas).forEach(function (u) { todas[u].forEach(function (a) { porId[a.actividadId] = a; }); });
    var vistas = {};
    var hechos = lista.map(function (c) {
      var a = porId[requerido_(c.actividadId, 'Falta el actividadId (de ver_unidad).')];
      if (vistas[c.actividadId]) throw new Error('La actividad ' + c.actividadId + ' viene dos veces: junta sus cambios en uno.');
      vistas[c.actividadId] = true;
      if (!a) throw new Error('No encuentro la actividad ' + c.actividadId + '.');
      if (c.tipo != null && c.tipo !== a.tipo) {
        throw new Error('El tipo de una actividad se cambia desde la app (afecta a las notas que ya tenga): ' + a.nombre + '.');
      }
      // Cambiar la nota por criterio de una columna CON notas reescribe el bloque de
      // notas de su unidad (reparte la nota única entre los criterios): si a la vez
      // se está poniendo notas en la app, alguna se perdería. Sin notas, no hay riesgo.
      if (c.notaPorCriterio != null && !!c.notaPorCriterio !== !!a.desglose && conNotas_(ss, a, notas)) {
        throw new Error('«' + a.nombre + '» ya tiene notas: su nota por criterio se cambia desde la app (reparte las notas puestas).');
      }
      var u = uds[a.unidadId] || (uds[a.unidadId] = unidad_(ss, a.unidadId));
      var p = comprobarActividad_(ss, u, actividadEntrada_(a, c));
      Actividades.validar_(p); // la misma validación que al guardar (y normaliza p): un error aquí no deja nada hecho
      return { a: a, p: p };
    });
    // Un solo bloqueo para todo el lote (los de dentro son reentrantes: no esperan).
    return conLockUsuario_(function () {
      return hechos.map(function (h) {
        editarActividad(h.a.actividadId, h.p);
        h.p.actividadId = h.a.actividadId;
        if (!h.p.saberes) h.p.saberes = h.a.saberes;
        return actividadSalida_(h.p);
      });
    }, 'La rejilla');
  },
  duplicar_actividad: function (ss, d) {
    return actividadSalida_(duplicarActividad(actividad_(ss, d.actividadId).actividadId, d.nombre || null));
  },
  copiar_actividad: function (ss, d) {
    var r = copiarActividadAUnidad(actividad_(ss, d.actividadId).actividadId, unidad_(ss, d.unidadId).unidadId, d.nombre || null);
    return { actividad: actividadSalida_(r.actividad), unidadId: r.unidadId, criteriosAdaptados: r.remapeados,
      criteriosSinEquivalente: r.sinMapear, otraMateria: r.areaDistinta, otraEtapa: r.otraEtapa };
  },
  reordenar_actividades: function (ss, d) {
    var u = unidad_(ss, d.unidadId), ids = listaIds_(d.actividadIds), hay = {};
    Actividades.listar_(ss, u.unidadId).forEach(function (a) { hay[a.actividadId] = true; });
    if (ids.length !== Object.keys(hay).length || ids.some(function (id) { return !hay[id]; })) {
      throw new Error('Pasa TODAS las actividades de la unidad, en el orden nuevo (ver_unidad).');
    }
    reordenarActividades(u.unidadId, ids);
    return Actividades.listar_(ss, u.unidadId).map(actividadSalida_);
  },

  // ---- Rúbricas (banco del profe) ----
  listar_rubricas: function (ss) {
    return Rubricas.listar_(ss).map(function (r) {
      return { rubricaId: r.rubricaId, nombre: r.nombre, indicadores: r.indicadores.length,
        niveles: r.niveles.map(function (n) { return n.etiqueta + ' (' + n.valor + ')'; }), columnasQueLaUsan: r.columnas.length };
    });
  },
  ver_rubrica: function (ss, d) { return rubricaSalida_(Rubricas.obtener_(ss, requerido_(d.rubricaId, 'Falta el rubricaId.'))); },
  crear_rubrica: function (ss, d) { return rubricaSalida_(crearRubrica(rubricaEntrada_({}, d.rubrica || d))); },
  editar_rubrica: function (ss, d) {
    var r = Rubricas.obtener_(ss, requerido_(d.rubricaId, 'Falta el rubricaId.'));
    return rubricaSalida_(editarRubrica(r.rubricaId, rubricaEntrada_(r, d.cambios || d)));
  },
  duplicar_rubrica: function (ss, d) { return rubricaSalida_(duplicarRubrica(requerido_(d.rubricaId, 'Falta el rubricaId.'))); },

  // ---- Currículo ----
  criterios_clase: function (ss, d) {
    return criteriosClase_(ss, clase_(ss, d.claseId)).map(function (c) {
      return { codigo: c.codigo, texto: c.texto, curso: c.curso, area: c.area };
    });
  },
  saberes_criterios: function (ss, d) { return getSaberesCriterios(codigos_(d.criterios)); }
};

// ---------------------------------------------------------------------------
// Herramientas MCP: su definición vive AQUÍ, con las acciones, y el servidor de
// cada profe la pide al arrancar (acción «herramientas»). Así una herramienta
// nueva llega con el código de la API, sin actualizar el servidor. Esquemas JSON
// (los del protocolo MCP); los argumentos llegan planos a cada acción.
// ---------------------------------------------------------------------------

var HERRAMIENTAS_ = (function () {
  function txt(d) { return { type: 'string', description: d }; }
  function num(d, min, max) { var o = { type: 'number', description: d }; if (min != null) o.minimum = min; if (max != null) o.maximum = max; return o; }
  function int(d, min, max) { var o = num(d, min, max); o.type = 'integer'; return o; }
  function bool(d) { return { type: 'boolean', description: d }; }
  function lista(items, d) { return { type: 'array', items: items, description: d }; }
  function ids(d) { return lista({ type: 'string' }, d); }
  function obj(props, req, d) { var o = { type: 'object', properties: props }; if (req && req.length) o.required = req; if (d) o.description = d; return o; }
  function una(v, d) { return { type: 'string', enum: v, description: d }; }
  var CONFIRMA = 'Escribe en el cuaderno real del profesor: enséñale antes lo que vas a hacer y espera su sí. ';
  var NO_BORRA = 'No existe borrar a propósito: eso se hace desde la app. ';
  var FORMATO = 'La descripción va en Markdown (listar_sesiones la da igual): **negrita**, *cursiva*, <u>subrayado</u>, ' +
    '~~tachado~~, ==resaltado==, # / ## / ### títulos, listas «- » o «1. » (2 espacios de sangría para sublistas), ' +
    'casillas «- [ ] » / «- [x] », enlaces [texto](url) y URLs sueltas, imágenes ![](https://…), ![](drive:ID) o ' +
    '![](youtube:ID) con {w=300} detrás para el ancho, y una línea solo con <br> para una línea en blanco. Línea vacía ' +
    'entre párrafos. Al editar, parte de la descripción que da listar_sesiones y conserva lo que no cambies.';
  var FECHAS = lista(obj({ claseId: txt('De listar_clases'), fecha: txt('AAAA-MM-DD') }, ['claseId', 'fecha']));
  var TAREA = { vence: txt('Día en que vence, AAAA-MM-DD ("" la deja sin fecha)'),
    inicio: txt('Desde cuándo se muestra, AAAA-MM-DD (por defecto, hoy)'),
    clases: ids('claseId de listar_clases ([] = ninguna)'), sesionId: txt('Sesión, reunión o evento al que va ligada ("" = ninguno)') };
  var CARPETA = { color: txt('Color #rrggbb'),
    criterios: ids('Criterios de la carpeta (carpeta-instrumento); vacía = solo agrupa'),
    calculo: una(['media', 'suma', 'max', 'min', 'ponderada'], 'Cómo resume sus columnas (por defecto, media)') };
  var TIPO = una(['items', 'nota', 'check', 'contador', 'escala', 'escalaInf', 'escalaBRM', 'texto', 'rubrica'],
    'items: N ítems (nota = conseguidos/N·10); nota: 0-10; check: sí/no; contador: veces; escala: 1-5; escalaInf: de Infantil; ' +
    'escalaBRM: bien/regular/mal; texto: observación (no puntúa); rubrica: con una rúbrica del banco');
  var ACT = { nombre: txt('Nombre'), criterios: ids('Códigos de criterios_clase (vacío = informativa)'),
    saberes: ids('Saberes básicos (de saberes_criterios)'), numItems: num('Nº de ítems (items, obligatorio) o máximo (contador)'),
    peso: num('Peso en la nota (1 = normal; 0 = no cuenta)', 0), fecha: txt('AAAA-MM-DD ("" = sin fecha)'),
    carpetaId: txt('Carpeta de la unidad (de ver_unidad)'), color: txt('Color #rrggbb de la columna'),
    notaPorCriterio: bool('Nota distinta por criterio (con 2 o más criterios)'), rubricaId: txt('Rúbrica del banco (tipo rubrica)'),
    criterioPorIndicador: ids('Tipo rubrica: un criterio por indicador, en su orden') };
  var NIVELES = lista(obj({ etiqueta: txt('Nombre del nivel'), valor: num('Nota 0-10 del nivel') }, ['etiqueta', 'valor']),
    'La escala, de menos a más (mínimo 2)');
  var INDICADORES = lista(obj({ texto: txt('Qué se valora'), peso: num('Peso en % (por defecto, reparto igual que suma 100)', 0),
    descriptores: ids('Descripción de cada nivel, en el orden de los niveles') }, ['texto']));
  function con(extra, base) { var o = {}; Object.keys(base).forEach(function (k) { o[k] = base[k]; }); Object.keys(extra).forEach(function (k) { o[k] = extra[k]; }); return o; }
  function h(name, title, description, props, req) { return { name: name, title: title, description: description, inputSchema: obj(props || {}, req) }; }
  return [
    h('listar_clases', 'Listar clases', 'Las clases del profesor en el curso activo: materia, curso, grupo y horario semanal. ' +
      'El claseId es el que se usa en el resto de herramientas.'),
    h('listar_unidades', 'Listar unidades de planificación', 'Unidades del PLANIFICADOR (contenedor de las sesiones). Las de ' +
      'evaluación de una clase, con sus actividades, son otra cosa: listar_unidades_clase.',
      { area: txt('Materia, p. ej. "Ciencias de la Naturaleza"'), curso: txt('Curso, p. ej. "5º Primaria"') }),
    h('listar_sesiones', 'Listar sesiones', 'Sesiones de clase planificadas, en su orden; con unidadId, solo las de esa unidad ' +
      'de planificación. Úsalo SIEMPRE antes de proponer cambios. Las descripciones llegan en Markdown.',
      { unidadId: txt('Unidad de planificación (de listar_unidades)') }),
    h('crear_sesion', 'Crear una sesión', 'Crea una sesión de clase (si su día ya está lleno, la app empuja las siguientes). ' +
      CONFIRMA + FORMATO, { titulo: txt('Título'), descripcion: txt('Desarrollo, en Markdown'), criterios: ids('Códigos de criterios_clase'),
      unidadId: txt('Unidad de planificación'), fechas: con({ description: 'En qué clases y qué día se dará' }, FECHAS) }, ['titulo']),
    h('crear_sesiones', 'Crear varias sesiones', 'Crea varias sesiones de clase de una vez (máximo 30), en el orden dado: ' +
      'mejor que crear_sesion una a una para planificar una unidad. Mismas reglas y formato que crear_sesion. Si alguna no ' +
      'vale (título, fechas), no se crea ninguna; si fallara Google a mitad, quedan las anteriores: revisa con listar_sesiones ' +
      'antes de repetir. ' + CONFIRMA + FORMATO,
      { sesiones: lista(obj({ titulo: txt('Título'), descripcion: txt('Desarrollo, en Markdown'), criterios: ids('Códigos de criterios_clase'),
        unidadId: txt('Unidad de planificación'), fechas: con({ description: 'En qué clases y qué día se dará' }, FECHAS) }, ['titulo']),
        'Las sesiones, en orden') }, ['sesiones']),
    h('editar_sesion', 'Editar una sesión', 'Cambia una sesión de clase: solo los campos que envíes. (Si listar_sesiones dijera ' +
      'descripcionEditable: false, su descripción no se puede cambiar desde aquí.) ' + NO_BORRA + FORMATO,
      { sesionId: txt('De listar_sesiones'), titulo: txt('Título'), descripcion: txt('En Markdown'), criterios: ids('Códigos'),
        unidadId: txt('Unidad de planificación'), fechas: con({ description: 'Fecha de esas clases (o las añade); las demás se quedan ' +
        'como están. Quitar una clase de la sesión, desde la app' }, FECHAS) }, ['sesionId']),
    h('listar_eventos', 'Listar reuniones y eventos', 'Reuniones, eventos y avisos con su fecha y hora; su sesionId sirve para ' +
      'ligarles una tarea.', { desde: txt('AAAA-MM-DD'), hasta: txt('AAAA-MM-DD') }),
    h('listar_tareas', 'Listar tareas', 'Tareas del profesor (pendientes con vencimiento, clases y sesión o reunión opcionales).',
      { desde: txt('Vencen (o empiezan) desde este día, AAAA-MM-DD'), hasta: txt('…hasta este día'),
        claseId: txt('Solo las de esta clase'), pendientes: bool('true = solo las no hechas') }),
    h('crear_tarea', 'Crear una tarea', 'Apunta una tarea. ' + CONFIRMA, con({ texto: txt('Qué hay que hacer (máx. 300 caracteres)') }, TAREA), ['texto']),
    h('editar_tarea', 'Editar una tarea', 'Cambia texto, fechas, clases, sesión/reunión o si está hecha: solo lo que envíes. ' + NO_BORRA,
      con({ tareaId: txt('De listar_tareas'), texto: txt('Texto'), hecha: bool('Hecha') }, TAREA), ['tareaId']),
    h('criterios_clase', 'Criterios de una clase', 'Criterios de evaluación de la clase (su curso y materia; en clases mixtas o con ' +
      'ACS, los de todos sus niveles, y los criterios propios del profe). Usa SOLO estos códigos: no inventes.',
      { claseId: txt('De listar_clases') }, ['claseId']),
    h('saberes_criterios', 'Saberes básicos de unos criterios', 'Saberes básicos (y contenidos) que concretan unos criterios: ' +
      'los códigos que admite «saberes» en una actividad.', { criterios: ids('Códigos de criterio') }, ['criterios']),
    h('listar_unidades_clase', 'Unidades de una clase', 'Unidades de evaluación de una clase (las del cuaderno), con su número, ' +
      'carpetas y nº de actividades.', { claseId: txt('De listar_clases') }, ['claseId']),
    h('ver_unidad', 'Ver una unidad', 'Una unidad de evaluación completa: actividades (tipo, criterios, saberes, peso, carpeta, ' +
      'rúbrica…), carpetas, rúbricas que usa y criterios de la clase que aún no recoge. Sin alumnado ni notas.',
      { unidadId: txt('De listar_unidades_clase') }, ['unidadId']),
    h('cobertura_criterios', 'Cobertura de criterios de una clase', 'Cada criterio de la clase con las actividades (y unidades) ' +
      'que lo evalúan: para ver qué falta o qué se repite.', { claseId: txt('De listar_clases') }, ['claseId']),
    h('crear_unidad', 'Crear una unidad', 'Crea una unidad de evaluación en una clase. ' + CONFIRMA,
      { claseId: txt('De listar_clases'), nombre: txt('Nombre'), numero: int('Su número (UD 3…; 0 = evaluación inicial). Si ya lo ' +
        'tiene otra, esa y las consecutivas suben uno. Sin él, va la última.', 0, 999) }, ['claseId', 'nombre']),
    h('editar_unidad', 'Editar una unidad', 'Cambia el nombre o el número de una unidad. ' + NO_BORRA,
      { unidadId: txt('De listar_unidades_clase'), nombre: txt('Nombre'), numero: int('Nuevo número (desplaza como al crear)', 0, 999) }, ['unidadId']),
    h('clonar_unidad', 'Clonar una unidad', 'Copia una unidad con sus actividades, carpetas y rúbricas (nunca notas). Sin claseIds, ' +
      'en su clase («(copia)»); con claseIds, en esas clases, adaptando los criterios a su nivel (4.5.1 → 6.5.1; sin equivalente, ' +
      'la actividad queda sin ese criterio). En varias clases puede tardar: si da error de tiempo, mira con ' +
      'listar_unidades_clase si ya se hizo ANTES de repetirlo. ' + CONFIRMA,
      { unidadId: txt('De listar_unidades_clase'), claseIds: ids('Clases de destino (de listar_clases)') }, ['unidadId']),
    h('crear_carpeta', 'Crear una carpeta de columnas', 'Agrupa columnas (actividades) de una unidad en una carpeta. ' + CONFIRMA,
      con({ unidadId: txt('De listar_unidades_clase'), nombre: txt('Nombre (máx. 40)'), actividadIds: ids('Actividades que entran ya') }, CARPETA),
      ['unidadId', 'nombre']),
    h('editar_carpeta', 'Editar una carpeta', 'Cambia nombre, color, criterios o cálculo. ' + NO_BORRA,
      con({ unidadId: txt('De listar_unidades_clase'), carpetaId: txt('De ver_unidad'), nombre: txt('Nombre') }, CARPETA), ['unidadId', 'carpetaId']),
    h('mover_a_carpeta', 'Mover actividades a una carpeta', 'Mete actividades en una carpeta de su unidad, o las saca (carpetaId "").',
      { unidadId: txt('De listar_unidades_clase'), carpetaId: txt('De ver_unidad ("" = fuera de carpeta)'), actividadIds: ids('Actividades') },
      ['unidadId', 'carpetaId', 'actividadIds']),
    h('crear_actividades', 'Crear actividades', 'Crea una o varias actividades (columnas de evaluación) en una unidad, al final y ' +
      'en el orden dado. ' + CONFIRMA, { unidadId: txt('De listar_unidades_clase'),
      actividades: lista(obj(con({ tipo: TIPO }, ACT), ['nombre', 'tipo']), 'Máximo 40') }, ['unidadId', 'actividades']),
    h('editar_actividad', 'Editar una actividad', 'Cambia una actividad: solo los campos que envíes. El tipo no (se cambia en la app), ' +
      'ni la nota por criterio si ya tiene notas. ' + NO_BORRA, con({ actividadId: txt('De ver_unidad') }, ACT), ['actividadId']),
    h('editar_actividades', 'Editar varias actividades', 'Cambia varias actividades de una vez (máximo 60; de una o varias ' +
      'unidades): mejor que editar_actividad una a una. Cada cambio, solo los campos que envíes; si alguno no vale, no se ' +
      'aplica ninguno. Mismas reglas que editar_actividad. ' + NO_BORRA,
      { cambios: lista(obj(con({ actividadId: txt('De ver_unidad') }, ACT), ['actividadId']), 'Un objeto por actividad') }, ['cambios']),
    h('duplicar_actividad', 'Duplicar una actividad', 'Copia una actividad en su misma unidad (sin notas).',
      { actividadId: txt('De ver_unidad'), nombre: txt('Nombre de la copia (por defecto, «… (copia)»)') }, ['actividadId']),
    h('copiar_actividad', 'Copiar una actividad a otra unidad', 'Copia una actividad (sin notas) a otra unidad, también de otra ' +
      'clase (adapta los criterios a su nivel).', { actividadId: txt('De ver_unidad'), unidadId: txt('Unidad de destino'), nombre: txt('Nombre') },
      ['actividadId', 'unidadId']),
    h('reordenar_actividades', 'Reordenar actividades', 'Cambia el orden de las columnas de una unidad: pasa TODAS sus actividades ' +
      'en el orden nuevo.', { unidadId: txt('De listar_unidades_clase'), actividadIds: ids('Todas, en el orden nuevo') }, ['unidadId', 'actividadIds']),
    h('listar_rubricas', 'Listar rúbricas', 'El banco de rúbricas del profesor (resumen; ver_rubrica para el detalle).'),
    h('ver_rubrica', 'Ver una rúbrica', 'Una rúbrica completa: niveles, indicadores y sus descriptores.', { rubricaId: txt('De listar_rubricas') }, ['rubricaId']),
    h('crear_rubrica', 'Crear una rúbrica', 'Añade una rúbrica al banco. Para usarla, crea o edita una actividad de tipo rubrica con ' +
      'su rubricaId. ' + CONFIRMA, { nombre: txt('Nombre'), niveles: NIVELES, indicadores: INDICADORES,
      criterios: ids('Criterios de la rúbrica completa (opcional)') }, ['nombre', 'niveles', 'indicadores']),
    h('editar_rubrica', 'Editar una rúbrica', 'Cambia una rúbrica: solo lo que envíes (indicadores y niveles se sustituyen enteros). ' +
      'Si ya se usa, cambia también cómo puntúa en esas columnas: avísalo. ' + NO_BORRA, { rubricaId: txt('De listar_rubricas'),
      nombre: txt('Nombre'), niveles: NIVELES, indicadores: INDICADORES, criterios: ids('Criterios') }, ['rubricaId']),
    h('duplicar_rubrica', 'Duplicar una rúbrica', 'Copia una rúbrica del banco («… (copia)»), para variarla.',
      { rubricaId: txt('De listar_rubricas') }, ['rubricaId'])
  ];
})();

// ---------------------------------------------------------------------------
// Entrada HTTP
// ---------------------------------------------------------------------------

function doPost_(e) {
  try {
    var token = String(PROPS_REALES_.getScriptProperties().getProperty('API_TOKEN') || '');
    if (token.length < 16) throw new Error('Falta API_TOKEN en las propiedades del script de la API, o es demasiado corto (mínimo 16 caracteres; mejor 32 o más).');
    var d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!iguales_(String(d.token || ''), token)) return json_({ ok: false, error: 'token' });
    if (!MCP_CONFIG_.cuadernoId) throw new Error('Este código no trae tu cuaderno: descárgalo desde la app (Ajustes › Conector de IA).');
    if (!ACCIONES_.hasOwnProperty(d.accion)) {
      throw new Error('Acción desconocida: ' + d.accion + '. Descarga el código de la API de nuevo desde la app ' +
        '(Ajustes › Conector de IA) y pégalo en tu proyecto: el servidor MCP es más nuevo.');
    }
    // La lista de herramientas no necesita el cuaderno: el servidor la pide al arrancar.
    if (d.accion === 'herramientas') return json_({ ok: true, datos: ACCIONES_.herramientas() });
    var ss = abrirCuaderno_(), meta = meta_(ss);
    anotarApi_(ss, meta, esquemaCompatible_(ss, meta));
    Datos.filaAFila_(true); // la app puede escribir a la vez (otro bloqueo): altas con appendRow
    // Curso activo: el que la app apunta en el cuaderno al cambiarlo (Cursos.fijar_);
    // sin él, el del calendario (como la app sin curso elegido).
    if (meta.cursoActivo) ponerPropUsuario_('cursoActivo', meta.cursoActivo); // (también al memo de propiedades)
    return json_({ ok: true, datos: ACCIONES_[d.accion](ss, d) });
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

function doGet_() {
  return HtmlService.createHtmlOutput(
    '<meta charset="utf-8"><body style="font-family:system-ui;padding:24px">' +
    '<h2>Evaluanda — API</h2><p>El despliegue funciona (versión ' + (MCP_CONFIG_.funcional || '?') +
    '). Esta API solo responde a peticiones POST con token.</p></body>');
}

/**
 * ¿Puede este código trabajar con el cuaderno? Es una copia de los módulos de una
 * versión de la app, y el cuaderno puede ir por otra. Las migraciones de la app
 * solo AÑADEN pestañas y columnas al final (Datos.asegurarColumnas_) y los módulos
 * leen y escriben por posición; lo que no es aditivo lo marca CONFIG.MCP_COMPAT
 * (la app lo apunta en _meta). Así:
 *   · MCP_COMPAT del cuaderno mayor que el de este código: 'roto' (código nuevo);
 *   · cuaderno de un esquema ANTERIOR al de este código al que le faltan columnas
 *     (no se ha abierto la app desde que se actualizó): 'viejo' (abrir la app);
 *   · cabecera distinta en la posición esperada, o le falta algo siendo de un
 *     esquema igual o más nuevo: 'roto';
 *   · el resto (columnas de más): 'ok'.
 * Con el mismo esquema no hay nada que mirar. Si no, se miran las cabeceras una
 * vez por cuaderno, versión de esquema y de código (queda apuntado en las
 * propiedades de este proyecto; 'viejo' no se apunta: se arregla abriendo la app).
 */
function esquemaCompatible_(ss, meta) {
  var v = meta.esquemaVersion || '';
  if (Number(meta.mcpCompat || 0) > CONFIG.MCP_COMPAT) return noCompatible_(ss, meta, 'roto');
  if (!v || v === String(CONFIG.ESQUEMA_VERSION)) return 'ok';
  var props = PROPS_REALES_.getScriptProperties(), clave = MCP_CONFIG_.cuadernoId + ':' + MCP_CONFIG_.version + ':' + v;
  var hecho = props.getProperty('compatEsquema'), res;
  if (hecho && hecho.indexOf(clave + '=') === 0) res = hecho.slice(clave.length + 1);
  else {
    res = 'ok';
    var hojas = {}, anterior = Number(v) < CONFIG.ESQUEMA_VERSION;
    ss.getSheets().forEach(function (sh) { hojas[sh.getName()] = sh; });
    Object.keys(ESQUEMA).some(function (nombre) {
      var esperadas = ESQUEMA[nombre], sh = hojas[nombre];
      var cab = sh ? sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(function (c) { return String(c).trim(); }) : [];
      for (var i = 0; i < esperadas.length; i++) {
        if (i >= cab.length || cab[i] === '') { res = anterior ? 'viejo' : 'roto'; return res === 'roto'; }
        if (cab[i] !== esperadas[i]) { res = 'roto'; return true; }
      }
      return false;
    });
    if (res !== 'viejo') props.setProperty('compatEsquema', clave + '=' + res);
  }
  return res === 'ok' ? res : noCompatible_(ss, meta, res);
}
function noCompatible_(ss, meta, res) {
  anotarApi_(ss, meta, res);
  throw new Error(res === 'viejo'
    ? 'Tu cuaderno aún no tiene los últimos cambios de Evaluanda: abre la app una vez (se pone al día sola) y vuelve a intentarlo.'
    : 'Este código de la API ya no entiende tu cuaderno (Evaluanda ha cambiado cómo guarda los datos). ' +
      'Descárgalo de nuevo desde la app (Ajustes › Conector de IA) y publícalo como versión nueva.');
}

/**
 * Deja en _meta la versión (funcional) de la API y si puede trabajar: lo enseña
 * Ajustes. Solo escribe si cambia; con bloqueo, para que dos peticiones a la vez
 * (la IA las lanza en paralelo) no añadan dos filas.
 */
function anotarApi_(ss, meta, estado) {
  var valor = MCP_CONFIG_.funcional + ':' + estado;
  if (meta.mcpApi === valor) return;
  var lock = LockService.getScriptLock();
  try { lock.waitLock(10000); Datos.setMeta_(ss, 'mcpApi', valor); meta.mcpApi = valor; }
  catch (e) { /* no es imprescindible: se reintenta en la próxima petición */ }
  finally { lock.releaseLock(); }
}

/** _meta del cuaderno en UNA lectura: {clave: valor}. */
function meta_(ss) {
  var o = {};
  ss.getSheetByName(HOJAS.META).getDataRange().getValues().slice(1).forEach(function (f) {
    if (f[0] && !(String(f[0]) in o)) o[String(f[0])] = String(f[1]); // la primera, como Datos.getMeta_
  });
  return o;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** Comparación sin atajos (no revela por tiempos cuántos caracteres coinciden). */
function iguales_(a, b) {
  var r = a.length ^ b.length;
  for (var i = 0; i < Math.max(a.length, b.length); i++) r |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return r === 0;
}

// ---------------------------------------------------------------------------
// Utilidades de entrada
// ---------------------------------------------------------------------------

function requerido_(v, msg) { if (v == null || v === '') throw new Error(msg); return v; }
function texto_(v, msg) { v = String(v == null ? '' : v).trim(); if (!v) throw new Error(msg); return v.slice(0, 300); }
function listaIds_(l) { return (Array.isArray(l) ? l : []).map(String).filter(Boolean); }
function codigos_(l) { return listaIds_(l).map(function (c) { return c.trim(); }).filter(function (c, i, a) { return c && a.indexOf(c) === i; }); }
/** 'AAAA-MM-DD' o '' (que quita la fecha). */
function fecha_(v, campo) {
  v = String(v == null ? '' : v).trim();
  if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('La fecha de ' + campo + ' debe ser AAAA-MM-DD.');
  return v;
}

/**
 * [{claseId, fecha}] de la IA sobre las asignaciones que ya hay: cambia la fecha
 * de esas clases (o las añade) y deja las demás como están, con su estado,
 * hora y observaciones. Nunca quita una clase: eso se hace en la app.
 */
function fundirFechas_(ss, previas, fechas) {
  var out = JSON.parse(JSON.stringify(previas || [])), pos = {};
  out.forEach(function (a, i) { pos[a.evalId] = i; });
  (Array.isArray(fechas) ? fechas : []).forEach(function (f) {
    var evalId = String((f && f.claseId) || '').trim();
    if (!evalId) return;
    existe_(ss, HOJAS.EVALUACIONES, evalId, 'clase');
    var fecha = fecha_(f.fecha, 'la sesión');
    if (pos.hasOwnProperty(evalId)) { out[pos[evalId]].fecha = fecha; return; }
    pos[evalId] = out.length;
    out.push({ evalId: evalId, fecha: fecha, estado: 'pendiente', observaciones: '' });
  });
  return out;
}

// ---------------------------------------------------------------------------
// Búsquedas (con error claro si no existe)
// ---------------------------------------------------------------------------

/** Clases (evaluaciones) en uso en el curso activo: la misma regla que la app. */
function clasesVivas_(ss) {
  return Cursos.filtrar_(Evaluaciones.listar_(ss), Cursos.activo_())
    .filter(function (e) { return !e.archivado && !e.grupoArchivado; });
}
/** La clase completa (con su grupo, para niveles y ACS): solo donde hace falta. */
function clase_(ss, claseId) {
  return Evaluaciones.obtener_(ss, requerido_(claseId, 'Falta el claseId (de listar_clases).'));
}
/** Solo comprobar que la clase existe, sin leer ni descifrar su grupo. */
function claseId_(ss, claseId) {
  return existe_(ss, HOJAS.EVALUACIONES, String(requerido_(claseId, 'Falta el claseId (de listar_clases).')), 'clase');
}
function unidad_(ss, unidadId) {
  var u = Unidades.obtener_(ss, requerido_(unidadId, 'Falta el unidadId (de listar_unidades_clase).'));
  if (!u) throw new Error('No encuentro esa unidad.');
  return u;
}
function actividad_(ss, actividadId) {
  requerido_(actividadId, 'Falta el actividadId (de ver_unidad).');
  var todas = Actividades.porUnidad_(ss);
  for (var u in todas) {
    var a = todas[u].filter(function (x) { return x.actividadId === actividadId; })[0];
    if (a) return a;
  }
  throw new Error('No encuentro esa actividad.');
}

/** Criterios oficiales (y propios) de la clase, con los niveles de Mixto y ACS: como la rejilla. */
function criteriosClase_(ss, ev) {
  var al = Evaluaciones.alumnosConAcs_(ev);
  var porNivel = Curriculo.esMixto(ev.curso) || al.some(function (a) { return a.nivel; });
  return Curriculo.criteriosDe(ev.curso, ev.area, MapaPropio.filas_(ss), porNivel ? Curriculo.nivelesEfectivos(al, ev.curso) : null);
}

// ---------------------------------------------------------------------------
// Formatos de salida (sin alumnado ni notas)
// ---------------------------------------------------------------------------

function claseSalida_(e) {
  return { claseId: e.evalId, nombre: e.nombre || e.area || 'Clase', area: e.area || '', curso: e.curso || '',
    grupo: e.claseNombre || (e.clase && e.clase.nombre) || '', horario: e.horario || [], sinCriterios: !!e.sinCriterios };
}
function sesionSalida_(s) {
  return { sesionId: s.sesionId, titulo: s.titulo, descripcion: Md_.deHtml(s.descripcion),
    descripcionEditable: Md_.editable(s.descripcion),
    criterios: s.criterios || [], unidadId: s.unidadId || '', orden: Number(s.orden) || 0,
    fechas: (s.asignaciones || []).map(function (a) { return { claseId: a.evalId, fecha: a.fecha || '', estado: a.estado || '' }; }) };
}
function tareaSalida_(t) {
  return { tareaId: t.id, texto: t.texto, inicio: t.inicio || '', vence: t.fin || '',
    clases: t.claseId ? String(t.claseId).split(',') : [], sesionId: t.sesionId || '', hecha: !!t.hecha };
}
function carpetaSalida_(c) {
  var o = { carpetaId: c.id, nombre: c.nombre, color: c.color || '', criterios: c.criterios || [] };
  if (c.calc) o.calculo = c.calc;
  return o;
}
function actividadSalida_(a) {
  var o = { actividadId: a.actividadId, nombre: a.nombre, tipo: a.tipo, criterios: a.criterios || [],
    saberes: a.saberes || [], peso: a.peso === '' || a.peso == null ? 1 : a.peso, carpetaId: a.carpeta || '',
    fecha: a.fecha || '', color: a.color || '', notaPorCriterio: !!a.desglose };
  if (a.tipo === 'items' || a.tipo === 'contador') o.numItems = a.numItems;
  if (a.tipo === 'rubrica') { o.rubricaId = a.rubricaId; o.criterioPorIndicador = a.rubMap || []; }
  if (a.escala) o.escala = a.escala.nombre;
  return o;
}
function rubricaSalida_(r) {
  return { rubricaId: r.rubricaId, nombre: r.nombre, criterios: r.criterios || [],
    niveles: r.niveles, indicadores: (r.indicadores || []).map(function (i) {
      return { texto: i.texto, peso: i.peso, descriptores: i.celdas || [] };
    }) };
}

// ---------------------------------------------------------------------------
// Formatos de entrada: lo que se envía se funde con lo que ya hay
// ---------------------------------------------------------------------------

// Tipos que se crean desde la IA. Fuera: «personal» (escala del catálogo del
// profe) y «calculo» (fórmula sobre otras columnas): se configuran en la app.
var TIPOS_ACT_ = { items: 1, nota: 1, check: 1, contador: 1, escala: 1, escalaInf: 1, escalaBRM: 1, texto: 1, rubrica: 1 };

/** Actividad completa para Actividades (editar_ escribe la fila entera): la actual + los cambios. */
function actividadEntrada_(actual, c) {
  var p = JSON.parse(JSON.stringify(actual));
  delete p.actividadId; delete p.unidadId; delete p.orden; delete p.classroom;
  p.tipo = c.tipo || p.tipo || 'items';
  if (!TIPOS_ACT_[p.tipo] && !actual.tipo) throw new Error('Tipo de actividad no admitido desde la IA: ' + p.tipo + '.');
  if (c.nombre != null) p.nombre = String(c.nombre);
  if (c.criterios != null) p.criterios = codigos_(c.criterios);
  if (c.saberes != null) p.saberes = codigos_(c.saberes);
  // Sin saberes nuevos: si cambian los criterios, quedan los que casan (como la
  // app); si no, ni se envían, y editar_ no reescribe su columna.
  else if (c.criterios != null && actual.saberes && actual.saberes.length) p.saberes = Curriculo.filtrarSaberes(actual.saberes, p.criterios);
  else delete p.saberes;
  if (c.numItems != null) p.numItems = Number(c.numItems);
  if (c.peso != null) p.peso = c.peso;
  if (c.fecha != null) p.fecha = fecha_(c.fecha, 'la actividad');
  if (c.carpetaId != null) p.carpeta = String(c.carpetaId);
  if (c.color != null) p.color = String(c.color);
  if (c.notaPorCriterio != null) p.desglose = !!c.notaPorCriterio;
  if (c.rubricaId != null) p.rubricaId = String(c.rubricaId);
  if (c.criterioPorIndicador != null) {
    // Un criterio por indicador: los de la actividad son los distintos (como en la app).
    p.rubMap = (Array.isArray(c.criterioPorIndicador) ? c.criterioPorIndicador : []).map(function (x) { return String(x || ''); });
    if (c.criterios == null) p.criterios = codigos_(p.rubMap);
  }
  if (p.tipo === 'escala' || p.tipo === 'escalaInf' || p.tipo === 'escalaBRM' || p.tipo === 'check' || p.tipo === 'nota') {
    p.numItems = p.numItems || 0;
  }
  return p;
}

/** ¿Tiene ya alguna nota puesta? (solo mira si hay algo; nada sale de aquí). `memo`: bloques ya leídos por unidad. */
function conNotas_(ss, a, memo) {
  memo = memo || {};
  var bloque = memo[a.unidadId] || (memo[a.unidadId] = Notas.crudo_(ss, a.unidadId));
  var m = bloque[a.actividadId] || {};
  return Object.keys(m).some(function (k) { return m[k] !== '' && m[k] != null; });
}

/** Payload de una sesión de clase nueva a partir de lo que manda la IA (valida el título). */
function sesionNueva_(ss, s) {
  s = s || {};
  return { tipo: 'clase', titulo: texto_(s.titulo, 'La sesión necesita un título.'),
    descripcion: Md_.aHtml(s.descripcion), criterios: codigos_(s.criterios), asignaciones: fundirFechas_(ss, [], s.fechas),
    unidadId: existe_(ss, HOJAS.PLAN_UNIDADES, String(s.unidadId || ''), 'unidad de planificación') };
}

/**
 * Que un id que manda la IA exista ('' = ninguno, vale): sin esto, un id inventado
 * dejaría una asignación o un vínculo huérfano que la API no podría quitar. Los ids
 * de cada hoja se leen una vez por petición (solo su columna).
 */
var idsMemo_ = {};
function existe_(ss, hoja, id, que) {
  if (!id) return id;
  if (!idsMemo_[hoja]) {
    var sh = ss.getSheetByName(hoja), n = sh.getLastRow() - 1, set = {};
    if (n > 0) sh.getRange(2, 1, n, 1).getValues().forEach(function (f) { if (f[0]) set[String(f[0])] = true; });
    idsMemo_[hoja] = set;
  }
  if (!idsMemo_[hoja][id]) throw new Error('No encuentro esa ' + que + ' (' + id + '): usa un id de las herramientas de listar.');
  return id;
}
function clases_(ss, l) { return listaIds_(l).map(function (id) { return existe_(ss, HOJAS.EVALUACIONES, id, 'clase'); }); }

/** Que la carpeta y la rúbrica a las que apunta existan (la app no deja apuntar a una que no). */
function comprobarActividad_(ss, u, p) {
  if (p.carpeta && !u.carpetas.some(function (c) { return c.id === p.carpeta; })) {
    throw new Error('La carpeta ' + p.carpeta + ' no es de esta unidad (crear_carpeta o ver_unidad).');
  }
  if (p.tipo === 'rubrica' && p.rubricaId) {
    var o = {}; o[p.rubricaId] = true;
    if (!Rubricas.porIds_(ss, o)[p.rubricaId]) throw new Error('No encuentro la rúbrica ' + p.rubricaId + ' (listar_rubricas).');
  }
  return p;
}

function fundirCarpeta_(c, d) {
  if (d.nombre != null) c.nombre = String(d.nombre);
  if (d.color != null) c.color = String(d.color);
  if (d.criterios != null) c.criterios = codigos_(d.criterios);
  if (d.calculo != null) c.calc = String(d.calculo);
}

function rubricaEntrada_(actual, c) {
  return {
    nombre: c.nombre != null ? c.nombre : actual.nombre,
    criterios: c.criterios != null ? codigos_(c.criterios) : (actual.criterios || []),
    niveles: c.niveles != null ? c.niveles : actual.niveles,
    indicadores: c.indicadores != null ? c.indicadores.map(function (i, k, l) {
      // Sin peso, el reparto de la app: porcentajes iguales que suman 100.
      var igual = Math.floor(100 / l.length) + (k < 100 % l.length ? 1 : 0);
      return { texto: i.texto, peso: i.peso == null ? igual : i.peso, celdas: i.descriptores || [] };
    }) : actual.indicadores
  };
}

// ---------------------------------------------------------------------------
// Markdown ⇄ HTML del editor de sesiones, SIN PÉRDIDAS. La IA lee y escribe
// Markdown; el editor guarda HTML con su lista blanca (RT_TAGS y limpiarNodos_
// de cliente.html): negrita, cursiva, subrayado, tachado, resaltado, títulos,
// enlaces, listas (numeradas desde N, anidadas y de casillas), imágenes (URL,
// Drive o YouTube, con su ancho) y líneas en blanco. Todo tiene su Markdown:
//
//   **negrita**  *cursiva*  <u>subrayado</u>  ~~tachado~~  ==resaltado==
//   # Título / ## / ###     [texto](https://…)   - [ ] tarea / - [x] hecha
//   ![](https://…)  ![](drive:ID)  ![](youtube:ID)  y {w=300} detrás = ancho
//   una línea solo con <br> = línea en blanco puesta a propósito
//
// La garantía: md.editable(html) solo es true si leerlo y volverlo a escribir da
// el MISMO HTML. Si algún día el editor guarda algo nuevo que aquí no se conoce,
// la descripción se marca no editable en vez de estropearse.
// ---------------------------------------------------------------------------

var Md_ = (function () {
  var VACIAS = { br: 1, img: 1 };
  var BLOQUES = { p: 1, h1: 1, h2: 1, h3: 1, ul: 1, ol: 1 };
  var LINEA = { b: 1, i: 1, u: 1, s: 1, mark: 1, a: 1, br: 1, img: 1 };
  var RE_ID = /^[\w-]{6,}$/;

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function desesc(s) {
    return String(s).replace(/&nbsp;/g, '\u00a0').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(+n); })
      .replace(/&amp;/g, '&');
  }

  // ---- HTML → árbol (normalizado como el editor) ----
  function deHtml(html) {
    var raiz = { tag: '#', kids: [] }, pila = [raiz], m;
    var re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|</g;
    var NORM = { strong: 'b', em: 'i', strike: 's', del: 's', div: 'p' };
    while ((m = re.exec(String(html || '')))) {
      var top = pila[pila.length - 1];
      // Un salto de línea del código HTML se ve como un espacio.
      if (m[4] != null || m[0] === '<') { top.kids.push({ t: desesc(m[4] != null ? m[4] : '<').replace(/\n/g, ' ') }); continue; }
      if (!m[2]) continue; // comentario
      var tag = m[2].toLowerCase();
      tag = NORM[tag] || tag;
      if (m[1]) { // cierre: hasta su apertura (si la hay)
        for (var k = pila.length - 1; k > 0; k--) if (pila[k].tag === tag) { pila.length = k; break; }
        continue;
      }
      var at = {}, ra = /([a-zA-Z-]+)\s*=\s*("([^"]*)"|'([^']*)'|[^\s>]+)/g, a;
      while ((a = ra.exec(m[3]))) at[a[1].toLowerCase()] = desesc(a[3] != null ? a[3] : a[4] != null ? a[4] : a[2]);
      var n = { tag: tag, at: at, kids: [] };
      top.kids.push(n);
      if (!VACIAS[tag] && !/\/\s*$/.test(m[3])) pila.push(n);
    }
    return limpiar(raiz.kids, true);
  }

  /** Lo mismo que conserva limpiarNodos_: etiquetas fuera de la lista, solo su texto. */
  function limpiar(nodos, raiz) {
    var out = [];
    nodos.forEach(function (n) {
      if (n.t != null) { out.push(n); return; }
      var ok = LINEA[n.tag] || BLOQUES[n.tag] || n.tag === 'li';
      if (!ok) { out = out.concat(limpiar(n.kids)); return; }
      var c = { tag: n.tag, at: {}, kids: VACIAS[n.tag] ? [] : limpiar(n.kids) };
      if (n.tag === 'a') {
        if (!/^(https?:|mailto:)/i.test(n.at.href || '')) { out = out.concat(c.kids); return; }
        c.at.href = n.at.href;
      }
      if (n.tag === 'img') {
        var w = parseInt(n.at['data-w'], 10);
        if (!(w > 0)) { var mw = /width:\s*(\d+)/i.exec(n.at.style || ''); if (mw) w = parseInt(mw[1], 10); }
        if (w >= 20 && w <= 4000) c.at.w = w;
        if (RE_ID.test(n.at['data-yt'] || '')) c.at.yt = n.at['data-yt'];
        else if (RE_ID.test(n.at['data-drive'] || '')) c.at.drive = n.at['data-drive'];
        else if (/^https:\/\//i.test(n.at.src || '')) c.at.src = n.at.src;
        else return; // como el editor: cualquier otra imagen se descarta
      }
      if (n.tag === 'ol') { var st = parseInt(n.at.start, 10); if (st > 1) c.at.start = st; }
      if (n.tag === 'ul' && /(^|\s)rt-check(\s|$)/.test(n.at['class'] || '')) c.at.check = 1;
      if (n.tag === 'li' && n.at['data-done'] === '1') c.at.done = 1;
      out.push(c);
    });
    // Dos marcas iguales seguidas (<i>a</i><i>b</i>) se ven igual que una: se juntan.
    out = out.reduce(function (acc, n) {
      var prev = acc[acc.length - 1];
      if (prev && n.tag && prev.tag === n.tag && /^(b|i|u|s|mark)$/.test(n.tag)) prev.kids = prev.kids.concat(n.kids);
      else acc.push(n);
      return acc;
    }, []);
    if (!raiz) return out;
    // En la raíz, lo que va suelto (texto y marcas de línea) se agrupa en párrafos.
    var res = [], suelto = null;
    out.forEach(function (n) {
      if (n.t != null || LINEA[n.tag]) {
        if (n.t != null && !suelto && !n.t.trim()) return; // espacios entre bloques
        if (!suelto) res.push(suelto = { tag: 'p', at: {}, kids: [] });
        suelto.kids.push(n);
      } else { suelto = null; res.push(n.tag === 'li' ? { tag: 'ul', at: {}, kids: [n] } : n); }
    });
    return res;
  }

  // ---- árbol → HTML (la forma exacta en que lo guarda el editor) ----
  function aHtml(nodos) {
    return nodos.map(function (n) {
      if (n.t != null) return esc(n.t);
      var t = n.tag, a = n.at || {};
      if (t === 'br') return '<br>';
      if (t === 'img') {
        var w = a.w ? ' data-w="' + a.w + '"' : '';
        if (a.yt) return '<img data-yt="' + esc(a.yt) + '" src="https://i.ytimg.com/vi/' + a.yt + '/mqdefault.jpg"' + w + '>';
        if (a.drive) return '<img data-drive="' + esc(a.drive) + '"' + w + '>';
        return '<img src="' + esc(a.src) + '"' + w + '>';
      }
      if (t === 'a') return '<a href="' + esc(a.href) + '" target="_blank" rel="noopener">' + aHtml(n.kids) + '</a>';
      var dentro = aHtml(n.kids);
      if ((t === 'p' || t === 'li') && !dentro.trim()) dentro = '<br>';
      var attrs = (t === 'ol' && a.start > 1 ? ' start="' + a.start + '"' : '') +
        (t === 'ul' && a.check ? ' class="rt-check"' : '') + (t === 'li' && a.done ? ' data-done="1"' : '');
      return '<' + t + attrs + '>' + dentro + '</' + t + '>';
    }).join('');
  }

  // ---- árbol → Markdown ----
  /** Texto literal: se escapa lo que el Markdown de aquí interpretaría. */
  function escMd(t) {
    return t.replace(/[\\*_\[\]<`]/g, '\\$&').replace(/~~/g, '\\~\\~').replace(/==/g, '\\=\\=')
      .replace(/!(?=\\\[)/g, '\\!').replace(/(^|\s)(https?:)/g, '$1\\$2').replace(/\u00a0/g, '&nbsp;');
  }
  /**
   * Marcas de línea en Markdown. Un salto es un fin de línea, salvo si va seguido
   * de otro, al final del bloque o en un título: entonces va como «<br>» (si no,
   * dos saltos seguidos serían un párrafo nuevo y uno final se perdería).
   * La cursiva sale con «_» para poder ir dentro de la negrita («**a _b_**»).
   */
  function lineaMd(nodos, enTitulo) {
    return nodos.map(function (n, i) {
      if (n.t != null) return escMd(n.t);
      var k = lineaMd(n.kids || [], enTitulo);
      if (n.tag === 'br') {
        var sig = nodos[i + 1];
        return enTitulo || !sig || sig.tag === 'br' ? '<br>' : '\n';
      }
      switch (n.tag) {
        case 'b': return '**' + k + '**';
        case 'i': return '_' + k + '_';
        case 'u': return '<u>' + k + '</u>';
        case 's': return '~~' + k + '~~';
        case 'mark': return '==' + k + '==';
        case 'a': return '[' + k + '](' + n.at.href + ')';
        case 'img':
          return '![](' + (n.at.yt ? 'youtube:' + n.at.yt : n.at.drive ? 'drive:' + n.at.drive : n.at.src) + ')' +
            (n.at.w ? '{w=' + n.at.w + '}' : '');
      }
      return k;
    }).join('');
  }
  /** Inicio de línea que se leería como título o lista: se escapa. */
  function escInicio(l) { return l.replace(/^(\s*)(#|[-*+•]\s|\d+[.)]\s)/, '$1\\$2'); }
  function bloqueMd(n, sangria) {
    if (n.tag === 'ul' || n.tag === 'ol') {
      var num = n.at.start || 1;
      return n.kids.filter(function (li) { return li.tag === 'li'; }).map(function (li) {
        var marca = n.tag === 'ol' ? (num++) + '. ' : '- ' + (n.at.check ? (li.at.done ? '[x] ' : '[ ] ') : '');
        var linea = li.kids.filter(function (k) { return !(k.tag === 'ul' || k.tag === 'ol'); });
        var subs = li.kids.filter(function (k) { return k.tag === 'ul' || k.tag === 'ol'; });
        var txt = lineaMd(linea);
        if (!txt.trim() && !subs.length) txt = '<br>';
        txt = txt.split('\n').map(function (l, i) { return i ? sangria + '  ' + l : l; }).join('\n');
        return [sangria + marca + txt].concat(subs.map(function (s) { return bloqueMd(s, sangria + '  '); })).join('\n');
      }).join('\n');
    }
    var pre = { h1: '# ', h2: '## ', h3: '### ' }[n.tag] || '';
    var cuerpo = lineaMd(n.kids, !!pre);
    if (n.tag === 'p' && !cuerpo.trim()) return '<br>';
    return cuerpo.split('\n').map(function (l, i) { return (i || !pre ? escInicio(l) : l); })
      .map(function (l, i) { return i ? l : pre + l; }).join('\n');
  }
  function aMd(arbol) { return arbol.map(function (n) { return bloqueMd(n, ''); }).join('\n\n'); }

  // ---- Markdown → árbol ----
  function deLinea(s) {
    var out = [], buf = '', i = 0;
    function texto() { if (buf) { out.push({ t: buf }); buf = ''; } }
    function cierre(marca, desde) { // índice del cierre sin escapar, o -1
      for (var j = desde; j <= s.length - marca.length; j++) {
        if (s[j] === '\\') { j++; continue; }
        if (s.substr(j, marca.length) !== marca || j <= desde) continue;
        if (marca.length === 1 && s[j + 1] === marca) { j++; continue; } // «**» dentro de «*…*»
        return j;
      }
      return -1;
    }
    while (i < s.length) {
      var c = s[i], r = s.slice(i), m, j;
      if (c === '\\' && i + 1 < s.length) { buf += s[i + 1]; i += 2; continue; }
      if (c === '\n') { texto(); out.push({ tag: 'br', at: {}, kids: [] }); i++; continue; }
      if (/^<br\s*\/?>/i.test(r)) { texto(); out.push({ tag: 'br', at: {}, kids: [] }); i += r.match(/^<br\s*\/?>/i)[0].length; continue; }
      if (r.slice(0, 3).toLowerCase() === '<u>' && (j = r.toLowerCase().indexOf('</u>')) > 3) {
        texto(); out.push({ tag: 'u', at: {}, kids: deLinea(r.slice(3, j)) }); i += j + 4; continue;
      }
      if ((m = /^!\[[^\]]*\]\(((?:https:\/\/|drive:|youtube:)[^)\s]+)\)(\{w=(\d+)\})?/.exec(r))) {
        var at = {}, sp = m[1], w = parseInt(m[3], 10);
        if (/^drive:/.test(sp)) at.drive = sp.slice(6); else if (/^youtube:/.test(sp)) at.yt = sp.slice(8); else at.src = sp;
        if (w >= 20 && w <= 4000) at.w = w;
        if (!at.src && !RE_ID.test(at.drive || at.yt)) { buf += m[0]; i += m[0].length; continue; }
        texto(); out.push({ tag: 'img', at: at, kids: [] }); i += m[0].length; continue;
      }
      if (c === '[') {
        var fin = cierre(']', i + 1), mu = fin > 0 && /^\]\(((?:https?:|mailto:)[^)\s]+)\)/.exec(s.slice(fin));
        if (mu) {
          texto(); out.push({ tag: 'a', at: { href: mu[1] }, kids: deLinea(s.slice(i + 1, fin)) });
          i = fin + mu[0].length; continue;
        }
      }
      if ((m = /^https?:\/\/[^\s<]+/.exec(r)) && (!buf || /\s$/.test(buf) || !out.length && !buf)) {
        var url = m[0].replace(/[.,;:!?)]+$/, '');
        texto(); out.push({ tag: 'a', at: { href: url }, kids: [{ t: url }] }); i += url.length; continue;
      }
      var marcas = [['**', 'b'], ['__', 'b'], ['~~', 's'], ['==', 'mark'], ['*', 'i'], ['_', 'i']], hecho = false;
      for (var k = 0; k < marcas.length && !hecho; k++) {
        var mk = marcas[k][0];
        if (s.substr(i, mk.length) !== mk) continue;
        if (mk.length === 1 && s[i + 1] === mk) continue;
        j = cierre(mk, i + mk.length);
        if (j < 0) continue;
        texto(); out.push({ tag: marcas[k][1], at: {}, kids: deLinea(s.slice(i + mk.length, j)) });
        i = j + mk.length; hecho = true;
      }
      if (hecho) continue;
      buf += c; i++;
    }
    texto();
    return out.map(function (n) { if (n.t != null) n.t = desesc(n.t.replace(/&nbsp;/g, '\u00a0')); return n; });
  }

  function deMd(md) {
    var lineas = String(md == null ? '' : md).replace(/\r/g, '').split('\n'), out = [], parrafo = null, pila = [];
    var RE_LI = /^(\s*)(?:([-*+•])|(\d+)[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/;
    function cerrar() { parrafo = null; pila = []; }
    lineas.forEach(function (l) {
      if (!l.trim()) { cerrar(); return; }
      var m = RE_LI.exec(l);
      if (m && !/^\s*\\/.test(l)) {
        parrafo = null;
        var nivel = Math.floor(m[1].replace(/\t/g, '  ').length / 2), tipo = m[3] ? 'ol' : 'ul', check = m[4] != null;
        while (pila.length > nivel + 1) pila.pop();
        if (pila.length < nivel + 1 && pila.length) {
          // Sublista: cuelga del último ítem del nivel de arriba.
          var padre = pila[pila.length - 1], li = padre.kids[padre.kids.length - 1];
          var sub = { tag: tipo, at: check ? { check: 1 } : {}, kids: [] };
          li.kids.push(sub); pila.push(sub);
        }
        var lista = pila[pila.length - 1];
        if (!lista || lista.tag !== tipo || !!lista.at.check !== check) {
          lista = { tag: tipo, at: {}, kids: [] };
          if (pila.length > 1) { var p2 = pila[pila.length - 2], li2 = p2.kids[p2.kids.length - 1]; li2.kids.push(lista); pila[pila.length - 1] = lista; }
          else { out.push(lista); pila = [lista]; }
        }
        if (check || (pila[0] && pila[0].at.check)) lista.at.check = 1;
        if (tipo === 'ol' && !lista.kids.length && +m[3] > 1) lista.at.start = +m[3];
        var item = { tag: 'li', at: m[4] && m[4] !== ' ' ? { done: 1 } : {}, kids: deLinea(m[5].trim() === '<br>' ? '' : m[5]) };
        lista.kids.push(item);
        return;
      }
      if (pila.length && /^\s{2,}\S/.test(l)) { // continuación de un ítem
        var ul = pila[pila.length - 1], ult = ul.kids[ul.kids.length - 1];
        ult.kids = ult.kids.concat([{ tag: 'br', at: {}, kids: [] }], deLinea(l.trim()));
        return;
      }
      pila = [];
      var h = /^(#{1,3})\s+(.*)$/.exec(l);
      if (h) { parrafo = null; out.push({ tag: 'h' + h[1].length, at: {}, kids: deLinea(h[2]) }); return; }
      if (l.trim() === '<br>') { parrafo = null; out.push({ tag: 'p', at: {}, kids: [] }); return; }
      if (parrafo) { parrafo.kids = parrafo.kids.concat([{ tag: 'br', at: {}, kids: [] }], deLinea(l)); return; }
      out.push(parrafo = { tag: 'p', at: {}, kids: deLinea(l) });
    });
    return out;
  }

  return {
    /** HTML del cuaderno → Markdown para la IA. */
    deHtml: function (html) {
      var t = String(html || '');
      if (!/<[a-z][\s\S]*>/i.test(t)) return escMd(desesc(t).trim()).split('\n').map(escInicio).join('\n'); // texto plano antiguo
      return aMd(deHtml(t));
    },
    /** Markdown de la IA (o HTML ya formado, que se limpia igual que en el editor) → HTML del cuaderno. */
    aHtml: function (md) {
      var t = String(md == null ? '' : md);
      if (!t.trim()) return '';
      // HTML ya formado solo si EMPIEZA por un bloque: un Markdown que menciona «<p>» es Markdown.
      return aHtml(/^\s*<(p|div|ul|ol|h[1-3])\b/i.test(t) ? deHtml(t) : deMd(t));
    },
    /** ¿Se puede leer y volver a escribir sin perder nada? */
    editable: function (html) {
      var t = String(html || '');
      if (!t.trim()) return true;
      if (!/<[a-z][\s\S]*>/i.test(t)) return true; // texto plano antiguo: pasa a párrafos, sin perder nada
      // Ida y vuelta: Markdown → HTML da lo mismo que el editor tiene en pantalla.
      var arbol = deHtml(t);
      return aHtml(deMd(aMd(arbol))) === aHtml(arbol);
    }
  };
})();
