// Prueba del punto 4 (interacción y accesibilidad). node prueba-p4.js
'use strict';
var { chromium } = require('playwright');
var BASE = process.env.MAQUETA || 'http://localhost:8080/';
function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }

(async function () {
  var html = await (await fetch(BASE)).text();
  var eid = /"evaluaciones":\[\{"evalId":"([^"]+)"/.exec(html)[1];
  var browser = await chromium.launch();
  var page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  var errores = [];
  page.on('pageerror', function (e) { errores.push(String(e)); });
  await page.goto(BASE + '?v=evaluacion&id=' + eid);
  await page.waitForSelector('.tarjeta-unidad'); await page.click('.tarjeta-unidad');
  await page.waitForSelector('table.rejilla tbody tr'); await page.waitForTimeout(800);
  var act = function () { return page.evaluate(function () { var a = document.activeElement; return a ? (a.id || a.className || a.tagName) : ''; }); };

  // 1) Menú ⚙ con teclado
  await page.focus('#btn-cfg-rejilla'); await page.keyboard.press('Enter'); await page.waitForTimeout(150);
  ok(await page.isVisible('#menu-rejilla'), 'Intro abre el menú ⚙');
  ok(await page.getAttribute('#btn-cfg-rejilla', 'aria-expanded') === 'true', 'aria-expanded=true al abrir');
  ok(await page.evaluate(function () { return document.getElementById('menu-rejilla').contains(document.activeElement); }), 'el foco entra en el menú');
  var a0 = await act(); await page.keyboard.press('ArrowDown'); var a1 = await act();
  ok(a0 !== a1, 'flecha abajo cambia de opción (' + a0 + ' → ' + a1 + ')');
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  ok(!(await page.isVisible('#menu-rejilla')) && await act() === 'btn-cfg-rejilla', 'Esc cierra y devuelve el foco al ⚙');
  ok(await page.getAttribute('#btn-cfg-rejilla', 'aria-expanded') === 'false', 'aria-expanded=false al cerrar');

  // 2) Atajos: desde el menú y con «?»
  await page.click('#btn-cfg-rejilla'); await page.waitForTimeout(150);
  await page.click('#menu-rejilla >> text=Atajos de teclado'); await page.waitForTimeout(400);
  ok((await page.textContent('#modal-titulo')) === 'Atajos de teclado', 'el menú abre los atajos');
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  ok(await act() === 'btn-cfg-rejilla', 'al cerrar, el foco vuelve al ⚙ (venía de su menú)');
  await page.locator('#rejilla-cont tbody td.esq').first().click(); await page.keyboard.press('?'); await page.waitForTimeout(400);
  ok(await page.isVisible('#modal-fondo'), '«?» abre los atajos');
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  var inp = page.locator('#rejilla-cont tbody td.celda input').nth(3);
  await inp.focus(); await page.keyboard.press('?'); await page.waitForTimeout(200);
  ok(!(await page.isVisible('#modal-fondo')), '«?» dentro de una casilla no abre nada');
  await page.keyboard.press('Escape');

  // 3) Nombre accesible de la celda
  var etq = await inp.getAttribute('aria-label');
  ok(/·/.test(etq || ''), 'la casilla dice de quién y de qué es: «' + etq + '»');

  // 4) El modal devuelve el foco a la celda
  var rub = page.locator('td.celda-rubrica').nth(2);
  await rub.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  ok(await page.isVisible('#modal-fondo'), 'Intro abre el evaluador');
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  ok(await page.evaluate(function () { var a = document.activeElement; return a && a.classList.contains('celda-rubrica'); }), 'al cerrar, el foco vuelve a la celda de rúbrica');

  // 5) Aviso anunciado y Deshacer tras borrar una selección
  var i1 = page.locator('#rejilla-cont tbody tr:nth-child(5) td.celda input').first();
  await i1.fill('7'); await i1.press('Enter'); await page.waitForTimeout(100);
  var i0 = page.locator('#rejilla-cont tbody tr:nth-child(4) td.celda input').first();
  await i0.fill('6'); await i0.press('Enter'); await page.waitForTimeout(100);
  await i0.focus(); await page.keyboard.press('Shift+ArrowDown'); await page.keyboard.press('Delete'); await page.waitForTimeout(200);
  ok(await i0.inputValue() === '' && await i1.inputValue() === '', 'Supr vacía la selección');
  ok(/2 notas borradas/.test(await page.textContent('#aviso-sr')), 'el aviso llega al lector de pantalla');
  await page.click('#toast .toast-accion'); await page.waitForTimeout(200);
  ok(await i0.inputValue() === '6' && await i1.inputValue() === '7', '«Deshacer» del aviso recupera las notas');

  // 6) La selección se ve también en la fila con el foco
  await i0.focus(); await page.keyboard.press('Shift+ArrowDown'); await page.waitForTimeout(100);
  var bgSel = await page.evaluate(function () {
    var td = document.querySelector('#rejilla-cont tr.fila-foco td.sel'); return td ? getComputedStyle(td).backgroundImage : 'sin celda';
  });
  ok(bgSel && bgSel !== 'none' && bgSel !== 'sin celda', 'la selección se tiñe en la fila con el foco (' + bgSel.slice(0, 30) + ')');
  await page.keyboard.press('Escape');

  // 7) «Deshacer» del aviso no deshace otra edición posterior
  await i0.focus(); await page.keyboard.press('Shift+ArrowDown'); await page.keyboard.press('Delete'); await page.waitForTimeout(150);
  var i2 = page.locator('#rejilla-cont tbody tr:nth-child(8) td.celda input').first();
  await i2.fill('9'); await i2.press('Enter'); await page.waitForTimeout(150);
  await page.click('#toast .toast-accion'); await page.waitForTimeout(150);
  ok(await i2.inputValue() === '9', '«Deshacer» del aviso no deshace una nota tecleada después');
  await page.evaluate('App.deshacer()'); await page.evaluate('App.deshacer()'); await page.waitForTimeout(150);

  // 8) Pegar con el foco en una celda-botón no pega nada
  var chk = page.locator('td.celda-check').nth(4);
  var antesChk = await page.evaluate(function () { return JSON.stringify(window.__llamadas.length); });
  await chk.focus();
  await page.evaluate(function () {
    var dt = new DataTransfer(); dt.setData('text/plain', '1\t2\n3\t4');
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(200);
  ok(!/Pegad/.test(await page.textContent('#toast')), 'pegar sobre un check no pega nada');

  ok(!errores.length, 'sin errores JS ' + errores.join(' | '));
  await browser.close();
})().catch(function (e) { console.error(e); process.exit(1); });
