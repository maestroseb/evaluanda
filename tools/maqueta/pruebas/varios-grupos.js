// Clase con alumnado de varios grupos (optativa) sobre una COPIA de la base: node pruebas/varios-grupos.js [db.json]
// Con MAQUETA=http://localhost:8080/ prueba también la interfaz (Playwright; escribe en la base de ese servidor):
// «Nueva clase» con «Varios grupos» y elegir a quién copiar en «Otro grupo». SHOTS=<carpeta> guarda capturas.
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os');
var REPO = process.env.REPO || path.resolve(__dirname, '..', '..', '..');
var DB = path.resolve(process.argv[2] || path.join(__dirname, '..', 'db.json'));
var crearGas = require('../gas');
function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }
var SCRIPTS = fs.readdirSync(REPO).filter(function (f) { return /\.gs$/.test(f); }).sort().map(function (f) {
  return new vm.Script(fs.readFileSync(path.join(REPO, f), 'utf8'), { filename: f });
});
var file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'varios-')), 'db.json');
if (fs.existsSync(DB)) fs.copyFileSync(DB, file);
var ctxRef = null, gas = crearGas({ repo: REPO, db: file, global: function () { return ctxRef; } });
function ejecutar(fn) {
  var ctx = vm.createContext(Object.assign({}, gas.globals));
  SCRIPTS.forEach(function (s) { s.runInContext(ctx); });
  ctxRef = ctx;
  var r = fn(ctx); gas.guardar(); return r;
}
function error(fn) { try { ejecutar(fn); return ''; } catch (e) { return String(e.message || e); } }
if (!fs.existsSync(DB)) ejecutar(function (c) { c.crearDatosEjemplo(); });

var A = { nombre: 'VG 3ºA', curso: '3º ESO', alumnos: ['Alba, Ana', 'Bravo, Beto', 'Cano, Cira'].map(function (n) { return { nombre: n }; }) };
var B = { nombre: 'VG 3ºB', curso: '3º ESO', alumnos: ['Díaz, Dora', 'Egea, Eli', 'Alba, Ana'].map(function (n) { return { nombre: n }; }) };
var C = { nombre: 'VG 4ºC', curso: '4º ESO', alumnos: ['Feria, Fran', 'Gil, Gala'].map(function (n) { return { nombre: n }; }) };
function ids(cl) { return cl.alumnos.map(function (a) { return a.id; }); }

// ---------- servidor ----------
var X = ejecutar(function (c) {
  var a = c.crearClase(A), b = c.crearClase(B), cc = c.crearClase(C);
  var de = function (curso) { return c.Curriculo.listarAreasCursos([]).filter(function (p) { return p.curso === curso; }).map(function (p) { return p.area; }); };
  var en4 = de('4º ESO');
  return { a: a, b: b, c: cc, area: de('3º ESO').filter(function (x) { return en4.indexOf(x) >= 0; })[0] };
});
var ia = ids(X.a), ib = ids(X.b), ic = ids(X.c);
function crear(origenes, extra) {
  return function (c) { return c.crearEvaluacionVarios(Object.assign({ area: X.area, grupo: 'VG Optativa', origenes: origenes }, extra || {})); };
}
var ev = ejecutar(crear([{ claseId: X.a.claseId, ids: [ia[2], ia[0]] }, { claseId: X.b.claseId, ids: [ib[0], 'a_deotro00'] }]));
ok(ids(ev.clase).join() === [ia[0], ia[2], ib[0]].join() && !ev.alumnado, 'grupo nuevo con quien se elige, con sus ids y en el orden de cada grupo (un id ajeno no entra)');
ok(ev.clase.curso === '3º ESO' && ev.clase.nombre === 'VG Optativa' && ev.area === X.area && ev.clase.alumnos.every(function (a) { return !a.nivel; }), 'mismo curso: grupo normal, sin nivel por alumno/a');
var mx = ejecutar(crear([{ claseId: X.a.claseId, ids: [ia[1]] }, { claseId: X.c.claseId, ids: [ic[0]] }]));
ok(mx.clase.curso === 'Mixto' && mx.clase.alumnos.map(function (a) { return a.nivel; }).join() === '3º ESO,4º ESO', 'cursos distintos: Mixto, cada cual con su nivel');
var mx2 = ejecutar(crear([{ claseId: mx.clase.claseId, ids: ids(mx.clase) }, { claseId: X.c.claseId, ids: ic }]));
ok(mx2.clase.alumnos.length === 3 && mx2.clase.alumnos.map(function (a) { return a.nivel; }).join() === '3º ESO,4º ESO,4º ESO', 'desde un Mixto: conserva el nivel; quien está en dos grupos entra una vez');
function nGrupos() { return ejecutar(function (c) { return c.Clases.listar_(c.abrirCuaderno_()).length; }); }
var n0 = nGrupos();
ok(/Alba, Ana.*VG 3ºA.*VG 3ºB/.test(error(crear([{ claseId: X.a.claseId, ids: [ia[0]] }, { claseId: X.b.claseId, ids: [ib[2]] }]))), 'dos personas con el mismo nombre: lo dice y no crea nada');
ok(/al menos un/.test(error(crear([]))) && /área/.test(error(crear([{ claseId: X.a.claseId, ids: ia }], { area: '' }))), 'sin alumnado o sin área: error');
ok(nGrupos() === n0, 'los errores no dejan grupos a medias');

