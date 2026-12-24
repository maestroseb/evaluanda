// Dado de la rejilla y su ficha de evaluación (interfaz, Playwright), en PC, tablet y móviles (también uno estrecho):
// MAQUETA=http://localhost:8080/ node pruebas/dado.js · Escribe en la base de ese servidor. SHOTS=<carpeta> guarda capturas.
'use strict';
var fs = require('fs'), path = require('path'), { chromium } = require('playwright');
var BASE = process.env.MAQUETA || 'http://localhost:8080/', SHOTS = process.env.SHOTS;
function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }
async function run(fn, args) { return (await (await fetch(BASE + 'run', { method: 'POST', body: JSON.stringify({ fn: fn, args: args }) })).json()).res; }
(async function () {
  var eid = /"evaluaciones":\[\{"evalId":"([^"]+)"/.exec(await (await fetch(BASE)).text())[1];
  var uid = (await run('getEvaluacionCompleta', [eid])).unidades[0].unidadId, NOM = 'Comprensión lectora de un texto largo';
  if (!(await run('getRejilla', [uid])).actividades.some(function (a) { return a.nombre === NOM; })) await run('crearActividad', [uid, { nombre: NOM, tipo: 'items', numItems: 10, criterios: [] }]);
  var b = await chromium.launch();
  await Promise.all([['pc', 1440, 900], ['tablet', 820, 1180], ['movil', 390, 844], ['estrecho', 320, 640]].map(async function (t) {
    var n = t[0], tactil = n !== 'pc', ctx = await b.newContext({ viewport: { width: t[1], height: t[2] }, isMobile: tactil, hasTouch: tactil, deviceScaleFactor: 2 }), page = await ctx.newPage(), errores = [];
    page.on('pageerror', function (e) { errores.push(String(e)); });
    var foto = async function (x) { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, x + '-' + n + '.png') }); } };
    var salio = function () { return page.waitForFunction(function () { return document.getElementById('sorteo-fondo').classList.contains('elegido'); }); };
    var cabe = function () { return page.evaluate(function () {
      var c = document.querySelector('.sorteo-card').getBoundingClientRect();
      return [].every.call(document.querySelectorAll('#sorteo-eval *'), function (e) { var r = e.getBoundingClientRect(); return !r.width || (r.left >= c.left && r.right <= c.right); });
    }); };
    await page.goto(BASE + '?v=evaluacion&id=' + eid);
    await page.locator('.tarjeta-unidad').first().click();
    await page.locator('table.rejilla tbody tr').first().waitFor();
    await page.evaluate(function () { App.abrirSorteo(); }); await salio();
    var ev = page.locator('#sorteo-eval'), pl = page.locator('#sorteo-ev-btn');
    ok(await ev.isHidden() && await pl.isVisible() && await pl.getAttribute('aria-expanded') === 'false', n + ': al lanzar el dado, evaluar sale plegado');
    await foto('dado-plegado');
    await pl.click();
    ok(await ev.isVisible() && await pl.getAttribute('aria-expanded') === 'true', n + ': y se despliega al pulsarlo');
    await page.locator('#sorteo-eval .evr-act').click();
    await page.locator('#menu-opc-grupo .pcfg-item', { hasText: NOM }).click();
    if (!await page.locator('#sorteo-eval .evr-borrar').count()) await page.locator('#sorteo-eval .evr-rap .evr-op').nth(7).click();
    ok(await page.locator('#sorteo-eval .evr-borrar').count() === 1 && await cabe(), n + ': la ficha con nota de 0 a 10 cabe en la tarjeta');
    await foto('dado-abierto');
    var num = page.locator('#sorteo-eval .evr-num input'), bt = page.locator('#sorteo-otro');
    await page.locator('#sorteo-eval .evr-borrar').click(); await page.waitForTimeout(1600); await page.locator('#sorteo-ev-btn').click(); await page.locator('#sorteo-ev-btn').click();
    var y0 = (await bt.boundingBox()).y; await num.fill('6'); await num.press('Escape');
    ok(await page.locator('#sorteo-eval .evr-borrar').count() === 1 && Math.abs((await bt.boundingBox()).y - y0) < 1 && await page.locator('#sorteo-fondo').isVisible(), n + ': al anotar, los botones no cambian de sitio (y Escape confirma)');
    var alto = function () { return page.evaluate(function () { return document.querySelector('.sorteo-card').offsetHeight; }); }, h0 = await alto();
    await page.click('#sorteo-otro'); await page.waitForTimeout(200);
    ok(await ev.isHidden() && Math.abs(await alto() - h0) < 60, n + ': mientras rueda no se ve ni salta la tarjeta');
    await salio();
    ok(await ev.isVisible() && (await ev.textContent()).indexOf(NOM) >= 0, n + ': con «Otro/a» sigue desplegado, en la misma actividad');
    ok(await page.evaluate(function () { return document.activeElement.id; }) === 'sorteo-otro', n + ': el foco vuelve a «Otro/a»');
    var vp = page.viewportSize(); await page.setViewportSize({ width: 667, height: 375 });
    ok(await page.evaluate(function () { var c = document.querySelector('.sorteo-card'), r = c.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && c.scrollHeight > c.clientHeight; }), n + ': en pantalla baja no se corta: se desplaza');
    await page.setViewportSize(vp);
    await pl.click(); ok(await ev.isHidden(), n + ': se puede volver a plegar'); await pl.click();
    await page.click('.sorteo-cerrar-x');
    await page.evaluate(function () { App.abrirSorteo(); }); await salio();
    ok(await ev.isHidden() && await pl.isVisible(), n + ': al cerrarlo y volver a lanzarlo, plegado otra vez');
    ok(!errores.length, n + ': sin errores de JS ' + errores.join(' | '));
    await ctx.close();
  }));
  await b.close();
})().catch(function (e) { console.error(e); process.exit(1); });
