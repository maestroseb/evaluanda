// Un traspaso manipulado (HTML en TODOS sus textos) no ejecuta nada en ninguna pantalla:
// node server.js 8080 · MAQUETA=http://localhost:8080/ node pruebas/traspaso-seguro.js
// Escribe en la base de ese servidor (añade un grupo): mejor una copia de la carpeta.
'use strict';
var { chromium } = require('playwright');
var BASE = process.env.MAQUETA || 'http://localhost:8080/', MAL = '\'"><img src=x onerror="window.__iny=1">';
function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }
/** Añade MAL a cada texto, también dentro de los JSON de celda. `quedan`: textos que se dejan igual. */
function ensuciar(v, quedan) {
  if (Array.isArray(v)) return v.map(function (x) { return ensuciar(x, quedan); });
  if (v && typeof v === 'object') { var o = {}; Object.keys(v).forEach(function (k) { o[k] = ensuciar(v[k], quedan); }); return o; }
  if (typeof v !== 'string' || quedan[v]) return v;
  if (/^[[{]/.test(v)) { try { return JSON.stringify(ensuciar(JSON.parse(v), quedan)); } catch (e) { /* no era JSON */ } }
  return v + MAL;
}
(async function () {
  var b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  var abrir = async function (q) { await p.goto(BASE + (q || '')); await p.waitForFunction(function () { return window.App && document.querySelector('section:not([hidden])'); }); await p.waitForTimeout(1200); };
  var srv = function (fn, args) {
    return p.evaluate(function (x) { return new Promise(function (ok, ko) { var r = google.script.run.withSuccessHandler(ok).withFailureHandler(function (e) { ko(new Error(x.fn + ': ' + (e.message || e))); }); r[x.fn].apply(r, x.args); }); }, { fn: fn, args: args || [] });
  };
  await abrir();
  var est = await srv('getEstadoInicial'), orig = est.evaluaciones.filter(function (e) { return e.claseNombre === 'Grupo de ejemplo'; })[0];
  var limpio = await srv('exportarGrupos', [[orig.claseId]]), una = await srv('exportarUnidad', [limpio.unidades[0][0]]);
  // Además de lo del ejemplo: una columna con escala propia, criterios propios y carpetas.
  var ESC = { id: 'esc1', nombre: 'Mi escala', niveles: [{ id: 'n1', cod: 'A', nombre: 'Alto', nota: 9, color: '' }, { id: 'n2', cod: 'B', nombre: 'Bajo', nota: 3, color: '' }] };
  var fila = limpio.actividades[0].slice(), curso = limpio.clases[0].curso, area = limpio.evaluaciones[0][2];
  fila[0] = 'act_esc'; fila[2] = 'Con escala'; fila[6] = 'personal'; fila[18] = JSON.stringify(ESC); limpio.actividades.push(fila);
  limpio.mapaPropio.push([curso, area, 'RA.1', '', 'PROPIO.1', 'Criterio propio', '', 'Resultado']);
  una.unidad.carpetas = [{ id: 'car1', nombre: 'Carpeta', color: '#112233', criterios: una.actividades[0].criterios }];
  una.actividades[0].carpeta = 'car1'; una.actividades.push(Object.assign({}, una.actividades[0], { nombre: 'Escala', tipo: 'personal', escala: ESC }));
  // Vista previa al ELEGIR el archivo: listas falsas cuyo «length» es HTML.
  var elegir = async function (abre, datos, que) {
    var fc = p.waitForEvent('filechooser'); await p.evaluate(abre);
    await (await fc).setFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(datos)) });
    await p.waitForTimeout(700);
    var r = await p.evaluate(function () { var n = window.__iny || document.querySelector('img[src="x"]'); window.__iny = 0; App.cerrarModal(); return !!n; });
    ok(!r, 'vista previa · ' + que);
  };
  var L = { length: MAL };
  await elegir(function () { App.recibirGruposUI(); }, { tipo: 'traspaso', clases: [{ claseId: 'c', nombre: 'X', curso: 'Y', alumnos: L }] }, 'recibir grupos');
  await elegir(function () { App.tsxAbrirArchivo(); }, { tipo: 'evaluanda-seneca', v: 1, leido: '2026-01-01', cuadernos: [{ grupo: '1A', materia: 'M', alumnos: L, evaluaciones: [] }] }, 'lectura de Séneca');
  await elegir(function () { App.tsxAbrirArchivo(); }, { tipo: 'evaluanda-seneca', v: 1, leido: '2026-01-02', cuadernos: [], grupos: [{ grupo: '1A', curso: '1º', materias: [], alumnos: L }] }, 'grupos de Séneca');
  await abrir('?v=evaluacion&id=' + orig.evalId);
  await elegir(function () { App.importarUnidadUI(); }, { tipo: 'evaluanda.unidad', unidad: { nombre: 'U' }, rubricas: L }, 'importar unidad');
  // Dos vueltas: con el curso, el área y los tipos intactos (la app pinta todo) y con todo ensuciado.
  for (var todo = 0; todo < 2; todo++) {
    var q = { '': 1 }, vuelta = todo ? 'todo ensuciado' : 'curso, área y tipos intactos';
    if (!todo) {
      limpio.clases.forEach(function (c) { q[c.curso] = 1; });
      limpio.evaluaciones.forEach(function (r) { q[r[2]] = 1; });
      limpio.actividades.forEach(function (r) { q[r[6]] = 1; q[r[3]] = 1; });
    }
    var d = ensuciar(limpio, q); d.tipo = 'traspaso';
    d.clases.forEach(function (c) { c.color = MAL; c.icono = MAL; c.cursoAcademico = ''; });
    d.evaluaciones.forEach(function (r) { r[4] = MAL; r[5] = MAL; r[8] = ''; });
    d.actividades.forEach(function (r) { r[12] = MAL; });
    var antes = {}; (await srv('getEstadoInicial')).evaluaciones.forEach(function (e) { antes[e.evalId] = 1; });
    await srv('importarGrupos', [d, []]);
    // Y una unidad compartida (otro archivo ajeno), en la clase recién importada.
    var suya = (await srv('getEstadoInicial')).evaluaciones.filter(function (e) { return !antes[e.evalId]; })[0], u2 = ensuciar(una, q);
    u2.tipo = una.tipo;
    // El id de carpeta se recorta a 40: que el HTML quepa entero.
    u2.unidad.carpetas.forEach(function (c) { c.id = '"><img src=x>'; c.color = MAL; }); u2.actividades.forEach(function (a) { a.carpeta = '"><img src=x>'; a.color = MAL; });
    await srv('importarUnidad', [suya.evalId, u2, { adaptarCriterios: false }]);
    await abrir();
    var mira = async function (que) {
      await p.waitForTimeout(1300);
      var r = await p.evaluate(function () { var i = document.querySelector('img[src="x"]'), n = window.__iny; window.__iny = 0; return n || i ? (i ? i.parentNode.outerHTML.slice(0, 200) : 'sí') : ''; });
      ok(!r, vuelta + ' · ' + que + (r ? ': SE EJECUTA ' + r : ''));
    };
    await mira('portada');
    var nuevas = (await srv('getEstadoInicial')).evaluaciones.filter(function (e) { return !antes[e.evalId]; });
    ok(nuevas.length > 0, vuelta + ' · el grupo se ha importado (' + nuevas.length + ' clases)');
    for (var fn of ['irAEvaluaciones', 'irAClases', 'irAPlanner', 'irARubricas', 'irACriterios', 'irAPapelera', 'irAAjustes', 'abrirCopia', 'abrirBuscador']) {
      await p.evaluate(function (f) { App[f](); }, fn).catch(function (e) { ok(false, fn + ': ' + e.message); });
      await mira(fn);
      await p.evaluate(function () { if (App.cerrarModal) App.cerrarModal(); });
    }
    for (var ev of nuevas) {
      for (var vista of ['evaluacion', 'resumen']) {
        await abrir('?v=' + vista + '&id=' + ev.evalId + '&eid=' + ev.evalId); await mira(vista);
      }
      var us = await p.evaluate(function (id) { return new Promise(function (ok) { google.script.run.withSuccessHandler(function (r) { ok((r.unidades || r || []).map(function (u) { return u.unidadId; })); }).withFailureHandler(function () { ok([]); }).getEvaluacionCompleta(id); }); }, ev.evalId);
      ok(us.length > 0, vuelta + ' · unidades: ' + us.length);
      for (var u of us) { await abrir('?v=unidad&id=' + u + '&eid=' + ev.evalId); await mira('rejilla');
        ok(await p.locator('#rejilla-cont th.act').count() > 0, vuelta + ' · la rejilla tiene columnas');
        var acts = await p.evaluate(function () { return [].map.call(document.querySelectorAll('#rejilla-cont th.act[data-act]'), function (t) { return t.dataset.act; }); });
        for (var ac of acts) { await p.evaluate(function (id) { App.editarActividadUI(id); }, ac); await mira('editar columna'); await p.evaluate(function () { App.cerrarModal(); }); }
      }
    }
  }
  await b.close();
})().catch(function (e) { console.log('✗ ' + (e.stack || e)); process.exit(1); });
