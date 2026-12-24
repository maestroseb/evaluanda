// Capturas de la rejilla: node shot.js <carpeta-salida>
'use strict';
var { chromium } = require('playwright');
var path = require('path'), fs = require('fs');
var OUT = process.argv[2] || path.join(__dirname, 'shots');
fs.mkdirSync(OUT, { recursive: true });
var BASE = process.env.MAQUETA || 'http://localhost:8080/';

async function abrirRejilla(page) {
  var html = await (await fetch(BASE)).text();
  var eid = /"evaluaciones":\[\{"evalId":"([^"]+)"/.exec(html)[1];
  await page.goto(BASE + '?v=evaluacion&id=' + eid);
  await page.waitForSelector('.tarjeta-unidad', { timeout: 15000 });
  await page.click('.tarjeta-unidad');
  await page.waitForSelector('table.rejilla tbody tr', { timeout: 15000 });
  await page.waitForTimeout(600);
}

(async function () {
  var browser = await chromium.launch();
  var casos = [
    { n: 'escritorio-claro', vp: { width: 1440, height: 900 }, cs: 'light' },
    { n: 'escritorio-oscuro', vp: { width: 1440, height: 900 }, cs: 'dark' },
    { n: 'movil-claro', vp: { width: 390, height: 844 }, cs: 'light', mobile: true }
  ];
  for (var c of casos) {
    var ctx = await browser.newContext({ viewport: c.vp, colorScheme: c.cs, isMobile: !!c.mobile, hasTouch: !!c.mobile, deviceScaleFactor: c.mobile ? 2 : 1 });
    var page = await ctx.newPage();
    var errores = [];
    page.on('pageerror', function (e) { errores.push(String(e)); });
    page.on('console', function (m) { if (m.type() === 'error') errores.push(m.text()); });
    await abrirRejilla(page);
    if (process.env.CSS_FILE) await page.addStyleTag({ path: process.env.CSS_FILE });
    if (process.env.JS_FILE) await page.addScriptTag({ path: process.env.JS_FILE });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, c.n + '.png') });
    if (!c.mobile) {
      await page.hover('#rejilla-cont tbody tr:nth-child(4) td:nth-child(5)');
      await page.locator('#rejilla-cont tbody input').nth(30).focus();
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(OUT, c.n + '-hover.png'), clip: { x: 250, y: 40, width: 900, height: 420 } });
      await page.click('#btn-cfg-rejilla');
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(OUT, c.n + '-menu.png'), clip: { x: 700, y: 0, width: 740, height: 360 } });
      await page.keyboard.press('Escape'); await page.mouse.click(5, 890);
      await page.locator('td.celda-rubrica').first().click();
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(OUT, c.n + '-modal.png') });
    }
    if (errores.length) console.log(c.n, 'ERRORES:', errores.slice(0, 5).join('\n'));
    await ctx.close();
  }
  await browser.close();
  console.log('ok ->', OUT);
})().catch(function (e) { console.error(e); process.exit(1); });
