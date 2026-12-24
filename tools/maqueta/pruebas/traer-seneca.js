// Traer de Séneca en el servidor (sin servidor ni Playwright): node pruebas/traer-seneca.js [db.json]
// Sobre una COPIA de la base: importa una lectura a una clase nueva y a una que ya existe,
// repite la importación (no duplica nada) y comprueba alumnado, notas, criterios y nota de evaluación.
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os');
var REPO = process.env.REPO || path.resolve(__dirname, '..', '..', '..');
var DB = path.resolve(process.argv[2] || path.join(__dirname, '..', 'db.json'));
var crearGas = require('../gas');

function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }

var SCRIPTS = fs.readdirSync(REPO).filter(function (f) { return /\.gs$/.test(f); }).sort().map(function (f) {
  return new vm.Script(fs.readFileSync(path.join(REPO, f), 'utf8'), { filename: f });
});
var file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'traer-')), 'db.json');
var ctxRef = null, gas = null;
if (fs.existsSync(DB)) fs.copyFileSync(DB, file);
gas = crearGas({ repo: REPO, db: file, global: function () { return ctxRef; } });
function ejecutar(fn) {
  var ctx = vm.createContext(Object.assign({}, gas.globals));
  SCRIPTS.forEach(function (s) { s.runInContext(ctx); });
  ctxRef = ctx;
  ctx.CONFIG.FLAGS.senecaTraer = '*';
  return fn(ctx);
}
if (!fs.existsSync(DB)) ejecutar(function (c) { c.crearDatosEjemplo(); gas.guardar(); });

// Lo que hay: la clase de ejemplo, su alumnado y criterios de su área.
var base = ejecutar(function (c) {
  var ss = c.abrirCuaderno_(), ev = c.Evaluaciones.listar_(ss).filter(function (e) { return e.claseId; })[0];
  var cl = c.Clases.obtener_(ss, ev.claseId);
  return { ev: ev, curso: cl.curso, alumnos: cl.alumnos.map(function (a) { return a.nombre; }),
    cods: c.Curriculo.criteriosDe(cl.curso, ev.area, []).map(function (x) { return x.codigo; }) };
});
var C1 = base.cods[0], C2 = base.cods[1];
// «Ana Pérez López» → «Pérez López, Ana» (como los escribe Séneca).
function comoSeneca(n) { var p = n.split(' '); return p.slice(1).join(' ') + ', ' + p[0]; }
function cuaderno(grupo, alumnos) {
  var notas = {}, ne = {};
  alumnos.forEach(function (n, i) { var o = {}; o[C1] = 5 + i % 5; o[C2] = '7,5'; notas[i] = o; ne[i] = 6 + i % 4; });
  var notas2 = {}; notas2[0] = {}; notas2[0][C1] = 8; notas2[1] = {}; notas2[1][C1] = 'NE';
  return { grupo: grupo, materia: base.ev.area, alumnos: alumnos, evaluaciones: [{ nombre: '1ª Evaluación', notaEval: ne, actividades: [
    { id: '101', nombre: 'Lectura comprensiva', categoria: 'UD.01', fecha: '2026-10-02', criterios: [C1, C2, 'XXX.9.9'], notas: notas },
    { id: '102', nombre: 'Dictado', categoria: 'UD.01', fecha: '2026-10-09', criterios: [C1], notas: notas2 },
    { id: '103', nombre: 'Solo fuera', categoria: 'UD.02', fecha: '2026-11-09', criterios: ['XXX.9.9'], notas: {} }] }] };
}
var nuevos = ['Lucía Ruiz Gil', 'Mario Sanz Vega', 'Nora Díaz Rey'].map(comoSeneca);
var A = cuaderno('3º B Séneca', nuevos);
var B = cuaderno(base.ev.claseNombre, base.alumnos.map(comoSeneca).concat(['Desconocido Raro, Pepe']));
function cuenta(c, hoja) { return c.abrirCuaderno_().getSheetByName(hoja).getLastRow(); }

// 1) Clase nueva: detecta curso y área y avisa del criterio que no está en el currículo.
var cotA = ejecutar(function (c) { return c.senecaCotejar(A, null); });
ok(cotA.destino === '' && cotA.curso === base.curso && cotA.area === base.ev.area, 'clase nueva: detecta curso y área (' + cotA.curso + ' · ' + cotA.area + ')');
ok(cotA.recuento.fuera.join() === 'XXX.9.9' && cotA.recuento.sinCriterio === 1, 'avisa del criterio fuera del currículo y de la actividad sin criterios');
ok(cotA.recuento.actividades === 2 && cotA.recuento.noNum === 1, 'cuenta 2 actividades y 1 nota no numérica');
var resA = ejecutar(function (c) { var r = c.senecaImportarCuaderno(A, { curso: cotA.curso, area: cotA.area }); gas.guardar(); return r; });
ok(resA.clasesCreadas === 1 && resA.actividadesCreadas === 2 && resA.evalId, 'importa: 1 clase y 2 actividades');
ok(resA.notasAnadidas === 4, 'importa las 4 celdas con nota (3 + 1; la no numérica fuera): ' + resA.notasAnadidas);
ok(resA.notasEval === 3, 'importa las 3 notas de evaluación');
var estA = ejecutar(function (c) {
  var ss = c.abrirCuaderno_(), us = c.Unidades.listar_(ss, resA.evalId), u = us[0];
  var acts = c.Actividades.listar_(ss, u.unidadId), notas = c.Notas.leer_(ss, u.unidadId);
  var lect = acts.filter(function (a) { return a.nombre === 'Lectura comprensiva'; })[0];
  return { us: us.map(function (x) { return x.nombre; }), lect: lect, celda: notas[lect.actividadId],
    ne: c.NotasEval.leer_(ss, resA.evalId), filas: [cuenta(c, c.HOJAS.EVALUACIONES), cuenta(c, c.HOJAS.UNIDADES), cuenta(c, c.HOJAS.ACTIVIDADES)] };
});
ok(estA.us.join() === 'UD.01', 'una unidad por categoría con actividades (UD.02 se queda fuera)');
ok(estA.lect.desglose && estA.lect.criterios.join() === [C1, C2].join(), 'actividad con desglose y solo los criterios del currículo');
var celda = estA.celda[Object.keys(estA.celda)[0]];
ok(celda && celda[C1] === 5 && celda[C2] === 7.5, 'nota por criterio («7,5» → 7.5)');
ok(estA.ne['1'] && Object.keys(estA.ne['1'].n).length === 3 && estA.ne['1'].u && estA.ne['1'].u.length === 1, 'nota de la 1.ª evaluación con sus unidades');

