// Unir un grupo a otro (Unir.gs) sobre una COPIA de la base: node pruebas/unir-grupos.js [db.json]
// «1ºA · ATEDU» (2 de 1ºA con otro id + 1 que no está) se une a «1ºA»: la clase pasa con
// todo lo suyo a los ids de 1ºA y el grupo origen queda archivado.
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os');
var REPO = process.env.REPO || path.resolve(__dirname, '..', '..', '..');
var DB = path.resolve(process.argv[2] || path.join(__dirname, '..', 'db.json'));
var crearGas = require('../gas');
function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }
var SCRIPTS = fs.readdirSync(REPO).filter(function (f) { return /\.gs$/.test(f); }).sort().map(function (f) {
  return new vm.Script(fs.readFileSync(path.join(REPO, f), 'utf8'), { filename: f });
});
var file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'unir-')), 'db.json');
var ctxRef = null, gas = crearGas({ repo: REPO, db: file, global: function () { return ctxRef; } });
if (fs.existsSync(DB)) fs.copyFileSync(DB, file);
function ejecutar(fn) {
  var ctx = vm.createContext(Object.assign({}, gas.globals));
  SCRIPTS.forEach(function (s) { s.runInContext(ctx); });
  ctxRef = ctx;
  var r = fn(ctx); gas.guardar(); return r;
}
if (!fs.existsSync(DB)) ejecutar(function (c) { c.crearDatosEjemplo(); });

