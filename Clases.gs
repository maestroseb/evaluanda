/**
 * Clases: la lista de alumnado + curso, reutilizable en varias evaluaciones.
 *
 * El alumnado va serializado como JSON en la columna "alumnos": [{id, nombre}].
 * Cada alumno tiene un id estable para conservar sus notas aunque se reordene
 * o renombre la clase.
 *
 * Funciones públicas (sin guion bajo) = invocables desde el frontend.
 */

/** Crea una clase. payload: {nombre, curso, alumnos:[{nombre}]} */
function crearClase(payload) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Clases.crear_(ss, payload); }, 'El grupo');
}

function obtenerClase(claseId) {
  return Clases.obtener_(abrirCuaderno_(), claseId);
}

/** Reemplaza el alumnado de una clase. alumnos: [{id?, nombre, antes?}] (`antes`: el nombre
 *  del que partía quien edita; si no lo ha cambiado, vale el que haya guardado). */
function actualizarAlumnosClase(claseId, alumnos) {
  return Clases.actualizarAlumnos_(abrirCuaderno_(), claseId, alumnos);
}

/** Lleva altas y bajas de un grupo a otros con su alumnado. cambios: [{claseId, altas: [id], bajas: [id]}] */
function sincronizarAlumnos(claseId, cambios) {
  return Clases.sincronizar_(abrirCuaderno_(), claseId, cambios);
}

/** Edita nombre, color e icono de un grupo (no toca curso ni alumnado). */
function editarClase(claseId, payload) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Clases.editar_(ss, claseId, payload); }, 'El grupo');
}

function eliminarClase(claseId) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Clases.eliminar_(ss, claseId); }, 'El grupo');
}

/** Elimina un grupo Y todas sus clases (evaluaciones) en cascada. */
function eliminarClaseConTodo(claseId) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Clases.eliminarConTodo_(ss, claseId); }, 'El grupo');
}

/** Archiva (si=true) o restaura (si=false) un grupo: fuera de la vista, sin borrar. */
function archivarClase(claseId, si) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Clases.archivar_(ss, claseId, si); }, 'El grupo');
}

/** Reordena los grupos según el nuevo orden de ids en la rejilla. */
function reordenarClases(ids) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Clases.reordenar_(ss, ids); }, 'El grupo');
}

/** Fija las marcas (icono + texto) de un alumno/a. marcas: [{ic, d}]. */
function setMarcasAlumno(claseId, alumnoId, marcas) {
  return Clases.setMarcas_(abrirCuaderno_(), claseId, alumnoId, marcas);
}


