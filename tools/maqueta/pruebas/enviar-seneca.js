// Diálogo «Enviar a Séneca» desde el Resumen (interfaz, Playwright), en PC y móvil:
// MAQUETA=http://localhost:8080/ node pruebas/enviar-seneca.js · SHOTS=<carpeta> guarda capturas.
'use strict';
var fs = require('fs'), path = require('path'), { chromium } = require('playwright');
var BASE = process.env.MAQUETA || 'http://localhost:8080/', SHOTS = process.env.SHOTS;
function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }
(async function () {
  var eid = /"evaluaciones":\[\{"evalId":"([^"]+)"/.exec(await (await fetch(BASE)).text())[1], b = await chromium.launch();
  await Promise.all([['pc', 1280, 800], ['movil', 390, 844]].map(async function (t) {
    var n = t[0], page = await b.newPage({ viewport: { width: t[1], height: t[2] }, deviceScaleFactor: 2 }), errores = [];
    page.on('pageerror', function (e) { errores.push(String(e)); });
    await page.goto(BASE + '?v=evaluacion&id=' + eid);
    await page.locator('.tarjeta-unidad').first().waitFor();
    await page.evaluate(function () {
      document.documentElement.setAttribute('data-eva-seneca', '1.2.8'); // como si estuviera la extensión
      App.verResumen();
    });
    await page.waitForTimeout(1500);
    await page.evaluate(function () { App.elegirPeriodoRes('1'); });
    await page.waitForTimeout(500);
    await page.evaluate(function () { App.enviarSeneca('nev'); });
    var avisoSolo = page.locator('#sx-solo'), crit = page.locator('#sx-crit');
    await avisoSolo.waitFor();
    ok(await page.locator('#sx-nev').isChecked() && !(await crit.isChecked()), n + ': con solo la nota de evaluación, avisa');
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, 'solo-nota-' + n + '.png') }); }
    await avisoSolo.locator('button').click();
    ok(await crit.isChecked() && await avisoSolo.isHidden() && await page.locator('#sx-nombre').isVisible(), n + ': el botón añade las notas por criterio y el aviso se va');
    await page.evaluate(function () { document.getElementById('sx-nev').click(); });
    ok(await avisoSolo.isHidden(), n + ': con solo las notas por criterio, no avisa');
    // «Listo para Séneca»: con Séneca ya abierta (lo dice la extensión, desde la 1.2.9), «Ir a Séneca» va a su pestaña.
    await page.evaluate(function () {
      var r = document.documentElement; window.abiertas = 0; window.open = function () { window.abiertas++; };
      new MutationObserver(function () {
        if (r.hasAttribute('data-eva-seneca-paquete') && !r.hasAttribute('data-eva-seneca-recibido')) { r.setAttribute('data-eva-seneca-pestana', '1'); r.setAttribute('data-eva-seneca-recibido', 'ok'); }
        if (r.getAttribute('data-eva-seneca-ir') === 'pide') r.setAttribute('data-eva-seneca-ir', window.responde);
      }).observe(r, { attributes: true });
      window.responde = 'ok';
      document.getElementById('sx-nev').click(); if (document.getElementById('sx-crit').checked) document.getElementById('sx-crit').click();
      document.querySelector('#modal-fondo .btn.primario').click();
    });
    var ir = page.locator('.btn-seneca .sen-ir');
    await ir.waitFor();
    ok(await ir.textContent() === 'Ir a Séneca', n + ': con Séneca abierta, el botón dice «Ir a Séneca»');
    if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, 'listo-' + n + '.png') }); }
    await ir.click(); await page.waitForTimeout(400);
    ok(await page.evaluate('window.abiertas') === 0 && b.contexts().every(function (c) { return c.pages().length === 1; }), n + ': y no abre otra pestaña');
    await page.evaluate(function () { window.responde = 'ko'; }); await ir.click(); await page.waitForTimeout(400);
    ok(await page.evaluate('window.abiertas') === 1, n + ': si resulta que ya está cerrada, la abre');
    await page.evaluate(function () { document.documentElement.setAttribute('data-eva-seneca-pestana', '0'); }); await page.waitForTimeout(200);
    ok(await ir.textContent() === 'Abrir Séneca', n + ': sin Séneca abierta, «Abrir Séneca»');
    ok(!errores.length, n + ': sin errores de JS ' + errores.join(' | '));
  }));
  await b.close();
})().catch(function (e) { console.error(e); process.exit(1); });
