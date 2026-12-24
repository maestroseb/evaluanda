// Capturas de Clases (vista-evaluaciones) y Unidades de una clase (vista-evaluacion):
// node pantallas.js <carpeta> [--temas]. Claro/oscuro, menú ⋯, móvil y (con --temas) los 5 estilos.
'use strict';
var { chromium } = require('playwright');
var path = require('path'), fs = require('fs');
var OUT = process.argv[2] || path.join(__dirname, 'shots-pantallas');
var TEMAS = process.argv.indexOf('--temas') > 0;
fs.mkdirSync(OUT, { recursive: true });
var BASE = process.env.MAQUETA || 'http://localhost:8080/';
function run(fn, args) { return fetch(BASE + 'run', { method: 'POST', body: JSON.stringify({ fn: fn, args: args }) }); }

async function capturas(b, est, eid) {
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
    var pre = est ? est + '-' : '';
    if (process.env.CSS_FILE) page.on('load', function () { page.addStyleTag({ path: process.env.CSS_FILE }); });
    await page.goto(BASE + '?v=evaluaciones');
    await page.waitForSelector('#lista-evaluaciones .clase-card, #lista-evaluaciones .vacio', { timeout: 15000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, pre + 'clases-' + c.n + '.png'), fullPage: !c.mobile });
    await page.goto(BASE + '?v=evaluacion&id=' + eid);
    await page.waitForSelector('.tarjeta-unidad', { timeout: 15000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, pre + 'unidades-' + c.n + '.png'), fullPage: !c.mobile });
    if (!est && !c.mobile) {
      await page.click('#vista-evaluacion [aria-label="Opciones de la clase"]'); await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(OUT, 'unidades-' + c.n + '-menu.png'), clip: { x: 700, y: 0, width: 740, height: 480 } });
      await page.keyboard.press('Escape');
      await page.hover('.tarjeta-unidad'); await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(OUT, 'unidades-' + c.n + '-hover.png'), clip: { x: 250, y: 0, width: 1190, height: 500 } });
    }
    if (errores.length) console.log(pre + c.n, 'ERRORES:', errores.slice(0, 5).join('\n'));
    await ctx.close();
  }
}

(async function () {
  var html = await (await fetch(BASE)).text();
  var eid = /"evaluaciones":\[\{"evalId":"([^"]+)"/.exec(html)[1];
  var b = await chromium.launch();
  if (!TEMAS) await capturas(b, '', eid);
  else {
    for (var est of ['elegante', 'aurora', 'medianoche', 'cuaderno', 'bento', 'cielo']) { await run('guardarEstilo', [est]); await capturas(b, est, eid); }
    await run('guardarEstilo', ['elegante']);
  }
  await b.close(); console.log('ok ->', OUT);
})().catch(function (e) { console.error(e); process.exit(1); });