var X = ejecutar(function (c) {
  var D = c.crearClase({ nombre: 'UN 1ºA', curso: '1º ESO', alumnos: [{ nombre: 'Ana Uno' }, { nombre: 'Bea Dos' }, { nombre: 'Ciro Tres' }] });
  var O = c.crearClase({ nombre: 'UN 1ºA · ATEDU', curso: '1º ESO', alumnos: [{ nombre: 'Dos, Bea' }, { nombre: 'Ciro Tres' }, { nombre: 'Zoe Nueva' }] });
  var area = c.Curriculo.listarAreasCursos([]).filter(function (p) { return p.curso === '1º ESO'; })[0].area;
  var e = c.crearEvaluacion({ claseId: O.claseId, area: area, nombre: 'ATEDU' });
  var evalId = e.evalId || (e.evaluacion && e.evaluacion.evalId);
  var u = c.crearUnidad(evalId, 'U1'), unidadId = u.unidadId || (u.unidad && u.unidad.unidadId);
  var a = c.crearActividad(unidadId, { nombre: 'Tarea', criterios: [], numItems: 10 }), actId = a.actividadId || (a.actividad && a.actividad.actividadId);
  var b = O.alumnos[0].id, ci = O.alumnos[1].id, z = O.alumnos[2].id, items = {}; items[actId] = {};
  items[actId][b] = 7; items[actId][ci] = 5; items[actId][z] = 9;
  c.guardarNotasUnidad(unidadId, items);
  c.setComentarioCelda(unidadId, actId, b, 'Muy bien');
  c.addFechaAsistencia(evalId, '2026-12-01'); c.setAsistencia(evalId, '2026-12-01', ci, 'F');
  var n = { n: {} }; n.n[b] = 8; c.guardarNotasEval(evalId, '1', n);
  c.guardarNotaInforme(evalId, z, { c: 'Atenta', r: '', o: '' });
  c.guardarPlanoGrupo(O.claseId, { planos: [{ items: [{ t: 'mesa', al: b }] }] });
  return { D: D, O: O, evalId: evalId, unidadId: unidadId, actId: actId, b: b, ci: ci, z: z };
});
var pre = ejecutar(function (c) { return c.unirGrupoPrevia(X.O.claseId, X.D.claseId); });
ok(pre.coinciden === 2 && pre.nuevos.join() === 'Zoe Nueva' && !pre.dudosos.length && pre.clases.join() === 'ATEDU', 'vista previa: 2 coinciden, 1 se añade, 1 clase');
var r = ejecutar(function (c) { return c.unirGrupo(X.O.claseId, X.D.claseId); });
var Y = ejecutar(function (c) {
  var ss = c.abrirCuaderno_(), D = c.Clases.obtener_(ss, X.D.claseId), id = function (n) { return D.alumnos.filter(function (a) { return a.nombre === n; })[0].id; };
  var ev = c.Evaluaciones.obtener_(ss, X.evalId), notas = c.Notas.leer_(ss, X.unidadId)[X.actId] || {};
  var com = c.Comentarios.leer_(ss, X.unidadId), asis = c.getAsistencia(X.evalId), nev = c.NotasEval.leer_(ss, X.evalId), inf = c.getNotasInforme(X.evalId);
  var plano = c.getPlanoGrupo(X.evalId), res = c.getResumen(X.evalId);
  return { r: r, bea: id('Bea Dos'), ciro: id('Ciro Tres'), zoe: id('Zoe Nueva'), n: D.alumnos.length,
    clase: ev.clase.claseId, alumnado: ev.alumnado, notas: notas, com: com[X.actId] || {}, asis: (asis.items || {})['2026-12-01'] || {},
    nev: ((nev['1'] || {}).n) || {}, inf: inf || {}, plano: JSON.stringify(plano || {}),
    archivado: c.Clases.listar_(ss).filter(function (x) { return x.claseId === X.O.claseId; })[0].archivado,
    resumen: (res && res.alumnos || []).map(function (a) { return a.nombre; }).sort().join() };
});
ok(Y.r.ok && Y.r.clases === 1 && Y.r.anadidos === 1 && Y.n === 4 && Y.zoe === X.z, 'une: 1 clase, añade a Zoe con su id; 1ºA con 4');
ok(Y.clase === X.D.claseId && Y.alumnado && Y.alumnado.slice().sort().join() === [Y.bea, Y.ciro, Y.zoe].sort().join(), 'la clase pasa a 1ºA con solo su alumnado');
ok(Y.notas[Y.bea] === 7 && Y.notas[Y.ciro] === 5 && Y.notas[Y.zoe] === 9 && !Y.notas[X.b], 'notas con los ids de 1ºA');
ok(Y.com[Y.bea] === 'Muy bien' && Y.asis[Y.ciro] === 'F' && Y.nev[Y.bea] === 8 && Y.inf[Y.zoe] && Y.inf[Y.zoe].c === 'Atenta', 'comentarios, asistencia, nota de evaluación e informe, también');
ok(Y.plano.indexOf(Y.bea) >= 0 && Y.plano.indexOf(X.b) < 0, 'el plano del grupo pasa a la clase, con los ids de 1ºA');
ok(Y.archivado && Y.resumen === 'Bea Dos,Ciro Tres,Zoe Nueva', 'el origen queda archivado y el resumen de la clase sale bien');
// Revisión: informes largos (troceados), otras clases del destino, bajas del origen y colisión de ids.
var R = ejecutar(function (c) {
  var ss = c.abrirCuaderno_(), area = c.Curriculo.listarAreasCursos([]).filter(function (p) { return p.curso === '1º ESO'; })[0].area;
  var nombres = []; for (var i = 0; i < 15; i++) nombres.push({ nombre: 'Alu' + i + ' Largo' });
  var D = c.crearClase({ nombre: 'UR 1ºA', curso: '1º ESO', alumnos: nombres });
  var eD = c.crearEvaluacion({ claseId: D.claseId, area: area, nombre: 'MAT' }), evD = eD.evalId || eD.evaluacion.evalId;
  var O = c.crearClase({ nombre: 'UR 1ºA · X', curso: '1º ESO', alumnos: nombres.concat([{ nombre: 'Externo Nuevo' }, { nombre: 'Se Fue' }]) });
  c.Clases.actualizarAlumnos_(ss, O.claseId, O.alumnos.slice(0, 16)); // «Se Fue» pasa a bajas del origen
  var eO = c.crearEvaluacion({ claseId: O.claseId, area: area, nombre: 'X' }), evO = eO.evalId || eO.evaluacion.evalId;
  var largo = new Array(4000).join('texto largo ');
  O.alumnos.slice(0, 15).forEach(function (a) { c.guardarNotaInforme(evO, a.id, { c: largo, r: '', o: '' }); });
  var trozos = (function () { var sh = ss.getSheetByName('_informes'), b = c.Datos.leerBloque_(sh, evO); return b.ancho; })();
  var pv = c.unirGrupoPrevia(O.claseId, D.claseId);
  var res = c.unirGrupo(O.claseId, D.claseId);
  var inf = c.getNotasInforme(evO), Dn = c.Clases.obtener_(ss, D.claseId), mat = c.Evaluaciones.obtener_(ss, evD);
  var conInforme = Dn.alumnos.filter(function (a) { return inf[a.id] && inf[a.id].c; }).length;
  return { fijas: pv.fijas, trozos: trozos, conInforme: conInforme, nMat: mat.clase.alumnos.length, nD: Dn.alumnos.length,
    baja: (Dn.bajas || []).some(function (b) { return b.nombre === 'Se Fue'; }), res: res };
});
ok(R.trozos > 1 && R.conInforme === 15, 'informes largos (troceados en ' + R.trozos + '): los 15 siguen tras unir');
ok(R.nD === 16 && R.nMat === 15, 'quien se añade no entra en las otras clases del destino (MAT sigue con 15)');
ok(R.baja, 'las bajas del origen pasan a las bajas del destino');
ok(R.fijas === 1, 'la vista previa avisa de la clase del destino que pasa a lista fija');
var rep = ejecutar(function (c) {
  var D = c.crearClase({ nombre: 'UP D', curso: '1º ESO', alumnos: [{ nombre: 'Leo Rep' }] });
  var O = c.crearClase({ nombre: 'UP D · X', curso: '1º ESO', alumnos: [{ nombre: 'Leo Rep' }, { nombre: 'Rep, Leo' }] });
  var p = c.unirGrupoPrevia(O.claseId, D.claseId), err = '';
  try { c.unirGrupo(O.claseId, D.claseId); } catch (e) { err = e.message; }
  return { p: p, err: err };
});
ok(rep.p.repetidos.length === 2 && !rep.p.dudosos.length && /nombres repetidos/.test(rep.err), 'nombre repetido en el origen: no se une, con su propio mensaje');
var col = ejecutar(function (c) {
  // Colisión: en el origen, «Ana» tiene el id de «Eva» del destino y otra «Eva» vendría por nombre.
  var D = c.crearClase({ nombre: 'UC D', curso: '1º ESO', alumnos: [{ nombre: 'Eva Col' }] });
  var O = c.crearClase({ nombre: 'UC D · X', curso: '1º ESO', alumnos: [{ nombre: 'Eva Col' }, { nombre: 'Ana Col', id: D.alumnos[0].id }] });
  var p = c.unirGrupoPrevia(O.claseId, D.claseId);
  return { p: p, ids: O.alumnos.map(function (a) { return a.id; }) };
});
ok(col.p.coinciden === 1 && col.p.nuevos.join() === 'Eva Col', 'colisión: el mismo id va primero y nadie más se empareja con él');