var Clases = (function () {

  function hoja_(ss) { return ss.getSheetByName(HOJAS.CLASES); }

  function listar_(ss, valores) {
    // 'valores' opcional: filas ya leídas (lectura rápida en bloque). Sin él,
    // se lee la pestaña como siempre — comportamiento idéntico al de antes.
    var datos = valores || hoja_(ss).getDataRange().getValues();
    var out = [];
    for (var i = 1; i < datos.length; i++) {
      var f = datos[i];
      if (!f[0]) continue;
      out.push({
        claseId: f[0], nombre: f[1], curso: f[2], creado: f[3],
        numAlumnos: contar_(f[4]), color: colorHex_(f[5]), icono: f[6] || '',
        orden: Number(f[7]) || 0, cursoAcademico: f[8] || '',
        archivado: !!f[10],
        // Grupos Mixto: niveles presentes (el nivel va en claro, no hace falta
        // descifrar) para acotar el selector de áreas al crear una clase.
        niveles: f[2] === 'Mixto' ? nivelesDe_(f[4]) : []
      });
      // Ids del alumnado (en claro), solo para el servidor: no enumerable, no viaja al cliente.
      Object.defineProperty(out[out.length - 1], 'ids', { value: idsDe_(f[4]) });
    }
    out.sort(function (a, b) { return a.orden - b.orden; }); // orden guardado (0 = antiguos)
    return out;
  }

  /**
   * Añade `de` (claseIds) a los grupos hechos con alumnado de otros (optativas): los grupos más
   * antiguos del mismo curso académico donde está al menos la mitad de su gente, de más a menos.
   * Uno archivado no es origen de los demás; ni uno solo y menor (3ºA creado después de su optativa).
   */
  function conOrigen_(grupos) {
    var primero = {}, tam = {};
    grupos.slice().sort(function (a, b) { return String(a.creado) < String(b.creado) ? -1 : 1; }).forEach(function (c) {
      var n = {}, total = 0;
      c.ids.forEach(function (id) {
        var k = c.cursoAcademico + '|' + (c.archivado ? 1 : 0) + '|' + id, o = primero[k];
        if (o) { n[o] = (n[o] || 0) + 1; total++; } else primero[k] = c.claseId;
      });
      var de = Object.keys(n).sort(function (a, b) { return n[b] - n[a]; });
      tam[c.claseId] = c.ids.length;
      if (total && total * 2 >= c.ids.length && (de.length > 1 || tam[de[0]] >= c.ids.length)) c.de = de;
    });
    return grupos;
  }

  function crear_(ss, payload) {
    validar_(payload && payload.nombre, 'el nombre de la clase');
    validar_(payload.curso, 'el curso');
    var claseId = Datos.nuevoId_('c');
    var alumnos = normalizarAlumnos_(payload.alumnos || []);
    var datos = hoja_(ss).getDataRange().getValues();
    heredarMarcas_(datos, alumnos);
    var orden = Datos.siguienteOrden_(listar_(ss, datos));
    var cursoAcad = (payload.cursoAcademico && String(payload.cursoAcademico).trim())
      || Cursos.activo_();
    hoja_(ss).appendRow(sinFormulas_([
      claseId, payload.nombre.trim(), payload.curso,
      new Date().toISOString(), serializar_(alumnos),
      payload.color || '', payload.icono || '', orden, cursoAcad, ''
    ]));
    return obtener_(ss, claseId);
  }

  /** Reordena los grupos según la lista de ids (col 8 = orden), en una escritura. */
  function reordenar_(ss, ids) {
    return Datos.reordenarPorIds_(hoja_(ss), 8, ids); // col 8 = orden
  }

  function obtener_(ss, claseId) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, claseId);
    if (fila < 0) throw new Error('Clase no encontrada.');
    var f = sh.getRange(fila, 1, 1, 10).getValues()[0];
    return ficha_(f, deserializar_(f[4]), deserializar_(f[9]));
  }

  /** Ficha del grupo a partir de su fila (cols 1-10) y del alumnado ya descifrado. */
  function ficha_(f, alumnos, bajas) {
    return {
      claseId: f[0], nombre: f[1], curso: f[2], creado: f[3],
      alumnos: alumnos, color: colorHex_(f[5]), icono: f[6] || '',
      cursoAcademico: f[8] || '',
      // Alumnado retirado de la lista: permite reincorporar con sus notas.
      bajas: bajas
    };
  }

  /** Actualiza nombre (col 2), color (col 6) e icono (col 7). */
  function editar_(ss, claseId, payload) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, claseId);
    if (fila < 0) throw new Error('Clase no encontrada.');
    if (payload && payload.nombre != null && String(payload.nombre).trim()) {
      sh.getRange(fila, 2).setValue(sinFormula_(String(payload.nombre).trim()));
    }
    sh.getRange(fila, 6, 1, 2).setValues([[(payload && payload.color) || '',
      (payload && payload.icono) || '']]);
    return obtener_(ss, claseId);
  }

  function actualizarAlumnos_(ss, claseId, alumnos) {
    // Lock: es un leer-modificar-escribir de dos celdas (alumnos y bajas); dos
    // dispositivos editando la lista a la vez podrían pisarse las bajas.
    var lock = tomarLockUsuario_('No se pudo guardar el alumnado (ocupado). Reintenta.');
    try {
      var sh = hoja_(ss);
      // Una sola lectura de la hoja: su fila y las de los grupos que comparten alumnado.
      var datos = sh.getDataRange().getValues(), fila = filaEn_(datos, claseId), f = datos[fila - 1];
      var celda5 = f[4], celda10 = f[9];
      var previos = deserializar_(celda5);
      var bajasPrevias = deserializar_(celda10);
      var nuevos = normalizarAlumnos_(alumnos);
      // Las marcas se gestionan por su propio editor (setMarcas_), no en este
      // editor de la lista: si la entrada no las trae, se conservan las previas
      // por id (renombrar/reordenar el alumnado no debe borrarlas).
      var marcasPorId = {};
      previos.forEach(function (a) { if (a && a.id != null && a.marcas && a.marcas.length) marcasPorId[a.id] = a.marcas; });
      nuevos.forEach(function (a) {
        if ((!a.marcas || !a.marcas.length) && marcasPorId[a.id]) a.marcas = marcasPorId[a.id];
      });
      var antes = {}, cifradas = {};
      previos.forEach(function (a) { antes[a.id] = a; });
      bajasPrevias.concat(previos).forEach(function (a) { cifradas[a.id] = a.marcasCif; });
      nuevos.forEach(function (a) { if (cifradas[a.id]) a.marcasCif = cifradas[a.id]; }); // ilegibles: se conservan
      // Una lista que partía de un nombre ya viejo (otra pestaña, otro grupo) no lo devuelve.
      var sinTocar = {};
      (alumnos || []).forEach(function (a) { if (a && a.id && a.antes && a.antes === a.nombre) sinTocar[a.id] = true; });
      nuevos.forEach(function (a) { if (sinTocar[a.id] && antes[a.id]) a.nombre = antes[a.id].nombre; });
      heredarMarcas_(datos, nuevos.filter(function (a) { return !antes[a.id]; }));
      // Cifrado que YA existe (por id), de la celda de alumnado y la de bajas:
      // así solo se cifran los nombres nuevos o renombrados, no toda la lista.
      var cifPorId = {}, planoPorId = {};
      parse_(celda5).forEach(function (a) { if (a && a.id != null) cifPorId[a.id] = a.nombre; });
      parse_(celda10).forEach(function (a) { if (a && a.id != null && !(a.id in cifPorId)) cifPorId[a.id] = a.nombre; });
      previos.forEach(function (a) { if (a && a.id != null) planoPorId[a.id] = a.nombre; });
      bajasPrevias.forEach(function (a) { if (a && a.id != null && !(a.id in planoPorId)) planoPorId[a.id] = a.nombre; });

      // Mantiene la lista de bajas (col 10): quien sale de la lista entra en
      // bajas (recientes primero); quien reaparece en la lista sale de bajas.
      // Así, re-añadir a un alumno/a con su mismo nombre recupera su id y notas.
      var enLista = {};
      nuevos.forEach(function (a) { enLista[a.id] = true; });
      var bajas = previos.filter(function (a) { return a.id && !enLista[a.id]; });
      var vistos = {};
      bajas.forEach(function (b) { vistos[b.id] = true; });
      bajasPrevias.forEach(function (b) {
        if (b.id && !enLista[b.id] && !vistos[b.id]) { vistos[b.id] = true; bajas.push(b); }
      });
      bajas = bajas.slice(0, 60); // techo defensivo: no crece sin límite

      sh.getRange(fila, 5).setValue(serializarReusando_(nuevos, cifPorId, planoPorId));
      sh.getRange(fila, 10).setValue(serializarReusando_(bajas, cifPorId, planoPorId));
      // La ficha se arma con lo que ya está en claro: sin volver a buscar la
      // fila, leerla y descifrar todo el alumnado otra vez.
      var ficha = ficha_(f, nuevos, bajas);
      ficha.enlazados = renombrarEnOtros_(sh, datos, claseId, nuevos.filter(function (a) { return antes[a.id] && antes[a.id].nombre !== a.nombre; }));
      ficha.proponer = proponerEnOtros_(datos, f, nuevos.filter(function (a) { return !antes[a.id]; }),
        previos.filter(function (a) { return a.id && !enLista[a.id]; }), Object.keys(antes));
      return ficha;
    } finally {
      lock.releaseLock();
    }
  }

  // ---- la misma persona en varios grupos (optativa con parte de 3ºA y de 3ºB: mismo id) ----

  /** Fila (1-based) del grupo en las filas ya leídas de _clases. */
  function filaEn_(datos, claseId) {
    for (var i = 1; i < datos.length; i++) if (datos[i][0] === claseId) return i + 1;
    throw new Error('Clase no encontrada.');
  }
  /** Recorre los demás grupos sin archivar: fn(fila de valores, nº de fila). */
  function otrosGrupos_(datos, claseId, fn) {
    datos.forEach(function (d, i) { if (i && d[0] && d[0] !== claseId && !d[10]) fn(d, i + 1); });
  }
  /** Quien entra con el id que ya tiene en otro grupo trae de allí sus marcas. */
  function heredarMarcas_(datos, alumnos) {
    var faltan = {}, n = 0;
    alumnos.forEach(function (a) { if (!a.marcas) { faltan[a.id] = a; n++; } });
    if (n) otrosGrupos_(datos, '', function (d) {
      parse_(d[4]).forEach(function (x) {
        var a = x && x.marcas && faltan[x.id], m = a && !a.marcas ? leerMarcas_(x.marcas) : [];
        if (m.length) a.marcas = m;
      });
    });
  }
  /**
   * Un nombre corregido se corrige también en los demás grupos de esa persona (y en sus bajas).
   * Donde ya haya otra con ese nombre no se toca (dos iguales no caben en un grupo).
   * Devuelve [{ grupo: ficha al día, choca: [nombres que no se han podido poner] }].
   */
  function renombrarEnOtros_(sh, datos, claseId, renombrados) {
    var out = [];
    if (renombrados.length) otrosGrupos_(datos, claseId, function (d, fila) {
      var en5 = idsDe_(d[4]), en10 = idsDe_(d[9]);
      var suyos = renombrados.filter(function (a) { return en5.indexOf(a.id) >= 0 || en10.indexOf(a.id) >= 0; });
      if (!suyos.length) return;
      var al = deserializar_(d[4]), bajas = deserializar_(d[9]), cif = {}, plano = {}, nuevo = {};
      parse_(d[9]).concat(parse_(d[4])).forEach(function (a) { cif[a.id] = a.nombre; });
      bajas.concat(al).forEach(function (a) { plano[a.id] = a.nombre; });
      suyos.forEach(function (a) { nuevo[a.id] = a.nombre; });
      var final = function (a) { return nuevo[a.id] || a.nombre; };
      var choca = suyos.filter(function (a) {
        return al.some(function (x) { return x.id !== a.id && final(x) === a.nombre; });
      });
      choca.forEach(function (a) { delete nuevo[a.id]; });
      [al, bajas].forEach(function (l) { l.forEach(function (a) { a.nombre = final(a); }); });
      if (choca.length < suyos.length) {
        sh.getRange(fila, 5).setValue(serializarReusando_(al, cif, plano));
        sh.getRange(fila, 10).setValue(serializarReusando_(bajas, cif, plano));
      }
      out.push({ grupo: ficha_(d, al, bajas), choca: choca.map(function (a) { return a.nombre; }) });
    });
    return out;
  }
  /**
   * Tras altas y bajas en un grupo, qué preguntar para los que salieron de él (creados después,
   * del mismo curso académico y con alumnado suyo): quién se da de baja y sigue allí, y quién entra
   * y podría cursarla. Solo de quien tiene aquí su grupo de origen (no está en otro anterior):
   * dejar la optativa no es dejar 3ºA ni otra optativa. `marcar` = bajas marcadas de entrada; no,
   * si aquel es mayor que este (podría ser él el de origen).
   * [{ claseId, nombre, marcar, altas: [id], bajas: [id] }]
   */
  function proponerEnOtros_(datos, f, entran, salen, previos) {
    var out = [], deOtro = {}, posteriores = [];
    if (entran.length || salen.length) otrosGrupos_(datos, f[0], function (d) {
      if ((d[8] || '') !== (f[8] || '')) return;
      if (String(d[3]) > String(f[3])) posteriores.push(d);
      else idsDe_(d[4]).forEach(function (id) { deOtro[id] = 1; });
    });
    var deAqui = function (a) { return !deOtro[a.id]; };
    entran = entran.filter(deAqui); salen = salen.filter(deAqui);
    previos = previos.filter(function (id) { return !deOtro[id]; });
    posteriores.forEach(function (d) {
      var ids = {}; idsDe_(d[4]).forEach(function (id) { ids[id] = 1; });
      if (!previos.some(function (id) { return ids[id]; })) return;
      var altas = entran.filter(function (a) { return !ids[a.id] && nivelEn_(a, f[2], d[2]) != null; });
      var bajas = salen.filter(function (a) { return ids[a.id]; });
      var id = function (a) { return a.id; };
      if (altas.length || bajas.length) out.push({ claseId: d[0], nombre: d[1], marcar: contar_(d[4]) <= contar_(f[4]), altas: altas.map(id), bajas: bajas.map(id) });
    });
    return out;
  }
  /** Nivel con el que alguien de un grupo de `curso` entra en uno de `destino` ('' si no es Mixto); null = no es su curso. */
  function nivelEn_(a, curso, destino) {
    var suyo = curso === 'Mixto' ? a.nivel || '' : curso;
    return destino === 'Mixto' ? suyo : !suyo || suyo === destino ? '' : null;
  }
  /**
   * Aplica lo elegido de `proponerEnOtros_`: cambios = [{ claseId, altas: [id], bajas: [id] }].
   * Se mira la lista actual del grupo de origen: solo entra quien sigue en él y solo sale quien
   * ya no está. Devuelve { grupos: [fichas al día], choca: ['«Nombre» en Grupo'] }.
   */
  function sincronizar_(ss, claseId, cambios) {
    return conLockUsuario_(function () {
      var orig = obtener_(ss, claseId), en = {}, choca = [];
      orig.alumnos.forEach(function (a) { en[a.id] = a; });
      var grupos = (cambios || []).map(function (c) {
        var g = obtener_(ss, c.claseId), fuera = {}, nombres = {}, ids = {};
        (c.bajas || []).forEach(function (id) { if (!en[id]) fuera[id] = 1; });
        var lista = g.alumnos.filter(function (a) { return !fuera[a.id]; });
        lista.forEach(function (a) { nombres[a.nombre] = ids[a.id] = 1; });
        (c.altas || []).forEach(function (id) {
          var a = en[id], nivel = a && nivelEn_(a, orig.curso, g.curso);
          if (!a || ids[id] || nivel == null) return;
          if (nombres[a.nombre]) return choca.push('«' + a.nombre + '» en ' + g.nombre);
          nombres[a.nombre] = ids[id] = 1;
          lista.push({ id: id, nombre: a.nombre, nivel: nivel, marcas: a.marcas });
        });
        return actualizarAlumnos_(ss, c.claseId, lista);
      });
      return { grupos: grupos, choca: choca };
    }, 'El alumnado');
  }

  /**
   * Fija las marcas (icono + descripción) de UN alumno/a, sin tocar el resto de
   * la lista. Viven en el grupo, y el cambio se lleva a sus otros grupos: se ven en
   * todas las clases de ese alumno/a. Devuelve las marcas ya saneadas que quedan guardadas.
   */
  function setMarcas_(ss, claseId, alumnoId, marcas) {
    var lock = tomarLockUsuario_('No se pudieron guardar las marcas (ocupado). Reintenta.');
    try {
      var sh = hoja_(ss);
      var datos = sh.getDataRange().getValues(), fila = filaEn_(datos, claseId);
      var norm = normMarcas_(marcas), clave = function (m) { return m.ic + '|' + m.d; };
      var de = function (json) {
        return deserializar_(JSON.stringify(parse_(json).filter(function (a) { return a && a.id === alumnoId; })))[0];
      };
      var al = de(datos[fila - 1][4]);
      if (!al) throw new Error('Alumno/a no encontrado.');
      ponerMarcas_(sh, fila, datos[fila - 1][4], alumnoId, norm);
      // En sus otros grupos, el mismo cambio (lo que se quita y lo que se añade): si allí
      // tenía además otras marcas, se conservan.
      var antes = (al.marcas || []).map(clave), ahora = norm.map(clave);
      otrosGrupos_(datos, claseId, function (d, n) {
        var x = de(d[4]);
        if (!x) return;
        var tenia = (x.marcas || []).map(clave);
        ponerMarcas_(sh, n, d[4], alumnoId, normMarcas_((x.marcas || []).filter(function (m) {
          return antes.indexOf(clave(m)) < 0 || ahora.indexOf(clave(m)) >= 0;
        }).concat(norm.filter(function (m) { return tenia.indexOf(clave(m)) < 0; }))));
      });
      return norm;
    } finally {
      lock.releaseLock();
    }
  }

  /** Escribe las marcas de una persona en la celda de alumnado de un grupo (el resto, tal cual). */
  function ponerMarcas_(sh, fila, celda, alumnoId, marcas) {
    sh.getRange(fila, 5).setValue(JSON.stringify(parse_(celda).map(function (a) {
      if (a && a.id === alumnoId) { if (marcas.length) a.marcas = Cripto.cifrar(JSON.stringify(marcas)); else delete a.marcas; }
      return a;
    })));
  }

  function eliminar_(ss, claseId) {
    if (Evaluaciones.usaClase_(ss, claseId)) {
      throw new Error('Este grupo tiene clases asociadas. Elimínalas antes.');
    }
    Papelera.papelearGrupo_(ss, claseId); // a la papelera antes de borrar
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, claseId);
    if (fila < 0) throw new Error('Clase no encontrada.');
    sh.deleteRow(fila);
    Planos.borrarDeClase_(ss, claseId);
    return { ok: true };
  }

  /**
   * Elimina el grupo Y todas sus clases (evaluaciones) en cascada. Cada clase
   * pasa por la papelera (con sus unidades y notas), y el grupo también: todo
   * es restaurable un tiempo.
   */
  function eliminarConTodo_(ss, claseId) {
    // Un solo lote: en la papelera, el grupo se ve (y se restaura) con sus clases.
    return Papelera.enLote_(function () {
      var evalIds = Evaluaciones.idsDeClase_(ss, claseId);
      // Quita del planificador las asignaciones a esas clases (conserva las sesiones,
      // que son planificación reutilizable): evita asignaciones huérfanas. Las
      // quitadas viajan con cada clase a la papelera.
      var quitadas = Planner.purgarClases_(ss, evalIds, true);
      evalIds.forEach(function (evalId) { Evaluaciones.eliminar_(ss, evalId, quitadas[evalId]); });
      return eliminar_(ss, claseId);
    });
  }

  /** Marca (si=true) o desmarca el grupo como archivado (col 11). */
  function archivar_(ss, claseId, si) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, claseId);
    if (fila < 0) throw new Error('Clase no encontrada.');
    sh.getRange(fila, 11).setValue(si ? 1 : '');
    return { ok: true };
  }

  /**
   * Vínculo del grupo con su curso de Classroom (col 12): {c: courseId,
   * m: {alumnoId: userId}}. El mapa va cifrado: identifica al alumnado.
   */
  function fila12_(ss, claseId) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, claseId);
    if (fila < 0) throw new Error('Clase no encontrada.');
    return sh.getRange(fila, 12);
  }
  function leerClassroom_(celda) {
    try {
      var v = JSON.parse(celda.getValue() || '{}');
      var m = Cripto.descifrar(v.m);
      if (m === Cripto.DANADO) return { c: v.c || '', m: {}, ilegible: true };
      return { c: v.c || '', m: v.m ? JSON.parse(m || '{}') : {} };
    } catch (e) { return { c: '', m: {} }; }
  }
  function classroom_(ss, claseId) { return leerClassroom_(fila12_(ss, claseId)); }
  /** Vincula el grupo al curso y aplica `cambios` ({alumnoId: userId, '' = quitar})
   *  al mapa guardado (que se descarta si el curso es otro). Una lectura, una escritura. */
  function vincularClassroom_(ss, claseId, courseId, cambios) {
    var celda = fila12_(ss, claseId), v = leerClassroom_(celda);
    if (v.ilegible && v.c === courseId && !Object.keys(cambios || {}).length) return; // no se borra lo que no se pudo leer
    var mapa = v.c === courseId ? v.m : {};
    Object.keys(cambios || {}).forEach(function (alId) {
      if (cambios[alId]) mapa[alId] = String(cambios[alId]); else delete mapa[alId];
    });
    celda.setValue(JSON.stringify({ c: courseId, m: Cripto.cifrar(JSON.stringify(mapa)) }));
  }

  /** Ids estables y sin vacíos/duplicados. Entrada [{id?,nombre,nivel?}].
   * `nivel` (curso del alumno/a) solo se usa en grupos multinivel (Mixto); en un
   * grupo normal viene vacío y el nivel es el del propio grupo. No es dato
   * personal, así que va en claro (no se cifra). */
  function normalizarAlumnos_(lista) {
    var out = [], vistos = {};
    (lista || []).forEach(function (a) {
      var nombre = String((a && a.nombre) || '').trim();
      if (!nombre) return;
      var id = (a && a.id) || Datos.nuevoId_('a');
      if (vistos[id]) id = Datos.nuevoId_('a');
      vistos[id] = true;
      var nivel = String((a && a.nivel) || '').trim();
      var o = { id: id, nombre: nombre };
      if (nivel) o.nivel = nivel;
      // Marcas del alumnado (icono + descripción libre); dato personal → se
      // cifra al serializar, como el nombre. Se conserva si viene en la entrada.
      if (a && a.marcas != null) { var mm = normMarcas_(a.marcas); if (mm.length) o.marcas = mm; }
      out.push(o);
    });
    return out;
  }

  /**
   * Sanea las marcas de un alumno/a: lista de {ic (clave de icono), d (texto)}.
   * Recorta longitudes y descarta las vacías; techo defensivo de 8. El icono es
   * una clave neutra del catálogo (una forma); el significado lo da su texto.
   */
  function normMarcas_(lista) {
    var out = [];
    (Array.isArray(lista) ? lista : []).forEach(function (m) {
      if (!m) return;
      var ic = String(m.ic == null ? '' : m.ic).trim().slice(0, 24);
      var d = String(m.d == null ? '' : m.d).trim().slice(0, 200);
      if (!ic && !d) return;
      out.push({ ic: ic, d: d });
    });
    return out.slice(0, 8);
  }

  function parse_(json) {
    if (!json) return [];
    try { return JSON.parse(json); } catch (e) { return []; }
  }
  function idsDe_(json) { return parse_(json).map(function (a) { return a && a.id; }).filter(Boolean); }
  function contar_(json) {
    var a = parse_(json); return a.length; // solo cuenta, no necesita descifrar
  }
  /** Niveles (cursos) distintos del alumnado; el nivel va en claro (sin descifrar). */
  function nivelesDe_(json) {
    var set = {}, out = [];
    parse_(json).forEach(function (a) {
      var n = a && a.nivel ? String(a.nivel).trim() : '';
      if (n && !set[n]) { set[n] = true; out.push(n); }
    });
    return out;
  }

  /** Marcas de `a` cifradas en `o` (son pequeñas: cada vez, sin reusar). Las que no se
   *  pudieron leer (marcasCif) vuelven tal cual estaban. */
  function ponerMarcasCif_(o, a) {
    if (a.marcas && a.marcas.length) o.marcas = Cripto.cifrar(JSON.stringify(a.marcas));
    else if (a.marcasCif) o.marcas = a.marcasCif;
  }
  /** Serializa el alumnado cifrando los nombres (LOPD: ilegibles en la hoja).
   * El `nivel` (curso, no personal) va en claro cuando existe. */
  function serializar_(alumnos) {
    return JSON.stringify((alumnos || []).map(function (a) {
      var o = { id: a.id, nombre: Cripto.cifrar(a.nombre) };
      if (a.nivel) o.nivel = a.nivel;
      ponerMarcasCif_(o, a);
      return o;
    }));
  }
  /**
   * Como serializar_, pero REUTILIZA el cifrado anterior de cada alumno/a cuyo
   * id y nombre no hayan cambiado (mapas por id: cifrado y texto plano previos).
   * Así, añadir o quitar un nombre solo cifra ESE nombre, no toda la lista (con
   * 30 alumnos eso ahorra ~90 operaciones HMAC/UUID y acorta el lock). El cifrado
   * es por-valor con nonce propio, así que conservar el de los que no cambian no
   * afecta a la seguridad (siguen ilegibles en la hoja).
   */
  function serializarReusando_(alumnos, cifPorId, planoPorId) {
    return JSON.stringify((alumnos || []).map(function (a) {
      var ct = cifPorId[a.id];
      // Solo se reutiliza el formato ACTUAL (enc2:) y si el nombre no cambió; así
      // los nombres en texto plano o formato antiguo se re-cifran (se actualizan).
      var nom = (ct != null && String(ct).indexOf('enc2:') === 0 && planoPorId[a.id] === a.nombre)
        ? ct : Cripto.cifrarSobre(a.nombre, ct);
      var o = { id: a.id, nombre: nom };
      if (a.nivel) o.nivel = a.nivel;
      ponerMarcasCif_(o, a);
      return o;
    }));
  }
  /** Lee el alumnado descifrando los nombres (admite texto plano de antes). */
  function deserializar_(json) {
    return parse_(json).map(function (a) {
      var o = { id: a.id, nombre: Cripto.descifrar(a.nombre) };
      if (a.nivel) o.nivel = a.nivel;
      if (a.marcas) { var mm = leerMarcas_(a.marcas); if (mm.length) o.marcas = mm; else if (Cripto.descifrar(a.marcas) === Cripto.DANADO) o.marcasCif = a.marcas; }
      return o;
    });
  }
  /** Descifra y parsea las marcas de un alumno/a (tolerante a datos corruptos). */
  function leerMarcas_(cifrado) {
    try {
      var v = JSON.parse(Cripto.descifrar(cifrado) || '[]');
      return normMarcas_(v);
    } catch (e) { return []; }
  }
  function validar_(v, que) {
    if (!v || !String(v).trim()) throw new Error('Falta ' + que + '.');
  }

  return {
    listar_: listar_, conOrigen_: conOrigen_, crear_: crear_, obtener_: obtener_, editar_: editar_,
    actualizarAlumnos_: actualizarAlumnos_, sincronizar_: sincronizar_,
    eliminar_: eliminar_, eliminarConTodo_: eliminarConTodo_,
    archivar_: archivar_, reordenar_: reordenar_, setMarcas_: setMarcas_,
    classroom_: classroom_, vincularClassroom_: vincularClassroom_
  };
})();
