/**
 * Evaluaciones: una clase aplicada a un área concreta (clase + área).
 *
 * El curso lo aporta la clase; el área la fija la evaluación. Las unidades,
 * actividades e ítems (Fase 3) colgarán de la evaluación (evalId).
 */

/**
 * Crea una evaluación. payload: {claseId?, area?, color, icono, nombre?}
 * El grupo (claseId) y el área son OPCIONALES: una clase puede nacer sin grupo
 * (p. ej. desde el planificador) y completarse más tarde con asociarGrupo.
 */
function crearEvaluacion(payload) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Evaluaciones.crear_(ss, payload); }, 'La clase');
}

/**
 * Clase con alumnado de varios grupos (optativa con parte de 3ºA y de 3ºB): crea su propio
 * grupo con ese alumnado y la clase, a la vez. payload: el de crearEvaluacion sin claseId, más
 * {grupo: nombre del grupo nuevo, origenes: [{claseId, ids: [alumnoId]}]}. Cada alumno/a conserva
 * su id (la misma persona en los dos grupos). Con cursos distintos, el grupo es Mixto.
 */
function crearEvaluacionVarios(payload) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Evaluaciones.crearVarios_(ss, payload); }, 'La clase');
}

/**
 * Asocia un grupo (y, opcionalmente, el área) a una clase que aún no lo tenía.
 * Es el paso que completa una clase creada sin grupo desde el planificador.
 */
function asociarGrupoEvaluacion(evalId, claseId, area, sinCriterios) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Evaluaciones.asociarGrupo_(ss, evalId, claseId, area, sinCriterios); }, 'La clase');
}

/** Edita el nombre, color e icono de una evaluación (no cambia grupo ni área). */
function editarEvaluacion(evalId, payload) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Evaluaciones.editar_(ss, evalId, payload); }, 'La clase');
}

/**
 * Cambia el MODO de una clase (evalúa por criterios ↔ área sin criterios) y su
 * área en la misma operación. Al pasar a «sin criterios», o al cambiar de área,
 * los criterios de las actividades dejan de aplicar y se desasignan. Con
 * actividades afectadas y forzar=false NO toca nada: devuelve
 * {necesitaConfirmar:true, actividadesAfectadas:n} para pedir confirmación.
 */
function cambiarModoEvaluacion(evalId, sinCriterios, area, forzar) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () {
    return Evaluaciones.cambiarModo_(ss, evalId, sinCriterios, area, forzar);
  }, 'La clase');
}

/**
 * Guarda las Adaptaciones Curriculares Significativas de una clase: mapa
 * {alumnoId: nivelReferencia}. Un nivel vacío quita la ACS de ese alumno/a. La
 * ACS es por área, así que se guarda en la evaluación (no en el grupo).
 */
function guardarAcsEvaluacion(evalId, acsMap) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Evaluaciones.guardarAcs_(ss, evalId, acsMap); }, 'La clase');
}

/**
 * Alumnado de una clase cuando es solo parte del grupo (optativa, desdoble, ámbito…):
 * lista de ids del grupo. Vacía, nula o con todo el grupo = todo el grupo.
 */
function guardarAlumnadoEvaluacion(evalId, ids) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Evaluaciones.guardarAlumnado_(ss, evalId, ids); }, 'La clase');
}

/**
 * Evaluación completa (con clase y alumnado) + sus unidades, en UNA sola
 * llamada: abrir una clase es un único viaje al servidor.
 */
function getEvaluacionCompleta(evalId) {
  return lecturaPerezosa_(hojasLectura_(false), function (ss) { return evaluacionConAvance_(ss, evalId); },
    function (V) { return unidadesDeClases_(V, [evalId]); });
}
function evaluacionConAvance_(ss, evalId) {
  var ev = evaluacionCompleta_(ss, evalId);
  avanceUnidades_(ss, [ev]);
  return ev;
}

/**
 * Restaurar una UNIDAD (arranque, recarga o enlace) sin la clase en el
 * navegador: la clase (como getEvaluacionCompleta) y la rejilla (como
 * getRejilla) en UNA llamada, en vez de dos en serie. La evaluación ya leída
 * sirve a la rejilla (como en getRejillasUnidades). {ev, rejilla}.
 */
function getUnidadConClase(evalId, unidadId) {
  var rev = Notas.rev_(unidadId); // antes que las notas, como en getRejilla
  return lecturaPerezosa_(hojasLectura_(true), function (ss) {
    var ev = evaluacionConAvance_(ss, evalId), ctx = {};
    ctx['ev:' + evalId] = ev;
    var rej = Actividades.rejilla_(ss, unidadId, ctx);
    rej.rev = rev;
    return { ev: ev, rejilla: rej };
  }, function (V) { return unidadesDeClases_(V, [evalId]).concat([unidadId]); });
}
function evaluacionCompleta_(ss, evalId) {
  var ev = Evaluaciones.obtener_(ss, evalId);
  ev.unidades = Unidades.listar_(ss, evalId);
  return ev;
}

