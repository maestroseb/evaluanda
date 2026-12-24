// Traer grupos de Séneca con una optativa en varios grupos (interfaz, Playwright), en PC, tablet y móvil:
// node server.js 8080 · MAQUETA=http://localhost:8080/ node pruebas/traer-optativa.js
// Escribe en la base de ese servidor. SHOTS=<carpeta> guarda capturas.
'use strict';
var fs = require('fs'), path = require('path'), { chromium } = require('playwright');
var BASE = process.env.MAQUETA || 'http://localhost:8080/', SHOTS = process.env.SHOTS;
function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }
(async function () {
  var b = await chromium.launch();
  await Promise.all([['pc', 1440, 900], ['tablet', 820, 1180], ['movil', 390, 844]].map(async function (t) {
    var n = t[0], tactil = n !== 'pc', s = n + Date.now().toString(36), al = function (l) { return l.map(function (x) { return x + s + ', Ana'; }); };
    var A = al(['Alba', 'Bravo', 'Cano']), B = al(['Diaz', 'Egea', 'Feria']);
    var lectura = { tipo: 'evaluanda-seneca', v: 1, leido: new Date().toISOString(), cuadernos: [], grupos: [
      { curso: '1º de E.S.O.', grupo: '1ºA ' + s, materias: ['LCL', 'FR2'], alumnos: A, listas: { FR2: A.slice(0, 2) } },
      { curso: '1º de E.S.O.', grupo: '1ºB ' + s, materias: ['LCL', 'FR2'], alumnos: B, listas: { FR2: B.slice(1) } }] };
    var ctx = await b.newContext({ viewport: { width: t[1], height: t[2] }, isMobile: tactil, hasTouch: tactil }), page = await ctx.newPage(), errores = [];
    page.on('pageerror', function (e) { errores.push(String(e)); });
    var foto = async function (x) { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(350); await page.screenshot({ path: path.join(SHOTS, x + '-' + n + '.png') }); } };
    var traer = async function () {
      await page.goto(BASE + '?v=clases');
      await page.waitForFunction(function () { return window.App && document.getElementById('vista-clases').offsetParent; });
      await page.evaluate(function (l) { document.documentElement.setAttribute('data-eva-seneca-lectura', JSON.stringify(l)); }, lectura);
      await page.locator('#tsxg .tsxg-g, #tsxg .tsxg-existen').first().waitFor();
    };
    await traer();
    var junta = page.locator('.tsxg-junta'), boton = page.locator('#modal-aceptar'), area = page.locator('.tsxg-pill.falta select').first();
    if (await area.count()) { // FR2 no se reconoce: se elige su área una vez y vale para los dos grupos
      await area.selectOption('Segunda Lengua Extranjera').catch(async function () { await area.selectOption({ index: 5 }); });
      ok(await page.locator('.tsxg-pill.falta').count() === 0, n + ': el área elegida en un grupo vale para la misma materia del otro');
    }
    ok(await junta.count() === 1 && /\(2\) \+ .*\(2\)/.test(await junta.textContent()), n + ': propone la optativa de los dos grupos');
    ok(await boton.textContent() === 'Crear 3 grupos y 3 clases', n + ': por defecto, una clase con todos: ' + await boton.textContent());
    await foto('junta');
    await junta.locator('button', { hasText: 'Una por grupo' }).click();
    ok(await boton.textContent() === 'Crear 2 grupos y 4 clases' && await junta.locator('[aria-pressed="true"]').textContent() === 'Una por grupo', n + ': o una por grupo');
    await junta.locator('button', { hasText: 'Una clase' }).click();
    ok(await page.evaluate(function () { var m = document.getElementById('modal-cuerpo'); return m.scrollWidth <= m.clientWidth + 1; }), n + ': sin desbordar a lo ancho');
    await boton.click();
    await page.locator('.tsx-hechas').waitFor();
    ok(await page.locator('.tsx-hechas li').count() === 3 && await page.locator('.tsx-hechas .ko').count() === 0, n + ': crea los dos grupos y el de la optativa');
    await foto('junta-fin');
    await traer();
    ok(await page.locator('.tsxg-g').count() === 0 && await junta.count() === 0, n + ': al traerlos otra vez, ya están');
    ok(!errores.length, n + ': sin errores de JS ' + errores.join(' | '));
    await ctx.close();
  }));
  await b.close();
})().catch(function (e) { console.error(e); process.exit(1); });