// 2) Repetir: sugiere la misma clase, todo «ya estaba» y no crea nada.
var cotA2 = ejecutar(function (c) { return c.senecaCotejar(A, null); });
ok(cotA2.destino === resA.evalId && cotA2.recuento.ya === 2 && cotA2.recuento.actividades === 0, 'al repetir: sugiere su clase y las 2 actividades ya estaban');
ok(cotA2.alumnos.every(function (a) { return a.alumnoId; }), 'al repetir: reconoce a todo el alumnado');
var resA2 = ejecutar(function (c) { var r = c.senecaImportarCuaderno(A, { destino: cotA2.destino }); gas.guardar(); return r; });
var filas2 = ejecutar(function (c) { return [cuenta(c, c.HOJAS.EVALUACIONES), cuenta(c, c.HOJAS.UNIDADES), cuenta(c, c.HOJAS.ACTIVIDADES)]; });
ok(resA2.actividadesCreadas === 0 && resA2.notasAnadidas === 0 && resA2.alumnosAnadidos === 0 && resA2.notasEval === 0, 'al repetir: nada nuevo');
ok(filas2.join() === estA.filas.join(), 'al repetir: mismas filas de clases, unidades y actividades');

// 3) Clase que ya existe: la sugiere por grupo y área, empareja por nombre y deja fuera a quien se elija.
var cotB = ejecutar(function (c) { return c.senecaCotejar(B, null); });
ok(cotB.destino === base.ev.evalId, 'sugiere la clase existente del mismo grupo y área');
var sinPareja = cotB.alumnos.filter(function (a) { return !a.alumnoId; });
ok(sinPareja.length === 1 && sinPareja[0].nombre === 'Desconocido Raro, Pepe', 'empareja «Apellidos, Nombre» con «Nombre Apellidos»; 1 sin pareja');
var elecc = {}; elecc[sinPareja[0].i] = '-';
var resB = ejecutar(function (c) { var r = c.senecaImportarCuaderno(B, { destino: cotB.destino, alumnos: elecc }); gas.guardar(); return r; });
var nAl = ejecutar(function (c) { return c.Clases.obtener_(c.abrirCuaderno_(), base.ev.claseId).alumnos.length; });
ok(resB.alumnosAnadidos === 0 && nAl === base.alumnos.length, 'no añade al alumno/a marcado «No traer»');
ok(resB.actividadesCreadas === 2 && resB.notasAnadidas === base.alumnos.length + 1, 'añade sus actividades y notas: ' + resB.actividadesCreadas + ' / ' + resB.notasAnadidas);
var cotB2 = ejecutar(function (c) { return c.senecaCotejar(B, null); });
ok(cotB2.destino === base.ev.evalId && cotB2.recuento.ya === 2, 'al repetir en la clase existente: vuelve a ella y no duplica');

// 4) Solo grupos (sin notas): un grupo con dos materias, otro sin clase y uno que ya existe.
var G = [{ curso: '4º de Educ.Prima.', grupo: '4ºZ', materias: ['LCL', 'MAT'], alumnos: ['Ruiz Gil, Ana', 'Mora Paz, Eva'] },
  { curso: '', grupo: 'Refuerzo 9ºQ', materias: [], alumnos: ['Uno, Dos'] },
  { curso: '', grupo: 'Manual 7ºX', materias: ['LCL'], alumnos: ['Tres, Cuatro'] }];
ejecutar(function (c) { c.crearClase({ nombre: 'Manual 7ºX', curso: base.curso, alumnos: ['Tres Cuatro'] }); gas.guardar(); });
var cotG = ejecutar(function (c) { return c.senecaGruposCotejar(G); });
ok(cotG[0].estado === 'nuevo' && /4/.test(cotG[0].curso) && cotG[0].materias.length === 2 && cotG[0].materias.every(function (m) { return m.area && !m.ya; }),
  'grupos: nuevo, con curso y área de cada materia (' + cotG[0].curso + ': ' + cotG[0].materias.map(function (m) { return m.area; }).join(', ') + ')');
ok(cotG[1].estado === 'nuevo' && cotG[2].estado === 'existe', 'grupos: otro nuevo y uno propio con el mismo nombre (no se toca)');
var cotC = ejecutar(function (c) { return c.senecaGruposCotejar([{ curso: '1º de E.S.O.', grupo: '1ºY', materias: ['ATEDU'], alumnos: ['A, B'] },
  { curso: '1º de E.S.O. 2º de E.S.O.', grupo: '1ºY-2ºY', materias: [], alumnos: ['C, D'] },
  { curso: '1º de E.S.O. 2º de E.S.O.', grupo: '1ºW-2ºW', materias: ['MUS'], alumnos: ['E, F'] }]); });
