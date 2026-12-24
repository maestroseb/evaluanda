/**
 * Importación desde Google Classroom.
 *
 * En g.educaand.es los cursos de Classroom se exportan desde Séneca, así que
 * el nombre del alumnado ya suele venir en el formato «Apellidos, Nombre» que
 * usa la app. Aun así reconstruimos el nombre desde los campos estructurados
 * (familyName / givenName) para dejarlo siempre en ese orden, y la lista se
 * vuelca en el cuadro editable del modal para una revisión final.
 *
 * Requiere el servicio avanzado «Classroom» y los scopes
 * classroom.courses.readonly y classroom.rosters.readonly (solo lectura).
 *
 * Funciones públicas (sin guion bajo) = invocables desde el frontend.
 */

/** Cursos de Classroom donde el profe es docente (activos), para el desplegable. */
function listarCursosClassroom() {
  exigirPermiso_('classroom');
  return ClassroomImp.listarCursos_();
}

/** Alumnado de un curso de Classroom, en formato «Apellidos, Nombre». */
function alumnosCursoClassroom(courseId) {
  exigirPermiso_('classroom');
  return ClassroomImp.alumnos_(courseId);
}

/**
 * Para el modal de importar notas en una unidad: cursos de Classroom y el curso
 * al que está vinculado el grupo (para dejarlo elegido).
 */
function inicioNotasClassroom(claseId) {
  exigirPermiso_('classroomnotas');
  var r = ClassroomImp.listarCursos_();
  // Solo la celda del vínculo: sin cargar (ni descifrar) el alumnado del grupo.
  if (r.ok && claseId) r.vinculado = Clases.classroom_(abrirCuaderno_(), claseId).c;
  return r;
}

/** Tareas con puntuación de un curso de Classroom (las más recientes primero). */
function tareasCursoClassroom(courseId) {
  exigirPermiso_('classroomnotas');
  return ClassroomImp.tareas_(courseId);
}

/**
 * Vista previa de la importación de una tarea en la unidad: alumnado del grupo
 * emparejado con el de Classroom y la nota de cada uno ya en la escala de la
 * columna. p: {courseId, courseWorkId, actividadId? (reimportar), borradores}.
 */
function previaNotasClassroom(unidadId, p) {
  exigirPermiso_('classroomnotas');
  return ClassroomImp.previa_(abrirCuaderno_(), unidadId, p);
}

/**
 * Importa las notas revisadas en la vista previa: guarda el emparejamiento en el
 * grupo, crea la columna (Nota directa) si es la primera vez y escribe las notas.
 * p: {courseId, courseWorkId, actividadId?, titulo, borradores,
 *     mapa: {alumnoId: userId}, valores: {alumnoId: valor}, base: {alumnoId: valor}}.
 */
function importarNotasClassroom(unidadId, p) {
  exigirPermiso_('classroomnotas');
  var ss = abrirCuaderno_();
  return conLockActividades_(function () { return ClassroomImp.importar_(ss, unidadId, p); });
}

