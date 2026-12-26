// Notas personales sin enviar de una sesión anterior: node pruebas/apuntes.js (con el servidor)
// Se deja en el navegador el estado de una app que se cerró con notas sin enviar (copia local +
// marcas 'apuntes-sucios') y se arranca con el pósit CERRADO:
//  a) lo no enviado sale solo al arrancar (sin abrir el pósit) si nadie la tocó entretanto;
//  b) si otro dispositivo la cambió después, se conservan las DOS versiones (ninguna se pierde);
//  c) una nota nueva que nunca llegó al servidor se crea;
//  e) en un equipo compartido no se ve ni se guarda lo de otra persona, y lo suyo sin enviar la espera;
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
  var marcas = await page.evaluate(function () { return Object.keys(localStorage).filter(function (k) { return /apuntes-sucios/.test(k); }).join(); });
  ok(!marcas, 'd) las marcas de pendiente se limpian');
  // e) Equipo compartido: lo que otra persona dejó en este navegador (antes y ahora con su clave).
  var N = [{ id: 'n_ajena', titulo: 'Ajena', color: 'azul', orden: 1, html: '<p>SECRETO</p>', t: 'x' }];
  var T = [{ id: 't_ajena', texto: 'SECRETO', orden: 1, creado: 'x', t: 'x' }];
  async function conOtra(nombre, guardado, arranque) {
    var c2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await c2.addInitScript(function (d) {
      if (!sessionStorage.getItem('puesto')) {
        sessionStorage.setItem('puesto', '1');
        Object.keys(d.g).forEach(function (k) { localStorage.setItem('ea:' + k, JSON.stringify(d.g[k])); });
      }
      if (d.sin) Object.defineProperty(window, '__ARRANQUE__', { get: function () { return null; }, set: function () {} });
    }, { g: guardado, sin: arranque === 'sin' });
    var p2 = await c2.newPage(), env = [];
    p2.on('pageerror', function (e) { errores.push(nombre + ': ' + e); });
    p2.on('request', function (r) { var b = r.postData() || ''; if (/"fn":"guardar(Apunte|Tarea)"/.test(b)) env.push(b); });
    await p2.goto(BASE);
    await p2.waitForFunction(function () { return window.__booted; });
    await espera(3000);
    await p2.evaluate(function () { App.abrirNotas(); });
    await espera(2500);
    var r = await p2.evaluate(function () {
      var o = {}; Object.keys(localStorage).forEach(function (k) { if (/^ea:/.test(k)) o[k] = localStorage.getItem(k); });
      return { dom: document.body.innerHTML.indexOf('SECRETO') >= 0, ls: o };
    });
    r.envia = env.some(function (b) { return /SECRETO/.test(b); });
    r.queda = Object.keys(r.ls).filter(function (k) { return /SECRETO/.test(r.ls[k]); }).join();
    await c2.close();
    return r;
  }
  var ui = { abierta: true, act: 'n_ajena' }, foto = { v: 1, e: Object.assign({}, (await run('getEstadoInicial', [])).res, { usuario: 'otra@demo.es', _perf: undefined, planner: undefined }) };
  var casos = [
    ['copia de antes, sin dueño conocido', { apuntes: N, tareas: T, 'notas-ui': ui }, '', ''],
    ['copia de antes, con cambios sin enviar de otra', { apuntes: N, 'apuntes-sucios': { u: 'otra@demo.es', ids: ['n_ajena'] }, 'notas-ui': ui }, '', 'ea:apuntes:otra@demo.es'],
    ['copia con dueña', { 'apuntes:otra@demo.es': N, 'tareas:otra@demo.es': T }, '', ''],
    ['copia con dueña y cambios sin enviar', { 'tareas:otra@demo.es': T, 'tareas-sucias:otra@demo.es': { ids: ['t_ajena'] } }, '', 'ea:tareas:otra@demo.es'],
    ['sin datos incrustados y con la foto de otra', { estado: foto, 'apuntes:otra@demo.es': N, 'tareas:otra@demo.es': T, 'notas-ui:otra@demo.es': ui }, 'sin', '']
  ];
  var res = await Promise.all(casos.map(function (x) { return conOtra(x[0], x[1], x[2]); }));
  res.forEach(function (r, i) {
    ok(!r.dom && !r.envia && r.queda === casos[i][3], 'e) ' + casos[i][0] + ': no se ve, no se envía y queda ' + (casos[i][3] ? 'esperando a su dueña' : 'borrada') + (r.queda === casos[i][3] ? '' : ' [' + r.queda + ']'));
  });
  // f) Lo que encontró la revisión independiente.
  var F = 'n_pf' + suf, H = 'n_ph' + suf, TK = 't_p' + suf;
  await run('guardarApunte', [{ id: F, titulo: 'Guardada', color: 'azul', orden: 0, html: '<p>IMPORTANTE</p>' }]);
  await run('guardarTarea', [{ id: TK, texto: 'vieja', orden: 1, creado: '2026-12-20' }]);
  async function abrir(ls, lento) {
    var c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await c.addInitScript(function (d) {
      if (!sessionStorage.getItem('puesto')) { sessionStorage.setItem('puesto', '1'); Object.keys(d.ls).forEach(function (k) { localStorage.setItem('ea:' + k, JSON.stringify(d.ls[k])); }); }
      if (d.lento) Object.defineProperty(window, '__ARRANQUE__', { get: function () { return null; }, set: function () {} });
    }, { ls: ls, lento: lento });
    var p = await c.newPage();
    p.on('pageerror', function (e) { errores.push('f: ' + e); });
    if (lento) await p.route('**/run', async function (r) { if (/"fn":"getEstadoInicial"/.test(r.request().postData() || '')) await espera(lento); r.continue(); });
    await p.goto(BASE);
    await p.waitForFunction(function () { return window.__booted || document.querySelector('.notas-bt, #notas'); });
    return p;
  }
  function tarea(t) { return [{ id: TK, texto: t, inicio: '', fin: '', claseId: '', hecha: false, orden: 1, creado: '2026-12-20', sesionId: '', t: 'x' }]; }
  var prop = {}; prop['notas-ui:' + usuario] = { abierta: true, act: F };
  var vieja = { apuntes: [{ id: H, titulo: 'H', color: 'azul', orden: 9, html: '<p>pestaña vieja</p>', t: '' }], 'apuntes-sucios': { u: usuario, ids: [H] },
    tareas: tarea('EDITADA'), 'tareas-sucias': { u: usuario, ids: [TK] } };
  vieja['apuntes:' + usuario] = []; vieja['tareas:' + usuario] = tarea('vieja');
  var ajena = { estado: foto, apuntes: N, 'apuntes-sucios': { u: 'otra@demo.es', ids: ['n_ajena'] }, 'notas-ui': ui,
    'ses-pend': { u: 'otra@demo.es', items: [{ id: 's_ajena', op: 'editar', payload: {} }] } };
  await Promise.all([
    (async function () {
      var p = await abrir(prop); await p.click('#notas-body'); await espera(5000);
      await p.keyboard.type('hola'); await espera(3500);
      var x = (await run('getApuntes', [])).res.filter(function (a) { return a.id === F; })[0];
      ok(/IMPORTANTE/.test(x.html), 'f) cursor puesto antes de que lleguen las notas: no pisa la guardada (' + x.html + ')');
    })(),
    (async function () {
      await abrir(vieja); await espera(8500);
      ok((await run('getApuntes', [])).res.some(function (a) { return a.id === H && /pestaña vieja/.test(a.html); }), 'f) nota sin enviar de una pestaña con la versión anterior: se envía');
      ok((await run('getTareas', [])).res.some(function (a) { return a.id === TK && a.texto === 'EDITADA'; }), 'f) y la tarea, con su texto nuevo');
    })(),
    (async function () {
      var p = await abrir(ajena, 5000);
      await espera(1500);
      await p.evaluate(function () { App.abrirNotas(); }); await espera(500);
      var antes = await p.evaluate(function () { return document.body.innerHTML.indexOf('SECRETO') >= 0; });
      await espera(7000);
      var q = await p.evaluate(function () { return [localStorage.getItem('ea:apuntes:otra@demo.es'), localStorage.getItem('ea:ses-pend:otra@demo.es')].join(); });
      ok(!antes && !(await run('getApuntes', [])).res.some(function (a) { return /SECRETO/.test(a.html); }) && /SECRETO/.test(q) && /s_ajena/.test(q),
        'f) servidor lento y foto de otra persona: ni se ve ni llega a mi cuaderno, y lo suyo la espera');
    })()
  ]);
  // Nota de la rejilla puesta sin red antes de saber quién ha entrado (servidor lento, y servidor que falla).
  var st = (await run('getEstadoInicial')).res; delete st._perf; delete st.planner;
  var eid = st.evaluaciones[0].evalId, uid = (await run('getEvaluacionCompleta', [eid])).res.unidades[0].unidadId;
  for (var modo of ['lento', 'fallo']) {
    var c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await c.addInitScript(function (f) {
      window.__off = false;
      Object.defineProperty(navigator, 'onLine', { get: function () { return !window.__off; } });
      localStorage.setItem('ea:estado', f);
      Object.defineProperty(window, '__ARRANQUE__', { get: function () { return null; }, set: function () {} });
    }, JSON.stringify({ v: 1, e: st }));
    var p = await c.newPage(), soltar, espera1 = new Promise(function (r) { soltar = r; });
    p.on('pageerror', function (e) { errores.push('f: ' + e); });
    await p.route('**/run', async function (r) {
      if (/"fn":"getEstadoInicial"/.test(r.request().postData() || '')) { await espera1; return modo === 'fallo' ? r.abort() : r.continue(); }
      return (await p.evaluate(function () { return window.__off; })) ? r.abort() : r.continue();
    });
    await p.goto(BASE);
    await p.click('.clase-card[data-id="' + eid + '"]'); await p.click('.tarjeta-unidad');
    await p.waitForSelector('table.rejilla tbody tr'); await espera(500);
    await p.evaluate(function () { window.__off = true; });
    var i = p.locator('table.rejilla tbody input').first(), a = await i.getAttribute('data-act'), l = await i.getAttribute('data-al');
    var v = (Number(await i.inputValue()) || 0) === 7 ? 6 : 7;
    await i.fill(String(v)); await i.press('Enter'); await espera(3000); // hasta que está en la cola
    soltar(); await espera(1500);
    await p.evaluate(function () { window.__off = false; window.dispatchEvent(new Event('online')); }); await espera(3500);
    var nota = ((await run('getRejilla', [uid])).res.items[a] || {})[l];
    ok(Number(nota) === v, 'f) nota puesta sin red antes de saber quién ha entrado (' + modo + '): llega (' + nota + ')');
    await c.close();
  }
  await run('borrarApunte', [F]); await run('borrarApunte', [H]); await run('borrarTarea', [TK]);
  // Limpieza.
  for (var k = 0; k < srv.length; k++) if ([A, B, C].indexOf(srv[k].id) >= 0 || (copia && srv[k].id === copia.id)) await run('borrarApunte', [srv[k].id]);
  ok(!errores.length, 'sin errores JS ' + errores.join(' | '));
  await browser.close();
})();