ok(/^1/.test(cotC[0].curso) && /eso/i.test(cotC[0].curso) && cotC[1].curso === 'Mixto' && cotC[2].curso === 'Mixto', 'grupos: curso deducido de Séneca sin materia reconocible (' + cotC[0].curso + ', ' + cotC[1].curso + ', ' + cotC[2].curso + ')');
var antesG = ejecutar(function (c) { return [cuenta(c, c.HOJAS.CLASES), cuenta(c, c.HOJAS.EVALUACIONES)]; });
ejecutar(function (c) {
  cotG[0].materias.forEach(function (m) {
    c.senecaImportarCuaderno({ grupo: G[0].grupo, curso: G[0].curso, materia: m.materia, alumnos: G[0].alumnos, evaluaciones: [] }, { destino: '', curso: cotG[0].curso, area: m.area });
  });
  c.senecaImportarCuaderno({ grupo: G[1].grupo, curso: '', materia: '', alumnos: G[1].alumnos, evaluaciones: [] }, { destino: '', curso: cotG[0].curso, soloGrupo: true });
  gas.guardar();
});
var trasG = ejecutar(function (c) {
  var ss = c.abrirCuaderno_(), cs = c.Clases.listar_(ss), z = cs.filter(function (x) { return x.nombre === '4ºZ'; });
  return { n: [cuenta(c, c.HOJAS.CLASES), cuenta(c, c.HOJAS.EVALUACIONES)], z: z.length, al: z[0] && c.Clases.obtener_(ss, z[0].claseId).alumnos.length,
    evs: c.Evaluaciones.listar_(ss).filter(function (e) { return z[0] && e.claseId === z[0].claseId; }).length };
});
ok(trasG.z === 1 && trasG.al === 2 && trasG.evs === 2, 'grupos: un solo 4ºZ con su alumnado y sus 2 clases');
ok(trasG.n[0] === antesG[0] + 2 && trasG.n[1] === antesG[1] + 2, 'grupos: 2 grupos nuevos (uno sin clase) y 2 clases');
var cotG2 = ejecutar(function (c) { return c.senecaGruposCotejar(G); });
ok(cotG2[0].estado === 'traido' && cotG2[0].materias.every(function (m) { return m.ya; }) && cotG2[1].estado === 'traido', 'grupos: al repetir, ya traídos y sus clases ya están');

// 4b) Optativa con parte de la unidad (ATEDU): grupo con todos y la clase solo con los suyos.
var U = { curso: '1º de E.S.O.', grupo: '1ºV', materias: ['LCL', 'ATEDU'], alumnos: ['Uno Uno, Ana', 'Dos Dos, Bea', 'Tres Tres, Ciro'],
  listas: { ATEDU: ['Dos Dos, Bea', 'Tres Tres, Ciro'] } };
