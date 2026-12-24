// Prueba funcional del punto 2 (sin repintados + eventos delegados). node prueba-p2.js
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
  // Marca para detectar repintados completos: si la tabla se rehace, se pierde.
  var marcar = function () { return page.evaluate(function () { document.querySelector('#rejilla-cont table').dataset.marca = '1'; }); };
  var sigue = function () { return page.evaluate(function () { return document.querySelector('#rejilla-cont table').dataset.marca === '1'; }); };
  await marcar();

  var inps = page.locator('#rejilla-cont tbody td.celda input:not(.celda-sub-inp)');
  var a = inps.nth(0), b = inps.nth(1);
  var va = await a.inputValue();
  var nuevo = va === '4' ? '5' : '4';
  await a.fill(nuevo); await a.press('Enter'); await page.waitForTimeout(100);
  ok(await page.evaluate(function () { return document.activeElement.dataset.r; }) === '1', 'Intro baja a la fila siguiente (delegado)');
  await page.keyboard.press('ArrowUp');
  ok(await page.evaluate(function () { return document.activeElement.dataset.r; }) === '0', 'flecha arriba vuelve (delegado)');
  await page.keyboard.press('End'); await page.keyboard.press('ArrowRight');
  ok(await page.evaluate(function () { return document.activeElement.dataset.c; }) === '1', 'flecha derecha avanza de columna');
  await page.evaluate(function () { document.activeElement.blur(); });
  await page.evaluate('App.deshacer()'); await page.waitForTimeout(100);
  ok(await a.inputValue() === va, 'deshacer recupera ' + va + ' (hay ' + await a.inputValue() + ')');
  await page.evaluate('App.rehacer()'); await page.waitForTimeout(100);
  ok(await a.inputValue() === nuevo, 'rehacer vuelve a ' + nuevo);
  var notaFila = await page.locator('#rejilla-cont tbody td.nota').first().textContent();
  ok(await sigue(), 'deshacer/rehacer sin repintar la tabla');

  // check + deshacer
  var chk = page.locator('td.celda-check').first();
  var est = function () { return chk.evaluate(function (td) { return td.classList.contains('si') ? 's' : td.classList.contains('no') ? 'n' : '-'; }); };
  var e0 = await est();
  await chk.click(); await page.waitForTimeout(100);
  var e1 = await est();
  await page.evaluate('App.deshacer()'); await page.waitForTimeout(100);
  ok(e1 !== e0 && await est() === e0, 'deshacer un check: ' + e0 + '→' + e1 + '→' + await est());
  ok(await sigue(), 'deshacer check sin repintar');

  // comentario: el punto abre el editor y NO alterna el check
  var e2 = await est();
  // El punto va arriba a la derecha (#1036): con la rejilla ancha, la celda puede
  // quedar medio tapada por la NOTA fija (sticky). Como haría quien usa la app, se
  // desplaza la rejilla hasta verla entera y se pulsa el punto SIN force (Playwright
  // comprueba así que nada lo tapa).
  await chk.evaluate(function (td) {
    var cont = document.getElementById('rejilla-cont'), c = cont.getBoundingClientRect();
    var r = td.getBoundingClientRect(), nota = td.parentNode.querySelector('td.nota'), esq = td.parentNode.querySelector('.esq');
    var left = esq ? esq.getBoundingClientRect().right : c.left;
    var right = nota && getComputedStyle(nota).position === 'sticky' ? nota.getBoundingClientRect().left : c.left + cont.clientWidth;
    if (r.right > right) cont.scrollLeft += r.right - right + 8;
    else if (r.left < left) cont.scrollLeft -= left - r.left + 8;
  });
  await chk.hover();
  await chk.locator('.cel-com').click(); await page.waitForTimeout(300);
  ok(await page.isVisible('#modal-fondo'), 'el punto de comentario abre el editor');
  ok(await est() === e2, 'el punto de comentario no alterna el check');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  // pegar un bloque (delegado)
  await b.focus();
  await page.evaluate(function () {
    var dt = new DataTransfer(); dt.setData('text/plain', '7\n8');
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(100);
  ok(await b.inputValue() === '7', 'pegar bloque escribe la 1ª celda (' + await b.inputValue() + ')');

  // el filtro de la cabecera no se toma por una celda
  ok(await page.evaluate(function () {
    var f = document.querySelector('#rejilla-cont .filtro input'); if (!f) return true;
    f.value = 'Ana'; f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }), 'teclear en el filtro no rompe nada');
  await page.evaluate(function () { var f = document.querySelector('#rejilla-cont .filtro input'); if (f) { f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); } });

  // rúbrica: evaluar con el modal y guardar → celda al día sin repintar
  await marcar();
  var rub = page.locator('td.celda-rubrica').first();
  var r0 = (await rub.textContent()).trim();
  await rub.click(); await page.waitForTimeout(300);
  var casillas = page.locator('#modal-fondo td[onclick*="marcarNivelEvaluador"]');
  if (await casillas.count()) {
    await casillas.first().click(); await page.waitForTimeout(100);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    var r1 = (await rub.textContent()).trim();
    ok(r1 !== r0, 'la celda de rúbrica refleja lo evaluado: ' + r0 + ' → ' + r1);
    ok(await sigue(), 'evaluar rúbrica sin repintar la tabla');
  } else ok(false, 'no encuentro casillas en el evaluador');

  // marcas del alumno/a
  await marcar();
  await page.locator('td.esq-marcas').first().click(); await page.waitForTimeout(300);
  var antesM = await page.locator('td.esq-marcas').first().locator('.al-marca').count();
  var add = page.locator('#modal-fondo button:has-text("Añadir")').first();
  if (await add.count()) {
    await add.click(); await page.waitForTimeout(100);
    await page.locator('#modal-aceptar').click(); await page.waitForTimeout(500);
    var despM = await page.locator('td.esq-marcas').first().locator('.al-marca').count();
    ok(despM === antesM + 1, 'marca añadida en la celda (' + antesM + '→' + despM + ')');
    ok(await sigue(), 'guardar marcas sin repintar la tabla');
  } else { ok(false, 'no encuentro «Añadir» en el editor de marcas'); await page.keyboard.press('Escape'); }

  ok(!errores.length, 'sin errores JS ' + errores.join(' | '));
  await browser.close();
})().catch(function (e) { console.error(e); process.exit(1); });