/**
 * Precarga del arranque: varias clases (ficha + unidades) en UNA llamada y con
 * una lectura de cada hoja, en vez de una getEvaluacionCompleta por clase.
 * Las que no existan (borradas entretanto) no vienen. {evalId: ev}.
 */
function getEvaluacionesCompletas(evalIds) {
  return lecturaPerezosa_(hojasLectura_(false), function (ss) {
    var evs = Evaluaciones.obtenerVarias_(ss, evalIds), uds = Unidades.listarVarias_(ss, Object.keys(evs));
    Object.keys(evs).forEach(function (id) { evs[id].unidades = uds[id]; });
    avanceUnidades_(ss, Object.keys(evs).map(function (id) { return evs[id]; }));
    return evs;
  }, function (V) { return unidadesDeClases_(V, evalIds || []); }, ['getEvaluacionesCompletas', evalIds || null]);
}

/**
 * Lo que enseña cada tarjeta de unidad, calculado aquí para que llegue con la
 * clase (sin esperar a las rejillas): nº de actividades (u.nAct) y % de
 * casillas con nota del alumnado del grupo (u.pct). Dos lecturas de hoja (de las
 * actividades, solo sus ids) para todas las clases, sin descifrar observaciones.
 */
function avanceUnidades_(ss, evs) {
  var ids = {};
  evs.forEach(function (ev) { ev.unidades.forEach(function (u) { ids[u.unidadId] = true; }); });
  var acts = Actividades.idsPorUnidad_(ss), notas = Notas.crudas_(ss, ids);
  evs.forEach(function (ev) {
    var als = ((ev.clase && ev.clase.alumnos) || []).map(function (a) { return a.id; });
    ev.unidades.forEach(function (u) {
      var as = acts[u.unidadId] || [], items = notas[u.unidadId] || {}, con = 0;
      as.forEach(function (actId) {
        var m = items[actId] || {};
        als.forEach(function (id) { if (m[id] != null && m[id] !== '') con++; });
      });
      u.nAct = as.length;
      u.pct = as.length && als.length ? Math.round(100 * con / (as.length * als.length)) : 0;
    });
  });
}

/**
 * Rejillas de varias unidades de una clase en UNA llamada (Resumen · «Unidades
 * completas»): la evaluación y las hojas de notas y comentarios se leen una vez
 * para todas, como en getClaseSinConexion. Devuelve {unidadId: rejilla}.
 */
function getRejillasUnidades(evalId, unidadIds) {
  return lecturaPerezosa_(hojasLectura_(true), function (ss) {
    var ev = evaluacionCompleta_(ss, evalId);
    var ctx = {}, ids = {}, out = {};
    ctx['ev:' + evalId] = ev;
    (unidadIds || []).forEach(function (id) { ids[id] = true; });
    ctx.notas = Notas.todas_(ss, ids);
    ctx.comentarios = Comentarios.deUnidades_(ss, ids);
    ev.unidades.forEach(function (u) { if (ids[u.unidadId]) out[u.unidadId] = Actividades.rejilla_(ss, u.unidadId, ctx); });
    return out;
  }, function () { return unidadIds || []; }, ['getRejillasUnidades', evalId, unidadIds || null]);
}

/**
 * «Preparar sin conexión» (móvil/tablet): TODO lo de una clase en una sola
 * llamada —ficha, rejilla de cada unidad y asistencia— abriendo el cuaderno una
 * vez. El cliente lo reparte en sus cachés (evalCache, rejillaCache, asisCache)
 * y la clase se puede recorrer después sin red. Una llamada por clase (no una
 * para todas) da progreso real, esquiva el límite de 6 min y aísla fallos.
 */
function getClaseSinConexion(evalId, conResumen, unidadIds) {
  return lecturaPerezosa_(hojasLectura_(true, conResumen ? [HOJAS.ASISTENCIA, HOJAS.NOTAS_EVAL] : [HOJAS.ASISTENCIA]), function (ss) {
    return claseSinConexion_(ss, evalId, conResumen, unidadIds);
  }, function (V) { return unidadesDeClases_(V, [evalId]); });
}
function claseSinConexion_(ss, evalId, conResumen, unidadIds) {
  var ev = evaluacionCompleta_(ss, evalId);
  // Memo compartido: la evaluación (con su alumnado ya descifrado) y las hojas
  // comunes se leen una vez para todas las unidades, no una por unidad.
  var ctx = {}, ids = {};
  ctx['ev:' + evalId] = ev;
  ev.unidades.forEach(function (u) { ids[u.unidadId] = true; });
  // Notas y comentarios: una lectura de cada hoja para todas las unidades
  // (antes, buscar la fila de cada unidad eran ~3 lecturas por hoja y unidad).
  ctx.notas = Notas.todas_(ss, ids);
  ctx.comentarios = Comentarios.deUnidades_(ss, ids);
  var rejillas = {};
  ev.unidades.forEach(function (u) { rejillas[u.unidadId] = Actividades.rejilla_(ss, u.unidadId, ctx); });
  // Con `conResumen` (al abrir la clase) trae también el Resumen de las unidades
  // elegidas: una ejecución en vez de dos, con el cuaderno ya abierto.
  return { ev: ev, rejillas: rejillas, asistencia: asistenciaDe_(ss, evalId, ev),
    resumen: conResumen ? resumenCompleto_(ss, evalId, unidadIds) : undefined };
}