var cotU = ejecutar(function (c) { return c.senecaGruposCotejar([U])[0]; });
var mAt = cotU.materias.filter(function (m) { return m.materia === 'ATEDU'; })[0], mL = cotU.materias.filter(function (m) { return m.materia === 'LCL'; })[0];
ok(mAt.parte === 2 && !mL.parte, 'optativa: se ve que es de parte del grupo (2 de 3)');
var opt = ejecutar(function (c) {
  var cu = function (m, al) { return { grupo: U.grupo, curso: U.curso, materia: m, alumnos: al, evaluaciones: [] }; };
  // Como el cliente: primero el grupo entero y luego la clase de solo una parte.
  var rs = c.senecaImportarVarios([{ cu: cu('', U.alumnos), op: { destino: '', curso: cotU.curso, soloGrupo: true } },
    { cu: cu('ATEDU', U.listas.ATEDU), op: { destino: '', curso: cotU.curso, parte: true, area: c.Curriculo.listarAreasCursos([]).filter(function (p) { return p.curso === cotU.curso && p.area !== mL.area; })[0].area } },
    { cu: cu('LCL', U.alumnos), op: { destino: '', curso: cotU.curso, area: mL.area } }]);
  gas.guardar();
  var ss = c.abrirCuaderno_(), g = c.Clases.listar_(ss).filter(function (x) { return x.nombre === '1ºV'; });
  var evs = c.Evaluaciones.listar_(ss).filter(function (e) { return g[0] && e.claseId === g[0].claseId; });
  var at = rs[1].res && c.Evaluaciones.obtener_(ss, rs[1].res.evalId), lc = rs[2].res && c.Evaluaciones.obtener_(ss, rs[2].res.evalId);
  return { err: rs.filter(function (r) { return r.error; }).map(function (r) { return r.error; }), g: g.length, al: g[0] && c.Clases.obtener_(ss, g[0].claseId).alumnos.length,
    evs: evs.length, at: at && at.clase.alumnos.map(function (a) { return a.nombre; }), atSolo: at && at.alumnado, lc: lc && lc.clase.alumnos.length, lcSolo: lc && lc.alumnado,
    lista: evs.map(function (e) { return e.numAlumnos + ':' + !!e.alumnado; }).sort().join(), atId: at && at.evalId,
    todos: g[0] && c.Clases.obtener_(ss, g[0].claseId).alumnos.map(function (a) { return a.id; }) };
});
ok(!opt.err.length && opt.g === 1 && opt.al === 3 && opt.evs === 2, 'optativa: un solo grupo 1ºV con los 3 y sus 2 clases ' + JSON.stringify(opt.err));
ok(opt.at && opt.at.length === 2 && opt.at.indexOf('Uno Uno, Ana') < 0 && opt.atSolo && opt.atSolo.length === 2, 'optativa: la clase ATEDU, solo con sus 2');
ok(opt.lc === 3 && !opt.lcSolo && opt.lista === '2:true,3:false', 'optativa: la de todo el grupo, con los 3; Mis clases cuenta 2 y 3');
var alc = ejecutar(function (c) {
  var r1 = c.guardarAlumnadoEvaluacion(opt.atId, opt.todos.slice(0, 1)), r2 = c.guardarAlumnadoEvaluacion(opt.atId, opt.todos.concat(['a_ajeno00']));
  gas.guardar();
  return { uno: r1.clase.alumnos.length, solo1: r1.alumnado && r1.alumnado.length, todos: r2.clase.alumnos.length, solo2: r2.alumnado };
});
ok(alc.uno === 1 && alc.solo1 === 1 && alc.todos === 3 && alc.solo2 === null, 'alumnado de la clase: uno solo; con todo el grupo vuelve a «todo el grupo» (ids ajenos fuera)');
// Revisión: una clase ya existente no se recorta; duplicar conserva el alumnado; «recortar» ajusta una ya traída.
var rev = ejecutar(function (c) {
  var ss = c.abrirCuaderno_(), g = c.Clases.listar_(ss).filter(function (x) { return x.nombre === '1ºV'; })[0];
  var evs = c.Evaluaciones.listar_(ss).filter(function (e) { return e.claseId === g.claseId; });
  var lcl = evs.filter(function (e) { return !e.alumnado; })[0];
  // Un cuaderno de solo 1 con el área de la clase completa: se fusiona en ella, sin recortarla.
  c.senecaImportarVarios([{ cu: { grupo: '1ºV', curso: U.curso, materia: 'Refuerzo', alumnos: ['Uno Uno, Ana'], evaluaciones: [] }, op: { destino: '', curso: lcl.curso, area: lcl.area } }]);
  var lclTras = c.Evaluaciones.obtener_(ss, lcl.evalId);
  c.guardarAlumnadoEvaluacion(opt.atId, opt.todos.slice(1)); // ATEDU con 2
  var dup = c.duplicarEvaluacion ? c.duplicarEvaluacion(opt.atId) : c.Evaluaciones.duplicar_(ss, opt.atId);
  var dupEv = c.Evaluaciones.obtener_(ss, (dup && (dup.evalId || (dup.evaluacion && dup.evaluacion.evalId))) || '');
  // «recortar»: la clase completa vinculada pasa a ser de 2 (solo si no tenía alumnado propio)
  var rc = c.senecaImportarVarios([{ cu: { grupo: '1ºV', curso: U.curso, materia: 'LCL', alumnos: U.listas.ATEDU, evaluaciones: [] }, op: { recortar: lcl.evalId } }]);
  var lclRc = c.Evaluaciones.obtener_(ss, lcl.evalId);
  var rc2 = c.senecaImportarVarios([{ cu: { grupo: '1ºV', curso: U.curso, materia: 'LCL', alumnos: ['Uno Uno, Ana'], evaluaciones: [] }, op: { recortar: lcl.evalId } }]);
  var lclRc2 = c.Evaluaciones.obtener_(ss, lcl.evalId);
  gas.guardar();
  return { lcl: lclTras.clase.alumnos.length, lclSolo: lclTras.alumnado, dup: dupEv.clase.alumnos.length, rc: lclRc.clase.alumnos.length, rc2: lclRc2.clase.alumnos.length, err: (rc[0].error || '') + (rc2[0].error || '') };
});
ok(rev.lcl === 3 && !rev.lclSolo, 'una clase ya existente (por área) no se recorta al traer un cuaderno de parte del grupo');
ok(rev.dup === 2, 'duplicar una clase de parte del grupo conserva su alumnado');
ok(!rev.err && rev.rc === 2 && rev.rc2 === 2, 'recortar: ajusta la clase traída con todo el grupo, y no pisa un alumnado propio ' + rev.err);

