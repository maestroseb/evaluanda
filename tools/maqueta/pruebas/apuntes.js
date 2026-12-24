// Notas personales sin enviar de una sesión anterior: node pruebas/apuntes.js (con el servidor)
// Se deja en el navegador el estado de una app que se cerró con notas sin enviar (copia local +
// marcas 'apuntes-sucios') y se arranca con el pósit CERRADO:
//  a) lo no enviado sale solo al arrancar (sin abrir el pósit) si nadie la tocó entretanto;
//  b) si otro dispositivo la cambió después, se conservan las DOS versiones (ninguna se pierde);
//  c) una nota nueva que nunca llegó al servidor se crea;
//  d) no se envía nada vacío (el cuerpo del pósit sin montar no pisa la nota) y las marcas se limpian.
'use strict';
var { chromium } = require('playwright');
var BASE = process.env.MAQUETA || 'http://localhost:8080/';
function run(fn, args) {
  return fetch(BASE + 'run', { method: 'POST', body: JSON.stringify({ fn: fn, args: args }) }).then(function (r) { return r.json(); });
}
function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }
function espera(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

(async function () {
  var usuario = (await run('getEstadoInicial', [])).res.usuario;
  var suf = Date.now().toString(36);
  var A = 'n_pa' + suf, B = 'n_pb' + suf, C = 'n_pc' + suf;
  var tA = (await run('guardarApunte', [{ id: A, titulo: 'Sin conflicto', color: 'azul', orden: 1, html: '<p>A guardada</p>' }])).res.t;
  var tB = (await run('guardarApunte', [{ id: B, titulo: 'Con conflicto', color: 'rosa', orden: 2, html: '<p>B guardada</p>' }])).res.t;
  // Otro dispositivo cambia B después de lo último que vio este navegador.
  await espera(20);
  await run('guardarApunte', [{ id: B, titulo: 'Con conflicto', color: 'rosa', orden: 2, html: '<p>B del móvil</p>' }]);
  var locales = [
    { id: A, titulo: 'Sin conflicto', color: 'azul', orden: 1, html: '<p>A escrita sin enviar</p>', t: tA },
    { id: B, titulo: 'Con conflicto', color: 'rosa', orden: 2, html: '<p>B escrita aquí sin enviar</p>', t: tB },
    { id: C, titulo: 'Nueva', color: 'verde', orden: 3, html: '<p>C nueva</p>', t: '' }
  ];
  var browser = await chromium.launch();
  var ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(function (d) {
    if (sessionStorage.getItem('puesto')) return;
    sessionStorage.setItem('puesto', '1');
    localStorage.setItem('ea:apuntes', JSON.stringify(d.locales));
    localStorage.setItem('ea:apuntes-sucios', JSON.stringify({ u: d.usuario, ids: [d.A, d.B, d.C] }));
    localStorage.setItem('ea:notas-ui', JSON.stringify({ abierta: false, act: d.A }));
  }, { locales: locales, usuario: usuario, A: A, B: B, C: C });
  var page = await ctx.newPage(), errores = [], envios = [];
  page.on('pageerror', function (e) { errores.push(String(e)); });
  page.on('request', function (r) {
    var b = r.postData() || '';
    if (/"fn":"guardarApunte"/.test(b)) envios.push(JSON.parse(b).args[0]);
  });
  await page.goto(BASE);
  await page.waitForFunction(function () { return window.__booted; });
  await espera(8000);
  ok(await page.evaluate(function () { return document.getElementById('notas').hidden; }), '(el pósit sigue cerrado)');
  var srv = (await run('getApuntes', [])).res, por = {};
  srv.forEach(function (x) { por[x.id] = x; });
  ok(por[A] && por[A].html === '<p>A escrita sin enviar</p>', 'a) lo no enviado sale al arrancar, sin abrir el pósit');
  ok(por[B] && por[B].html === '<p>B del móvil</p>', 'b) lo que escribió otro dispositivo entretanto no se pisa');
  var copia = srv.filter(function (x) { return x.html === '<p>B escrita aquí sin enviar</p>'; })[0];
  ok(copia && copia.id !== B && /\(copia\)/.test(copia.titulo), 'b) y lo de este dispositivo se conserva en otra nota («' + (copia && copia.titulo) + '»)');
  ok(por[C] && por[C].html === '<p>C nueva</p>', 'c) una nota nueva que no llegó se crea');
  ok(!envios.some(function (x) { return !x.html; }), 'd) no se envía ninguna nota vacía (' + envios.length + ' envíos)');
  var marcas = await page.evaluate(function () { return localStorage.getItem('ea:apuntes-sucios'); });
  ok(!marcas, 'd) las marcas de pendiente se limpian');
  // Limpieza.
  for (var k = 0; k < srv.length; k++) if ([A, B, C].indexOf(srv[k].id) >= 0 || (copia && srv[k].id === copia.id)) await run('borrarApunte', [srv[k].id]);
  ok(!errores.length, 'sin errores JS ' + errores.join(' | '));
  await browser.close();
})();