function eliminarEvaluacion(evalId) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () {
    // Quita sus asignaciones del planificador (conserva las sesiones): si no, se
    // quedarían huérfanas apuntando a una clase que ya no existe. Las quitadas
    // viajan con la clase a la papelera, para volver al restaurarla.
    var quitadas = Planner.purgarClases_(ss, [evalId], true);
    return Evaluaciones.eliminar_(ss, evalId, quitadas[evalId]);
  }, 'La clase');
}

/**
 * Duplica una clase (evaluación) dentro de su mismo grupo: copia sus unidades y
 * actividades SIN notas, para editar sobre la copia. Devuelve la nueva clase.
 */
function duplicarEvaluacion(evalId) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Evaluaciones.duplicar_(ss, evalId); }, 'La clase');
}

/** Archiva (si=true) o restaura (si=false) una clase suelta: fuera de la vista, sin borrar. */
function archivarEvaluacion(evalId, si) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Evaluaciones.archivar_(ss, evalId, si); }, 'La clase');
}

/** Reordena las evaluaciones (clases) según el nuevo orden de ids en la rejilla. */
function reordenarEvaluaciones(ids) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Evaluaciones.reordenar_(ss, ids); }, 'La clase');
}

/**
 * Guarda el horario semanal de varias clases a la vez (lo edita el
 * planificador): {evalId: [{dia:0-6, hora:'HH:MM' opcional}]}, 0 = lunes.
 */
function guardarHorarios(mapa) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Evaluaciones.guardarHorarios_(ss, mapa); }, 'El horario');
}