// 4b) Traer grupos: quien ya está en otro grupo es la misma persona (mismo id); con homónimos, no.
var enl = ejecutar(function (c) {
  var ss = c.abrirCuaderno_();
  var A = c.Clases.crear_(ss, { nombre: 'EN 1ºA', curso: '1º ESO', alumnos: [{ nombre: 'Gómez Paz, Rita' }, { nombre: 'Doble Igual, Juan' }] });
  c.Clases.crear_(ss, { nombre: 'EN 1ºB', curso: '1º ESO', alumnos: [{ nombre: 'Doble Igual, Juan' }] }); // homónimo: otra persona
  var rs = c.senecaImportarVarios([{ cu: { grupo: 'EN Francés', curso: '1º de E.S.O.', materia: '', alumnos: ['Rita Gómez Paz', 'Doble Igual, Juan', 'Nueva Del Todo, Eva'], evaluaciones: [] },
    op: { destino: '', curso: '1º ESO', soloGrupo: true } }]);
  gas.guardar();
  var F = c.Clases.listar_(ss).filter(function (x) { return x.nombre === 'EN Francés'; })[0], fa = F && c.Clases.obtener_(ss, F.claseId).alumnos;
  var rita = fa && fa.filter(function (a) { return a.nombre === 'Rita Gómez Paz'; })[0], juan = fa && fa.filter(function (a) { return /Juan/.test(a.nombre); })[0];
  // Traerlo otra vez no duplica a nadie (el enlace queda vinculado).
  c.senecaImportarVarios([{ cu: { grupo: 'EN Francés', curso: '1º de E.S.O.', materia: '', alumnos: ['Rita Gómez Paz', 'Doble Igual, Juan', 'Nueva Del Todo, Eva'], evaluaciones: [] },
    op: { destino: '', curso: '1º ESO', soloGrupo: true } }]);
  var n2 = c.Clases.obtener_(ss, F.claseId).alumnos.length, nA = c.Clases.obtener_(ss, A.claseId).alumnos.length;
  return { res: rs[0].res, rita: rita && rita.id === A.alumnos[0].id, juan: juan && juan.id !== A.alumnos[1].id, n: fa && fa.length, n2: n2, nA: nA,
    grupos: c.Clases.listar_(ss).filter(function (x) { return x.nombre === 'EN Francés'; }).length };
});
ok(enl.rita && enl.res && enl.res.alumnosEnlazados === 1 && enl.res.alumnosAnadidos === 2, 'traer grupos: enlaza a quien ya está en otro grupo (mismo id)');
ok(enl.juan, 'traer grupos: con homónimos en varios grupos no enlaza');
ok(enl.n === 3 && enl.n2 === 3 && enl.nA === 2 && enl.grupos === 1, 'traer de nuevo no duplica ni toca el otro grupo');

// 4c) Revisión: el grupo nuevo trae otra materia (fusión) y después se ajusta una clase del otro grupo:
// la persona enlazada sigue en las dos (su vínculo con Séneca no se pisa).
var enl2 = ejecutar(function (c) {
  var ss = c.abrirCuaderno_(), cu = function (g, m, al) { return { grupo: g, curso: U.curso, materia: m, alumnos: al, evaluaciones: [] }; };
  var areaL = mL.area, otra = c.Curriculo.listarAreasCursos([]).filter(function (p) { return p.curso === cotU.curso && p.area !== areaL; })[0].area;
  var A1 = ['Sol Luna, Rita', 'Mar Rio, Leo'];
  var r1 = c.senecaImportarVarios([{ cu: cu('EN2 1A', '', A1), op: { destino: '', curso: cotU.curso, soloGrupo: true } },
    { cu: cu('EN2 1A', 'LCL', A1), op: { destino: '', curso: cotU.curso, area: areaL } },
    { cu: cu('EN2 1A', 'ATEDU', A1), op: { destino: '', curso: cotU.curso, area: otra, parte: true } }]);
  var r2 = c.senecaImportarVarios([{ cu: cu('EN2 FR', '', ['Sol Luna, Rita', 'Otra Mas, Ines']), op: { destino: '', curso: cotU.curso, soloGrupo: true } },
    { cu: cu('EN2 FR', 'ATEDU', ['Sol Luna, Rita', 'Otra Mas, Ines']), op: { destino: '', curso: cotU.curso, area: otra, parte: true } }]);
  var g = function (n) { return c.Clases.listar_(ss).filter(function (x) { return x.nombre === n; })[0]; };
  var A = c.Clases.obtener_(ss, g('EN2 1A').claseId), F = c.Clases.obtener_(ss, g('EN2 FR').claseId);
  var rita = A.alumnos.filter(function (a) { return /Rita/.test(a.nombre); })[0].id;
  var at1 = r1[1].res.evalId, atF = r2[1].res && r2[1].res.evalId;
  // Ajuste (recortar) de la clase de todo 1A a solo Rita: debe quedar ella (antes, con su vínculo pisado, nadie).
  var rc = c.senecaImportarVarios([{ cu: cu('EN2 1A', 'LCL', ['Sol Luna, Rita']), op: { recortar: at1 } }]);
  gas.guardar();
  return { err: r1.concat(r2, rc).filter(function (r) { return r.error; }).map(function (r) { return r.error; }),
    enF: F.alumnos.some(function (a) { return a.id === rita; }), sync: c.Traspaso.leerSync_(ss).porLocal.a[rita],
    at1: c.Evaluaciones.obtener_(ss, at1).alumnado, atF: atF && c.Evaluaciones.obtener_(ss, atF).alumnado, rita: rita };
});
ok(!enl2.err.length && enl2.enF && /en2 1a/.test(enl2.sync || ''), 'enlace con otra materia: el vínculo de Séneca sigue siendo el del primer grupo ' + JSON.stringify(enl2.err) + ' ' + enl2.sync);
ok(enl2.at1 && enl2.at1.join() === enl2.rita, 'ajustar la clase del otro grupo no deja fuera a la persona enlazada ' + JSON.stringify(enl2.at1) + ' ' + enl2.rita);
ok(!enl2.atF || enl2.atF.indexOf(enl2.rita) >= 0, 'la clase parcial del grupo nuevo la incluye');

// 4d) Optativa en varios grupos (FR2 con parte de 3ºA y de 3ºB): una clase con su propio grupo.
var J = [{ curso: '1º de E.S.O.', grupo: 'JU 1ºA', materias: ['LCL', 'FR2'], alumnos: ['Alba Uno, Ana', 'Bravo Dos, Beto', 'Cano Tres, Cira', 'Igual Doble, Juan'], listas: { FR2: ['Alba Uno, Ana', 'Igual Doble, Juan'] } },
  { curso: '1º de E.S.O.', grupo: 'JU 1ºB', materias: ['FR2'], alumnos: ['Díaz Cuatro, Dora', 'Egea Cinco, Eli', 'Feria Seis, Fran'], listas: { FR2: ['Díaz Cuatro, Dora', 'Egea Cinco, Eli'] } }];