// ---------- la misma persona en varios grupos: nombres, marcas, fotos, altas y bajas ----------
function alumnos(id) { return ejecutar(function (c) { return c.obtenerClase(id); }).alumnos; }
function crudo(id) { return ejecutar(function (c) { return c.abrirCuaderno_().getSheetByName(c.HOJAS.CLASES).getDataRange().getValues().filter(function (f) { return f[0] === id; })[0]; }); }
var S = ejecutar(function (c) {
  var a = c.crearClase({ nombre: 'SG 3ºA', curso: '3º ESO', alumnos: ['Uno, A', 'Dos, B', 'Tres, C'].map(function (n) { return { nombre: n }; }) });
  c.setMarcasAlumno(a.claseId, a.alumnos[0].id, [{ ic: 'estrella', d: 'gafas' }]);
  var b = c.crearClase({ nombre: 'SG 3ºB', curso: '3º ESO', alumnos: [{ nombre: 'Cuatro, D' }] });
  var o = c.crearEvaluacionVarios({ area: X.area, grupo: 'SG Opt', origenes: [{ claseId: a.claseId, ids: [a.alumnos[0].id, a.alumnos[1].id] }, { claseId: b.claseId, ids: [b.alumnos[0].id] }] }).clase;
  var m = c.crearEvaluacionVarios({ area: X.area, grupo: 'SG Mix', origenes: [{ claseId: a.claseId, ids: [a.alumnos[0].id] }, { claseId: X.c.claseId, ids: [ic[0]] }] }).clase;
  return { a: a, b: b, o: o, m: m };
});
var sa = ids(S.a);
function guardar(cl, lista) { return ejecutar(function (c) { return c.actualizarAlumnosClase(cl.claseId, lista); }); }
ok(S.o.alumnos[0].marcas[0].d === 'gafas' && !S.o.alumnos[1].marcas, 'el grupo de la optativa trae las marcas de cada cual');
var celda0 = crudo(S.o.claseId)[4], ren = guardar(S.a, S.a.alumnos.map(function (a, i) { return { id: a.id, nombre: i ? a.nombre : 'Uno, Alba' }; }));
var c0 = JSON.parse(celda0), c1 = JSON.parse(crudo(S.o.claseId)[4]);
ok(alumnos(S.o.claseId)[0].nombre === 'Uno, Alba' && alumnos(S.m.claseId)[0].nombre === 'Uno, Alba' && ren.enlazados.length === 2 && !ren.proponer.length, 'corregir un nombre lo corrige en sus otros grupos, sin preguntar nada');
ok(c0[1].nombre === c1[1].nombre && c0[0].nombre !== c1[0].nombre && c1[0].nombre.indexOf('enc2:') === 0 && alumnos(S.o.claseId)[0].marcas.length === 1, 'solo se vuelve a cifrar ese nombre; las marcas siguen');
var cho = guardar(S.a, alumnos(S.a.claseId).map(function (a, i) { return { id: a.id, nombre: i === 1 ? 'Cuatro, D' : a.nombre }; }));
ok(cho.enlazados[0].choca.join() === 'Cuatro, D' && alumnos(S.o.claseId)[1].nombre === 'Dos, B', 'si allí ya hay alguien con ese nombre, no se toca y se dice');
guardar(S.a, alumnos(S.a.claseId).map(function (a, i) { return { id: a.id, nombre: i === 1 ? 'Dos, B' : a.nombre }; }));
// Marcas: el cambio va a los dos sentidos y no borra las propias de cada grupo.
ejecutar(function (c) {
  var sh = c.abrirCuaderno_().getSheetByName(c.HOJAS.CLASES), v = sh.getDataRange().getValues();
  v.forEach(function (f, i) { if (f[0] !== S.o.claseId) return; var l = JSON.parse(f[4]); l[0].marcas = c.Cripto.cifrar(JSON.stringify([{ ic: 'estrella', d: 'gafas' }, { ic: 'x', d: 'solo aquí' }])); sh.getRange(i + 1, 5).setValue(JSON.stringify(l)); });
  c.setMarcasAlumno(S.a.claseId, sa[0], [{ ic: 'x', d: 'nueva' }]);
});
var txt = function (id) { return (alumnos(id)[0].marcas || []).map(function (m) { return m.d; }).join(); };
ok(txt(S.a.claseId) === 'nueva' && txt(S.o.claseId) === 'solo aquí,nueva' && txt(S.m.claseId) === 'nueva', 'una marca cambiada cambia en todos sus grupos y se conserva la propia de uno ' + txt(S.o.claseId));
ejecutar(function (c) { c.setMarcasAlumno(S.o.claseId, sa[0], []); });
ok(txt(S.a.claseId) === '' && txt(S.o.claseId) === '', 'quitarlas desde la optativa las quita en su grupo');
// Fotos: sin foto propia, la de su otro grupo.
var fo = ejecutar(function (c) {
  // La maqueta no tiene Drive: filas del índice a mano y descargas simuladas.
  var sh = c.abrirCuaderno_().getSheetByName(c.HOJAS.FOTOS);
  [sa[0], sa[2]].forEach(function (id) { sh.appendRow([S.a.claseId, id, 'f_' + id, '']); });
  c.ScriptApp = { getOAuthToken: function () { return 't'; } };
  c.UrlFetchApp = { fetchAll: function (l) { return l.map(function () { return { getResponseCode: function () { return 200; }, getBlob: function () { return { getContentType: function () { return 'image/png'; }, getBytes: function () { return [1]; } }; } }; }); } };
  return { a: c.getFotosClase(S.a.claseId), o: c.getFotosClase(S.o.claseId), b: c.getFotosClase(S.b.claseId) };
});
ok(Object.keys(fo.a).length === 2 && !fo.a.ajenas && Object.keys(fo.o).join() === 'ajenas' && Object.keys(fo.o.ajenas).join() === sa[0] && fo.o.ajenas[sa[0]].de === S.a.claseId && !Object.keys(fo.b).length, 'fotos: la optativa trae la del grupo de origen (y solo la de los suyos)');
// Altas y bajas en 3ºA: se propone para los grupos que salieron de él, no al revés.
var ab = guardar(S.a, alumnos(S.a.claseId).filter(function (a) { return a.id !== sa[0]; }).concat([{ nombre: 'Nuevo, N' }]));
var nid = ab.alumnos[2].id, pr = {}; ab.proponer.forEach(function (p) { pr[p.claseId] = p; });
ok(ab.proponer.length === 2 && pr[S.o.claseId].bajas.join() === sa[0] && pr[S.o.claseId].altas.join() === nid && alumnos(S.o.claseId).length === 3, 'alta y baja en 3ºA: se proponen para la optativa, sin tocarla aún');
var si = ejecutar(function (c) { return c.sincronizarAlumnos(S.a.claseId, [{ claseId: S.o.claseId, altas: [nid, 'a_ajeno', sa[1]], bajas: [sa[0], sa[1]] }, { claseId: S.m.claseId, altas: [nid], bajas: [] }]); });
var so = ejecutar(function (c) { return c.obtenerClase(S.o.claseId); });
ok(si.grupos.length === 2 && !si.choca.length && ids(so).indexOf(sa[0]) < 0 && ids(so).indexOf(sa[1]) >= 0 && ids(so).indexOf(nid) >= 0 && so.alumnos.length === 3 && so.bajas[0].id === sa[0], 'al aplicarlo entra con su id y sale a bajas; quien sigue en 3ºA no se quita');
ok(alumnos(S.m.claseId).filter(function (a) { return a.id === nid; })[0].nivel === '3º ESO' && so.alumnos.every(function (a) { return !a.nivel; }), 'en un Mixto entra con el nivel de su grupo');
ok(!guardar(S.o, so.alumnos.filter(function (a) { return a.id !== nid; })).proponer.some(function (p) { return p.claseId === S.a.claseId; }), 'dejar la optativa no propone dejar 3ºA');
// Otra optativa del mismo grupo: dejar una no propone dejar la otra; dejar 3ºA, las dos.
var ot = ejecutar(function (c) { return c.crearEvaluacionVarios({ area: X.area, grupo: 'SG Rob', origenes: [{ claseId: S.a.claseId, ids: [sa[1], nid] }] }).clase; });
ok(!guardar(S.o, alumnos(S.o.claseId).filter(function (a) { return a.id !== sa[1]; })).proponer.length, 'dejar una optativa no propone dejar la otra');
var dA = guardar(S.a, alumnos(S.a.claseId).filter(function (a) { return a.id !== nid; })).proponer;
ok(dA.filter(function (p) { return p.claseId === ot.claseId && p.bajas.join() === nid && p.marcar; }).length === 1, 'dejar 3ºA sí, en cada una');
ejecutar(function (c) { c.archivarClase(ot.claseId, true); });
guardar(S.a, alumnos(S.a.claseId).concat([{ id: nid, nombre: 'Nuevo, N' }])); guardar(S.o, alumnos(S.o.claseId).concat([{ id: sa[1], nombre: 'Dos, B' }]));
// Una lista con el nombre de antes (otra pestaña) no deshace la corrección; un cambio de verdad, sí cuenta.
var vieja = alumnos(S.o.claseId).map(function (a) { return { id: a.id, nombre: a.nombre, antes: a.nombre }; });
guardar(S.a, alumnos(S.a.claseId).map(function (a) { return { id: a.id, nombre: a.id === sa[1] ? 'Dos, Bea' : a.nombre }; }));
var nomb = function (cl) { return alumnos(cl.claseId).filter(function (a) { return a.id === sa[1]; })[0].nombre; };
guardar(S.o, vieja);
ok(nomb(S.a) === 'Dos, Bea' && nomb(S.o) === 'Dos, Bea', 'una lista con el nombre viejo no deshace la corrección');
guardar(S.o, vieja.map(function (a) { return a.id === sa[1] ? { id: a.id, nombre: 'Dos, Blas', antes: a.antes } : a; }));
ok(nomb(S.a) === 'Dos, Blas', 'corregirlo desde la optativa sí llega a 3ºA');
var hom = guardar(S.a, alumnos(S.a.claseId).concat([{ nombre: 'Cuatro, D' }])), hid = hom.alumnos[3].id;
var h2 = ejecutar(function (c) { return c.sincronizarAlumnos(S.a.claseId, [{ claseId: S.o.claseId, altas: [hid], bajas: [] }]); });
ok(/Cuatro, D.*SG Opt/.test(h2.choca.join()) && ids(h2.grupos[0]).indexOf(hid) < 0, 'homónimo en la optativa: no entra y se dice');
ejecutar(function (c) { c.archivarClase(S.o.claseId, true); c.archivarClase(S.m.claseId, true); });
ok(!guardar(S.a, alumnos(S.a.claseId).slice(1)).proponer.length, 'un grupo archivado no se propone');

