/**
 * Unir un grupo a otro (p. ej. «1ºA · ATEDU», traído de Séneca antes de que hubiera
 * clases de parte del grupo, dentro de «1ºA»): sus clases pasan al grupo destino como
 * clases de solo su alumnado, con todo lo suyo, y el grupo origen se archiva (no se borra).
 *
 * Cada alumno/a del origen es en el destino: el mismo (mismo id), quien tenga su nombre
 * (único) o, si no está, se añade al destino con su id. Sus datos en las clases que se
 * mueven (notas, comentarios, asistencia, informes, nota de evaluación, evidencias, ACS,
 * alumnado de la clase y plano; también las unidades y actividades suyas que estén en la
 * papelera) pasan de su id del origen al del destino. Los ids son únicos («a_» + 8 hex) y
 * van en claro en los JSON (lo cifrado son los textos), así que se reescriben como cadenas
 * completas sin descifrar nada.
 */

/** Vista previa de unir `origenId` a `destinoId`: qué pasaría, sin tocar nada. */
function unirGrupoPrevia(origenId, destinoId) {
  return Unir.plan_(abrirCuaderno_(), origenId, destinoId).resumen;
}

/** Une `origenId` a `destinoId` (ver arriba). Devuelve el resumen de lo hecho. */
function unirGrupo(origenId, destinoId) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Unir.unir_(ss, origenId, destinoId); }, 'El grupo');
}