var ju = ejecutar(function (c) {
  var ss = c.abrirCuaderno_(), curso = cotU.curso;
  var area = c.Curriculo.listarAreasCursos([]).filter(function (p) { return p.curso === curso && p.area !== mL.area; })[0].area;
  // Otro «Igual Doble, Juan» en otro grupo: el de la optativa es el de 1ºA, no se queda sin enlazar.
  c.Clases.crear_(ss, { nombre: 'JU otro', curso: curso, alumnos: [{ nombre: 'Igual Doble, Juan' }] });
  var cu = function (g, m, al) { return { grupo: g.grupo, curso: g.curso, materia: m, alumnos: al || g.alumnos, evaluaciones: [] }; };
  var junta = { cu: { grupo: 'JU Francés', curso: J[0].curso, materia: 'FR2' }, op: { curso: curso, area: area, junta: J.map(function (g) { return { grupo: g.grupo, alumnos: g.listas.FR2 }; }) } };
  var antes = c.senecaImportarVarios([junta])[0].error;
  var rs = c.senecaImportarVarios([{ cu: cu(J[0], 'LCL'), op: { destino: '', curso: curso, area: mL.area } }, { cu: cu(J[1], ''), op: { destino: '', curso: curso, soloGrupo: true } }, junta, junta]);
  var g = function (n) { var x = c.Clases.listar_(ss).filter(function (y) { return y.nombre === n; }); return x[0] && c.Clases.obtener_(ss, x[0].claseId); };
  var A = g('JU 1ºA'), B = g('JU 1ºB'), evId = rs[2].res && rs[2].res.evalId, ev = c.Evaluaciones.obtener_(ss, evId);
  var cot = c.senecaGruposCotejar(J);
  // Cuaderno de cada grupo: los dos van a la optativa, a la misma unidad y actividad; ninguno le quita el vínculo a su grupo.
  var cods = c.Curriculo.criteriosDe(curso, area, []).map(function (x) { return x.codigo; });
  var cuad = function (g, k, nota, al) { var n = {}; al.forEach(function (x, i) { n[i] = {}; n[i][cods[0]] = nota; });
    return { grupo: g.grupo, curso: g.curso, materia: 'FR2', alumnos: al, evaluaciones: [{ nombre: '1ª Evaluación', notaEval: { 0: nota }, actividades: [{ id: k, nombre: 'Examen', categoria: 'UD.01', criterios: [cods[0]], notas: n }] }] }; };
  var cA = cuad(J[0], '901', 6, J[0].listas.FR2), cB = cuad(J[1], '902', 8, J[1].listas.FR2.concat(['Feria Seis, Fran']));
  var sA = c.senecaCotejar(cA, null).destino, sB = c.senecaCotejar(cB, null).destino;
  c.senecaImportarCuaderno(cA, { destino: sA }); c.senecaImportarCuaderno(cB, { destino: sB });
  var us = c.Unidades.listar_(ss, evId), acts = c.Actividades.listar_(ss, us[0].unidadId), notas = c.Notas.leer_(ss, us[0].unidadId)[acts[0].actividadId];
  // Renombrada aquí, al repetir cada cuaderno se reencuentra por su vínculo.
  ss.getSheetByName(c.HOJAS.ACTIVIDADES).getDataRange().getValues().forEach(function (f, i) { if (f[0] === acts[0].actividadId) ss.getSheetByName(c.HOJAS.ACTIVIDADES).getRange(i + 1, 3).setValue('Control'); });
  var yaA = c.senecaCotejar(cA, null).recuento.ya, yaB = c.senecaCotejar(cB, null).recuento.ya;
  var r2 = [c.senecaImportarCuaderno(cA, { destino: evId }), c.senecaImportarCuaderno(cB, { destino: evId })];
  var F = c.Clases.obtener_(ss, ev.clase.claseId);
  gas.guardar();
  return { antes: antes, err: rs.map(function (r) { return r.error || ''; }).join(''), repe: rs[3].res && rs[3].res.evalId === evId && !rs[3].res.clasesCreadas, grupo: ev.clase.nombre,
    ids: ev.clase.alumnos.map(function (a) { return a.id; }).join(), quiero: [A.alumnos[0].id, A.alumnos[3].id, B.alumnos[0].id, B.alumnos[1].id].join(),
    enA: c.Evaluaciones.listar_(ss).filter(function (e) { return e.claseId === A.claseId || e.claseId === B.claseId; }).length,
    ya: cot.map(function (x) { return x.materias.filter(function (m) { return m.materia === 'FR2'; })[0].ya; }).join(),
    evId: evId, sA: sA, sB: sB, us: us.length, acts: acts.length, notas: Object.keys(notas).length, yaA: yaA, yaB: yaB,
    creadas: r2.reduce(function (n, r) { return n + r.actividadesCreadas + r.unidadesCreadas + r.alumnosAnadidos; }, 0),
    fran: F.alumnos.some(function (a) { return a.id === B.alumnos[2].id; }), nF: F.alumnos.length,
    cots: c.senecaGruposCotejar(J).map(function (x) { return x.claseId; }).join(), ab: [A.claseId, B.claseId].join() };
});
ok(/Antes hay que crear/.test(ju.antes) && !ju.err, 'optativa en varios grupos: pide que estén sus grupos; con ellos, se crea ' + ju.err);
ok(ju.ids === ju.quiero && ju.grupo === 'JU Francés' && ju.enA === 1, 'un grupo propio con los ids de cada grupo (también con homónimos), sin clases parciales en ellos');
ok(ju.repe && ju.ya === 'true,true', 'repetir no la duplica y en los dos grupos sale como ya creada');
ok(ju.sA === ju.evId && ju.sB === ju.evId, 'los cuadernos de los dos grupos la sugieren');
ok(ju.us === 1 && ju.acts === 1 && ju.notas === 5, 'los dos cuadernos se juntan en la misma unidad y actividad, con todas las notas ' + JSON.stringify([ju.us, ju.acts, ju.notas]));
ok(ju.yaA === 1 && ju.yaB === 1 && ju.creadas === 0, 'al repetir (con la actividad renombrada) se reencuentran los dos ' + JSON.stringify([ju.yaA, ju.yaB, ju.creadas]));
ok(ju.fran && ju.nF === 5, 'quien se añade desde un cuaderno entra con el id de su grupo');
ok(ju.cots === ju.ab, 'traer un cuaderno a la optativa no le quita el vínculo a sus grupos');
// Una optativa hecha a mano («Varios grupos»), sin vínculos: se encuentra por su alumnado.
var man = ejecutar(function (c) {
  var ss = c.abrirCuaderno_(), area = mL.area, curso = cotU.curso;
  var A = c.crearClase({ nombre: 'MA 1ºA', curso: curso, alumnos: [{ nombre: 'Sanz Uno, Sol' }, { nombre: 'Tena Dos, Teo' }] }), B = c.crearClase({ nombre: 'MA 1ºB', curso: curso, alumnos: [{ nombre: 'Uria Tres, Uma' }] });
  var ev = c.crearEvaluacionVarios({ area: area, grupo: 'MA opt', origenes: [{ claseId: A.claseId, ids: [A.alumnos[0].id] }, { claseId: B.claseId, ids: [B.alumnos[0].id] }] });
  var cu = { grupo: 'MA 1ºA', curso: '1º de E.S.O.', materia: 'LCL', alumnos: ['Sanz Uno, Sol'], evaluaciones: [] };
  var s1 = c.senecaCotejar(cu, null).destino, s2 = c.senecaCotejar(Object.assign({}, cu, { alumnos: ['Tena Dos, Teo'] }), null).destino;
  c.senecaImportarCuaderno(cu, { destino: s1 || ev.evalId });
  return { ok: s1 === ev.evalId, no: s2, c: Object.keys(c.Traspaso.leerSync_(ss).porLocal.c || {}).indexOf(ev.clase.claseId) };
});
ok(man.ok && !man.no && man.c < 0, 'una optativa hecha a mano se sugiere por su alumnado (y solo si es el suyo), y no pasa por 1ºA');