var Evaluaciones = (function () {

  function hoja_(ss) { return ss.getSheetByName(HOJAS.EVALUACIONES); }

  function listar_(ss, clasesLista, valores) {
    var datos = valores || hoja_(ss).getDataRange().getValues();
    var clases = indexarClases_(ss, clasesLista);
    var out = [];
    for (var i = 1; i < datos.length; i++) {
      var f = datos[i];
      if (!f[0]) continue;
      var cl = clases[f[1]] || {}, solo = soloVivos_(parseIds_(f[13]), cl.ids);
      out.push({
        evalId: f[0], claseId: f[1], area: f[2], creado: f[3],
        color: colorHex_(f[4]), icono: f[5] || '', nombre: f[6] || f[2], orden: Number(f[7]) || 0,
        cursoAcademico: f[8] || '',
        claseNombre: cl.nombre || '(grupo eliminado)',
        curso: cl.curso || '',
        numAlumnos: solo ? solo.length : cl.numAlumnos || 0,
        alumnado: solo, // solo parte del grupo: sus ids (null = todo el grupo)
        // Archivada ella misma vs. oculta porque su grupo está archivado: la
        // interfaz esconde ambas, pero solo la primera se restaura suelta.
        archivado: !!f[9],
        grupoArchivado: !!cl.archivado,
        // Se normaliza al leer para que el cliente reciba siempre tramos
        // {dia, hora, fin} (los horarios antiguos no traían "fin").
        horario: horarioValido_(parseHorario_(f[10])),
        // Área sin criterios de evaluación (Religión, ATEDU, adultos…): la nota
        // de unidad es la media ponderada de las actividades, no de criterios.
        sinCriterios: !!f[11],
        // Clase sin grupo aún (creada desde el planificador): se completa al
        // pulsarla en "Clases". claseNombre '' para distinguirla de un grupo
        // realmente eliminado.
        sinGrupo: !f[1]
      });
      if (!f[1]) { out[out.length - 1].claseNombre = ''; out[out.length - 1].curso = ''; }
    }
    out.sort(function (a, b) { return a.orden - b.orden; }); // orden guardado (0 = antiguos)
    return out;
  }

  function crear_(ss, payload) {
    if (!payload) throw new Error('Faltan los datos de la clase.');
    var claseId = '', cursoAcad = Cursos.activo_();
    if (payload.claseId) {
      var clase = Clases.obtener_(ss, payload.claseId); // valida que existe
      claseId = clase.claseId;
      // La clase hereda el curso académico de su grupo (o el activo si el grupo
      // aún no lo tuviera asignado).
      cursoAcad = clase.cursoAcademico || Cursos.activo_();
    }
    var area = payload.area ? String(payload.area).trim() : '';
    var nombre = (payload.nombre && String(payload.nombre).trim()) || nombrePorDefecto_(area);
    // Sin grupo ni área, hace falta al menos un nombre (clase del planificador).
    if (!claseId && !area && !nombre) throw new Error('Falta el nombre o el grupo.');
    var evalId = Datos.nuevoId_('e');
    var orden = Datos.siguienteOrden_(listar_(ss));
    // Cols 10 (archivado) y 11 (horario) vacías; col 12 = sinCriterios; 13 = ACS; 14 = alumnado propio.
    var acsIni = (payload.acs && Object.keys(payload.acs).length) ? JSON.stringify(payload.acs) : '';
    var alIni = Array.isArray(payload.alumnado) && payload.alumnado.length ? JSON.stringify(payload.alumnado) : '';
    hoja_(ss).appendRow(sinFormulas_([evalId, claseId, area,
      new Date().toISOString(), payload.color || '', payload.icono || '', nombre, orden, cursoAcad,
      '', '', payload.sinCriterios ? 1 : '', acsIni, alIni]));
    return obtener_(ss, evalId);
  }

  /** Crea el grupo con el alumnado elegido de varios y su clase (ver crearEvaluacionVarios). */
  function crearVarios_(ss, payload) {
    if (!payload || !String(payload.area || payload.nombre || '').trim()) throw new Error('Falta el área de la clase.');
    var origenes = (payload.origenes || []).filter(function (o) { return o && o.ids && o.ids.length; })
      .map(function (o) { return { grupo: Clases.obtener_(ss, o.claseId), ids: o.ids }; });
    var cursos = {}, alumnos = [], porId = {}, porNombre = {};
    origenes.forEach(function (o) { cursos[o.grupo.curso] = 1; });
    cursos = Object.keys(cursos);
    var curso = cursos.length === 1 ? cursos[0] : 'Mixto';
    origenes.forEach(function (o) {
      var g = o.grupo;
      g.alumnos.forEach(function (a) {
        if (o.ids.indexOf(a.id) < 0 || porId[a.id]) return; // la misma persona en dos grupos: una vez
        // Dos personas con el mismo nombre no caben en un grupo (al editarlo se perdería una).
        if (porNombre[a.nombre]) {
          throw new Error('«' + a.nombre + '» está en ' + porNombre[a.nombre] + ' y en ' + g.nombre +
            '. Si es la misma persona, márcala solo en uno; si son dos, cambia el nombre a una en su grupo (p. ej. con un alias).');
        }
        porId[a.id] = 1; porNombre[a.nombre] = g.nombre;
        // El nivel solo cuenta en Mixto: el suyo o, si su grupo no lo es, el curso del grupo.
        alumnos.push({ id: a.id, nombre: a.nombre,
          nivel: !Curriculo.esMixto(curso) ? '' : Curriculo.esMixto(g.curso) ? a.nivel : g.curso });
      });
    });
    if (!alumnos.length) throw new Error('Marca al menos un alumno/a.');
    var grupo = Clases.crear_(ss, { nombre: payload.grupo, curso: curso, alumnos: alumnos,
      color: payload.color, icono: 'personas', cursoAcademico: origenes[0].grupo.cursoAcademico });
    return crear_(ss, { claseId: grupo.claseId, area: payload.area, nombre: payload.nombre,
      color: payload.color, icono: payload.icono, sinCriterios: payload.sinCriterios });
  }

  /** Asocia grupo (y área opcional) a una clase sin grupo; hereda su curso académico. */
  function asociarGrupo_(ss, evalId, claseId, area, sinCriterios) {
    var clase = Clases.obtener_(ss, claseId); // valida que existe
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, evalId);
    if (fila < 0) throw new Error('Evaluación no encontrada.');
    // col 2 = claseId; con otro grupo, su alumnado propio (col 14, ids del grupo anterior) ya no vale.
    var antes = sh.getRange(fila, 1, 1, 14).getValues()[0];
    if (String(antes[1]) !== String(clase.claseId) && antes[13]) sh.getRange(fila, 14).setValue('');
    sh.getRange(fila, 2).setValue(clase.claseId);
    if (area != null && String(area).trim()) sh.getRange(fila, 3).setValue(sinFormula_(String(area).trim())); // col 3 = área
    sh.getRange(fila, 9).setValue(clase.cursoAcademico || Cursos.activo_()); // col 9 = cursoAcademico
    // col 12 = sinCriterios: solo se fija cuando el que llama lo indica (una
    // clase del planificador que se asocia a un área sin criterios).
    if (sinCriterios != null) sh.getRange(fila, 12).setValue(sinCriterios ? 1 : '');
    return obtener_(ss, evalId);
  }

  /** Reordena las evaluaciones según la lista de ids (col 8 = orden), en una escritura. */
  function reordenar_(ss, ids) {
    return Datos.reordenarPorIds_(hoja_(ss), 8, ids); // col 8 = orden
  }

  /** Escribe el mapa ACS (col 13). Saneado: solo entradas con nivel no vacío. */
  function guardarAcs_(ss, evalId, acsMap) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, evalId);
    if (fila < 0) throw new Error('Evaluación no encontrada.');
    var limpio = {};
    Object.keys(acsMap || {}).forEach(function (id) {
      var niv = String(acsMap[id] || '').trim();
      if (id && niv) limpio[id] = niv;
    });
    sh.getRange(fila, 13).setValue(Object.keys(limpio).length ? JSON.stringify(limpio) : '');
    return obtener_(ss, evalId);
  }

  /**
   * Escribe el alumnado de la clase (col 14): solo ids de su grupo; con todo el grupo
   * (o nadie) se deja vacía, que es «todo el grupo» (y sigue a sus altas).
   * `modo` (importación de Séneca; devuelve null sin leer la clase):
   *   'siParte' — solo si es parte del grupo (si no, no toca nada);
   *   'fijo'    — la lista tal cual, aunque hoy sea todo el grupo (una optativa: las altas del
   *               grupo no entran solas), y solo si la clase no tenía ya alumnado propio.
   */
  function guardarAlumnado_(ss, evalId, ids, modo) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, evalId);
    if (fila < 0) throw new Error('Evaluación no encontrada.');
    var f = sh.getRange(fila, 1, 1, 14).getValues()[0], claseId = f[1];
    if (!claseId) throw new Error('Esta clase aún no tiene grupo de alumnado.');
    var clase = Clases.obtener_(ss, claseId), quiero = {};
    (ids || []).forEach(function (id) { quiero[id] = 1; });
    var solo = clase.alumnos.map(function (a) { return a.id; }).filter(function (id) { return quiero[id]; });
    var parte = solo.length && solo.length < clase.alumnos.length;
    if (modo === 'siParte' && !parte) return null;
    if (modo === 'fijo' && (!solo.length || parseIds_(f[13]))) return null;
    f[13] = parte || (modo === 'fijo') ? JSON.stringify(solo) : '';
    sh.getRange(fila, 14).setValue(f[13]);
    if (modo) return null;
    var memo = {}; memo[claseId] = clase;
    return deFila_(ss, f, memo);
  }

  /**
   * Cambia el modo (con/ sin criterios) y el área a la vez. Los criterios de las
   * actividades se desasignan cuando dejan de tener sentido: al pasar a «sin
   * criterios» (el área ya no evalúa por criterios) o al cambiar de área (los
   * criterios eran del área anterior). Con actividades afectadas y forzar=false
   * devuelve {necesitaConfirmar, actividadesAfectadas} sin tocar nada.
   */
  /** Nombre por defecto de una clase: su área o, si es globalizada (varias áreas), «Globalizada». */
  function nombrePorDefecto_(area) {
    return Curriculo.areas(area).length > 1 ? 'Globalizada' : area;
  }

  function cambiarModo_(ss, evalId, sinCriterios, area, forzar) {
    sinCriterios = !!sinCriterios;
    area = String(area || '').trim();
    if (!area) throw new Error('Falta el área.');
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, evalId);
    if (fila < 0) throw new Error('Evaluación no encontrada.');
    // Una lectura de la fila (área, nombre y modo) en vez de una por celda.
    var fEv = sh.getRange(fila, 1, 1, 12).getValues()[0];
    var areaActual = String(fEv[2] || '').trim();
    var sinActual = !!fEv[11];
    var cambiaArea = area !== areaActual;
    var cambiaModo = sinCriterios !== sinActual;
    if (!cambiaArea && !cambiaModo) {
      return { ok: true, sinCambios: true, actividadesAfectadas: 0, evaluacion: obtener_(ss, evalId) };
    }
    // Los criterios dejan de aplicar si se pasa a «sin criterios» o cambia el área.
    var desasignar = sinCriterios || cambiaArea;
    var filasConCrit = [];
    if (desasignar) {
      var setU = {};
      Unidades.listar_(ss, evalId).forEach(function (u) { setU[u.unidadId] = true; });
      var shA = ss.getSheetByName(HOJAS.ACTIVIDADES);
      var datos = shA.getDataRange().getValues();
      for (var i = 1; i < datos.length; i++) {
        var f = datos[i];
        if (!f[0] || !setU[f[1]]) continue;
        var crit = [];
        try { crit = JSON.parse(f[3] || '[]'); } catch (e) { crit = []; }
        if (crit && crit.length) filasConCrit.push(i); // índice en datos (fila = i + 1)
      }
      if (filasConCrit.length && !forzar) {
        return { necesitaConfirmar: true, actividadesAfectadas: filasConCrit.length };
      }
    }
    // Aplica: área (col 3), modo (col 12) y, si el nombre seguía al área, lo sigue.
    sh.getRange(fila, 3).setValue(sinFormula_(area));
    sh.getRange(fila, 12).setValue(sinCriterios ? 1 : '');
    var nombre = String(fEv[6] || '').trim();
    if (!nombre || nombre === nombrePorDefecto_(areaActual)) sh.getRange(fila, 7).setValue(sinFormula_(nombrePorDefecto_(area)));
    // Un área sin criterios no tiene adaptaciones (ACS): se limpian (col 13) para
    // no dejar datos huérfanos que ya no se muestran ni se usan.
    if (sinCriterios) sh.getRange(fila, 13).setValue('');
    // Desasigna criterios: col 4 = criterios, col 8 = desglose, col 10 = rubMap.
    // Una escritura por actividad (cols 4-10, con el resto tal como se leyó
    // dentro del mismo lock) en vez de tres.
    filasConCrit.forEach(function (i) {
      var t = datos[i].slice(3, 10);
      t[0] = '[]'; t[4] = ''; t[6] = '[]';
      shA.getRange(i + 1, 4, 1, 7).setValues([sinFormulas_(t)]);
    });
    return { ok: true, actividadesAfectadas: filasConCrit.length, area: area,
      sinCriterios: sinCriterios, evaluacion: obtener_(ss, evalId) };
  }

  function obtener_(ss, evalId) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, evalId);
    if (fila < 0) throw new Error('Evaluación no encontrada.');
    return deFila_(ss, sh.getRange(fila, 1, 1, 14).getValues()[0], {});
  }
  /**
   * Varias evaluaciones con UNA lectura de su hoja; cada grupo se lee (y su
   * alumnado se descifra) una sola vez aunque lo compartan varias. {evalId: ev}.
   */
  function obtenerVarias_(ss, evalIds) {
    var datos = hoja_(ss).getDataRange().getValues(), clases = {}, out = {};
    for (var i = 1; i < datos.length; i++) {
      if (evalIds.indexOf(datos[i][0]) >= 0) out[datos[i][0]] = deFila_(ss, datos[i], clases);
    }
    return out;
  }
  /** Evaluación a partir de su fila (cols 1-14); `clases` memoriza los grupos ya leídos. */
  function deFila_(ss, f, clases) {
    // Clase sin grupo aún: se devuelve un grupo "vacío" para que el resto del
    // código (que espera ev.clase) no tenga que llevar ramas por todas partes.
    var clase = f[1] ? (clases[f[1]] || (clases[f[1]] = Clases.obtener_(ss, f[1])))
      : { claseId: '', nombre: '', curso: '', alumnos: [], bajas: [], cursoAcademico: '' };
    // Clase de solo parte del grupo (col 14): su copia del grupo trae solo ese alumnado, así
    // rejilla, resumen, asistencia, Classroom y Séneca lo respetan sin ramas propias.
    // Ninguno sigue en el grupo (ids de otro grupo, todos de baja…): todo el grupo, no una clase vacía.
    var solo = soloVivos_(parseIds_(f[13]), clase.alumnos.map(function (a) { return a.id; }));
    if (solo) {
      var en = {};
      solo.forEach(function (id) { en[id] = 1; });
      clase = Object.assign({}, clase, { alumnos: clase.alumnos.filter(function (a) { return en[a.id]; }) });
    }
    return {
      evalId: f[0], area: f[2], creado: f[3], color: colorHex_(f[4]), icono: f[5] || '',
      nombre: f[6] || f[2], clase: clase, curso: clase.curso, sinGrupo: !f[1],
      // Área sin criterios: lo lee la rejilla y el resumen para no evaluar por
      // criterios sino por la media ponderada de las actividades.
      sinCriterios: !!f[11],
      // ACS por clase: mapa {alumnoId: nivelReferencia}. La adaptación es por
      // área/materia (normativa), así que vive en la evaluación, no en el grupo.
      acs: parseAcs_(f[12]),
      alumnado: solo // null = todo el grupo
    };
  }
  /** Del alumnado propio, quien sigue en el grupo (`ids`); nadie = null (todo el grupo, como deFila_). */
  function soloVivos_(solo, ids) {
    if (!solo || !ids) return solo;
    var en = {};
    ids.forEach(function (id) { en[id] = 1; });
    var v = solo.filter(function (id) { return en[id]; });
    return v.length ? v : null;
  }
  /** Alumnado propio de una clase (col 14): [alumnoId] o null (todo el grupo). */
  function parseIds_(json) {
    if (!json) return null;
    try { var v = JSON.parse(json); return Array.isArray(v) && v.length ? v.map(String) : null; }
    catch (e) { return null; }
  }
  /** Mapa ACS {alumnoId: nivel} desde su JSON (tolerante a valores corruptos). */
  function parseAcs_(json) {
    if (!json) return {};
    try { var v = JSON.parse(json); return (v && typeof v === 'object') ? v : {}; }
    catch (e) { return {}; }
  }

  /**
   * Alumnado de una evaluación con la ACS aplicada: al alumno/a con adaptación se
   * le fija `nivel` = su nivel de referencia (de esa área) y `acs` = true; el
   * resto queda igual (conservando su nivel base de grupo Mixto, si lo tuviera).
   * Así, rejilla y resumen calculan por nivel efectivo sin ramas especiales.
   */
  /**
   * Adaptador de criterios (Curriculo.adaptador) para llevar actividades a la
   * clase `ev`: área y niveles EFECTIVOS (curso + niveles del alumnado, cubre
   * Mixto y ACS). `soltarSinMapear`: el criterio sin equivalente se descarta.
   */
  function adaptadorCriterios_(ss, ev, soltarSinMapear, cursoOrigen) {
    // De otra etapa (Primaria ↔ Secundaria…): los códigos coinciden pero son otros criterios;
    // no se conservan ni se adaptan: la copia llega sin criterios (sinMapear) para asignarlos.
    if (Curriculo.otraEtapa(cursoOrigen, ev.curso)) {
      return {
        otraEtapa: true,
        lista: function (l) { return { out: [], remapeados: 0, sinMapear: (l || []).filter(Boolean).length }; },
        uno: function () { return ''; }
      };
    }
    var niveles = Curriculo.nivelesEfectivos(alumnosConAcs_(ev), ev.curso);
    return Curriculo.adaptador(ev.area, niveles, MapaPropio.filas_(ss), !!soltarSinMapear);
  }

  function alumnosConAcs_(ev) {
    var acs = (ev && ev.acs) || {};
    var esMixto = Curriculo.esMixto(ev && ev.curso);
    return ((ev.clase && ev.clase.alumnos) || []).map(function (a) {
      var ov = acs[a.id];
      // Las marcas (icono + texto) del alumno/a acompañan en todos los casos.
      if (ov) return { id: a.id, nombre: a.nombre, nivel: String(ov).trim(), acs: true, marcas: a.marcas };
      // Sin ACS: en un grupo normal se ignora cualquier nivel «suelto» heredado
      // (la ACS es por clase). En Mixto se conserva el nivel base del alumno/a.
      if (!esMixto && a.nivel) return { id: a.id, nombre: a.nombre, marcas: a.marcas };
      return a;
    });
  }

  /** Actualiza nombre, color e icono. Mantiene grupo y área intactos. */
  function editar_(ss, evalId, payload) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, evalId);
    if (fila < 0) throw new Error('Evaluación no encontrada.');
    var actual = sh.getRange(fila, 1, 1, 7).getValues()[0];
    var nombre = (payload.nombre != null && String(payload.nombre).trim())
      ? String(payload.nombre).trim() : actual[2]; // por defecto, el área
    // Columnas 5,6,7 = color, icono, nombre.
    sh.getRange(fila, 5, 1, 3).setValues([sinFormulas_([payload.color || '', payload.icono || '', nombre])]);
    return obtener_(ss, evalId);
  }

  /**
   * Copia una clase con sus unidades y actividades (sin notas), en el mismo
   * grupo y área. La copia nace con « (copia)» en el nombre. Reaprovecha el
   * mismo patrón que la promoción de grupo, pero sin cambiar de curso ni
   * remapear criterios (misma área ⇒ los criterios encajan tal cual).
   */
  function duplicar_(ss, evalId) {
    var orig = obtener_(ss, evalId); // valida que existe
    var nEval = crear_(ss, {
      claseId: orig.clase.claseId, area: orig.area, nombre: orig.nombre + ' (copia)',
      color: orig.color, icono: orig.icono, sinCriterios: orig.sinCriterios, acs: orig.acs, alumnado: orig.alumnado
    });
    // Una sola lectura de _actividades para toda la clase (evita releerla por unidad).
    var actsPorUnidad = Actividades.porUnidad_(ss);
    // Las unidades se copian con su número (orden) y se le pasa a crear_, que
    // así no relee la hoja en cada iteración (O(n)).
    Unidades.listar_(ss, evalId).forEach(function (u) {
      var nu = Unidades.crear_(ss, nEval.evalId, u.nombre, u.orden, u.carpetas); // conserva su número
      Actividades.copiarLista_(ss, nu.unidadId, actsPorUnidad[u.unidadId] || [], function (a) {
        return {
          nombre: a.nombre, criterios: a.criterios, numItems: a.numItems,
          tipo: a.tipo, desglose: a.desglose, rubricaId: a.rubricaId, rubMap: a.rubMap,
          peso: a.peso, evidencia: a.evidencia, color: a.color, anchoObs: a.anchoObs,
          carpeta: a.carpeta || '', escala: a.escala, saberes: a.saberes
        };
      });
    });
    return nEval;
  }

  /** `asigs`: asignaciones del planificador ya quitadas ({sesionId: [asig]}), para la papelera. */
  function eliminar_(ss, evalId, asigs) {
    Papelera.papelearClase_(ss, evalId, asigs); // a la papelera antes de borrar (incluye su asistencia)
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, evalId);
    if (fila < 0) throw new Error('Evaluación no encontrada.');
    sh.deleteRow(fila);
    Asistencia.borrar_(ss, evalId); // quita su fila de _asistencia
    Planos.borrarDeClase_(ss, evalId); // el plano propio de una clase de parte del grupo, si lo tenía
    return { ok: true };
  }

  /** ¿Alguna evaluación usa esta clase? (para impedir borrar la clase) */
  function usaClase_(ss, claseId) {
    var datos = hoja_(ss).getDataRange().getValues();
    for (var i = 1; i < datos.length; i++) if (datos[i][1] === claseId) return true;
    return false;
  }

  /** Ids de las evaluaciones de un grupo (para la eliminación en cascada). */
  function idsDeClase_(ss, claseId) {
    var datos = hoja_(ss).getDataRange().getValues();
    var out = [];
    for (var i = 1; i < datos.length; i++) {
      if (datos[i][0] && datos[i][1] === claseId) out.push(datos[i][0]);
    }
    return out;
  }

  /** Marca (si=true) o desmarca la evaluación como archivada (col 10). */
  function archivar_(ss, evalId, si) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, evalId);
    if (fila < 0) throw new Error('Evaluación no encontrada.');
    sh.getRange(fila, 10).setValue(si ? 1 : '');
    return { ok: true };
  }

  /** Escribe el horario (col 11) de cada evalId del mapa, ya saneado. */
  function guardarHorarios_(ss, mapa) {
    var sh = hoja_(ss);
    var n = Math.max(0, sh.getLastRow() - 1);
    if (!n) return { ok: true };
    // La columna de ids se lee UNA vez para todo el mapa (antes, una por clase).
    var ids = sh.getRange(2, 1, n, 1).getValues(), filaDe = {};
    for (var i = 0; i < n; i++) if (ids[i][0] && !(ids[i][0] in filaDe)) filaDe[ids[i][0]] = i + 2;
    var nuevos = {}; // fila → horario saneado (JSON)
    Object.keys(mapa || {}).forEach(function (evalId) {
      var fila = filaDe[evalId];
      if (fila) nuevos[fila] = JSON.stringify(horarioValido_(mapa[evalId])); // sin fila: borrada entre abrir y guardar
    });
    var filas = Object.keys(nuevos).map(Number);
    if (!filas.length) return { ok: true };
    // Varias clases: UNA lectura y UNA escritura del tramo de la col 11 que
    // abarcan (antes, un setValue por clase). Va bajo el lock del usuario.
    var ini = Math.min.apply(null, filas), fin = Math.max.apply(null, filas);
    var rango = sh.getRange(ini, 11, fin - ini + 1, 1);
    var col = filas.length > 1 ? rango.getValues() : [[]];
    filas.forEach(function (f) { col[f - ini] = [nuevos[f]]; });
    rango.setValues(col);
    return { ok: true };
  }

  /**
   * Horario en forma canónica: lista de tramos {dia 0-6, hora HH:MM o '',
   * fin HH:MM o ''}. Desde v18 se admiten VARIOS tramos el mismo día (una clase
   * puede impartirse a primera hora y otra vez más tarde) y cada tramo lleva
   * hora de inicio y de fin. Se descartan tramos exactamente repetidos
   * (mismo día, inicio y fin) y los tramos sin inicio pero con fin (no aportan).
   */
  function horarioValido_(lista) {
    var out = [], vistos = {};
    (Array.isArray(lista) ? lista : []).forEach(function (h) {
      var dia = Number(h && h.dia);
      if (!(dia >= 0 && dia <= 6) || dia % 1 !== 0) return;
      var hora = String((h && h.hora) || '').trim();
      if (!/^\d{2}:\d{2}$/.test(hora)) hora = '';
      var fin = String((h && h.fin) || '').trim();
      if (!/^\d{2}:\d{2}$/.test(fin)) fin = '';
      // Un fin anterior o igual al inicio no tiene sentido: se ignora.
      if (fin && hora && fin <= hora) fin = '';
      var clave = dia + '|' + hora + '|' + fin;
      if (vistos[clave]) return;
      vistos[clave] = true;
      out.push({ dia: dia, hora: hora, fin: fin });
    });
    // Orden natural del horario: por día y, dentro del día, por hora de inicio
    // (los tramos sin hora, al final del día).
    out.sort(function (a, b) {
      if (a.dia !== b.dia) return a.dia - b.dia;
      return (a.hora || '99:99') < (b.hora || '99:99') ? -1
        : (a.hora || '99:99') > (b.hora || '99:99') ? 1 : 0;
    });
    return out;
  }

  /**
   * Fusiona un horario extra con el de la clase (al vincular una provisional):
   * los días que la clase ya tenía definidos mandan; los nuevos se añaden.
   */
  function fusionarHorario_(ss, evalId, extra) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, evalId);
    if (fila < 0) throw new Error('Evaluación no encontrada.');
    var actual = parseHorario_(sh.getRange(fila, 11).getValue());
    var vistos = {};
    actual.forEach(function (h) { vistos[h.dia + '|' + (h.hora || '') + '|' + (h.fin || '')] = true; });
    (Array.isArray(extra) ? extra : []).forEach(function (h) {
      var clave = (h && h.dia) + '|' + ((h && h.hora) || '') + '|' + ((h && h.fin) || '');
      if (h && !vistos[clave]) { actual.push(h); vistos[clave] = true; }
    });
    sh.getRange(fila, 11).setValue(JSON.stringify(horarioValido_(actual)));
  }

  function parseHorario_(json) {
    if (!json) return [];
    try { var v = JSON.parse(json); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }

  function indexarClases_(ss, clasesLista) {
    var idx = {};
    (clasesLista || Clases.listar_(ss)).forEach(function (c) { idx[c.claseId] = c; });
    return idx;
  }

  return {
    listar_: listar_, crear_: crear_, crearVarios_: crearVarios_, obtener_: obtener_, obtenerVarias_: obtenerVarias_, editar_: editar_,
    eliminar_: eliminar_, duplicar_: duplicar_, usaClase_: usaClase_, idsDeClase_: idsDeClase_,
    archivar_: archivar_, reordenar_: reordenar_,
    guardarHorarios_: guardarHorarios_,
    fusionarHorario_: fusionarHorario_, asociarGrupo_: asociarGrupo_,
    cambiarModo_: cambiarModo_, guardarAcs_: guardarAcs_, guardarAlumnado_: guardarAlumnado_,
    alumnosConAcs_: alumnosConAcs_, adaptadorCriterios_: adaptadorCriterios_
  };
})();
