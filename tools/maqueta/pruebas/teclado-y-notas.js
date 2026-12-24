// Prueba del punto 1 en la maqueta: node prueba-p1.js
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
  var ev = (await run('getEvaluacionCompleta', [eid])).res;
  var uid = ev.unidades[0].unidadId;
  var rej = (await run('getRejilla', [uid])).res;
  if (!rej.actividades.some(function (a) { return a.tipo === 'check'; })) {
    var rub = (await run('listarRubricas', [])).res[0];
    await run('crearActividad', [uid, { nombre: 'Entrega', tipo: 'check', criterios: [], numItems: 0 }]);
    if (rub) await run('crearActividad', [uid, { nombre: 'Exposición', tipo: 'rubrica', rubricaId: rub.rubricaId, criterios: [], numItems: 0 }]);
  }
  var browser = await chromium.launch();
  var page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  var errores = [];
  page.on('pageerror', function (e) { errores.push(String(e)); });
  await page.goto(BASE + '?v=evaluacion&id=' + eid);
  await page.waitForSelector('.tarjeta-unidad');
  await page.click('.tarjeta-unidad');
  await page.waitForSelector('table.rejilla tbody tr');
  await page.waitForTimeout(400);
  var toast = function () { return page.$eval('#toast', function (t) { return t.textContent; }); };

  // a) texto no válido → se recupera el valor y se avisa
  var inp = page.locator('table.rejilla tbody input').first();
  var antes = await inp.inputValue();
  await inp.fill('abc'); await inp.press('Enter');
  ok(await inp.inputValue() === antes, 'texto no válido recupera «' + antes + '»');
  ok(/no es una nota válida/.test(await toast()), 'avisa del texto no válido');
  // b) por encima del tope → se recorta y se avisa
  await inp.fill('15'); await inp.press('Enter');
  ok(await inp.inputValue() === '10', 'recorta a 10 (' + await inp.inputValue() + ')');
  ok(/máximo es 10/.test(await toast()), 'avisa del tope');
  // c) Esc recupera el valor guardado
  await inp.fill('3'); await inp.press('Escape');
  ok(await inp.inputValue() === '10', 'Esc recupera el valor guardado');
  // d) Intro en un check avanza UN paso
  var chk = page.locator('td.celda-check').first();
  if (await chk.count()) {
    var est = function () { return chk.evaluate(function (td) { return td.classList.contains('si') ? '✓' : td.classList.contains('no') ? '✗' : '·'; }); };
    var v0 = await est();
    await chk.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(150);
    var v1 = await est();
    await chk.click(); await page.waitForTimeout(150);
    var v2 = await est();
    var sig = { '·': '✓', '✓': '✗', '✗': '·' };
    ok(sig[v0] === v1 && sig[v1] === v2, 'Intro en check = un toque: ' + [v0, v1, v2].join(' → '));
    await chk.click(); await page.waitForTimeout(150);
  } else ok(false, 'no hay columna check');
  // e) un toque en la rúbrica abre el evaluador
  var rubC = page.locator('td.celda-rubrica').first();
  if (await rubC.count()) {
    await rubC.click(); await page.waitForTimeout(300);
    ok(await page.isVisible('#modal-fondo'), 'un toque abre el evaluador de rúbrica');
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await rubC.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
    ok(await page.isVisible('#modal-fondo'), 'Intro abre el evaluador de rúbrica');
  } else ok(false, 'no hay columna rúbrica');
  ok(!errores.length, 'sin errores JS ' + errores.join(' | '));
  await browser.close();
})().catch(function (e) { console.error(e); process.exit(1); });