// Revisión: vínculos de la optativa (grupo de origen borrado, destino equivocado, curso pasado, homónimos).
var rv = ejecutar(function (c) {
  var ss = c.abrirCuaderno_(), curso = cotU.curso, area = mL.area, out = {}, cur = '1º de E.S.O.';
  var cu = function (g, m, al) { return { grupo: g, curso: cur, materia: m, alumnos: al, evaluaciones: [] }; };
  var solo = { destino: '', curso: curso, soloGrupo: true };
  var P = [{ grupo: 'RV 1ºA', alumnos: ['Paz Uno, Pía'] }, { grupo: 'RV 1ºB', alumnos: ['Quer Dos, Quim'] }];
  var r = c.senecaImportarVarios([{ cu: cu('RV 1ºA', '', ['Paz Uno, Pía', 'Rey Tres, Rut']), op: solo }, { cu: cu('RV 1ºB', '', P[1].alumnos), op: solo },
    { cu: cu('RV opt', 'FR2', []), op: { curso: curso, area: area, junta: P } }]);
  var opt = r[2].res.evalId, id = function (n) { return c.Clases.listar_(ss).filter(function (x) { return x.nombre === n; })[0].claseId; };
  c.archivarClase(id('RV 1ºA'), true);
  c.senecaImportarCuaderno(cu('RV 1ºA', 'FR2', P[0].alumnos), { destino: opt });
  out.borrado = c.senecaGruposCotejar([{ curso: cur, grupo: 'RV 1ºA', materias: [], alumnos: P[0].alumnos }])[0].estado;
  // Destino equivocado una vez: vuelve a mandar el último elegido.
  var b = c.senecaImportarVarios([{ cu: cu('RV 1ºB', 'LCL', P[1].alumnos), op: { destino: '', curso: curso, area: area } }])[0].res.evalId, cB = cu('RV 1ºB', 'LCL', P[1].alumnos);
  c.senecaImportarCuaderno(cB, { destino: opt }); var s1 = c.senecaCotejar(cB, null).destino;
  c.senecaImportarCuaderno(cB, { destino: b }); var s2 = c.senecaCotejar(cB, null).destino;
  out.pega = s1 === opt && s2 === b && c.senecaCotejar(cu('RV 1ºB', 'FR2', P[1].alumnos), null).destino === opt;
  // Un grupo del curso pasado con el mismo nombre no impide vincular el de este.
  c.Clases.crear_(ss, { nombre: 'RV 1ºC', curso: curso, alumnos: [{ nombre: 'Vieja, Vera' }], cursoAcademico: '2020-21' });
  var C = c.Clases.crear_(ss, { nombre: 'RV 1ºC', curso: curso, alumnos: [{ nombre: 'Sol Cuatro, Sira' }] }), eC = c.crearEvaluacion({ claseId: C.claseId, area: area });
  c.senecaImportarCuaderno(cu('RV 1ºC', 'LCL', ['Sol Cuatro, Sira']), { destino: eC.evalId });
  out.pasado = c.senecaGruposCotejar([{ curso: cur, grupo: 'RV 1ºC', materias: [], alumnos: [] }])[0].claseId === C.claseId;
  // El mismo nombre en los dos grupos: se dice y no se crea a medias.
  var H = ['RV 1ºD', 'RV 1ºE'].map(function (g) { return { grupo: g, alumnos: ['Igual Rv, Ian'] }; }), n0;
  c.senecaImportarVarios(H.map(function (h) { return { cu: cu(h.grupo, '', h.alumnos), op: solo }; })); n0 = c.Clases.listar_(ss).length;
  out.homo = c.senecaImportarVarios([{ cu: cu('RV homo', 'FR2', []), op: { curso: curso, area: area, junta: H } }])[0].error; out.igual = c.Clases.listar_(ss).length === n0;
  return out;
});
ok(rv.borrado === 'nuevo', 'con 1ºA archivado, un cuaderno suyo no convierte la optativa en 1ºA');
ok(rv.pega, 'un destino equivocado no se queda pegado: manda el último elegido');
ok(rv.pasado, 'un grupo del curso pasado con ese nombre no impide vincular el de este');
ok(/Una por grupo/.test(rv.homo || '') && rv.igual, 'el mismo nombre en dos grupos: lo dice y no crea nada');

