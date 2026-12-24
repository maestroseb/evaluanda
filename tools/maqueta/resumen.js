// Capturas del Resumen: node resumen.js <carpeta> [--temas]. Claro/oscuro, menús, móvil y (con --temas) los 5 estilos.
'use strict';
var { chromium } = require('playwright');
var path = require('path'), fs = require('fs');
var OUT = process.argv[2] || path.join(__dirname, 'shots-resumen');
var TEMAS = process.argv.indexOf('--temas') > 0;
fs.mkdirSync(OUT, { recursive: true });
var BASE = process.env.MAQUETA || 'http://localhost:8080/';
function run(fn, args) { return fetch(BASE + 'run', { method: 'POST', body: JSON.stringify({ fn: fn, args: args }) }); }

async function abrirResumen(page) {
  var html = await (await fetch(BASE)).text();
  var eid = /"evaluaciones":\[\{"evalId":"([^"]+)"/.exec(html)[1];
  await page.goto(BASE + '?v=resumen&id=' + eid);
  await page.waitForSelector('#resumen-cont table.rejilla tbody tr', { timeout: 15000 });
  await page.waitForTimeout(600);
}

async function capturas(b, est) {
  var casos = [
    { n: 'escritorio-claro', vp: { width: 1440, height: 900 }, cs: 'light' },
    { n: 'escritorio-oscuro', vp: { width: 1440, height: 900 }, cs: 'dark' },
    { n: 'movil-claro', vp: { width: 390, height: 844 }, cs: 'light', mobile: true }
  ];
  for (var c of casos) {
    if (est && c.n === 'escritorio-oscuro') continue;
    var ctx = await b.newContext({ viewport: c.vp, colorScheme: c.cs, isMobile: !!c.mobile, hasTouch: !!c.mobile, deviceScaleFactor: c.mobile ? 2 : 1 });
    var page = await ctx.newPage(), errores = [];
    page.on('pageerror', function (e) { errores.push(String(e)); });
    page.on('console', function (m) { if (m.type() === 'error') errores.push(m.text()); });
    await abrirResumen(page);
    if (process.env.CSS_FILE) await page.addStyleTag({ path: process.env.CSS_FILE });
    await page.waitForTimeout(300);
    var pre = est ? est + '-' : '';
    await page.screenshot({ path: path.join(OUT, pre + c.n + '.png') });
    if (!c.mobile && !est) {
      await page.hover('#resumen-cont tbody tr:nth-child(4) td:nth-child(5)');
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(OUT, c.n + '-hover.png'), clip: { x: 0, y: 0, width: 1440, height: 450 } });
      for (var m of ['ver', 'inf', 'exp']) {
        await page.click('#resumen-' + m + '-btn'); await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(OUT, c.n + '-menu-' + m + '.png'), clip: { x: 500, y: 0, width: 940, height: 500 } });
        await page.keyboard.press('Escape'); await page.mouse.click(5, 890); await page.waitForTimeout(150);
      }
    }
    if (c.mobile && !est) {
      await page.evaluate(function () { document.getElementById('resumen-cont').scrollLeft = 400; });
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(OUT, c.n + '-scroll.png') });
    }
    if (errores.length) console.log(pre + c.n, 'ERRORES:', errores.slice(0, 5).join('\n'));
    await ctx.close();
  }
}

(async function () {
  var b = await chromium.launch();
  if (!TEMAS) await capturas(b, '');
  else {
    for (var est of ['elegante', 'aurora', 'medianoche', 'cuaderno', 'bento', 'cielo']) { await run('guardarEstilo', [est]); await capturas(b, est); }
    await run('guardarEstilo', ['elegante']);
  }
  await b.close(); console.log('ok ->', OUT);
})().catch(function (e) { console.error(e); process.exit(1); });