// Dudosos: dos «Bea Dos» en el destino → no se une.
var dud = ejecutar(function (c) {
  var D = c.crearClase({ nombre: 'UN 2', curso: '1º ESO', alumnos: [{ nombre: 'Bea Dos' }, { nombre: 'Dos Bea' }] });
  var O = c.crearClase({ nombre: 'UN 2 · X', curso: '1º ESO', alumnos: [{ nombre: 'Bea Dos' }] });
  var p = c.unirGrupoPrevia(O.claseId, D.claseId), err = '';
  try { c.unirGrupo(O.claseId, D.claseId); } catch (e) { err = e.message; }
  return { p: p, err: err };
});
ok(dud.p.dudosos.length === 1 && /más de una persona/.test(dud.err), 'con homónimos en el destino no se une');

// Papelera: lo borrado antes de unir en una clase que se mueve vuelve con los ids del destino.
var pap = ejecutar(function (c) {
  var ss = c.abrirCuaderno_(), area = c.Curriculo.listarAreasCursos([]).filter(function (p) { return p.curso === '1º ESO'; })[0].area;
  var D = c.crearClase({ nombre: 'PA D', curso: '1º ESO', alumnos: [{ nombre: 'Bea Pap' }, { nombre: 'Ciro Pap' }] });
  var O = c.crearClase({ nombre: 'PA D · X', curso: '1º ESO', alumnos: [{ nombre: 'Bea Pap' }] });
  var T = c.crearClase({ nombre: 'PA otro', curso: '1º ESO', alumnos: [{ nombre: 'Bea Pap', id: O.alumnos[0].id }] });
  var b = O.alumnos[0].id, bD = D.alumnos[0].id;
  var clase = function (g) { var e = c.crearEvaluacion({ claseId: g.claseId, area: area, nombre: 'X' }); return e.evalId || e.evaluacion.evalId; };
  var unidad = function (ev, n) { var u = c.crearUnidad(ev, n); return u.unidadId || u.unidad.unidadId; };
  var act = function (u, n, v) {
    var a = c.crearActividad(u, { nombre: n, criterios: [], numItems: 10 }), id = a.actividadId || a.actividad.actividadId, it = {};
    it[id] = {}; it[id][b] = v; c.guardarNotasUnidad(u, it); c.setComentarioCelda(u, id, b, 'De ' + n);
    ss.getSheetByName('_evidencias').appendRow([u, id, b, 'f_' + n]);
    return id;
  };
  var ev = clase(O), evT = clase(T), u1 = unidad(ev, 'Viva'), u2 = unidad(ev, 'Borrada'), uT = unidad(evT, 'Ajena');
  var a1 = act(u1, 'suelta', 6), a2 = act(u2, 'dentro', 8), a3 = act(u2, 'antes', 4), aT = act(uT, 'ajena', 3);
  // Bloque de comentarios troceado, con ids partidos entre celdas (MAX_CELDA_): relleno de otras actividades.
  var sh = ss.getSheetByName('_comentarios'), bl = c.Datos.leerBloque_(sh, u2), j = JSON.parse(bl.json);
  for (var i = 0; i < 6000; i++) { j['x' + i] = {}; j['x' + i][b] = 'e'; }
  c.Datos.escribirBloque_(sh, bl, u2, JSON.stringify(j));
  c.eliminarActividad(a1); c.eliminarActividad(a3); c.eliminarUnidad(u2); c.eliminarUnidad(uT);
  c.unirGrupo(O.claseId, D.claseId);
  var p = c.listarPapelera(); p = p.items || p;
  p.forEach(function (x) { if ([a1, a3, u2, uT].indexOf(x.m.e) >= 0) { try { c.restaurarPapelera(x.papeleraId); } catch (e) { if (!/no encontrado/.test(e.message)) throw e; } } });
  var n1 = c.Notas.leer_(ss, u1), n2 = c.Notas.leer_(ss, u2), nT = c.Notas.leer_(ss, uT), c1 = c.Comentarios.leer_(ss, u1), c2 = c.Comentarios.crudo_(ss, u2);
  var de = function (o, a, id) { return (o[a] || {})[id]; };
  var fotos = {}; ss.getSheetByName('_evidencias').getDataRange().getValues().forEach(function (f) { fotos[f[1]] = f[2]; });
  return { suelta: de(n1, a1, bD) === 6 && de(c1, a1, bD) === 'De suelta' && de(n1, a1, b) == null,
    unidad: de(n2, a2, bD) === 8 && de(n2, a3, bD) === 4 && de(n2, a2, b) == null,
    troceado: bl && Object.keys(c2).length >= 6001 && JSON.stringify(c2).indexOf(b) < 0,
    fotos: fotos[a1] === bD && fotos[a2] === bD && fotos[a3] === bD, ajena: de(nT, aT, b) === 3 && fotos[aT] === b };
});
ok(pap.suelta, 'papelera: una actividad borrada antes de unir vuelve con los ids del destino');
ok(pap.unidad, 'papelera: una unidad borrada (y la actividad que se borró antes dentro), también');
ok(pap.troceado, 'papelera: comentarios troceados, sin ids del origen');
ok(pap.fotos, 'papelera: las evidencias, también');
ok(pap.ajena, 'papelera: lo de otra clase con la misma persona no se toca');