// Empezar curso: el grupo del año pasado, vinculado y sin archivar, no es el de este.
var nc = ejecutar(function (c) {
  var ss = c.abrirCuaderno_(), antes = c.Cursos.activo_(), out = {}, cur = '1º de E.S.O.';
  var cod = c.Curriculo.criteriosDe(cotU.curso, mL.area, [])[0].codigo;
  var cu = function (m, al) { return { grupo: 'NC 1ºA', curso: cur, materia: m, alumnos: al, evaluaciones: [{ nombre: 'Primera evaluación', notaEval: {},
    actividades: [{ id: '77', nombre: 'Lectura', categoria: 'UD.01', fecha: '2026-10-01', criterios: [cod], notas: {} }] }] }; };
  var op = { destino: '', curso: cotU.curso, area: mL.area }, L = ['Repe Uno, Rai', 'Pasa Dos, Pol'], L2 = ['Repe Uno, Rai', 'Nueva Tres, Noa'];
  var cot = function (al) { return c.senecaGruposCotejar([{ curso: cur, grupo: 'NC 1ºA', materias: ['LCL'], alumnos: al }])[0]; };
  var v = c.senecaImportarCuaderno(cu('LCL', L), op).evalId, cV = c.Evaluaciones.listar_(ss).filter(function (e) { return e.evalId === v; })[0].claseId;
  out.mismo = cot(L).estado === 'traido';
  c.cambiarCurso('2031-32');
  var g = cot(L2); out.nuevo = g.estado === 'nuevo' && !g.materias[0].ya && !c.senecaCotejar(cu('LCL', L2), null).destino;
  var n = c.senecaImportarCuaderno(cu('LCL', L2), op).evalId, eN = c.Evaluaciones.listar_(ss).filter(function (e) { return e.evalId === n; })[0];
  var nom = function (id) { return c.Clases.obtener_(ss, id).alumnos.map(function (a) { return a.nombre; }).sort().join('|'); };
  out.aparte = n !== v && eN.claseId !== cV && eN.cursoAcademico === '2031-32' && nom(cV) === 'Pasa Dos, Pol|Repe Uno, Rai' && nom(eN.claseId) === 'Nueva Tres, Noa|Repe Uno, Rai';
  g = cot(L2); out.ya = g.estado === 'traido' && g.claseId === eN.claseId && g.materias[0].ya && c.senecaCotejar(cu('LCL', L2), null).destino === n;
  c.cambiarCurso(antes);
  g = cot(L); var cV2 = c.senecaCotejar(cu('LCL', L), null), grupos = function () { return c.Clases.listar_(ss).filter(function (x) { return x.nombre === 'NC 1ºA'; }).length; };
  out.volver = g.estado === 'traido' && g.claseId === cV && cV2.destino === v && cV2.recuento.ya === 1;
  c.senecaImportarCuaderno(cu('XYZ', L), { destino: '', curso: cotU.curso, area: 'Matemáticas' });
  c.cambiarCurso('2031-32'); g = cot(L2);
  out.sigue = grupos() === 2 && g.estado === 'traido' && g.claseId === eN.claseId && c.senecaCotejar(cu('LCL', L2), null).recuento.ya === 1;
  c.cambiarCurso(antes);
  return out;
});
ok(nc.mismo && nc.nuevo, 'curso nuevo: el grupo del año pasado sin archivar no sale como ya traído');
ok(nc.aparte, 'y al traerlo se crea aparte, sin tocar el del año pasado');
ok(nc.ya, 'a partir de ahí, el de este curso ya consta como traído');
ok(nc.volver, 'y al volver al curso pasado, sigue encontrando el suyo, con sus actividades');
ok(nc.sigue, 'otra materia en el curso pasado entra en su grupo, sin duplicarlo ni quitar el vínculo al nuevo');

// 5) Sin la bandera, no hay nada.
var sin = ejecutar(function (c) { c.CONFIG.FLAGS.senecaTraer = []; try { c.senecaCotejar(A, null); return ''; } catch (e) { return e.message; } });
ok(/no está disponible/.test(sin), 'sin la bandera, el servidor lo rechaza');