var ClassroomImp = (function () {

  /** ¿Está disponible el servicio avanzado de Classroom en este despliegue? */
  function disponible_() {
    return (typeof Classroom !== 'undefined') && Classroom && Classroom.Courses;
  }

  function listarCursos_() {
    if (!disponible_()) return { ok: false, error: 'Classroom no está disponible.' };
    try {
      var out = [], pageToken = null;
      do {
        var r = Classroom.Courses.list({
          teacherId: 'me', courseStates: ['ACTIVE'], pageSize: 100, pageToken: pageToken
        });
        (r.courses || []).forEach(function (c) {
          out.push({ id: c.id, nombre: c.name || '(sin nombre)',
            seccion: c.section || '' });
        });
        pageToken = r.nextPageToken;
      } while (pageToken);
      // Alfabético para que sea fácil localizar el curso.
      out.sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); });
      return { ok: true, cursos: out };
    } catch (e) {
      return { ok: false, error: errTexto_(e) };
    }
  }

  function alumnos_(courseId) {
    if (!disponible_()) return { ok: false, error: 'Classroom no está disponible.' };
    if (!courseId) return { ok: false, error: 'Falta el curso.' };
    try {
      var nombres = [], pageToken = null;
      do {
        var r = Classroom.Courses.Students.list(courseId, { pageSize: 100, pageToken: pageToken });
        (r.students || []).forEach(function (s) {
          var n = nombreSeneca_(s.profile && s.profile.name);
          if (n) nombres.push(n);
        });
        pageToken = r.nextPageToken;
      } while (pageToken);
      // Orden alfabético por «Apellidos, Nombre» (locale español).
      nombres.sort(function (a, b) { return a.localeCompare(b, 'es'); });
      return { ok: true, alumnos: nombres };
    } catch (e) {
      return { ok: false, error: errTexto_(e) };
    }
  }

  /**
   * Nombre en «Apellidos, Nombre» a partir del Name de Classroom. Prefiere los
   * campos estructurados (familyName / givenName); si no los hay, usa fullName
   * tal cual (en g.educaand suele venir ya de Séneca en el orden correcto).
   */
  function nombreSeneca_(name) {
    if (!name) return '';
    var ap = (name.familyName || '').trim();
    var no = (name.givenName || '').trim();
    if (ap && no) return ap + ', ' + no;
    return (name.fullName || ap || no || '').trim();
  }

  /** Unidad + clase (con su grupo) de una unidad; corta si la clase no tiene grupo. */
  function grupo_(ss, unidadId) {
    var u = Unidades.obtener_(ss, unidadId);
    if (!u) throw new Error('Unidad no encontrada.');
    var ev = Evaluaciones.obtener_(ss, u.evalId);
    if (!ev.clase.claseId) throw new Error('Esta clase aún no tiene grupo de alumnado.');
    return ev;
  }

  function tareas_(courseId) {
    if (!disponible_()) return { ok: false, error: 'Classroom no está disponible.' };
    if (!courseId) return { ok: false, error: 'Falta el curso.' };
    try {
      var out = [], pageToken = null;
      do {
        var r = Classroom.Courses.CourseWork.list(courseId, {
          courseWorkStates: ['PUBLISHED'], pageSize: 100, pageToken: pageToken
        });
        (r.courseWork || []).forEach(function (t) {
          if (Number(t.maxPoints) > 0) out.push({ id: t.id, titulo: t.title || '(sin título)', max: Number(t.maxPoints) });
        });
        pageToken = r.nextPageToken;
      } while (pageToken);
      return { ok: true, tareas: out };
    } catch (e) {
      return { ok: false, error: errTexto_(e) };
    }
  }

  /** Alumnado de un curso con su userId: [{userId, nombre}]. */
  function estudiantes_(courseId) {
    var out = [], pageToken = null;
    do {
      var r = Classroom.Courses.Students.list(courseId, { pageSize: 100, pageToken: pageToken });
      (r.students || []).forEach(function (s) {
        out.push({ userId: s.userId, nombre: nombreSeneca_(s.profile && s.profile.name) || s.userId });
      });
      pageToken = r.nextPageToken;
    } while (pageToken);
    return out;
  }

  /** Nota de cada alumno/a en la tarea: {userId: puntos}. Sin borradores, solo las devueltas. */
  function notasTarea_(courseId, courseWorkId, borradores) {
    var out = {}, pageToken = null;
    do {
      var r = Classroom.Courses.CourseWork.StudentSubmissions.list(courseId, courseWorkId,
        { pageSize: 100, pageToken: pageToken });
      (r.studentSubmissions || []).forEach(function (s) {
        var g = s.assignedGrade != null ? s.assignedGrade : (borradores ? s.draftGrade : null);
        if (g != null && !isNaN(Number(g))) out[s.userId] = Number(g);
      });
      pageToken = r.nextPageToken;
    } while (pageToken);
    return out;
  }

  /** Clave para comparar nombres: sin tildes, signos ni mayúsculas y con las
   *  palabras ordenadas («Pérez López, Ana» = «Ana Perez Lopez»). */
  function claveNombre_(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').sort().join(' ');
  }

  /**
   * Empareja el alumnado del grupo con el de Classroom: primero por el mapa
   * guardado (userId) y, para el resto, por nombre cuando la coincidencia es
   * única en ambos lados. Devuelve {alumnoId: userId}.
   */
  function emparejar_(alumnos, gc, mapa) {
    var porId = {}, porClave = {}, cuenta = {}, usados = {}, out = {};
    gc.forEach(function (g) {
      porId[g.userId] = 1;
      var k = claveNombre_(g.nombre);
      (porClave[k] || (porClave[k] = [])).push(g.userId);
    });
    alumnos.forEach(function (a) {
      var u = mapa[a.id];
      if (u && porId[u] && !usados[u]) { out[a.id] = u; usados[u] = 1; }
      var k = claveNombre_(a.nombre);
      cuenta[k] = (cuenta[k] || 0) + 1;
    });
    alumnos.forEach(function (a) {
      if (out[a.id]) return;
      var k = claveNombre_(a.nombre), c = porClave[k] || [];
      if (cuenta[k] === 1 && c.length === 1 && !usados[c[0]]) { out[a.id] = c[0]; usados[c[0]] = 1; }
    });
    return out;
  }

  /** Nota de Classroom (fracción 0-1) en la escala de la columna: Nota directa
   *  (0-10, sin columna aún) o Ítems (medios ítems). Otro tipo: null. */
  function valorEnColumna_(act, frac) {
    var tipo = act ? act.tipo : 'nota';
    if (tipo === 'nota') return Math.round(Math.min(1, frac) * 1000) / 100;
    if (tipo === 'items') return Math.round(Math.min(1, frac) * act.numItems * 2) / 2;
    return null;
  }

  function actividad_(ss, unidadId, actividadId) {
    var act = Actividades.listar_(ss, unidadId).filter(function (a) { return a.actividadId === actividadId; })[0];
    if (!act) throw new Error('Actividad no encontrada.');
    if (act.tipo !== 'nota' && act.tipo !== 'items') {
      throw new Error('Solo se importan notas en columnas de tipo Nota directa o Ítems.');
    }
    if (act.desglose) throw new Error('Quita la nota por criterio de la columna para importar en ella.');
    return act;
  }

  function previa_(ss, unidadId, p) {
    if (!disponible_()) return { ok: false, error: 'Classroom no está disponible.' };
    if (!p || !p.courseId || !p.courseWorkId) return { ok: false, error: 'Elige el curso y la tarea.' };
    var ev = grupo_(ss, unidadId);
    var act = p.actividadId ? actividad_(ss, unidadId, p.actividadId) : null;
    var tarea, gc, notas;
    try {
      tarea = Classroom.Courses.CourseWork.get(p.courseId, p.courseWorkId);
      gc = estudiantes_(p.courseId);
      notas = notasTarea_(p.courseId, p.courseWorkId, !!p.borradores);
    } catch (e) {
      return { ok: false, error: errTexto_(e) };
    }
    var max = Number(tarea.maxPoints) || 0;
    if (!max) return { ok: false, error: 'Esa tarea no tiene puntuación en Classroom.' };
    var vinculo = Clases.classroom_(ss, ev.clase.claseId);
    var mapa = emparejar_(ev.clase.alumnos, gc, vinculo.c === p.courseId ? vinculo.m : {});
    var actuales = act ? (Notas.leer_(ss, unidadId)[act.actividadId] || {}) : {};
    var ult = (act && act.classroom) ? act.classroom.u : {};
    return {
      ok: true, titulo: tarea.title || '(sin título)', max: max,
      escala: act ? act.tipo : 'nota', numItems: act ? act.numItems : 10,
      // Alumnado de Classroom con su nota ya convertida (null = sin nota).
      gc: gc.map(function (g) {
        return { userId: g.userId, nombre: g.nombre,
          valor: g.userId in notas ? valorEnColumna_(act, notas[g.userId] / max) : null };
      }).sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }),
      // Alumnado del grupo: emparejamiento, valor actual y el último importado.
      filas: ev.clase.alumnos.map(function (a) {
        return { alumnoId: a.id, nombre: a.nombre, userId: mapa[a.id] || '',
          actual: actuales[a.id] != null ? actuales[a.id] : null, ult: ult[a.id] != null ? ult[a.id] : null };
      })
    };
  }

  function importar_(ss, unidadId, p) {
    if (!p || !p.courseId || !p.courseWorkId) throw new Error('Elige el curso y la tarea.');
    var ev = grupo_(ss, unidadId);
    var enGrupo = {};
    ev.clase.alumnos.forEach(function (a) { enGrupo[a.id] = 1; });
    // Emparejamiento: se guarda en el grupo (sirve para las siguientes tareas).
    var cambios = {};
    Object.keys(p.mapa || {}).forEach(function (alId) { if (enGrupo[alId]) cambios[alId] = p.mapa[alId]; });
    Clases.vincularClassroom_(ss, ev.clase.claseId, String(p.courseId), cambios);

    var act = p.actividadId ? actividad_(ss, unidadId, p.actividadId) : null;
    var tope = act && act.tipo === 'items' ? act.numItems : 10;
    var valores = {}, base = {};
    Object.keys(p.valores || {}).forEach(function (alId) {
      var v = Number(p.valores[alId]);
      if (!enGrupo[alId] || p.valores[alId] == null || isNaN(v)) return;
      valores[alId] = Math.max(0, Math.min(tope, v));
      if (p.base && p.base[alId] != null) base[alId] = p.base[alId];
    });
    var gc = { c: String(p.courseId), t: String(p.courseWorkId), b: !!p.borradores,
      u: Object.assign((act && act.classroom && act.classroom.t === String(p.courseWorkId)) ? act.classroom.u : {}, valores) };
    if (act) Actividades.setClassroom_(ss, act.actividadId, gc);
    else act = Actividades.crear_(ss, unidadId, { nombre: String(p.titulo || 'Classroom').slice(0, 100), tipo: 'nota',
      criterios: [], numItems: 0, classroom: gc });
    var items = {}, bases = {};
    items[act.actividadId] = valores;
    bases[act.actividadId] = base;
    // Con base: solo se escriben las celdas que cambian (fusión por celda).
    var r = Notas.guardar_(ss, unidadId, items, bases);
    return { ok: true, rev: r.rev, prev: r.prev };
  }

  function errTexto_(e) {
    var m = (e && e.message) || String(e);
    // Mensaje amable ante el error típico de permiso/servicio no habilitado.
    // Cubre el texto en inglés Y en español ("No tienes permiso…"): si no, se
    // mostraría la excepción cruda con la URL del scope (confuso para el profe).
    if (/permiso|permission|insufficient|not been used|classroom|scope|\b403\b|autoriz/i.test(m)) {
      return 'No se pudo acceder a Google Classroom: falta autorizar ese permiso. ' +
        'Se añadió después de tu primer acceso, así que tienes que volver a dar permiso: ' +
        'quita el acceso a la app en tu cuenta de Google ' +
        '(myaccount.google.com/permissions → busca Evaluanda → «Quitar acceso») y vuelve a ' +
        'abrir Evaluanda; al entrar acepta el permiso de Classroom. Cerrar sesión o borrar ' +
        'cookies NO basta.';
    }
    return m;
  }

  return { listarCursos_: listarCursos_, alumnos_: alumnos_, tareas_: tareas_,
    previa_: previa_, importar_: importar_ };
})();
