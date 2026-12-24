// Lote en curso: escrituras de clase que coinciden en el tiempo, en UNA llamada (guardarLote).
// node pruebas/lotes.js (requiere grande.js; usa /contadores del servidor de la maqueta)
//  a) pasar lista a 25 alumnos/as tocando deprisa (y a ritmo de persona): cuenta llamadas
//     al servidor y aperturas de la hoja, y comprueba el resultado en la hoja (también el
//     orden por casilla: tres toques seguidos dejan el último valor);
//  b) un error real de una operación: solo esa falla, con su aviso de siempre, y se deshace;
//  c) la red cae a mitad: nada se pierde (cola) y se envía al volver;
//  d) se cierra la pestaña con cambios esperando en el lote: pasan a la cola y se envían al volver;
//  e) (solo con lotes) fallo pasajero del lote entero → cola; error real del lote → de una en una;
//  f) (solo con lotes) cerrar con una nota recién tecleada y un comentario esperando en el lote:
//     el bloque de notas se lleva el comentario al salir (beforeunload) y, si no llega, el
//     comentario pasa a la cola en el pagehide (antes se perdía: solo las notas, por el diario).
// MEDIR=1: solo a)–d), sin comprobaciones propias del lote (sirve para comparar con `main`):
// imprime una línea «MEDIDA {…}» con los números y una huella de la hoja _asistencia.
'use strict';
var { chromium } = require('playwright');
var fs = require('fs'), path = require('path'), crypto = require('crypto');
var BASE = process.env.MAQUETA || 'http://localhost:8080/';
var DBFILE = process.env.DBFILE || path.join(__dirname, '..', 'db.json');
var MEDIR = !!process.env.MEDIR;
function run(fn, args) {
  return fetch(BASE + 'run', { method: 'POST', body: JSON.stringify({ fn: fn, args: args }) }).then(function (r) { return r.json(); });
}
function contadores() { return fetch(BASE + 'contadores').then(function (r) { return r.json(); }); }
function ok(c, m) { if (MEDIR) return; console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }
function dormir(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
var ESCRITURAS = /^(setAsistencia|addFechaAsistencia|quitarFechaAsistencia|guardarNotasUnidad|setComentarioCelda|setMarcasAlumno|guardarPlanoGrupo|guardarNotaInforme|guardarLote)$/;

(async function () {
  var html = await (await fetch(BASE)).text();
  var eid = /"evaluaciones":\[\{"evalId":"([^"]+)"/.exec(html)[1];
  var browser = await chromium.launch();
  var ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  var errores = [], medida = {};

  /** Abre la asistencia de la clase; apunta las llamadas al servidor y los avisos. */
  async function abrir(fecha) {
    var page = await ctx.newPage();
    page.on('pageerror', function (e) { if (!page.__cerrando) errores.push(String(e)); });
    page.on('dialog', function (d) { d.accept(); });
    page.__vuelo = 0; page.__llamadas = []; page.__ultima = Date.now();
    page.on('request', function (r) {
      if (!/\/run$/.test(r.url())) return;
      page.__vuelo++; page.__ultima = Date.now();
      try { page.__llamadas.push(JSON.parse(r.postData()).fn); } catch (e) {}
    });
    var fin = function (r) { if (/\/run$/.test(r.url())) { page.__vuelo--; page.__ultima = Date.now(); } };
    page.on('requestfinished', fin); page.on('requestfailed', fin);
    await page.goto(BASE + '?v=asistencia&id=' + eid);
    if (fecha) await page.waitForSelector('td.as-celda[data-fecha="' + fecha + '"]');
    await page.evaluate(function () {
      window.__avisos = [];
      var t = document.getElementById('toast');
      // Cada aviso fija el texto del toast (aunque se repita): un cambio de hijos por aviso.
      new MutationObserver(function () {
        if (/error/.test(t.className) && t.textContent) window.__avisos.push(t.textContent);
      }).observe(t, { childList: true });
    });
    await page.waitForTimeout(300);
    page.__llamadas = [];
    return page;
  }
  /** Espera a que no quede nada viajando ni a punto de salir. */
  async function quieto(page, ms) {
    var t0 = Date.now();
    while (Date.now() - t0 < 30000) {
      if (!page.__vuelo && Date.now() - page.__ultima > (ms || 1500)) return;
      await dormir(100);
    }
  }
  async function alumnos(page, fecha) {
    return page.$$eval('td.as-celda[data-fecha="' + fecha + '"]', function (tds) { return tds.map(function (t) { return t.dataset.al; }); });
  }
  async function tocar(page, fecha, al, veces, pausa) {
    for (var v = 0; v < veces; v++) {
      try { await page.click('td.as-celda[data-fecha="' + fecha + '"][data-al="' + al + '"]', { timeout: 8000 }); }
      catch (e) { throw new Error('no se pudo tocar: ' + await page.evaluate(function () { var b = document.querySelector('.pantalla-bloqueo'); return b ? b.textContent : '-'; })); }
      if (pausa) await page.waitForTimeout(pausa);
    }
  }
  /** Día de prueba vacío (repetible: si quedó de otra pasada, se quita antes). */
  async function diaNuevo(fecha) {
    await run('quitarFechaAsistencia', [eid, fecha]);
    await run('addFechaAsistencia', [eid, fecha]);
  }
  async function enHoja(fecha) { return ((await run('getAsistencia', [eid])).res.items || {})[fecha] || {}; }
  function igual(a, b) { return JSON.stringify(Object.keys(a).sort().map(function (k) { return [k, a[k]]; })) === JSON.stringify(Object.keys(b).sort().map(function (k) { return [k, b[k]]; })); }
  async function enCola(page) {
    return page.evaluate(function () {
      for (var i = 0; i < localStorage.length; i++) if (localStorage.key(i).indexOf('ea:pend:') === 0) return JSON.parse(localStorage.getItem(localStorage.key(i))).length;
      return 0;
    });
  }
  function escrituras(ll) {
    var o = {}; ll.filter(function (f) { return ESCRITURAS.test(f); }).forEach(function (f) { o[f] = (o[f] || 0) + 1; }); return o;
  }
  function total(o) { return Object.keys(o).reduce(function (s, k) { return s + o[k]; }, 0); }

  // ---- a) pasar lista: deprisa y a ritmo de persona ----
  async function pasarLista(nombre, fecha, pausa) {
    await diaNuevo(fecha);
    var page = await abrir(fecha);
    var als = (await alumnos(page, fecha)).slice(0, 25), esperado = {};
    await page.waitForTimeout(4500); await quieto(page, 800); // pasan las tareas de fondo del arranque (a los 4 s)
    page.__llamadas = [];
    var c0 = await contadores(), t0 = Date.now();
    for (var i = 0; i < als.length; i++) {
      var veces = i % 5 ? 1 : 3; // cada 5ª casilla: tres toques seguidos (· → F → J → R)
      await tocar(page, fecha, als[i], veces, veces === 3 ? 0 : pausa);
      esperado[als[i]] = veces === 3 ? 'R' : 'F';
    }
    var tToques = Date.now() - t0;
    await quieto(page);
    var c1 = await contadores(), esc = escrituras(page.__llamadas);
    medida[nombre] = { toques: 35, llamadas: total(esc), porFuncion: esc, aperturas: c1.openById - c0.openById, msToques: tToques };
    var hoja = await enHoja(fecha);
    medida[nombre].hojaOk = igual(hoja, esperado);
    ok(medida[nombre].hojaOk, nombre + ': la hoja tiene las 25 casillas, y en las de tres toques el último valor (R)');
    ok(!(await page.evaluate(function () { return window.__avisos.length; })), nombre + ': sin avisos');
    console.log('  ' + nombre + ': ' + JSON.stringify(medida[nombre]));
    await page.close();
  }
  await pasarLista('deprisa', '2026-11-02', 0);
  await pasarLista('ritmo 300 ms', '2026-11-03', 300);

  // ---- b) error real de UNA operación (la 3ª): solo esa falla, con su aviso, y se deshace ----
  async function conFallo(fecha, alterar) {
    await diaNuevo(fecha);
    var page = await abrir(fecha), n = 0;
    await page.route('**/run', function (r) {
      var m = JSON.parse(r.request().postData() || '{}');
      var ops = m.fn === 'guardarLote' ? m.args[0] : (m.fn === 'setAsistencia' ? [[m.fn, m.args]] : []);
      var cambio = false;
      ops.forEach(function (op) { if (op[0] === 'setAsistencia' && alterar(++n, op[1])) cambio = true; });
      if (cambio) return r.continue({ postData: JSON.stringify(m) });
      r.continue();
    });
    return page;
  }
  var fB = '2026-11-04', page = await conFallo(fB, function (n, a) { if (n === 3) { a[2] = ''; return true; } });
  var als = (await alumnos(page, fB)).slice(0, 8);
  for (var i = 0; i < als.length; i++) await tocar(page, fB, als[i], 1, 0);
  await quieto(page);
  var hoja = await enHoja(fB), avisos = await page.evaluate(function () { return window.__avisos; });
  var celda3 = await page.textContent('td.as-celda[data-fecha="' + fB + '"][data-al="' + als[2] + '"]');
  var esperado = {}; als.forEach(function (al, k) { if (k !== 2) esperado[al] = 'F'; });
  medida.errorReal = { hojaOk: igual(hoja, esperado), avisos: avisos, celdaDeshecha: celda3 === '·', llamadas: total(escrituras(page.__llamadas)) };
  console.log('  errorReal: ' + JSON.stringify(medida.errorReal));
  ok(medida.errorReal.hojaOk, 'error real de una operación: las demás se guardan');
  ok(avisos.length === 1 && avisos[0] === 'No se pudo guardar la asistencia: Faltan datos de la asistencia.',
    'error real: un solo aviso, el de siempre («' + avisos.join(' | ') + '»)');
  ok(celda3 === '·', 'error real: la casilla culpable se deshace en pantalla');
  await page.close();

  // ---- c) la red cae a mitad: nada se pierde ----
  var fC = '2026-11-05';
  await diaNuevo(fC);
  page = await abrir(fC);
  als = (await alumnos(page, fC)).slice(0, 20);
  for (i = 0; i < 10; i++) await tocar(page, fC, als[i], 1, 0);
  // Cae la red: lo que viaje o salga ahora vuelve con el error de red de Apps Script.
  await page.route('**/run', function (r) { r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ error: 'NetworkError: Connection failure due to HTTP 0' }) }); });
  await ctx.setOffline(true);
  for (; i < 20; i++) await tocar(page, fC, als[i], 1, 0);
  await page.waitForTimeout(1500);
  var colaC = await enCola(page);
  // (Primero se quita la ruta y luego vuelve la red: una petición que Playwright intercepta
  // justo al quitar la ruta se queda colgada para siempre, cosa que Apps Script no hace.)
  await page.unroute('**/run');
  await ctx.setOffline(false);
  // Al volver la red la cola se envía (evento «online»; si en ese momento aún volvía el
  // intento fallido de antes, se reintenta a los 20 s): se espera a que quede vacía.
  for (var t = 0; t < 30 && await enCola(page); t++) {
    await page.evaluate(function () { window.dispatchEvent(new Event('online')); });
    await quieto(page);
  }
  esperado = {}; als.forEach(function (al) { esperado[al] = 'F'; });
  medida.redCaida = { enColaSinRed: colaC, hojaOk: igual(await enHoja(fC), esperado), colaFinal: await enCola(page) };
  ok(colaC > 0, 'red caída: lo pendiente pasa a la cola persistente (' + colaC + ')');
  console.log('  redCaida: ' + JSON.stringify(medida.redCaida));
  ok(medida.redCaida.hojaOk && !medida.redCaida.colaFinal, 'red caída: al volver la red se guardan las 20 y la cola queda vacía');
  await page.close();

  // ---- d) cerrar la pestaña con cambios esperando ----
  // Las respuestas tardan (como abrir la hoja); lo que se lance ya cerrando NO llega.
  var fD = '2026-11-06';
  await diaNuevo(fD);
  page = await abrir(fD);
  als = (await alumnos(page, fD)).slice(0, 12);
  await page.route('**/run', async function (r) {
    if (page.__cerrando) return r.abort();
    var resp = await r.fetch();
    await dormir(2500);
    try { await r.fulfill({ response: resp }); } catch (e) {}
  });
  for (i = 0; i < als.length; i++) await tocar(page, fD, als[i], 1, 0);
  page.__cerrando = true;
  await page.close({ runBeforeUnload: true });
  await dormir(500);
  esperado = {}; als.forEach(function (al) { esperado[al] = 'F'; });
  var antes = Object.keys(await enHoja(fD)).length;
  page = await abrir();
  await page.waitForTimeout(500);
  await quieto(page);
  // Con cambios de la vez anterior sale el cartel de «recarga» (como con la cola sin conexión).
  medida.cerrar = { enHojaAlCerrar: antes, hojaOk: igual(await enHoja(fD), esperado), colaFinal: await enCola(page) };
  ok(medida.cerrar.hojaOk && !medida.cerrar.colaFinal, 'cerrar con cambios esperando: al volver a abrir están las 12 (' + antes + ' al cerrar) y la cola queda vacía');
  await page.close();

  if (!MEDIR) {
    // ---- e) fallo pasajero del lote entero, y error real del lote entero ----
    var fE = '2026-11-09';
    await diaNuevo(fE);
    page = await abrir(fE);
    als = (await alumnos(page, fE)).slice(0, 6);
    var primero = true;
    await page.route('**/run', function (r) {
      if (primero && /"guardarLote"/.test(r.request().postData() || '')) {
        primero = false;
        return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ error: 'Servicio no disponible temporalmente.' }) });
      }
      r.continue();
    });
    for (i = 0; i < als.length; i++) await tocar(page, fE, als[i], 1, 0);
    await page.waitForTimeout(1200);
    var colaE = await enCola(page);
    await page.evaluate(function () { window.dispatchEvent(new Event('online')); });
    await quieto(page);
    esperado = {}; als.forEach(function (al) { esperado[al] = 'F'; });
    ok(!primero && colaE === 6 && igual(await enHoja(fE), esperado) && !(await enCola(page)),
      'fallo pasajero del lote entero: las 6 van a la cola (' + colaE + ') y se guardan al reintentar');
    ok(!(await page.evaluate(function () { return window.__avisos.length; })), 'fallo pasajero: sin avisos de error');
    await page.unroute('**/run');
    var fE2 = '2026-11-10';
    await diaNuevo(fE2);
    await page.close();
    page = await abrir(fE2);
    als = (await alumnos(page, fE2)).slice(0, 5);
    primero = true;
    await page.route('**/run', function (r) {
      if (primero && /"guardarLote"/.test(r.request().postData() || '')) {
        primero = false;
        return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ error: 'Argumento no válido.' }) });
      }
      r.continue();
    });
    for (i = 0; i < als.length; i++) await tocar(page, fE2, als[i], 1, 0);
    await quieto(page);
    esperado = {}; als.forEach(function (al) { esperado[al] = 'F'; });
    var ll = escrituras(page.__llamadas);
    ok(!primero && igual(await enHoja(fE2), esperado) && ll.setAsistencia >= 5,
      'error real del lote entero: se reenvían de una en una y se guardan todas (' + JSON.stringify(ll) + ')');
    ok(!(await page.evaluate(function () { return window.__avisos.length; })), 'error real del lote entero sin culpable: sin avisos');
    await page.close();
    // ---- f) cerrar con una nota recién tecleada y un comentario esperando ----
    page = await ctx.newPage();
    page.on('pageerror', function (e) { if (!page.__cerrando) errores.push(String(e)); });
    await page.goto(BASE + '?v=evaluacion&id=' + eid);
    await page.waitForSelector('.tarjeta-unidad'); await page.click('.tarjeta-unidad');
    await page.waitForSelector('table.rejilla tbody tr'); await page.waitForTimeout(4000);
    await page.route('**/run', function () { /* no responde: lo que salga cerrando no llega */ });
    var inp = page.locator('table.rejilla tbody input').nth(3), v0 = Number(await inp.inputValue()) || 0;
    await inp.fill(String(v0 === 7 ? 6 : 7)); // < 500 ms: el bloque de notas sale al cerrar
    var textoF = 'cierre ' + Date.now();
    var colaF = await page.evaluate(function (texto) {
      document.querySelector('.cel-com').click();
      document.getElementById('f-coment').value = texto;
      document.getElementById('modal-aceptar').click();
      window.dispatchEvent(new Event('beforeunload'));
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
      for (var i = 0; i < localStorage.length; i++) if (localStorage.key(i).indexOf('ea:pend:') === 0)
        return JSON.parse(localStorage.getItem(localStorage.key(i))).map(function (p) { return p.fn; });
      return [];
    }, textoF);
    page.__cerrando = true;
    await page.unroute('**/run');
    await page.close();
    page = await abrir();
    await quieto(page);
    var guardadoF = false;
    for (var u of ((await run('getEvaluacionCompleta', [eid])).res.unidades || [])) {
      if (JSON.stringify((await run('getRejilla', [u.unidadId])).res).indexOf(textoF) >= 0) guardadoF = true;
    }
    ok(colaF.indexOf('setComentarioCelda') >= 0 && guardadoF && !(await enCola(page)),
      'cerrar con nota y comentario esperando: el comentario pasa a la cola (' + colaF.join(',') + ') y se guarda al volver');
    await page.close();
    // Antes, una llamada (y una apertura) por toque salvo los repetidos de una casilla en vuelo
    // (30 en main). Cuántas se juntan depende de lo que tarda cada llamada (LAT).
    ok(medida.deprisa.llamadas * 2 < 35 && medida.deprisa.aperturas * 2 < 35,
      'deprisa: ' + medida.deprisa.llamadas + ' llamadas y ' + medida.deprisa.aperturas + ' aperturas para 35 toques (menos de la mitad)');
  }

  var db = JSON.parse(fs.readFileSync(DBFILE, 'utf8')), asis = null;
  Object.keys(db.ss).forEach(function (id) { db.ss[id].sheets.forEach(function (s) { if (s.name === '_asistencia') asis = s.data; }); });
  // Huella de la hoja _asistencia tal cual (texto de cada celda) y por contenido (claves
  // ordenadas: el orden en que llegan las casillas cambia el texto del JSON, no lo guardado).
  function huella(x) { return crypto.createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 12); }
  function ordenar(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
    var o = {}; Object.keys(v).sort().forEach(function (k) { o[k] = ordenar(v[k]); }); return o;
  }
  medida.huellaAsistencia = huella(asis);
  medida.huellaContenido = huella(asis.map(function (f) { return f.map(function (c) { try { return ordenar(JSON.parse(c)); } catch (e) { return c; } }); }));
  console.log('MEDIDA ' + JSON.stringify(medida));
  ok(!errores.length, 'sin errores JS ' + errores.join(' | '));
  await browser.close();
})();