// De qué grupos sale una optativa (etiqueta del listado y aviso al promocionar).
var og = ejecutar(function (c) {
  var ss = c.abrirCuaderno_(), n = function (x, l) { return c.crearClase({ nombre: x, curso: '3º ESO', alumnos: l }); };
  var a = n('OG A', [{ nombre: 'P, 1' }, { nombre: 'P, 2' }, { nombre: 'P, 3' }]), b = n('OG B', [{ nombre: 'P, 4' }]);
  var o = n('OG O', [a.alumnos[0], a.alumnos[1], b.alumnos[0]]), casi = n('OG C', [a.alumnos[2], { nombre: 'Q, 1' }, { nombre: 'Q, 2' }]);
  var de = {}; c.Clases.conOrigen_(c.Clases.listar_(ss)).forEach(function (x) { de[x.claseId] = (x.de || []).join(); });
  return { o: de[o.claseId] === [a.claseId, b.claseId].join(), nada: !de[a.claseId] && !de[b.claseId] && !de[casi.claseId],
    curso: c.cambiarCurso(c.Cursos.activo_()).clases.filter(function (x) { return x.claseId === o.claseId; })[0].de,
    arch: (c.archivarClase(a.claseId, true), c.Clases.conOrigen_(c.Clases.listar_(ss)).filter(function (x) { return x.claseId === o.claseId; })[0].de),
    despues: (function () { var f = n('OG F', [{ nombre: 'R, 1' }, { nombre: 'R, 2' }]), g = n('OG G', f.alumnos.concat([{ nombre: 'R, 3' }]));
      return c.Clases.conOrigen_(c.Clases.listar_(ss)).filter(function (x) { return x.claseId === g.claseId; })[0].de; })() };
});
ok(og.o && og.nada, 'se sabe de qué grupos sale una optativa; los de origen y uno con solo alguien suelto, no');
ok(og.curso && og.curso.length === 2, 'y también al cambiar de curso');
ok(!og.arch && !og.despues, 'un grupo archivado no cuenta como origen, ni una optativa creada antes que su grupo');

