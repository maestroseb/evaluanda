/**
 * Cursos académicos (p. ej. "2024-2025").
 *
 * Un solo cuaderno guarda TODOS los cursos: cada grupo (_clases) y cada clase
 * (_evaluaciones) lleva su campo `cursoAcademico`, y la interfaz filtra por el
 * curso activo (guardado en las propiedades del usuario). Así el cuaderno no se
 * multiplica en ficheros ni pestañas: lo único que crece con los años son unas
 * pocas filas más, que se escanean en milisegundos.
 */

/**
 * Cambia el curso activo y devuelve ya los datos filtrados de ese curso, para
 * repintar Clases y Grupos sin recargar toda la aplicación.
 */
function cambiarCurso(curso) {
  var ss = abrirCuaderno_();
  Cursos.fijar_(curso, ss);
  var clases = Clases.conOrigen_(Clases.listar_(ss)); // una sola lectura de _clases para todo
  return {
    cursos: Cursos.info_(ss, clases),
    clases: Cursos.filtrar_(clases, curso),
    evaluaciones: Cursos.filtrar_(Evaluaciones.listar_(ss, clases), curso)
  };
}

/**
 * Crea o edita un curso académico (nombre, centro, config). payload:
 *   { id?, anio, nombre, centro, config }
 * Sin `id` = curso NUEVO (id opaco, p. ej. un interino con un 2º centro el
 * mismo año); queda activo. Con `id` = editar ese curso en su sitio
 * (materializa el curso-año la 1ª vez sin cambiar su clave, así los grupos
 * existentes siguen enganchados). Devuelve el estado del curso ya activo.
 */
function guardarCurso(payload) {
  payload = payload || {};
  var ss = abrirCuaderno_();
  // Escribe curso (_meta) y calendario (_calendario): serializado para que dos
  // guardados del panel «Editar curso» no se pisen. Las lecturas del final se
  // hacen dentro del mismo lock, así devuelven ya lo recién guardado.
  return conLockUsuario_(function () {
    var id = Cursos.guardar_(ss, payload);
    Cursos.fijar_(id, ss);
    // El calendario del curso (inicio/fin/festivos) vive en su propia pestaña,
    // con la misma clave (cursoId). Se guarda aquí para que todo el curso —datos
    // y calendario— se edite desde un único panel.
    var cal = payload.calendario
      ? Calendario.guardar_(ss, id, payload.calendario)
      : Calendario.obtener_(ss, id);
    var clases = Clases.conOrigen_(Clases.listar_(ss));
    return {
      cursos: Cursos.info_(ss, clases),
      clases: Cursos.filtrar_(clases, id),
      evaluaciones: Cursos.filtrar_(Evaluaciones.listar_(ss, clases), id),
      calendario: cal
    };
  }, 'El curso');
}


/**
 * Elimina PERMANENTEMENTE un curso académico y TODO lo asociado a él: sus grupos
 * y sus clases (con notas, unidades y actividades), y su planificación de clase.
 * También borra su calendario y su ficha en _cursos. Es IRREVERSIBLE: no pasa por
 * la papelera (lo que se manda a ella durante el borrado se purga en el acto).
 *
 * Por seguridad exige `anioConfirma` = el año académico REAL del curso ("AAAA-AAAA");
 * si no coincide, no borra nada. Tras eliminar, activa otro curso (el más reciente
 * que quede, o el natural) y devuelve el estado ya repintado.
 *
 * NO toca contenido reutilizable entre cursos: eventos y reuniones del centro,
 * unidades y plantillas de la planificación, ni los criterios propios.
 */
function eliminarCurso(id, anioConfirma) {
  id = String(id || '').trim();
  if (!id) throw new Error('Falta el curso a eliminar.');
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () {
    return Cursos.eliminar_(ss, id, anioConfirma);
  }, 'El curso');
}


