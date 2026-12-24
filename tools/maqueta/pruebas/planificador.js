// Planificador: un guardado propio no relee las sesiones. node pruebas/planificador.js
//  a) editar sesiones (editor), adelantarlas/retrasarlas y borrar una: la revisión que
//     devuelven las escrituras (conRevPlanner) se anota y la vigilancia entre dispositivos
//     no vuelve a pedir getPlannerDatos; lo guardado llega al servidor;
//  b) un cambio de OTRO dispositivo sí se trae (una lectura) y se ve en pantalla;
//  c) un guardado que recoloca otras sesiones (evento que bloquea el día) no anota la
//     revisión: se relee para ver las movidas.
// Imprime cuántos getPlannerDatos ha pedido la vigilancia (con la app de antes: uno por
// cada vuelta con cambios propios).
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
  var ev = est.evaluaciones[0].evalId, curso = (est.cursos && est.cursos.activo) || '';
  // Lunes de la semana que viene en adelante: 4 sesiones seguidas de la misma clase.
  var d = new Date(); d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7));
  var dias = [];
  while (dias.length < 4) { if (d.getUTCDay() > 0 && d.getUTCDay() < 6) dias.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  var creadas = (await run('crearSesiones', [dias.map(function (f, i) {
    return { titulo: 'Prueba rev ' + (i + 1), tipo: 'clase', descripcion: '', criterios: [],
      asignaciones: [{ evalId: ev, fecha: f, estado: 'pendiente' }] };
  }), curso])).res;
  ok(creadas && creadas.length === 4, '(4 sesiones de prueba creadas)');
  var ids = creadas.map(function (s) { return s.sesionId; });

  var browser = await chromium.launch();
  var page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  var errores = [], lecturas = 0;
  page.on('pageerror', function (e) { errores.push(String(e)); });
  var ultima = '';
  page.on('request', function (r) { if (/\/run$/.test(r.url()) && /"getPlannerDatos"/.test(r.postData() || '')) lecturas++; });
  page.on('response', async function (r) {
    if (/\/run$/.test(r.url()) && /"getPlannerDatos"/.test(r.request().postData() || '')) ultima = await r.text();
  });
  await page.goto(BASE);
  await page.waitForFunction(function () { return window.__booted; });
  await page.evaluate(function () { App.irAPlanner(); });
  await espera(2500);
  // La vigilancia mira al volver a la pestaña (visibilitychange): así no hay que esperar 25 s.
  var vigilar = async function () {
    await espera(5200); // (refrescarPlannerSiToca_ no relee más de una vez cada 5 s)
    await page.evaluate(function () { document.dispatchEvent(new Event('visibilitychange')); });
    await espera(900);
  };
  await vigilar(); // primera vuelta: toma la referencia
  lecturas = 0;

  // ---- a) guardados propios ----
  for (var i = 0; i < 3; i++) {
    await page.evaluate(function (id) { App.editarSesionUI(id); }, ids[i]);
    await page.waitForSelector('#ses-titulo');
    await page.fill('#ses-titulo', 'Editada ' + (i + 1));
    await page.evaluate(function () { App.cerrarModal(); });
    await espera(900);
    await vigilar();
  }
  await page.evaluate(function (id) { App.desplazarSesionUI(id, 1); }, ids[3]);
  await espera(900);
  await vigilar();
  var lista = (await run('listarSesiones', [])).res;
  var porId = {}; lista.forEach(function (s) { porId[s.sesionId] = s; });
  ok([0, 1, 2].every(function (i) { return porId[ids[i]].titulo === 'Editada ' + (i + 1); }),
    'las tres ediciones están en el servidor');
  ok(porId[ids[3]].asignaciones[0].fecha > dias[3], 'el retraso está en el servidor');
  console.log('  getPlannerDatos de la vigilancia tras 4 guardados propios (4 vueltas): ' + lecturas);
  ok(lecturas === 0, 'los guardados propios no hacen releer las sesiones (' + lecturas + ' lecturas)');

  // ---- b) otro dispositivo ----
  var s0 = porId[ids[0]];
  await run('editarSesion', [ids[0], Object.assign({}, s0, { titulo: 'Desde el móvil' }), s0]);
  lecturas = 0;
  await vigilar();
  ok(lecturas === 1, 'un cambio de otro dispositivo se trae (' + lecturas + ' lectura)');
  ok(ultima.indexOf('Desde el móvil') >= 0, 'y llega lo que escribió');

  // ---- c) un evento que bloquea el día empuja la sesión de ese día: hay que releer ----
  var evento = (await run('crearSesion', [{ titulo: 'Excursión', tipo: 'evento', descripcion: '', criterios: [],
    asignaciones: [{ evalId: '', fecha: dias[1], estado: 'pendiente' }] }, curso])).res;
  await vigilar(); // (otro dispositivo: se trae)
  lecturas = 0;
  var r = await page.evaluate(function (a) {
    return new Promise(function (ok) {
      google.script.run.withSuccessHandler(ok).conRevPlanner('editarSesion', [a.id,
        Object.assign({}, a.s, { asignaciones: [{ evalId: '', fecha: a.f, estado: 'pendiente', bloquea: true }] }), a.s]);
    });
  }, { id: evento.sesionId, s: evento, f: dias[1] });
  ok(r && r.r && r.r.sesionId === evento.sesionId && r.rev == null,
    'si un guardado recoloca otras sesiones no devuelve revisión (el cliente releerá)');
  var movida = (await run('listarSesiones', [])).res.filter(function (s) { return s.sesionId === ids[1]; })[0];
  ok(movida.asignaciones[0].fecha > dias[1], '(la sesión de ese día se ha empujado)');
  await vigilar();
  ok(lecturas === 1, 'y la vigilancia lo trae (' + lecturas + ' lectura)');

  // ---- d) carrera: el refresco de un cambio ajeno llega DESPUÉS de un guardado propio ----
  // Otro dispositivo sube la revisión; la vigilancia pide getPlannerDatos y su lectura
  // se hace ya (estado de antes del guardado) pero la respuesta se retiene hasta que el
  // guardado propio ha vuelto. Esa respuesta vieja no debe pisar lo guardado, y la
  // vigilancia tiene que volver a leer (antes plannerRev quedaba al día y no releía).
  var s2 = (await run('listarSesiones', [])).res.filter(function (s) { return s.sesionId === ids[0]; })[0];
  await run('editarSesion', [ids[0], Object.assign({}, s2, { titulo: 'Remoto 2' }), s2]);
  var retenida = null, soltar, suelta = new Promise(function (r) { soltar = r; });
  var entregada, entrega = new Promise(function (r) { entregada = r; });
  await page.route('**/run', async function (route) {
    if (retenida === null && /"getPlannerDatos"/.test(route.request().postData() || '')) {
      retenida = false;
      var resp = await route.fetch(); // la lectura se hace YA
      retenida = true;
      await suelta;
      await route.fulfill({ response: resp });
      return entregada();
    }
    return route.continue();
  });
  await espera(5200);
  await page.evaluate(function () { document.dispatchEvent(new Event('visibilitychange')); });
  for (var w = 0; w < 50 && retenida !== true; w++) await espera(100);
  ok(retenida === true, '(refresco del cambio ajeno pedido y retenido)');
  await page.evaluate(function (id) { App.editarSesionUI(id); }, ids[2]);
  await page.waitForSelector('#ses-titulo');
  await page.fill('#ses-titulo', 'Propia tras remoto');
  await page.evaluate(function () { App.cerrarModal(); });
  for (var w2 = 0; w2 < 50; w2++) {
    var t2 = (await run('listarSesiones', [])).res.filter(function (s) { return s.sesionId === ids[2]; })[0].titulo;
    if (t2 === 'Propia tras remoto') break;
    await espera(100);
  }
  await espera(600); // (que vuelva la respuesta del guardado)
  soltar();
  await entrega;
  await page.unroute('**/run');
  await espera(600);
  lecturas = 0;
  await vigilar();
  ok(lecturas >= 1, 'la respuesta vieja se descarta y la vigilancia vuelve a leer (' + lecturas + ' lecturas)');
  await page.evaluate(function (id) { App.editarSesionUI(id); }, ids[2]);
  await page.waitForSelector('#ses-titulo');
  var enPantalla = await page.inputValue('#ses-titulo');
  await page.evaluate(function () { App.cerrarModal(); });
  await espera(600);
  ok(enPantalla === 'Propia tras remoto', 'el guardado propio no se deshace en pantalla («' + enPantalla + '»)');
  ok(ultima.indexOf('Remoto 2') >= 0, 'y el cambio del otro dispositivo también llega');

  // Limpieza: fuera las sesiones de prueba.
  for (var k = 0; k < ids.length; k++) await run('eliminarSesion', [ids[k]]);
  await run('eliminarSesion', [evento.sesionId]);
  ok(!errores.length, 'sin errores JS ' + errores.join(' | '));
  await browser.close();
})();
