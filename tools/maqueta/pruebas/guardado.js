// Guardado de notas a prueba de cierres: node pruebas/guardado.js (requiere grande.js)
//  a) una nota cuyo guardado no llegó a confirmarse antes de cerrarse la pestaña no se pierde
//     (diario en el navegador → cola al arrancar → servidor);
//  b) una nota tecleada sin red y la pestaña cerrada se envía al volver;
//  c) al confirmarse el guardado no queda nada en el diario ni en la cola;
//  d) un guardado propio no provoca una relectura de la rejilla;
//  e) la cola se envía por lotes (guardarLote).
'use strict';
var { chromium } = require('playwright');
var BASE = process.env.MAQUETA || 'http://localhost:8080/';
function run(fn, args) {
  return fetch(BASE + 'run', { method: 'POST', body: JSON.stringify({ fn: fn, args: args }) }).then(function (r) { return r.json(); });
}
function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }

(async function () {
  var html = await (await fetch(BASE)).text();
  var eid = /"evaluaciones":\[\{"evalId":"([^"]+)"/.exec(html)[1];
  var uid = (await run('getEvaluacionCompleta', [eid])).res.unidades[0].unidadId;
  var browser = await chromium.launch();
  var ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  var errores = [];
  // `soloCargar`: con cambios de la vez anterior sale el cartel de «recarga» (tapa la app).
  async function abrir(soloCargar) {
    var page = await ctx.newPage();
    page.on('pageerror', function (e) { errores.push(String(e)); });
    await page.goto(BASE + '?v=evaluacion&id=' + eid);
    await page.waitForSelector('.tarjeta-unidad');
    if (soloCargar) return page;
    await page.click('.tarjeta-unidad');
    await page.waitForSelector('table.rejilla tbody tr');
    await page.waitForTimeout(400);
    return page;
  }
  var almacen = function (page, pre) {
    return page.evaluate(function (p) {
      var n = 0;
      for (var i = 0; i < localStorage.length; i++) if (localStorage.key(i).indexOf(p) === 0) n++;
      return n;
    }, pre);
  };
  var enServidor = async function (act, al) { return ((await run('getRejilla', [uid])).res.items[act] || {})[al]; };

  // ---- a) cerrar antes del debounce ----
  var page = await abrir();
  var inp = page.locator('table.rejilla tbody input').first();
  var act = await inp.getAttribute('data-act'), al = await inp.getAttribute('data-al');
  var v0 = Number(await inp.inputValue()) || 0, v1 = v0 === 7 ? 6 : 7;
  // El guardado sale pero nunca llega (como si el navegador muriese con la petición en vuelo).
  await page.route('**/run', function (r) { if (!/guardarNotasUnidad/.test(r.request().postData() || '')) r.continue(); });
  await inp.fill(String(v1)); await inp.press('Enter');
  ok(await almacen(page, 'ea:diario:') === 1, 'la nota queda en el diario del navegador nada más ponerla');
  await page.waitForTimeout(700);
  var sv = await enServidor(act, al);
  ok(sv !== v1, '(el servidor no la tiene: la petición nunca llegó)');
  // Otra pestaña abierta MIENTRAS esta sigue viva no le quita el diario
  // (lo enviará ella): reenviarlo podría pisar un valor posterior.
  var otra = await abrir(true);
  await otra.waitForTimeout(1200);
  ok(await almacen(otra, 'ea:diario:') === 1 && await enServidor(act, al) !== v1,
    'con la pestaña original aún abierta, otra pestaña no toca su diario');
  await otra.close();
  // La pestaña muere. Para que la prueba no dependa de si su petición retenida
  // llega o no al cerrarse, se deja el estado exacto de una muerte en seco: el
  // servidor sin la nota y el diario (de una pestaña que ya no existe) en el navegador.
  var diario = await page.evaluate(function () {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k.indexOf('ea:diario:') === 0) return [k, localStorage.getItem(k)];
    }
  });
  await page.close();
  await new Promise(function (r) { setTimeout(r, 800); }); // por si su petición retenida llega al cerrarse
  await run('guardarNotasUnidad', [uid, (function () { var o = {}; o[act] = {}; o[act][al] = v0; return o; })(), {}]);
  await ctx.addInitScript(function (d) {
    if (!localStorage.getItem('diarioPuesto')) { localStorage.setItem('diarioPuesto', '1'); localStorage.setItem(d[0], d[1]); } // una sola vez
  }, diario);
  ok(await enServidor(act, al) !== v1, '(tras morir la pestaña, el servidor no tiene la nota)');
  page = await abrir(true);
  await page.waitForTimeout(1500);
  ok(await enServidor(act, al) === v1, 'al volver a abrir, la nota del diario se envía sola y queda guardada');
  ok(await almacen(page, 'ea:diario:') === 0 && await almacen(page, 'ea:pend:') === 0, 'diario y cola quedan vacíos');
  await page.close();

  // ---- c) y d) guardado normal ----
  page = await abrir();
  var lecturas = 0;
  page.on('request', function (r) { if (/\/run$/.test(r.url()) && /"getRejilla"/.test(r.postData() || '')) lecturas++; });
  inp = page.locator('table.rejilla tbody input').first();
  var v2 = v1 === 5 ? 4 : 5;
  await inp.fill(String(v2)); await inp.press('Enter');
  await page.waitForTimeout(1500);
  ok(await enServidor(act, al) === v2, 'guardado normal: la nota llega al servidor');
  ok(await almacen(page, 'ea:diario:') === 0, 'al confirmarse, el diario se vacía');
  var rev = await page.evaluate(function (u) { return new Promise(function (ok) { google.script.run.withSuccessHandler(ok).revNotas(u); }); }, uid);
  ok(rev > 0, 'el guardado sube la revisión de la unidad (' + rev + ')');

  // ---- b) sin red y cerrar ----
  await ctx.setOffline(true);
  var v3 = v2 === 9 ? 8 : 9;
  await inp.fill(String(v3)); await inp.press('Enter');
  await page.waitForTimeout(2200); // el guardado sale a los 1,5 s sin teclear (programarGuardadoNotas)
  ok(await almacen(page, 'ea:pend:') === 1 && await almacen(page, 'ea:diario:') === 0,
    'sin red: la nota pasa a la cola persistente (y sale del diario)');
  await ctx.setOffline(false);
  await page.close();
  page = await abrir(true);
  await page.waitForTimeout(1500);
  ok(await enServidor(act, al) === v3, 'la nota puesta sin red se envía al volver a abrir');
  ok(lecturas === 0, 'un guardado propio no provoca relecturas de la rejilla (' + lecturas + ')');
  await run('guardarNotasUnidad', [uid, (function () { var o = {}; o[act] = {}; o[act][al] = v0; return o; })(), {}]);
  // ---- e) lote: varias escrituras en una ejecución, cada una con su resultado ----
  var lote = (await run('guardarLote', [[['setComentarioCelda', [uid, act, al, 'hola']], ['eliminarUnidad', [uid]],
    ['setComentarioCelda', [uid, act, al, '']]]])).res;
  ok(lote.length === 3 && lote[0].r && lote[0].r.ok && /no admitida/.test(lote[1].error) && lote[2].r.ok,
    'guardarLote: aplica en orden, rechaza funciones fuera de la lista y un fallo no corta las demás');
  ok((await run('getRejilla', [uid])).res.actividades.length > 0, '(la unidad sigue ahí: el lote no ejecuta lo que no debe)');
  ok(!errores.length, 'sin errores JS ' + errores.join(' | '));
  await browser.close();
})();
