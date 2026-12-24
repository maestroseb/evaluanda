// Cálculo como Séneca, de punta a punta en la maqueta. node prueba-seneca.js
'use strict';
var { chromium } = require('playwright');
var BASE = process.env.MAQUETA || 'http://localhost:8080/';
async function run(fn, args) {
  var r = await (await fetch(BASE + 'run', { method: 'POST', body: JSON.stringify({ fn: fn, args: args }) })).json();
  if (r.error) throw new Error(fn + ': ' + r.error);
  return r.res;
}
function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }
function media(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }
function r2(n) { return n == null ? '' : (Math.round(n * 100) / 100).toString().replace('.', ','); }

(async function () {
  var html = await (await fetch(BASE)).text();
  var eid = /"evaluaciones":\[\{"evalId":"([^"]+)"/.exec(html)[1];
  var ev = await run('getEvaluacionCompleta', [eid]);
  var u1 = ev.unidades[0].unidadId;
  var rj1 = await run('getRejilla', [u1]);
  // 2ª unidad con UNA actividad del mismo criterio que la 1ª actividad de la 1ª.
  var cod = rj1.actividades.filter(function (a) { return a.criterios.length; })[0].criterios[0];
  if (ev.unidades.length < 2) {
    var nu = await run('crearUnidad', [eid, 'Unidad Séneca']);
    var u2 = nu.unidadId || (nu.unidad && nu.unidad.unidadId);
    var act = (await run('crearActividades', [u2, [{ nombre: 'Prueba', tipo: 'nota', numItems: 0, criterios: [cod] }]]))[0];
    var it = {}; it[act.actividadId] = {};
    rj1.alumnos.forEach(function (al, i) { it[act.actividadId][al.id] = (i % 10) + 1; });
    await run('guardarNotasUnidad', [u2, it, {}]);
  }
  var R = await run('getResumen', [eid]);
  // 1) Global de cada criterio = media de TODAS sus actividades (todas las unidades).
  var malos = 0, comprobados = 0, distintoDeMediaDeMedias = 0;
  R.alumnos.forEach(function (al) {
    Object.keys(R.critGlobal[al.id] || {}).forEach(function (c) {
      var todas = [], porUnidad = [];
      Object.keys(R.actividades).forEach(function (uid) {
        var ns = [];
        R.actividades[uid].forEach(function (a) {
          var n = (R.notasAct[al.id] || {})[a.actId];
          if (a.criterios.indexOf(c) >= 0 && n != null) { ns.push(n); todas.push(n); }
        });
        if (ns.length) porUnidad.push(media(ns));
      });
      comprobados++;
      if (Math.abs(R.critGlobal[al.id][c] - media(todas)) > 1e-9) malos++;
      if (Math.abs(media(todas) - media(porUnidad)) > 1e-6) distintoDeMediaDeMedias++;
    });
  });
  ok(comprobados > 0 && !malos, 'criterio global = media de todas sus actividades (' + comprobados + ' casos, ' + malos + ' mal)');
  ok(distintoDeMediaDeMedias > 0, 'hay casos donde antes (media de medias) salía distinto: ' + distintoDeMediaDeMedias);
  // 2) La NOTA de la unidad en la rejilla = la del resumen.
  var browser = await chromium.launch();
  var page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  var errores = [];
  page.on('pageerror', function (e) { errores.push(String(e)); });
  await page.goto(BASE + '?v=evaluacion&id=' + eid);
  await page.waitForSelector('.tarjeta-unidad'); await page.click('.tarjeta-unidad');
  await page.waitForSelector('table.rejilla tbody tr'); await page.waitForTimeout(800);
  var enRejilla = await page.$$eval('#rejilla-cont tbody td.nota', function (tds) {
    return tds.map(function (td) { return { al: td.id.replace(/^nota-/, ''), t: td.textContent.trim() }; });
  });
  var dif = enRejilla.filter(function (x) { return r2((R.unidadNota[x.al] || {})[u1]) !== x.t; });
  ok(enRejilla.length && !dif.length, 'NOTA de la rejilla = nota de unidad del resumen (' + enRejilla.length + ' alumnos, ' + dif.length + ' distintos)' +
    (dif.length ? ' ej.: ' + JSON.stringify(dif[0]) + ' vs ' + r2(R.unidadNota[dif[0].al][u1]) : ''));
  ok(!errores.length, 'sin errores JS ' + errores.join(' | '));
  await browser.close();
})().catch(function (e) { console.error(e); process.exit(1); });