// ---------- interfaz ----------
if (process.env.MAQUETA) (async function () {
  var BASE = process.env.MAQUETA, SHOTS = process.env.SHOTS;
  async function run(fn, args) { return (await fetch(BASE + 'run', { method: 'POST', body: JSON.stringify({ fn: fn, args: args }) })).json(); }
  var b = await require('playwright').chromium.launch();
  // Los tres tamaños a la vez, cada uno con sus grupos.
  await Promise.all([['pc', 1440, 900], ['tablet', 820, 1180], ['movil', 390, 844]].map(async function (t) {
    var sello = ' ' + t[0] + Date.now().toString(36);
    for (var g of [A, B, C]) await run('crearClase', [Object.assign({}, g, { nombre: g.nombre + sello })]);
    var tactil = t[0] !== 'pc';
    var ctx = await b.newContext({ viewport: { width: t[1], height: t[2] }, isMobile: tactil, hasTouch: tactil });
    var page = await ctx.newPage(), errores = [];
    page.on('pageerror', function (e) { errores.push(String(e)); });
    var foto = async function (n) { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(350); await page.screenshot({ path: path.join(SHOTS, n + '-' + t[0] + '.png') }); } };
    var chip = function (n) { return page.locator('#nueva-varios').getByText(n + sello, { exact: true }).first(); };
    var bloque = function (n) { return page.locator('#nueva-varios-al .alc-caja', { hasText: n + sello }); };
    await page.goto(BASE + '?v=evaluaciones');
    await page.waitForFunction(function () { return window.App && document.querySelector('#lista-evaluaciones .clase-card, #lista-evaluaciones .vacio'); });
    await page.evaluate(function () { App.nuevaEvaluacion(); });
    await page.selectOption('#f-clase', '__varios__');
    ok(await page.locator('#l-parte-nueva').isHidden() && await page.locator('#f-area option').count() === 1, t[0] + ': «Varios grupos» oculta «Solo parte» y espera a los grupos para las áreas');
    await chip('VG 3ºA').click(); await bloque('VG 3ºA').locator('.f-alc').first().waitFor();
    await bloque('VG 3ºA').locator('.alc-fila', { hasText: 'Cano' }).click();
    await page.selectOption('#f-area', X.area);
    await chip('VG 3ºB').click(); await bloque('VG 3ºB').locator('.f-alc').first().waitFor();
    ok(await page.inputValue('#f-area') === X.area && await page.locator('#nueva-varios-al .f-alc:checked').count() === 1, t[0] + ': al añadir otro grupo se conservan el área y lo marcado');
    await bloque('VG 3ºB').locator('button', { hasText: 'Todos' }).click();
    ok(await page.locator('#nueva-varios-al .f-alc:checked').count() === 4, t[0] + ': «Todos» solo marca su bloque');
    await foto('varios');
    var nom = await page.getAttribute('#f-varios-nombre', 'placeholder');
    ok(nom === X.area + ' · VG 3ºA' + sello + ' + VG 3ºB' + sello, t[0] + ': nombre del grupo automático');
    ok(await page.evaluate(function () { var m = document.getElementById('modal-cuerpo'); return m.scrollWidth <= m.clientWidth + 1; }), t[0] + ': sin desbordar a lo ancho');
    await bloque('VG 3ºA').locator('button', { hasText: 'Todos' }).click();
    await page.click('#modal-aceptar'); // «Alba, Ana» está en los dos
    await page.waitForFunction(function () { return /Alba, Ana/.test(document.getElementById('toast').textContent); });
    ok(await page.locator('#modal-aceptar').isEnabled() && await page.textContent('#modal-aceptar') === 'Crear clase', t[0] + ': mismo nombre en dos grupos: avisa y se puede corregir');
    await bloque('VG 3ºB').locator('.alc-fila', { hasText: 'Alba' }).click();
    await page.click('#modal-aceptar');
    await page.waitForFunction(function () { return document.getElementById('modal-fondo').hidden; });
    ok((await page.textContent('#eval-meta')).indexOf(nom) >= 0, t[0] + ': crea el grupo y abre la clase');
    await foto('creada');
    // De cursos distintos: avisa y ofrece áreas de los dos.
    await page.evaluate(function () { App.nuevaEvaluacion(); });
    await page.selectOption('#f-clase', '__varios__');
    await chip('VG 3ºA').click(); await chip('VG 4ºC').click(); await bloque('VG 4ºC').locator('.f-alc').first().waitFor();
    ok(/varios cursos/.test(await page.textContent('#nueva-varios-al')), t[0] + ': cursos distintos, se explica');
    await page.selectOption('#f-area', '__varias__');
    await page.locator('#f-area-varias .m-chip', { hasText: X.area }).first().click();
    await chip('VG 3ºB').click(); await bloque('VG 3ºB').locator('.f-alc').first().waitFor();
    ok(await page.inputValue('#f-area') === '__varias__' && await page.locator('#f-area-varias input:checked').count() === 1, t[0] + ': al cambiar de grupos se conservan las casillas de «Varias áreas»');
    await page.selectOption('#f-area', X.area);
    for (var q of ['VG 3ºA', 'VG 3ºB']) await bloque(q).locator('.alc-fila').nth(1).click();
    await page.click('#modal-aceptar');
    ok(/Marca a alguien de VG 4ºC/.test(await page.textContent('#toast')) && await page.locator('#modal-fondo').isVisible(), t[0] + ': un grupo sin nadie marcado: avisa y no crea');
    await page.selectOption('#f-clase', { index: 0 });
    ok(await page.locator('#nueva-varios').isHidden() && await page.locator('#l-parte-nueva').isVisible(), t[0] + ': al volver a un grupo, todo como antes');
    // «Otro grupo»: solo a quien se marque, también sin pulsar «Añadir».
    await page.evaluate(function () { App.nuevaClase(null, 'grupo'); });
    var val3B = await page.locator('#f-copiar option', { hasText: 'VG 3ºB' + sello }).first().getAttribute('value');
    await page.selectOption('#f-copiar', val3B);
    await page.locator('#gm-copiar .alc-fila', { hasText: 'Egea' }).click();
    await foto('otro-grupo');
    await page.click('#gm-copiar > .btn');
    ok(await page.locator('#gm-lista .gm-fila:not(.gm-nueva)').count() === 1 && await page.locator('#gm-copiar .f-alc:checked').count() === 0, t[0] + ': «Otro grupo» añade solo a quien se marca');
    await page.locator('#gm-copiar .alc-fila', { hasText: 'Díaz' }).click();
    await page.selectOption('#f-copiar', await page.locator('#f-copiar option', { hasText: 'VG 4ºC' + sello }).first().getAttribute('value'));
    ok(await page.locator('#gm-lista .gm-fila:not(.gm-nueva)').count() === 2, t[0] + ': al cambiar de grupo, lo marcado en el anterior se añade');
    await page.locator('#gm-copiar .alc-fila', { hasText: 'Feria' }).click();
    await page.fill('#f-nombre', 'VG copia ' + t[0] + sello); await page.selectOption('#f-curso', '3º ESO');
    await page.click('#modal-aceptar');
    await page.waitForFunction(function () { return document.getElementById('modal-fondo').hidden; });
    ok(await page.locator('#vista-clases', { hasText: 'Feria' }).count() === 1 && await page.locator('#vista-clases', { hasText: 'Egea' }).count() === 1, t[0] + ': lo marcado sin pulsar «Añadir» también entra al crear');
    // Cambios en 3ºA: al guardar, pregunta por la optativa creada arriba (Cano de 3ºA y Todos de 3ºB).
    var elegir = async function (g) { await page.goto(BASE + '?v=clases'); await page.evaluate(function () { return new Promise(function (r) { var i = setInterval(function () { if (window.App && document.querySelector('[id^="gr-op-"]')) { clearInterval(i); r(); } }, 50); }); });
      var id = await page.locator('[id^="gr-op-"]', { hasText: g }).first().getAttribute('data-id'); await page.evaluate(function (x) { App.elegirGrupo(x); }, id); await page.locator('#lista-alumnos .al-nom-l').first().waitFor(); };
    await elegir('VG 3ºB' + sello);
    await page.evaluate(function () { App.editarClaseUI(); });
    await page.locator('#gm-lista .gm-fila', { hasText: '' }).first().waitFor();
    var fila = page.locator('#gm-lista .gm-fila:not(.gm-nueva)');
    var nombres = await fila.locator('input').evaluateAll(function (l) { return l.map(function (i) { return i.value; }); });
    await fila.nth(nombres.indexOf('Egea, Eli')).locator('button').last().click();
    await page.fill('#gm-nuevo', 'Haro, Hada'); await page.press('#gm-nuevo', 'Enter');
    await page.click('#modal-aceptar');
    await page.locator('.sinc-tit').first().waitFor();
    var bj = page.locator('#modal-cuerpo .alc-caja[data-que="bajas"]').filter({ hasText: X.area }), al = page.locator('#modal-cuerpo .alc-caja[data-que="altas"]').filter({ hasText: X.area });
    ok(await bj.locator('.f-alc').count() === 1 && await bj.locator('.f-alc:checked').count() === 0 && await page.locator('.alc-caja[data-que="bajas"]', { hasText: 'VG copia' }).locator('.f-alc:checked').count() === 1 && await al.locator('.f-alc').count() === 1 && await al.locator('.f-alc:checked').count() === 0, t[0] + ': tras guardar pregunta por la optativa (baja marcada, salvo en un grupo mayor que este; alta sin marcar)');
    ok(await page.evaluate(function () { var m = document.getElementById('modal-cuerpo'); return m.scrollWidth <= m.clientWidth + 1; }), t[0] + ': la pregunta no desborda');
    await foto('sincronizar');
    await bj.locator('.alc-fila').click(); await al.locator('.alc-fila').click();
    await page.click('#modal-aceptar');
    await page.waitForFunction(function () { return document.getElementById('modal-fondo').hidden; });
    await elegir(X.area + ' · VG 3ºA' + sello);
    ok(/Optativa · de VG 3º[AB].*, VG 3º[AB]/.test(await page.locator('#lista-clases .gr-item.sel').textContent()), t[0] + ': el listado dice de qué grupos sale');
    await page.evaluate(function () { App.promocionarGrupoUI(); });
    ok(/Promociona antes esos grupos/.test(await page.locator('#modal-cuerpo .aviso-inline').textContent()), t[0] + ': al promocionarla, avisa');
    await foto('promocionar'); await page.click('#modal-cancelar');
    await page.waitForFunction(function () { return document.getElementById('modal-fondo').hidden; });
    var lista = await page.locator('#lista-alumnos').textContent();
    ok(/Haro/.test(lista) && !/Egea/.test(lista) && /Cano/.test(lista), t[0] + ': y queda aplicada en la optativa');
    // Corregir un nombre y, mientras se guarda, añadir a alguien en su otro grupo: no se pierde nada.
    var ga = (await run('crearClase', [{ nombre: 'VG R1' + sello, curso: '3º ESO', alumnos: [{ nombre: 'Uno, A' }, { nombre: 'Dos, B' }] }])).res;
    var gb = (await run('crearClase', [{ nombre: 'VG R2' + sello, curso: '3º ESO', alumnos: ga.alumnos }])).res;
    await page.route('**/run', async function (r) {
      var d = JSON.parse(r.request().postData()), ms = d.fn === 'editarClase' && d.args[0] === gb.claseId ? 2000 : d.fn === 'actualizarAlumnosClase' && d.args[0] === ga.claseId ? 1500 : 0;
      if (ms) await new Promise(function (z) { setTimeout(z, ms); });
      await r.continue();
    });
    await elegir('VG R2' + sello); await page.waitForTimeout(600);
    var ir = async function (id) { await page.evaluate(function (x) { App.elegirGrupo(x); }, id); await page.waitForTimeout(500); await page.evaluate(function () { App.editarClaseUI(); }); };
    await ir(ga.claseId);
    await page.locator('#gm-lista .gm-fila:not(.gm-nueva) input').first().fill('Uno, Corregido'); await page.click('#modal-aceptar');
    await ir(gb.claseId);
    await page.fill('#gm-nuevo', 'Nuevo, N'); await page.press('#gm-nuevo', 'Enter'); await page.click('#modal-aceptar');
    await page.waitForTimeout(4500);
    var fin = [];
    for (var gx of [ga, gb]) fin.push((await run('obtenerClase', [gx.claseId])).res.alumnos.map(function (a) { return a.nombre; }).join('/'));
    ok(fin.join(' | ') === 'Uno, Corregido/Dos, B | Uno, Corregido/Dos, B/Nuevo, N', t[0] + ': dos grupos guardándose a la vez no se pisan: ' + fin.join(' | '));
    ok(/Corregido/.test(await page.locator('#lista-alumnos').textContent()), t[0] + ': y en pantalla queda lo guardado');
    ok(!errores.length, t[0] + ': sin errores de JS ' + errores.join(' | '));
    await ctx.close();
  }));
  await b.close();
})().catch(function (e) { console.error(e); process.exit(1); });
