// Carga del CSS y el JS desde la web (carga-externa.html): normal, web bloqueada, colgada, archivo
// alterado, externo que llega después del respaldo y todo caído. Servidor: EXTERNO=1 node server.js
'use strict';
var chromium = require('playwright').chromium;
var BASE = process.env.MAQUETA || 'http://localhost:8080/';
var fallos = 0;
function ok(c, m) { if (!c) fallos++; console.log((c ? '✓ ' : '✗ ') + m); }
var espera = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
var CASOS = {
  normal: { codigo: 'externo' },
  bloqueada: { web: function (r) { return r.abort(); }, codigo: 'respaldo de Apps Script' },
  'solo el JS bloqueado': { web: function (r) { return /\.js$/.test(r.request().url()) ? r.abort() : r.continue(); }, codigo: 'respaldo de Apps Script' },
  colgada: { web: function () {}, codigo: 'respaldo de Apps Script' },
  alterada: { web: function (r) { return r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' },
    contentType: /\.js$/.test(r.request().url()) ? 'text/javascript' : 'text/css', body: 'window.__malo=1;' }); }, codigo: 'respaldo de Apps Script' },
  'llega tarde': { web: function (r) { return espera(/\.js$/.test(r.request().url()) ? 6000 : 0).then(function () { return r.continue(); }); },
    codigo: 'respaldo de Apps Script', despues: 4000 },
  'todo caído': { web: function (r) { return r.abort(); }, run: true }
};
(async function () {
  var b = await chromium.launch();
  await Promise.all(Object.keys(CASOS).map(async function (n) {
    var c = CASOS[n], p = await b.newPage(), errores = [];
    p.on('pageerror', function (e) { errores.push(e.message); });
    await p.route(/fonts\.g|github\.io/, function (r) { return r.abort(); });
    if (c.web) await p.route('**/codigo/**', c.web);
    if (c.run) await p.route('**/run', function (r) { return r.abort(); });
    await p.goto(BASE, { waitUntil: 'commit' });
    if (c.run) {
      await p.waitForFunction(function () { return /No se pudo cargar/.test((document.getElementById('ev-carga') || {}).textContent); }, null, { timeout: 15000 })
        .then(function () { ok(true, n + ': lo dice en la pantalla de carga'); }, function () { ok(false, n + ': no avisa'); });
      return;
    }
    await p.waitForFunction(function () { return window.__perf && window.__perf.paint != null && !document.getElementById('ev-carga'); }, null, { timeout: 20000 })
      .catch(function () { ok(false, n + ': no arranca'); });
    if (c.despues) await espera(c.despues);
    var r = await p.evaluate(function () {
      // La hoja de imprimir rúbricas (iOS copia #rimp-css) y su regla que la oculta en pantalla.
      function impresion() {
        var z = document.body.appendChild(document.createElement('div')); z.id = 'rimp-zona';
        var bien = !!document.getElementById('rimp-css') && getComputedStyle(z).display === 'none';
        z.remove(); return bien;
      }
      return { codigo: window.__codigo, malo: window.__malo, css: getComputedStyle(document.querySelector('.app-shell')).display,
        arranques: document.querySelectorAll('.menu-pill').length, impresion: impresion(), ms: Math.round(window.__perf.paint) };
    });
    ok(r.codigo === c.codigo, n + ': código «' + r.codigo + '», pintado a los ' + r.ms + ' ms');
    ok(!r.malo, n + ': nada alterado se ejecuta');
    ok(r.css !== 'block' && r.arranques <= 1, n + ': con su CSS y arrancada una sola vez');
    ok(r.impresion, n + ': con la hoja de imprimir rúbricas');
    ok(!errores.length, n + ': sin errores JS ' + errores.join(' | '));
  }));
  await b.close();
  process.exit(fallos ? 1 : 0);
})();
