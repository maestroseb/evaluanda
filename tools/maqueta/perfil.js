// Perfil de CPU de una expresión en la rejilla: node perfil.js "App.pintarRejilla()"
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
  var cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
  await cdp.send('Profiler.start');
  for (var i = 0; i < 5; i++) { await page.evaluate(EXPR); await page.waitForTimeout(50); }
  var prof = (await cdp.send('Profiler.stop')).profile;
  // Tiempo total (inclusivo) por función.
  var byId = {}; prof.nodes.forEach(function (n) { byId[n.id] = n; });
  var dt = {}; prof.samples.forEach(function (s, k) { dt[s] = (dt[s] || 0) + (prof.timeDeltas[k] || 0); });
  var padre = {}; prof.nodes.forEach(function (n) { (n.children || []).forEach(function (c) { padre[c] = n.id; }); });
  var incl = {}, self = {};
  Object.keys(dt).forEach(function (id) {
    var n = byId[id], nom = n.callFrame.functionName || '(' + n.callFrame.url.split('/').pop() + ')';
    self[nom] = (self[nom] || 0) + dt[id];
    var vistos = {};
    for (var x = +id; x != null; x = padre[x]) {
      var f = byId[x].callFrame.functionName || '(anon)';
      if (!vistos[f]) { incl[f] = (incl[f] || 0) + dt[id]; vistos[f] = 1; }
    }
  });
  function top(o, n) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; }).slice(0, n).map(function (k) { return (o[k] / 5000).toFixed(1).padStart(7) + ' ms  ' + k; }).join('\n'); }
  console.log('--- inclusivo (por llamada) ---\n' + top(incl, 30));
  console.log('--- propio ---\n' + top(self, 15));
  await browser.close();
})().catch(function (e) { console.error(e); process.exit(1); });