var Cursos = (function () {

  /** Curso académico natural según la fecha: de septiembre a agosto. */
  function actual_() {
    var d = new Date();
    var y = d.getFullYear();
    // getMonth() es 0-based: 8 = septiembre.
    return (d.getMonth() >= 8) ? (y + '-' + (y + 1)) : ((y - 1) + '-' + y);
  }

  /** Curso activo guardado; si no hay ninguno, el natural del calendario.
   *  (Del memo de propiedades: el arranque lo consulta varias veces.) */
  function activo_() {
    return propUsuario_('cursoActivo') || actual_();
  }

  /**
   * Fija el curso activo. Para quien usa el conector de IA se apunta también en el
   * cuaderno (_meta): su API es otro proyecto, no ve las propiedades de la app y lo lee de ahí.
   */
  function fijar_(curso, ss) {
    if (!curso || !String(curso).trim()) throw new Error('Falta el curso académico.');
    ponerPropUsuario_('cursoActivo', String(curso).trim());
    // Solo para quien usa el conector (el resto no paga la lectura y escritura de
    // _meta). Un fallo aquí no tumba el cambio de curso (la app lee la propiedad): la
    // API seguiría en el anterior hasta el próximo cambio o la próxima descarga.
    if (propUsuario_('mcpDescargada') === '1') {
      try { Datos.setMeta_(ss, 'cursoActivo', String(curso).trim()); }
      catch (e) { Logger.log('Curso activo → _meta: ' + e); }
    }
    return activo_();
  }

  /** Un año "YYYY-YYYY" hace de su propio id cuando el curso no está materializado. */
  function esAnio_(v) { return /^\d{4}-\d{4}$/.test(String(v || '')); }

  function parseConfig_(j) {
    if (!j) return {};
    try { var v = JSON.parse(j); return (v && typeof v === 'object') ? v : {}; } catch (e) { return {}; }
  }

  /** Filas de _cursos indexadas por cursoId: { id: {id, anio, nombre, centro, config, orden} }. */
  function materializados_(ss, valores) {
    var out = {};
    var datos = valores;
    if (!datos) {
      var sh = ss.getSheetByName(HOJAS.CURSOS);
      if (!sh || sh.getLastRow() < 2) return out;
      datos = sh.getDataRange().getValues();
    }
    datos.slice(1).forEach(function (f) { // sin la cabecera
      var id = String(f[0] || '').trim();
      if (!id) return;
      out[id] = {
        id: id,
        anio: String(f[1] || '').trim() || (esAnio_(id) ? id : ''),
        nombre: String(f[2] || '').trim(),
        centro: String(f[3] || '').trim(),
        config: parseConfig_(f[4]),
        orden: Number(f[5]) || 0
      };
    });
    return out;
  }

  /** Ficha (objeto) de un curso por su id, esté materializado o sea un curso-año. */
  function ficha_(id, mat) {
    id = String(id || '').trim();
    if (mat[id]) return mat[id];
    return { id: id, anio: esAnio_(id) ? id : '', nombre: '', centro: '', config: {}, orden: 0 };
  }

  /**
   * Todos los cursos como objetos, recientes primero: los presentes en los
   * grupos + los materializados en _cursos + el activo + el año natural.
   * Cada uno: { id, anio, nombre, centro, config }.
   */
  /**
   * ¿Algún curso de la lista cubre ya ese año académico? True si el propio
   * año-id ya está (tenga datos o no) o si hay un curso materializado con ese
   * `anio`. Sirve para NO inyectar el «curso natural» por fecha cuando el profe
   * ya tiene un curso de ese año (creado a mano o con grupos dentro): así no
   * aparece un duplicado fantasma. Es solo de presentación: no borra ni oculta
   * ningún curso con datos, solo evita añadir una entrada redundante.
   */
  function cubreAnio_(ids, mat, anio) {
    if (!anio) return false;
    if (ids[anio]) return true;
    return Object.keys(ids).some(function (id) { return mat[id] && mat[id].anio === anio; });
  }

  function lista_(ss, clasesLista, valoresCursos) {
    var mat = materializados_(ss, valoresCursos);
    var ids = {};
    (clasesLista || Clases.listar_(ss)).forEach(function (c) {
      if (c.cursoAcademico) ids[c.cursoAcademico] = 1;
    });
    Object.keys(mat).forEach(function (id) { ids[id] = 1; });
    // Curso natural por fecha (y curso activo): se añaden como entrada propia
    // SOLO si ningún curso cubre ya ese año. Antes se añadían siempre y, al
    // llegar septiembre, salía un «26-27» fantasma y vacío junto al curso que el
    // profe ya había creado (con id interno propio). Con la comprobación, el
    // curso que ya tiene datos (o que se creó a mano) es el que se queda.
    var nat = actual_();
    if (!cubreAnio_(ids, mat, nat)) ids[nat] = 1;
    var act = activo_();
    if (!cubreAnio_(ids, mat, act)) ids[act] = 1;
    return Object.keys(ids).map(function (id) { return ficha_(id, mat); }).sort(function (a, b) {
      // Año descendente (recientes primero); a igualdad, por nombre/centro.
      if (a.anio !== b.anio) return a.anio < b.anio ? 1 : -1;
      var na = a.nombre || a.centro, nb = b.nombre || b.centro;
      return na < nb ? -1 : na > nb ? 1 : 0;
    });
  }

  function info_(ss, clasesLista, valoresCursos) {
    return { activo: activo_(), actual: actual_(), lista: lista_(ss, clasesLista, valoresCursos) };
  }

  /**
   * Crea (sin id) o actualiza (con id) un curso y devuelve su id. Al crear,
   * el id es opaco; al editar un curso-año por primera vez, se materializa con
   * cursoId = su propio año (la clave no cambia y los grupos siguen enganchados).
   */
  function guardar_(ss, payload) {
    var id = String(payload.id || '').trim();
    var creando = !id;
    if (creando) id = Datos.nuevoId_('curso');

    var anio = String(payload.anio || '').trim();
    if (!esAnio_(anio)) anio = esAnio_(id) ? id : actual_();
    var nombre = String(payload.nombre || '').trim().slice(0, 80);
    var centro = String(payload.centro || '').trim().slice(0, 80);
    var config = (payload.config && typeof payload.config === 'object') ? payload.config : {};

    var sh = ss.getSheetByName(HOJAS.CURSOS);
    var fila = Datos.filaDeId_(sh, id); // col 1 = cursoId
    if (fila < 0) {
      var mat = materializados_(ss);
      var orden = Datos.siguienteOrden_(Object.keys(mat).map(function (k) { return mat[k]; }));
      sh.appendRow(sinFormulas_([id, anio, nombre, centro, JSON.stringify(config), orden, new Date().toISOString()]));
    } else {
      // Conserva orden y creado (col 6-7); reescribe id..config (col 1-5).
      sh.getRange(fila, 1, 1, 5).setValues([sinFormulas_([id, anio, nombre, centro, JSON.stringify(config)])]);
    }
    return id;
  }

  /** Filtra una lista (con campo cursoAcademico) al curso dado; vacío = natural. */
  function filtrar_(filas, curso) {
    var nat = actual_();
    return (filas || []).filter(function (x) {
      return (x.cursoAcademico || nat) === curso;
    });
  }

  /**
   * Asigna cursoAcademico = curso natural a las filas antiguas que lo tengan
   * vacío (una sola pasada, idempotente). No toca las que ya tienen valor, así
   * que es seguro llamarla en cada arranque. Col 9 en _clases y _evaluaciones.
   */
  function backfill_(ss) {
    // Solo hace falta una vez por usuario: las filas nuevas ya nacen con
    // cursoAcademico. Un flag evita releer dos hojas en cada arranque.
    if (propUsuario_('backfillCursos') === '1') return;
    var curso = actual_();
    [HOJAS.CLASES, HOJAS.EVALUACIONES].forEach(function (nombre) {
      var sh = ss.getSheetByName(nombre);
      if (!sh || sh.getLastRow() < 2) return;
      var n = sh.getLastRow() - 1;
      var ids = sh.getRange(2, 1, n, 1).getValues();
      var cursos = sh.getRange(2, 9, n, 1).getValues();
      var cambios = false;
      for (var i = 0; i < n; i++) {
        if (ids[i][0] && (cursos[i][0] === '' || cursos[i][0] == null)) {
          cursos[i][0] = curso; cambios = true;
        }
      }
      if (cambios) sh.getRange(2, 9, n, 1).setValues(cursos);
    });
    ponerPropUsuario_('backfillCursos', '1');
  }

  /**
   * Invalida el flag del backfill. Hay que llamarla cuando entren filas que
   * pueden venir sin cursoAcademico (importar una copia antigua, restaurar de
   * la papelera): el siguiente arranque volverá a estamparlas.
   */
  function invalidarBackfill_() {
    borrarPropUsuario_('backfillCursos');
    // La misma entrada de datos antiguos (importar, restaurar) puede traer
    // sesiones/unidades sin curso académico: que el planner las vuelva a estampar.
    Planner.invalidarBackfillPlanner_();
  }

  /**
   * Año académico REAL ("AAAA-AAAA") de un cursoId. El id activo puede ser
   * opaco (un curso creado desde «Editar curso» lleva un id tipo `curso_xxx`,
   * PRIVADO de este cuaderno) o ser ya el propio año. Para coordenadas que se
   * COMPARTEN entre profes (p. ej. la planificación compartida del centro) hay
   * que usar el año real, no el id opaco: si no, dos profes del mismo curso
   * escolar —cada uno con su propio curso materializado— nunca coincidirían.
   * Sin materializar y sin ser año → el año natural del calendario.
   */
  function anioDe_(ss, id) {
    id = String(id || '').trim();
    if (esAnio_(id)) return id;
    var mat = materializados_(ss);
    if (mat[id] && esAnio_(mat[id].anio)) return mat[id].anio;
    return actual_();
  }

  /** Borra (si existe) la fila cuyo id está en la columna 1 de la pestaña dada. */
  function borrarFila_(ss, nombreHoja, id) {
    var sh = ss.getSheetByName(nombreHoja);
    if (!sh) return;
    var fila = Datos.filaDeId_(sh, id);
    if (fila > 0) sh.deleteRow(fila);
  }

  /**
   * Borrado permanente de un curso (ver `eliminarCurso`). Todo el trabajo va
   * dentro del lock de usuario que abre `eliminarCurso`.
   */
  function eliminar_(ss, id, anioConfirma) {
    id = String(id || '').trim();
    if (!id) throw new Error('Falta el curso a eliminar.');
    // Confirmación: hay que escribir el año académico REAL del curso.
    var anio = anioDe_(ss, id);
    if (String(anioConfirma || '').trim() !== anio) {
      throw new Error('Para eliminar el curso escribe su año exacto: ' + anio + '.');
    }
    var eraActivo = (activo_() === id);

    // 1) Grupos del curso: la MISMA regla que usa la interfaz para decidir qué
    //    pertenece al curso (por su clave, no por el año). Y sus evalId (clases),
    //    que luego sirven para limpiar la planificación.
    var grupos = filtrar_(Clases.listar_(ss), id).map(function (g) { return g.claseId; });
    var evalIds = [];
    grupos.forEach(function (claseId) {
      Evaluaciones.idsDeClase_(ss, claseId).forEach(function (e) { evalIds.push(e); });
    });

    // 2) Borrado en cascada por los caminos de confianza, que pasan por la
    //    papelera. Se anota antes qué había en la papelera para purgar después
    //    SOLO lo que este borrado añada. Primero las unidades de cada clase (con
    //    sus actividades y notas), que la cascada del grupo no toca por sí sola;
    //    luego los grupos con sus clases (evaluaciones).
    var papeleraAntes = Papelera.idsActuales_(ss);
    evalIds.forEach(function (evalId) {
      Unidades.listar_(ss, evalId).forEach(function (u) { Unidades.eliminar_(ss, u.unidadId); });
    });
    grupos.forEach(function (claseId) { Clases.eliminarConTodo_(ss, claseId); });

    // 3) Planificación de clase: quita de las sesiones las clases borradas; las
    //    sesiones que se queden sin ninguna se eliminan (a la papelera también).
    Planner.purgarClases_(ss, evalIds);

    // 4) Purga permanente de todo lo que 2) y 3) mandaron a la papelera.
    Papelera.purgarNuevas_(ss, papeleraAntes);

    // 5) Calendario del curso (su fila lleva la clave del curso como id) y ficha
    //    del curso en _cursos (si estaba materializado).
    borrarFila_(ss, HOJAS.CALENDARIO, id);
    borrarFila_(ss, HOJAS.CURSOS, id);

    // 6) Si borramos el curso activo, activa otro: el más reciente que quede
    //    (lista_ va de recientes a antiguos) o, en último caso, el natural.
    if (eraActivo) {
      var otro = null;
      lista_(ss).some(function (c) { if (c.id !== id) { otro = c.id; return true; } return false; });
      fijar_(otro || actual_(), ss);
    }

    // 7) Estado ya repintado del curso que queda activo.
    var clases = Clases.conOrigen_(Clases.listar_(ss));
    return {
      eliminado: id,
      cursos: info_(ss, clases),
      clases: filtrar_(clases, activo_()),
      evaluaciones: filtrar_(Evaluaciones.listar_(ss, clases), activo_())
    };
  }

  return {
    actual_: actual_, activo_: activo_, fijar_: fijar_, anioDe_: anioDe_,
    info_: info_, filtrar_: filtrar_, backfill_: backfill_,
    invalidarBackfill_: invalidarBackfill_, eliminar_: eliminar_,
    guardar_: guardar_, materializados_: materializados_
  };
})();
