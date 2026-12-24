// Desglose del navegador (estilo/layout/pintado) de una acción: node traza.js "App.pintarRejilla()"
'use strict';
var { chromium } = require('playwright');
var BASE = process.env.MAQUETA || 'http://localhost:8080/';
var EXPR = process.argv[2] || 'App.pintarRejilla()';
(async function () {
  var html = await (await fetch(BASE)).text();
  var eid = /"evaluaciones":\[\{"evalId":"([^"]+)"/.exec(html)[1];
  var browser = await chromium.launch();
  var page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.goto(BASE + '?v=evaluacion&id=' + eid);
  await page.waitForSelector('.tarjeta-unidad'); await page.click('.tarjeta-unidad');
  await page.waitForSelector('table.rejilla tbody tr'); await page.waitForTimeout(1500);
  if (process.env.CSS) await page.addStyleTag({ content: process.env.CSS });
  await page.waitForTimeout(300);
  await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
  for (var i = 0; i < 3; i++) {
    await page.evaluate(function (src) { return new Promise(function (ok) { (new Function(src))(); requestAnimationFrame(function () { setTimeout(ok, 30); }); }); }, EXPR);
    await page.waitForTimeout(200);
  }
  var buf = await browser.stopTracing();
  var ev = JSON.parse(buf.toString()).traceEvents;
  var tot = {};
  ev.forEach(function (e) {
    if (e.ph !== 'X' || !e.dur) return;
    var n = e.name;
    if (/^(UpdateLayoutTree|Layout|Paint|PrePaint|Layerize|Commit|ParseHTML|RecalculateStyles|FunctionCall|EvaluateScript|HitTest|UpdateLayer|CompositeLayers|ScrollLayer|IntersectionObserverController::computeIntersections|v8.callFunction)$/.test(n)) {
      tot[n] = (tot[n] || 0) + e.dur / 1000;
    }
  });
  Object.keys(tot).sort(function (a, b) { return tot[b] - tot[a]; }).forEach(function (k) { console.log((tot[k] / 3).toFixed(1).padStart(7) + ' ms  ' + k); });
  await browser.close();
})().catch(function (e) { console.error(e); process.exit(1); });
