// Banco de tiempos de la rejilla (CPU ×4, como un portátil de centro). node bench.js
'use strict';
var { chromium } = require('playwright');
var BASE = process.env.MAQUETA || 'http://localhost:8080/';
function med(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a[a.length >> 1]; }

(async function () {
  var html = await (await fetch(BASE)).text();
  var eid = /"evaluaciones":\[\{"evalId":"([^"]+)"/.exec(html)[1];
  var browser = await chromium.launch();
  var page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  var errores = [];
  page.on('pageerror', function (e) { errores.push(String(e)); });
  await page.goto(BASE + '?v=evaluacion&id=' + eid);
  await page.waitForSelector('.tarjeta-unidad');
  await page.click('.tarjeta-unidad');
  await page.waitForSelector('table.rejilla tbody tr');
  await page.waitForTimeout(1500);
  var cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  // Tiempo síncrono + hasta el siguiente fotograma pintado.
  async function medir(fnTxt, n) {
    var ts = [];
    for (var i = 0; i < n; i++) {
      ts.push(await page.evaluate(function (src) {
        return new Promise(function (ok) {
          var t0 = performance.now();
          (new Function(src))();
          requestAnimationFrame(function () { setTimeout(function () { ok(performance.now() - t0); }, 0); });
        });
      }, fnTxt));
      await page.waitForTimeout(120);
    }
    return Math.round(med(ts));
  }
  var celdas = await page.$$eval('#rejilla-cont td', function (t) { return t.length; });
  console.log('celdas:', celdas);
  console.log('pintarRejilla      ', await medir('App.pintarRejilla()', 7), 'ms');
  // Teclear una nota y confirmar (change)
  console.log('teclear+confirmar  ', await medir(
    "var i=document.querySelectorAll('#rejilla-cont tbody input')[5];i.focus();i.value=String((+i.value||0)%9+1);i.dispatchEvent(new Event('change'));", 7), 'ms');
  await page.waitForTimeout(800);
  console.log('deshacer           ', await medir('App.deshacer()', 5), 'ms');
  console.log('rehacer            ', await medir('App.rehacer()', 5), 'ms');
  console.log('check (clic)       ', await medir("document.querySelectorAll('#rejilla-cont td.celda-check')[3].click()", 7), 'ms');
  await page.waitForTimeout(800);
  var llamadas = await page.evaluate(function () { return window.__llamadas.slice(); });
  console.log('llamadas al servidor:', llamadas.length, JSON.stringify(llamadas.reduce(function (o, f) { o[f] = (o[f] || 0) + 1; return o; }, {})));
  if (errores.length) console.log('ERRORES', errores);
  await browser.close();
})().catch(function (e) { console.error(e); process.exit(1); });
