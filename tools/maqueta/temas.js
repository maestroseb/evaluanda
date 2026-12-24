// Captura la cabecera de la rejilla en cada estilo (escritorio y móvil). node temas.js <salida>
var { chromium } = require('playwright'), fs = require('fs');
var BASE = process.env.MAQUETA || 'http://localhost:8080/';
var OUT = process.argv[2] || 'temas'; fs.mkdirSync(OUT, { recursive: true });
function run(fn, args) { return fetch(BASE + 'run', { method: 'POST', body: JSON.stringify({ fn: fn, args: args }) }); }
(async function () {
  var html = await (await fetch(BASE)).text();
  var eid = /"evaluaciones":\[\{"evalId":"([^"]+)"/.exec(html)[1];
  var b = await chromium.launch();
  for (var est of ['elegante', 'aurora', 'medianoche', 'cuaderno', 'bento', 'cielo']) {
    await run('guardarEstilo', [est]);
    for (var m of [false, true]) {
      var ctx = await b.newContext(m ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 900 } });
      var p = await ctx.newPage();
      await p.goto(BASE + '?v=evaluacion&id=' + eid);
      await p.waitForSelector('.tarjeta-unidad'); await p.click('.tarjeta-unidad');
      await p.waitForSelector('table.rejilla tbody tr'); await p.waitForTimeout(700);
      await p.screenshot({ path: OUT + '/' + est + (m ? '-movil' : '') + '.png', clip: m ? { x: 0, y: 60, width: 390, height: 420 } : { x: 250, y: 40, width: 1190, height: 420 } });
      await ctx.close();
    }
  }
  await run('guardarEstilo', ['elegante']);
  await b.close(); console.log('ok');
})();
