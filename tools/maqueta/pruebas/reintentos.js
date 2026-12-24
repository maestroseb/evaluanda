// Ediciones optimistas con reintento: node pruebas/reintentos.js (con el servidor de la maqueta)
//  a) editar una clase con dos fallos PASAJEROS inyectados: se reintenta sola, se guarda y no
//     se deshace ni sale aviso de error;
//  b) con el servidor fallando siempre: tras 3 reintentos se deshace y avisa (como antes);
//  c) dos ediciones seguidas con la primera fallando: la segunda manda y la vieja no la pisa.
'use strict';
var { chromium } = require('playwright');
var BASE = process.env.MAQUETA || 'http://localhost:8080/';
function run(fn, args) {
  return fetch(BASE + 'run', { method: 'POST', body: JSON.stringify({ fn: fn, args: args }) }).then(function (r) { return r.json(); });
}
function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }
function espera(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

(async function () {
  var est = (await run('getEstadoInicial', [])).res;
  var ev = est.evaluaciones[0], eid = ev.evalId, nombre0 = ev.nombre || ev.area;
  var nombreServidor = async function () {
    return (await run('getEstadoInicial', [])).res.evaluaciones.filter(function (e) { return e.evalId === eid; })[0].nombre;
  };
  var browser = await chromium.launch();
  var page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  var errores = [];
  page.on('pageerror', function (e) { errores.push(String(e)); });
  // Fallos inyectados: las primeras `fallar` llamadas a editarEvaluacion vuelven con un error pasajero.
  var fallar = 0, envios = [];
  await page.route('**/run', function (r) {
    var b = r.request().postData() || '';
    if (!/"fn":"editarEvaluacion"/.test(b)) return r.continue();
    envios.push(JSON.parse(b).args[1].nombre);
    if (fallar > 0) { fallar--; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ error: 'Servidor ocupado. Reinténtalo en un momento.' }) }); }
    return r.continue();
  });
  await page.goto(BASE + '?v=evaluacion&id=' + eid);
  await page.waitForSelector('.tarjeta-unidad');
  var editar = async function (nombre) {
    await page.evaluate(function () { App.editarEvaluacionUI(); });
    await page.waitForSelector('#f-eval-nombre');
    await page.fill('#f-eval-nombre', nombre);
    await page.click('#modal-aceptar');
  };
  var toastError = function () {
    return page.evaluate(function () { var t = document.getElementById('toast'); return t && /error/.test(t.className) && !t.hidden ? t.textContent : ''; });
  };
  var cabecera = function () { return page.evaluate(function () { return document.body.innerText; }); };

  // ---- a) dos fallos pasajeros y a la tercera ----
  fallar = 2; envios = [];
  await editar('Reintento uno');
  await espera(1000);
  ok((await cabecera()).indexOf('Reintento uno') >= 0, 'optimista: el nombre nuevo se ve al momento');
  await espera(6500);
  ok(envios.length === 3, 'dos fallos pasajeros: se reintenta sola (' + envios.length + ' envíos)');
  ok(await nombreServidor() === 'Reintento uno', 'y queda guardado en el servidor');
  ok(!(await toastError()) && (await cabecera()).indexOf('Reintento uno') >= 0, 'sin deshacer ni aviso de error');

  // ---- b) siempre falla: 3 reintentos y deshace ----
  fallar = 99; envios = [];
  await editar('Nunca llega');
  await espera(16500);
  ok(envios.length === 4, 'con el servidor fallando: 1 envío + 3 reintentos (' + envios.length + ')');
  ok((await cabecera()).indexOf('Nunca llega') < 0 && (await cabecera()).indexOf('Reintento uno') >= 0,
    'al rendirse, deshace hasta lo último guardado');
  ok(/No se pudo guardar la clase/.test(await toastError()), 'y avisa');
  ok(await nombreServidor() === 'Reintento uno', '(el servidor sigue con lo último bueno)');

  // ---- c) dos ediciones seguidas, la primera con un fallo pasajero ----
  fallar = 1; envios = [];
  await editar('Primera');
  await espera(300);
  await editar('Segunda');
  await espera(6000);
  ok(await nombreServidor() === 'Segunda', 'dos ediciones seguidas: gana la última en el servidor');
  ok(envios[envios.length - 1] === 'Segunda' && envios.filter(function (n) { return n === 'Primera'; }).length === 1,
    'la primera no se reintenta por detrás de la segunda (envíos: ' + envios.join(', ') + ')');
  ok((await cabecera()).indexOf('Segunda') >= 0 && !(await toastError()), 'y la pantalla no se deshace');

  await run('editarEvaluacion', [eid, { nombre: nombre0, color: ev.color, icono: ev.icono }]);
  ok(!errores.length, 'sin errores JS ' + errores.join(' | '));
  await browser.close();
})();