var Unir = (function () {

  function clave_(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').sort().join(' ');
  }

  /** Emparejamiento y resumen. `mapa`: id en origen → id en destino; `nuevos`: los que se añaden. */
  function plan_(ss, origenId, destinoId) {
    if (!origenId || !destinoId || origenId === destinoId) throw new Error('Elige otro grupo.');
    var regD = Clases.listar_(ss).filter(function (c) { return c.claseId === destinoId; })[0];
    if (!regD || regD.archivado) throw new Error('El grupo de destino no existe o está archivado.');
    var O = Clases.obtener_(ss, origenId), D = Clases.obtener_(ss, destinoId);
    var enD = {}, porClave = {}, cuentaO = {};
    D.alumnos.forEach(function (a) {
      enD[a.id] = a;
      var k = clave_(a.nombre);
      (porClave[k] || (porClave[k] = [])).push(a.id);
    });
    O.alumnos.forEach(function (a) { var k = clave_(a.nombre); cuentaO[k] = (cuentaO[k] || 0) + 1; });
    var mapa = {}, nuevos = [], dudosos = [], repetidos = [], usados = {}, coinciden = 0;
    // Primero quien ya es la misma persona (mismo id), para que nadie más se empareje con su id.
    O.alumnos.forEach(function (a) { if (enD[a.id]) { mapa[a.id] = a.id; usados[a.id] = 1; coinciden++; } });
    O.alumnos.forEach(function (a) {
      if (mapa[a.id]) return;
      var k = clave_(a.nombre), c = (porClave[k] || []).filter(function (id) { return !usados[id]; });
      // Dos candidatos en el destino, o el nombre repetido en el origen: no se adivina quién es quién.
      if (c.length && cuentaO[k] > 1) repetidos.push(a.nombre);
      else if (c.length > 1) dudosos.push(a.nombre);
      else if (c.length === 1) { mapa[a.id] = c[0]; usados[c[0]] = 1; coinciden++; }
      else { mapa[a.id] = a.id; nuevos.push(a); }
    });
    // Bajas del origen: si están (por nombre único) en el destino, son esa persona; si no, pasan
    // a las bajas del destino con su id (sus datos en las clases siguen siendo suyos).
    var bajas = [];
    (O.bajas || []).forEach(function (b) {
      if (mapa[b.id] || enD[b.id]) return;
      var c = (porClave[clave_(b.nombre)] || []).filter(function (id) { return !usados[id]; });
      if (c.length === 1) { mapa[b.id] = c[0]; usados[c[0]] = 1; } else { mapa[b.id] = b.id; bajas.push(b); } // (con su id: también sus fotos)
    });
    var todas = Evaluaciones.listar_(ss), evs = todas.filter(function (e) { return e.claseId === origenId; });
    // Clases del destino de todo el grupo: si se añade a alguien, pasan a lista fija (ver unir_).
    var fijas = nuevos.length ? todas.filter(function (e) { return e.claseId === destinoId && !e.alumnado; }).length : 0;
    var gcO = Clases.classroom_(ss, origenId), gcD = Clases.classroom_(ss, destinoId);
    return {
      O: O, D: D, mapa: mapa, nuevos: nuevos, bajas: bajas, evs: evs, gcO: gcO, gcD: gcD,
      resumen: {
        classroom: gcO.c && gcD.c && gcO.c !== gcD.c ? 'otro' : '',
        origen: O.nombre, destino: D.nombre, alumnos: O.alumnos.length, coinciden: coinciden,
        nuevos: nuevos.map(function (a) { return a.nombre; }), dudosos: dudosos, repetidos: repetidos, fijas: fijas,
        clases: evs.map(function (e) { return e.nombre || e.area; }),
        otroCurso: (O.cursoAcademico || '') !== (D.cursoAcademico || ''),
        otroNivel: O.curso !== D.curso ? O.curso + ' / ' + D.curso : ''
      }
    };
  }

  /**
   * Reescribe en `json` los ids del mapa (solo los que cambian), como cadenas completas
   * (también dentro de un JSON anidado, con las comillas escapadas: fotos de la papelera).
   */
  function remapear_(json, cambia) {
    return String(json || '').replace(/(\\*")(a_[0-9a-f]{8})(?=\1)/g, function (m, c, id) { return cambia[id] ? c + cambia[id] : m; });
  }
  /** Pestañas de un JSON por fila en una sola celda, la col 2 (asistencia, plano). */
  function remapearCelda_(sh, id, cambia) {
    var fila = Datos.filaDeId_(sh, id);
    if (fila < 0) return;
    var c = sh.getRange(fila, 2), v = String(c.getValue() || ''), nuevo = remapear_(v, cambia);
    if (nuevo !== v) c.setValue(nuevo);
  }
  /** Bloque [id, json…] de una pestaña troceada (notas, comentarios, informes, nota de evaluación). */
  function remapearBloque_(sh, id, cambia) {
    var b = Datos.leerBloque_(sh, id);
    if (b.fila < 0 || !b.json) return;
    var nuevo = remapear_(b.json, cambia);
    if (nuevo !== b.json) Datos.escribirBloque_(sh, b, id, nuevo);
  }

  /** Reescribe la columna `col` (1-based) de las filas que cumplan `si(fila)`, en una escritura. */
  function remapearColumna_(sh, col, si, fn) {
    if (!sh || sh.getLastRow() < 2) return;
    var v = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(col, 2)).getValues(), out = [], toca = false;
    v.forEach(function (f) {
      var x = f[col - 1];
      if (si(f)) { var y = fn(x); if (y !== x) { x = y; toca = true; } }
      out.push([x]);
    });
    if (toca) sh.getRange(2, col, out.length, 1).setValues(out);
  }

  function unir_(ss, origenId, destinoId) {
    var p = plan_(ss, origenId, destinoId), r = p.resumen;
    if (r.dudosos.length) throw new Error('Hay nombres que coinciden con más de una persona de «' + r.destino + '»: ' +
      r.dudosos.join('; ') + '. Corrígelos en uno de los grupos y vuelve a intentarlo.');
    if (r.repetidos.length) throw new Error('En «' + r.origen + '» hay nombres repetidos: ' + r.repetidos.join('; ') +
      '. Corrígelos (no se puede saber quién es quién) y vuelve a intentarlo.');
    var cambia = {}; // solo los ids que cambian
    Object.keys(p.mapa).forEach(function (id) { if (p.mapa[id] !== id) cambia[id] = p.mapa[id]; });

    var shEv = ss.getSheetByName(HOJAS.EVALUACIONES);
    // 0) Quien se añade al destino no debe entrar en sus otras clases de todo el grupo: esas
    //    clases se quedan con el alumnado que tenían (col 14), en una escritura.
    if (p.nuevos.length && shEv.getLastRow() > 1) {
      var idsD = JSON.stringify(p.D.alumnos.map(function (a) { return a.id; }));
      var ve0 = shEv.getRange(2, 1, shEv.getLastRow() - 1, 14).getValues(), col14 = ve0.map(function (f) { return [f[13]]; }), toca14 = false;
      var fija = function (v) { try { var x = JSON.parse(v || '[]'); return Array.isArray(x) && x.length > 0; } catch (e) { return false; } };
      ve0.forEach(function (f, i) { if (f[1] === destinoId && !fija(f[13]) && p.D.alumnos.length) { col14[i][0] = idsD; toca14 = true; } });
      if (toca14) shEv.getRange(2, 14, col14.length, 1).setValues(col14);
    }
    // 1) Alumnado del destino: + quien no estaba; marcas y nivel del origen si el destino no los tiene.
    var deO = {}, tocaD = p.nuevos.length > 0;
    p.O.alumnos.forEach(function (a) { deO[p.mapa[a.id]] = a; });
    var lista = p.D.alumnos.map(function (a) {
      var o = deO[a.id], x = Object.assign({}, a);
      if (o && o.marcas && o.marcas.length && !(a.marcas && a.marcas.length)) { x.marcas = o.marcas; tocaD = true; }
      if (o && o.nivel && !a.nivel) { x.nivel = o.nivel; tocaD = true; }
      return x;
    }).concat(p.nuevos);
    if (tocaD) Clases.actualizarAlumnos_(ss, destinoId, lista);
    // Bajas del origen que no están en el destino: pasan a sus bajas (entran y salen de la lista).
    if (p.bajas.length) { Clases.actualizarAlumnos_(ss, destinoId, lista.concat(p.bajas)); Clases.actualizarAlumnos_(ss, destinoId, lista); }
    var todosD = {}; lista.forEach(function (a) { todosD[a.id] = 1; });
    var idsO = p.O.alumnos.map(function (a) { return p.mapa[a.id]; });

    // 2) Datos de cada clase que se mueve, con los ids del destino.
    var shN = ss.getSheetByName(HOJAS.NOTAS), shC = ss.getSheetByName(HOJAS.COMENTARIOS);
    var porEval = ['ASISTENCIA', 'INFORMES', 'NOTAS_EVAL', 'PLANOS'].map(function (k) { return ss.getSheetByName(HOJAS[k]); });
    var shE = ss.getSheetByName(HOJAS.EVIDENCIAS);
    var unidades = Unidades.listarVarias_(ss, p.evs.map(function (e) { return e.evalId; }));
    var deUnidad = {};
    var hayCambios = Object.keys(cambia).length > 0;
    p.evs.forEach(function (ev) {
      (unidades[ev.evalId] || []).forEach(function (u) {
        deUnidad[u.unidadId] = 1;
        if (!hayCambios) return;
        if (shN) { remapearBloque_(shN, u.unidadId, cambia); Notas.tocar_(u.unidadId); } // otro dispositivo con la rejilla abierta la relee
        if (shC) remapearBloque_(shC, u.unidadId, cambia);
      });
      // Informes y nota de evaluación van en bloques troceados; asistencia y plano, en una celda.
      if (hayCambios) porEval.forEach(function (sh, k) { if (sh) (k === 1 || k === 2 ? remapearBloque_ : remapearCelda_)(sh, ev.evalId, cambia); });
      // Fila de la clase: grupo (col 2), ACS (col 13) y alumnado (col 14): el suyo, o todo el origen.
      var fila = Datos.filaDeId_(shEv, ev.evalId);
      var f = shEv.getRange(fila, 1, 1, 14).getValues()[0], solo = [];
      try { solo = JSON.parse(f[13] || '[]'); } catch (e) { solo = []; }
      solo = (Array.isArray(solo) && solo.length ? solo.map(function (id) { return p.mapa[id] || id; }) : idsO)
        .filter(function (id, i, a) { return todosD[id] && a.indexOf(id) === i; });
      var parte = solo.length && solo.length < Object.keys(todosD).length;
      shEv.getRange(fila, 2).setValue(destinoId);
      if ((f[8] || '') !== (p.D.cursoAcademico || '') && p.D.cursoAcademico) shEv.getRange(fila, 9).setValue(p.D.cursoAcademico); // el curso del grupo
      shEv.getRange(fila, 13, 1, 2).setValues([[remapear_(f[12], cambia), parte ? JSON.stringify(solo) : '']]);
    });
    // Evidencias (una fila por celda: unidad, actividad, alumno/a) y lo último importado de Classroom
    // en cada actividad (col 18, por alumno/a): una lectura y una escritura de su columna.
    if (hayCambios) {
      remapearColumna_(shE, 3, function (f) { return deUnidad[f[0]]; }, function (v) { return cambia[v] || v; });
      remapearColumna_(ss.getSheetByName(HOJAS.ACTIVIDADES), 18, function (f) { return deUnidad[f[1]] && f[17]; }, function (v) { return remapear_(v, cambia); });
      // Lo borrado de esas clases que siga en la papelera, para que vuelva con los ids del destino.
      var evals = {}; p.evs.forEach(function (ev) { evals[ev.evalId] = 1; });
      Papelera.remapearDe_(ss, evals, function (j) { return remapear_(j, cambia); });
    }
    // Vínculo con Classroom del origen: al destino si no tiene (con los ids de allí).
    // Con el mismo curso en los dos, se suman al destino los emparejamientos que le falten.
    if (p.gcO.c && (!p.gcD.c || p.gcD.c === p.gcO.c)) {
      var m = {}; Object.keys(p.gcO.m).forEach(function (id) { var y = p.mapa[id]; if (y && !p.gcD.m[y]) m[y] = p.gcO.m[id]; });
      if (!p.gcD.c || Object.keys(m).length) Clases.vincularClassroom_(ss, destinoId, p.gcO.c, m);
    }
    // 3) Plano del grupo origen: a cada clase movida que no tenga el suyo (ahora son de parte del grupo).
    var shP = porEval[3], filaP = shP ? Datos.filaDeId_(shP, origenId) : -1;
    var planoO = filaP > 0 ? String(shP.getRange(filaP, 2).getValue() || '') : '';
    if (planoO) {
      var ahora = new Date().toISOString();
      p.evs.forEach(function (ev) {
        if (Datos.filaDeId_(shP, ev.evalId) < 0) shP.appendRow([ev.evalId, remapear_(planoO, cambia), ahora]);
      });
    }
    // 4) Fotos del origen: pasan al destino si allí esa persona no tiene.
    var shF = ss.getSheetByName(HOJAS.FOTOS);
    if (shF && shF.getLastRow() > 1) {
      var vf = shF.getRange(2, 1, shF.getLastRow() - 1, 2).getValues(), conFoto = {}, tocaF = false;
      vf.forEach(function (row) { if (row[0] === destinoId) conFoto[row[1]] = 1; });
      vf.forEach(function (row) {
        var y = p.mapa[row[1]];
        if (row[0] !== origenId || !y || conFoto[y]) return;
        row[0] = destinoId; row[1] = y; conFoto[y] = 1; tocaF = true;
      });
      if (tocaF) shF.getRange(2, 1, vf.length, 2).setValues(vf);
    }
    // 5) El grupo origen queda archivado (sin clases): se puede restaurar o borrar a mano.
    Clases.archivar_(ss, origenId, true);
    return { ok: true, clases: p.evs.length, coinciden: r.coinciden, anadidos: p.nuevos.length, destino: r.destino };
  }

  return { plan_: plan_, unir_: unir_ };
})();
