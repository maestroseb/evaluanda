// Arranque sin abrir la hoja (cuaderno perezoso): node pruebas/arranque.js [db.json]
// No necesita el servidor ni Playwright: ejecuta los .gs reales sobre el emulador, cada
// «ejecución» en un contexto NUEVO (como Apps Script, que reinicia las variables globales)
// y sobre una COPIA de la base (db.json de la maqueta; si no existe, crea la de ejemplo).
//  a) getEstadoInicial por la vía perezosa da EXACTAMENTE el mismo estado (sin _perf) que el
//     camino de siempre (abrir la hoja + lectura rápida) y que sin lectura rápida, y hace
//     0 openById; también con fechas reales en el calendario y las tareas y con el cuaderno
//     en otra zona horaria;
//  b) respaldo: batch que falla, pestaña que no llega, marca de esquema vieja, cuaderno
//     inexistente, migraciones pendientes, fecha con hora → abre la hoja como siempre y
//     devuelve el mismo estado (o el mismo error), y la hoja queda igual que por el camino
//     de siempre;
//  c) guardado intacto: tras arrancar por la vía perezosa, guardar notas, asistencia y una
//     sesión del planificador escribe exactamente lo mismo que tras el arranque de siempre;
//  d) lecturas (lecturaPerezosa_): getRejilla, getEvaluacionCompleta, getUnidadConClase, getResumen,
//     getAsistencia… de TODAS las clases y unidades dan lo mismo que el camino de siempre con 0
//     openById (también con un bloque de notas troceado, textos cifrados y fechas Date), los
//     respaldos abren la hoja (o fallan igual) y los guardados posteriores escriben lo mismo.
//  f) unidad incrustada en doGet (URL v=unidad&id&eid): lo mismo que getUnidadConClase para
//     todas las unidades, sin abrir; sin unidad en la URL, ni un viaje más; unidad inexistente
//     o excepción → null y el estado incrustado intacto.
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os');
var REPO = path.resolve(__dirname, '..', '..', '..');
var DB = path.resolve(process.argv[2] || path.join(__dirname, '..', 'db.json'));
var TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'arranque-'));
var crearGas = require('../gas');

function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }

var SCRIPTS = fs.readdirSync(REPO).filter(function (f) { return /\.gs$/.test(f); }).sort().map(function (f) {
  return new vm.Script(fs.readFileSync(path.join(REPO, f), 'utf8'), { filename: f });
});

// Reloj fijo (y Date del mismo «reino» que las fechas del emulador, para que instanceof Date
// funcione con las celdas de db.json): así dos mundos escriben marcas de tiempo idénticas.
var RELOJ = Date.parse('2026-11-17T10:00:00Z');
class RelojDate extends Date {
  constructor() { if (arguments.length) super(...arguments); else super(RELOJ); }
  static now() { return RELOJ; }
  static [Symbol.hasInstance](x) { return x instanceof Date; }
}

var nMundo = 0;
/** Un «mundo»: copia de la base con su propio emulador. */
function mundo(base) {
  var file = path.join(TMP, 'db-' + (nMundo++) + '.json');
  fs.copyFileSync(base || DB, file);
  var ctxRef = null, uuid = 0;
  var gas = crearGas({ repo: REPO, db: file, global: function () { return ctxRef; } });
  gas.globals.Utilities.getUuid = function () { return String(++uuid).padStart(8, '0') + '-0000'; }; // hex, como los reales
  return {
    gas: gas, file: file,
    id: function () { return gas.datos.props.user.cuadernoId; },
    /** Una ejecución de Apps Script: contexto nuevo; devuelve {r | error, open, batch, get}. */
    ejecutar: function (fn, retocar) {
      var ctx = vm.createContext(Object.assign({}, gas.globals, { Date: RelojDate }));
      SCRIPTS.forEach(function (s) { s.runInContext(ctx); });
      ctxRef = ctx;
      if (retocar) retocar(ctx);
      var c = gas.contadores, c0 = { o: c.openById, b: c.batchGet, g: c.get, f: c.fetchAll, x: c.rest }, out = {};
      try { out.r = fn(ctx); } catch (e) { out.error = String(e && e.message || e); }
      out.open = c.openById - c0.o; out.batch = c.batchGet - c0.b; out.get = c.get - c0.g;
      out.fa = c.fetchAll - c0.f; out.rest = c.rest - c0.x; // rondas de fetchAll y peticiones REST dentro
      out.viajes = out.batch + out.get + out.fa;            // viajes a la API de Sheets (en serie)
      return out;
    }
  };
}

// Si no hay base, la de ejemplo (como server.js la primera vez).
if (!fs.existsSync(DB)) {
  var g0 = crearGas({ repo: REPO, db: DB, global: function () { return c0; } });
  var c0 = vm.createContext(Object.assign({}, g0.globals));
  SCRIPTS.forEach(function (s) { s.runInContext(c0); });
  c0.crearDatosEjemplo();
  g0.guardar();
}

function sinPerf(e) { var o = Object.assign({}, e); delete o._perf; return o; }
/** Primera ruta en la que difieren dos valores JSON ('' si son iguales). */
function diff(a, b, ruta) {
  ruta = ruta || '$';
  if (JSON.stringify(a) === JSON.stringify(b)) return '';
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    var ks = Object.keys(Object.assign({}, a, b));
    for (var i = 0; i < ks.length; i++) { var d = diff(a[ks[i]], b[ks[i]], ruta + '.' + ks[i]); if (d) return d; }
  }
  return ruta + ': ' + String(JSON.stringify(a)).slice(0, 120) + ' ≠ ' + String(JSON.stringify(b)).slice(0, 120);
}
function hojas(w) { return JSON.parse(JSON.stringify(w.gas.datos.ss)); }

var NORMAL = function (ctx) { return ctx.estadoInicial_(false); };
var PEREZOSO = function (ctx) { return ctx.getEstadoInicial(); };
var SIN_LR = function (ctx) { ctx.CONFIG.FLAGS.lecturaRapida = []; };

/** Medianoche del día 'yyyy-MM-dd' en la zona tz (lo que getValues da para una celda fecha). */
function medianoche(s, tz) {
  var p = s.split('-').map(Number), pared = Date.UTC(p[0], p[1] - 1, p[2]), t = pared;
  for (var i = 0; i < 4; i++) {
    var q = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(new Date(t))
      .reduce(function (o, x) { o[x.type] = x.value; return o; }, {});
    var vista = Date.UTC(+q.year, +q.month - 1, +q.day, q.hour === '24' ? 0 : +q.hour, +q.minute, +q.second);
    t += pared - vista;
  }
  return new Date(t);
}
/** Base con fechas REALES (celdas Date, como las deja Sheets al escribir 'yyyy-MM-dd') en el
 *  calendario y en las tareas, con el cuaderno en la zona `tz`. Devuelve la ruta de la base. */
function baseConFechas(tz, conHora) {
  var w = mundo();
  var r = w.ejecutar(function (ctx) {
    ctx.guardarCalendario({ inicio: '2026-09-15', fin: '2027-06-22',
      festivos: [{ desde: '2026-12-08', hasta: '2026-12-08', nombre: 'Inmaculada' }] });
    ctx.guardarTarea({ id: 'tarea_fecha1', texto: 'Corregir', inicio: '2026-11-20', fin: '2026-11-27', orden: 1 });
    ctx.guardarTarea({ id: 'tarea_fecha2', texto: 'Sin fechas', orden: 2 });
  });
  if (r.error) throw new Error('baseConFechas: ' + r.error);
  var ss = w.gas.datos.ss[w.id()];
  ss.timeZone = tz;
  ss.sheets.forEach(function (sh) {
    var cols = sh.name === '_calendario' ? [1, 2] : sh.name === '_tareas' ? [2, 3] : [];
    sh.data.forEach(function (f, i) {
      if (!i || !f) return;
      cols.forEach(function (c) { if (/^\d{4}-\d{2}-\d{2}$/.test(f[c])) f[c] = medianoche(f[c], tz); });
      if (conHora && sh.name === '_tareas' && f[0] === 'tarea_fecha1') f[7] = new Date(Date.parse('2026-11-17T09:31:07Z'));
    });
  });
  w.gas.guardar();
  return w.file;
}

/**
 * Compara el arranque perezoso con el de siempre sobre DOS copias de la misma base (con
 * la misma `prep` aplicada a cada una): mismo estado (sin _perf), misma hoja resultante.
 * `espera`: {open: n de openById en la vía perezosa} y, si se da, `abrioPor`.
 */
function comparar(nombre, base, prep, espera) {
  var A = mundo(base), B = mundo(base), C = mundo(base);
  [A, B, C].forEach(function (w) { if (prep) prep(w); });
  var n = A.ejecutar(NORMAL, espera.retocar), p = B.ejecutar(PEREZOSO, espera.retocar);
  var s = C.ejecutar(NORMAL, function (ctx) { SIN_LR(ctx); if (espera.retocar) espera.retocar(ctx); });
  var pf = p.r && p.r._perf || {};
  console.log('  [' + nombre + '] siempre: openById ' + n.open + ', batchGet ' + n.batch + ', get ' + n.get +
    ' · perezosa: openById ' + p.open + ', batchGet ' + p.batch + ', get ' + p.get + ', fetchAll ' + p.fa + ' (' + p.rest + ' REST)' +
    (pf.abrioPor ? ' (abrió por ' + pf.abrioPor + ')' : '') + (p.error ? ' · error: ' + p.error.slice(0, 60) : ''));
  if (espera.error) {
    ok(n.error && p.error === n.error, nombre + ': la vía perezosa falla con el MISMO error que la de siempre');
  } else {
    ok(!n.error && !p.error && !s.error, nombre + ': sin errores' + (p.error || n.error || s.error ? ' (' + (p.error || n.error || s.error) + ')' : ''));
    var d = p.r && n.r ? diff(sinPerf(p.r), sinPerf(n.r)) : 'sin estado';
    ok(!d, nombre + ': estado perezoso IDÉNTICO al de siempre' + (d ? ' — ' + d : ''));
    // Sin lectura rápida solo puede cambiar la propia bandera.
    var sinBandera = function (e) { e = sinPerf(e); e.flags = Object.assign({}, e.flags, { lecturaRapida: null }); return e; };
    var d2 = p.r && s.r ? diff(sinBandera(p.r), sinBandera(s.r)) : 'sin estado';
    if (espera.sinLR) console.log('  (i) ' + nombre + ': sin lectura rápida difiere (' + espera.sinLR + ') — ' + (d2 || 'no difiere'));
    else ok(!d2, nombre + ': y al de sin lectura rápida (salvo la propia bandera)' + (d2 ? ' — ' + d2 : ''));
    var pzEsp = espera.perezoso !== false;
    ok(!!pf.perezoso === pzEsp, nombre + ': _perf.perezoso = ' + !!pf.perezoso + (pzEsp ? '' : ' (no se intenta la vía perezosa)'));
  }
  ok(p.open === espera.open, nombre + ': openById en la vía perezosa = ' + p.open + ' (esperado ' + espera.open + ')');
  if (espera.abrioPor) ok(pf.abrioPor === espera.abrioPor, nombre + ': _perf.abrioPor = ' + pf.abrioPor + ' (esperado ' + espera.abrioPor + ')');
  if (!espera.open && !espera.error) ok(pf.abrir === 0 && !pf.abrioPor, nombre + ': _perf.abrir = 0 y sin abrioPor');
  var dh = diff(hojas(B), hojas(A));
  ok(!dh, nombre + ': la hoja queda IGUAL que por el camino de siempre' + (dh ? ' — ' + dh : ''));
  return { n: n, p: p };
}

// ── a) caso normal ─────────────────────────────────────────────────────────────────
console.log('a) Caso normal (base: ' + path.basename(DB) + ')');
var r0 = comparar('normal', null, null, { open: 0 });
comparar('sin planificador', null, null, { open: 0, retocar: function (ctx) { ctx.CONFIG.FLAGS.planner = []; } });
// Segundo arranque (marcas ya puestas por el primero): sigue sin abrir.
var W = mundo(); W.ejecutar(PEREZOSO); var r2 = W.ejecutar(PEREZOSO);
ok(r2.open === 0 && !r2.error, 'segundo arranque perezoso: openById ' + r2.open);
// doGet (estado incrustado en la página) tampoco abre.
var dg = W.ejecutar(function (ctx) { return ctx.doGet({ parameter: {} }).getContent(); });
ok(!dg.error && dg.open === 0 && /"perezoso":true/.test(dg.r), 'doGet: estado incrustado por la vía perezosa, openById ' + dg.open);

['Europe/Madrid', 'Atlantic/Canary', 'Europe/Athens'].forEach(function (tz) {
  var b = baseConFechas(tz);
  var r = comparar('fechas Date, cuaderno en ' + tz, b, null, { open: 0 });
  var cal = r.p.r && r.p.r.planner && r.p.r.planner.calendario, ta = r.p.r && r.p.r.planner && r.p.r.planner.tareas;
  console.log('    calendario ' + (cal && cal.inicio) + '…' + (cal && cal.fin) + ' · tarea ' +
    (ta && ta.filter(function (t) { return t.id === 'tarea_fecha1'; }).map(function (t) { return t.inicio + '→' + t.fin; })[0]));
  ok(cal && cal.inicio && ta && ta.length >= 2, tz + ': el calendario y las tareas llegan con sus fechas');
});

// ── b) respaldo: abre la hoja como siempre ─────────────────────────────────────────────
console.log('b) Respaldo');
function batchQue(w, fn) {
  var V = w.gas.globals.Sheets.Spreadsheets.Values, real = V.batchGet;
  V.batchGet = function (id, o) { return fn(real, id, o); };
}
comparar('batch que lanza excepción', null, function (w) {
  batchQue(w, function (real, id, o) { real(id, o); throw new Error('Internal error encountered.'); });
}, { open: 1, abrioPor: 'sin batch' });
comparar('al batch le falta _clases', null, function (w) {
  batchQue(w, function (real, id, o) {
    var r = real(id, o), i = o.ranges.indexOf('_clases');
    if (i >= 0) delete r.valueRanges[i].values;
    return r;
  });
}, { open: 1, abrioPor: 'getSheetByName' });
comparar('la 2ª lectura de fechas falla', baseConFechas('Europe/Madrid'), function (w) {
  batchQue(w, function (real, id, o) { if (o.dateTimeRenderOption === 'SERIAL_NUMBER') throw new Error('x'); return real(id, o); });
}, { open: 1, abrioPor: 'getSheetByName' });
comparar('error imprevisto en la vía perezosa (zona horaria)', baseConFechas('Europe/Madrid'), function (w) {
  w.gas.globals.Sheets.Spreadsheets.get = function () { throw new Error('Internal error encountered.'); };
}, { open: 1, abrioPor: 'getSheetByName' }); // sin zona horaria no se convierten fechas: abre la hoja
// Fallo imprevisto en código SOLO de la vía perezosa (no recogido dentro): getEstadoInicial
// lo atrapa y repite por el camino de siempre (estadoInicial_(false)).
comparar('excepción imprevista al convertir fechas', baseConFechas('Europe/Madrid'), null, {
  open: 1, abrioPor: 'getSheetByName', // la propia conversión la recoge y abre la hoja
  retocar: function (ctx) { ctx.fechaDeSerie_ = function () { throw new Error('fallo imprevisto'); }; }
});
comparar('excepción imprevista en la propia vía perezosa', null, null, {
  open: 1, perezoso: false, // la recoge getEstadoInicial y repite por el camino de siempre
  retocar: function (ctx) { ctx.cuadernoPerezoso_ = function () { throw new Error('fallo imprevisto'); }; }
});
comparar('fecha CON hora en las tareas', baseConFechas('Europe/Madrid', true), null, { open: 1, abrioPor: 'getSheetByName' });
comparar('marca de esquema desactualizada', null, function (w) {
  w.gas.datos.props.user.esquemaOk = '1:' + w.id();
}, { open: 1, perezoso: false });
comparar('cuaderno inexistente', null, function (w) {
  var u = w.gas.datos.props.user, cfg = /ESQUEMA_VERSION:\s*(\d+)/.exec(fs.readFileSync(path.join(REPO, 'Config.gs'), 'utf8'))[1];
  u.cuadernoId = u.cuadernoIdMirror = 'ss_noexiste';
  u.esquemaOk = cfg + ':ss_noexiste'; // marca coherente: SÍ se intenta la vía perezosa
}, { open: 2, error: true });
comparar('migraciones pendientes (backfills y nombres)', null, function (w) {
  var u = w.gas.datos.props.user;
  delete u.backfillCursos; delete u.backfillPlanner; delete u.nombresTexto;
}, { open: 1, abrioPor: 'getSheetByName' });
comparar('clase provisional por migrar', null, function (w) {
  var sh = w.gas.datos.ss[w.id()].sheets.filter(function (s) { return s.name === '_provisionales'; })[0];
  sh.data[1] = ['prov_1', 'Refuerzo', '[]', '2025-01-01T00:00:00.000Z'];
}, { open: 1, abrioPor: 'getSheetByName',
  // Ya pasaba antes de la vía perezosa: con lectura rápida, el batch se lee ANTES de la
  // migración y la clase migrada aparece en el arranque siguiente.
  sinLR: 'previo: la clase migrada llega en el siguiente arranque' });

// ── c) guardado tras arrancar por la vía perezosa ───────────────────────────────────────
console.log('c) Guardado');
function guardarTodo(arranque) {
  return function (ctx) {
    var e = arranque(ctx);
    var ev = e.evaluaciones[0], completa = ctx.getEvaluacionCompleta(ev.evalId);
    var uid = completa.unidades[0].unidadId, rej = ctx.getRejilla(uid);
    var al = rej.alumnos[0].id || rej.alumnos[0].alumnoId, act = rej.actividades[0].actividadId || rej.actividades[0].id;
    var items = JSON.parse(JSON.stringify(rej.items || {}));
    items[al] = items[al] || {}; items[al][act] = 7;
    var rn = ctx.guardarNotasUnidad(uid, items, rej.items || {});
    var ra = ctx.setAsistencia(ev.evalId, '2026-11-16', al, 'F');
    var ses = (e.planner && e.planner.sesiones || [])[0];
    var rs = ses ? ctx.editarSesion(ses.sesionId || ses.id, Object.assign({}, ses, { titulo: 'Sesión editada' }), ses)
      : ctx.crearSesion({ titulo: 'Sesión nueva', tipo: 'clase', asignaciones: [{ evalId: ev.evalId, fecha: '2026-11-18' }] });
    return { rn: rn, ra: ra, rs: rs };
  };
}
var GA = mundo(), GB = mundo(), antes = hojas(GA);
var ga = GA.ejecutar(guardarTodo(NORMAL)), gb = GB.ejecutar(guardarTodo(PEREZOSO));
ok(!ga.error && !gb.error, 'guardados sin errores' + (ga.error || gb.error ? ' (' + (ga.error || gb.error) + ')' : ''));
ok(JSON.stringify(ga.r) === JSON.stringify(gb.r), 'mismas respuestas de guardarNotasUnidad, setAsistencia y la sesión');
ok(diff(hojas(GA), antes) !== '', 'los guardados escriben en la hoja');
var dg2 = diff(hojas(GB), hojas(GA));
ok(!dg2, 'la hoja tras guardar es IDÉNTICA a la del arranque de siempre' + (dg2 ? ' — ' + dg2 : ''));
ok(gb.open === 1, 'tras el arranque perezoso, el primer guardado abre la hoja una sola vez (openById ' + gb.open + ')');
// Y en ejecuciones aparte (lo normal: cada llamada del cliente es una ejecución).
var GC = mundo(), GD = mundo();
GC.ejecutar(NORMAL); GD.ejecutar(PEREZOSO);
var gc = GC.ejecutar(guardarTodo(function (ctx) { return ctx.estadoInicial_(false); }));
var gd = GD.ejecutar(guardarTodo(function (ctx) { return ctx.estadoInicial_(false); }));
ok(!gc.error && !gd.error && !diff(hojas(GD), hojas(GC)), 'en ejecuciones aparte, la hoja tras guardar también es idéntica');

// ── d) Lecturas al abrir una clase y una unidad sin abrir la hoja (lecturaPerezosa_) ─────────
console.log('d) Lecturas (clase, unidad, resumen, asistencia…)');
var SIEMPRE_L = function (ctx) { ctx.CONFIG.FLAGS.lecturaRapida = []; }; // lecturaPerezosa_ → camino de siempre
function ss0(w) { return w.gas.datos.ss[w.id()]; }
function pestana(w, n) { return ss0(w).sheets.filter(function (x) { return x.name === n; })[0]; }
/** Las llamadas de lectura de TODA la base: [nombre, fn(ctx)] por cada clase y unidad. */
function llamadasDe(w) {
  var evs = pestana(w, '_evaluaciones').data.slice(1).filter(function (f) { return f && f[0]; }).map(function (f) { return f[0]; });
  var uds = pestana(w, '_unidades').data.slice(1).filter(function (f) { return f && f[0]; });
  var l = [['getEvaluacionesCompletas(todas)', function (c) { return c.getEvaluacionesCompletas(evs); }]];
  evs.forEach(function (e) {
    var suyas = uds.filter(function (f) { return f[1] === e; }).map(function (f) { return f[0]; });
    l.push(['getEvaluacionCompleta(' + e + ')', function (c) { return c.getEvaluacionCompleta(e); }]);
    l.push(['getAsistencia(' + e + ')', function (c) { return c.getAsistencia(e); }]);
    l.push(['getResumen(' + e + ')', function (c) { return c.getResumen(e); }]);
    l.push(['getRejillasUnidades(' + e + ')', function (c) { return c.getRejillasUnidades(e, suyas); }]);
    l.push(['getClaseSinConexion(' + e + ')', function (c) { return c.getClaseSinConexion(e, true, null); }]);
  });
  uds.forEach(function (f) {
    l.push(['getRejilla(' + f[0] + ')', function (c) { return c.getRejilla(f[0]); }]);
    l.push(['getUnidadConClase(' + f[0] + ')', function (c) { return c.getUnidadConClase(f[1], f[0]); }]);
  });
  return l;
}
/**
 * Cada lectura, en una ejecución nueva, por la vía perezosa y por la de siempre sobre dos
 * copias de la misma base: resultado IDÉNTICO (sin _perf), `open` openById en la perezosa y la
 * hoja intacta. `solo`: filtra las llamadas por nombre. Devuelve los recuentos.
 */
function compararLecturas(nombre, base, prep, espera) {
  var A = mundo(base), B = mundo(base), lista = llamadasDe(A);
  [A, B].forEach(function (w) { if (prep) prep(w); });
  var antes = hojas(A), malos = [], nOk = 0, t = { n: 0, open: 0, batch: 0, get: 0, fa: 0, rest: 0, viajes: 0, openS: 0 }, abrio = {};
  lista = lista.filter(function (x) { return !espera.solo || espera.solo.test(x[0]); });
  if (espera.uno) lista = lista.slice(0, 1); // la 1ª ya arregla lo que forzaba a abrir (p. ej. la marca)
  lista.forEach(function (x) {
    var n = A.ejecutar(x[1], function (ctx) { SIEMPRE_L(ctx); if (espera.retocar) espera.retocar(ctx); });
    var p = B.ejecutar(x[1], espera.retocar);
    var pf = (p.r && p.r._perf) || {}, d;
    if (espera.error) d = n.error && p.error === n.error ? '' : 'error distinto: ' + n.error + ' ≠ ' + p.error;
    else d = n.error || p.error ? 'error: ' + (n.error || p.error) : diff(sinPerf(p.r), sinPerf(n.r));
    if (!d && p.open !== espera.open) d = 'openById ' + p.open + ' (esperado ' + espera.open + ')';
    if (!d && espera.perezoso !== undefined && !!pf.perezoso !== espera.perezoso) d = '_perf.perezoso = ' + !!pf.perezoso;
    if (!d && espera.abrioPor && !espera.abrioPor.test(pf.abrioPor || pf.repite || '')) d = 'abrió por ' + (pf.abrioPor || pf.repite);
    if (d) malos.push(x[0] + ' — ' + d); else nOk++;
    if (pf.abrioPor || pf.repite) abrio[pf.abrioPor || pf.repite] = 1;
    t.n++; t.open += p.open; t.batch += p.batch; t.get += p.get; t.fa += p.fa; t.rest += p.rest; t.viajes += p.viajes; t.openS += n.open;
    if (!d && p.r && p.r._perf && p.r._perf.viajes != null && p.r._perf.viajes !== p.viajes) d = '_perf.viajes ' + p.r._perf.viajes + ' ≠ ' + p.viajes;
  });
  ok(!malos.length && t.n > 0, nombre + ': ' + nOk + '/' + t.n + ' lecturas IDÉNTICAS a las del camino de siempre' +
    (espera.error ? ' (mismo error)' : '') + ', con ' + espera.open + ' openById cada una' + (malos.length ? ' — ' + malos.slice(0, 3).join(' | ') : ''));
  console.log('    perezosa: ' + t.open + ' openById, ' + t.batch + ' batchGet, ' + t.get + ' get, ' + t.fa + ' fetchAll (' + t.rest +
    ' REST) = ' + t.viajes + ' viajes en ' + t.n + ' llamadas · siempre: ' +
    t.openS + ' openById' + (Object.keys(abrio).length ? ' · abrió/repitió por: ' + Object.keys(abrio).join(', ') : ''));
  var dh = diff(hojas(B), antes), dh2 = diff(hojas(A), antes);
  ok(!dh && !dh2, nombre + ': las lecturas no cambian la hoja' + (dh || dh2 ? ' — ' + (dh || dh2) : ''));
  return t;
}

/**
 * Base «rica»: una unidad con un bloque de notas TROCEADO (>45.000 caracteres, con
 * observaciones cifradas), comentarios cifrados, una columna con FECHA (celda Date, como la deja
 * Sheets) y un nombre de unidad convertido en fecha («1.1»), con el cuaderno en la zona `tz`.
 */
function baseRica(tz) {
  var w = mundo(), u = pestana(w, '_unidades').data[1], uid = u[0];
  var r = w.ejecutar(function (ctx) {
    var rej = ctx.getRejilla(uid), al = rej.alumnos[0].id;
    var obs = ctx.crearActividad(uid, { nombre: 'Observaciones', tipo: 'observacion', criterios: [] });
    var obsId = obs.actividadId || (obs.actividad && obs.actividad.actividadId);
    var items = JSON.parse(JSON.stringify(rej.items || {})), m = items[obsId] = {};
    rej.alumnos.forEach(function (a, i) { m[a.id] = 'Observación de ' + i + ': ' + 'trabaja bien, '.repeat(30); });
    for (var i = 0; i < 120; i++) m['al_extra' + i] = 'Texto largo ' + i + ' ' + 'ñáé€ '.repeat(90);
    ctx.guardarNotasUnidad(uid, items, rej.items || {});
    if (rej.actividades[0]) ctx.setComentarioCelda(uid, rej.actividades[0].actividadId, al, 'Comentario «cifrado» 😀');
    ctx.setComentarioCelda(uid, obsId, al, 'Otro comentario');
    return obsId;
  });
  if (r.error) throw new Error('baseRica: ' + r.error);
  var ss = ss0(w), notas = pestana(w, '_notas').data.filter(function (f) { return f && f[0] === uid; })[0];
  if (!notas || notas.length < 3 || String(notas[2]).charAt(0) !== '~') throw new Error('baseRica: el bloque no quedó troceado');
  ss.timeZone = tz;
  var acts = pestana(w, '_actividades').data;
  for (var i = 1; i < acts.length; i++) if (acts[i] && acts[i][1] === uid) { acts[i][14] = medianoche('2026-10-05', tz); break; }
  var uds = pestana(w, '_unidades').data;
  if (uds[2]) uds[2][2] = medianoche('2026-01-01', tz); // un «1.1» que Sheets convirtió en fecha
  w.gas.guardar();
  return { file: w.file, uid: uid, trozos: notas.length - 1 };
}

var tL = compararLecturas('lecturas de toda la base', null, null, { open: 0, perezoso: true });
var rica = baseRica('Europe/Madrid');
console.log('    (base rica: bloque de notas en ' + rica.trozos + ' celdas, observaciones y comentarios cifrados, fechas Date)');
compararLecturas('base rica (bloque troceado, cifrado, fechas)', rica.file, null, { open: 0, perezoso: true });
compararLecturas('base rica, cuaderno en Atlantic/Canary', baseRica('Atlantic/Canary').file, null, { open: 0, perezoso: true });
// getUnidadConClase = getEvaluacionCompleta + getRejilla (lo que pedía el cliente en dos llamadas).
(function () {
  var w = mundo(rica.file), u = pestana(w, '_unidades').data.slice(1).filter(function (f) { return f && f[0]; }), malos = 0;
  u.forEach(function (f) {
    var j = w.ejecutar(function (c) { return c.getUnidadConClase(f[1], f[0]); });
    var e = w.ejecutar(function (c) { return c.getEvaluacionCompleta(f[1]); }), g = w.ejecutar(function (c) { return c.getRejilla(f[0]); });
    if (j.error || diff(sinPerf(j.r.ev), sinPerf(e.r)) || diff(j.r.rejilla, sinPerf(g.r)) || j.open) malos++;
  });
  ok(!malos, 'getUnidadConClase = {getEvaluacionCompleta, getRejilla} en una llamada sin abrir (' + u.length + ' unidades)');
})();

console.log('  Respaldo de las lecturas:');
var ESEN = /^get(Rejilla|EvaluacionCompleta|UnidadConClase)\(/; // lo que se lee al abrir una clase y una unidad
compararLecturas('batch que lanza', rica.file, function (w) {
  batchQue(w, function (real, id, o) { throw new Error('Internal error encountered.'); });
}, { open: 1, perezoso: false, abrioPor: /sin batch/, solo: ESEN });
compararLecturas('al batch le falta _notas', rica.file, function (w) {
  batchQue(w, function (real, id, o) { var r = real(id, o); o.ranges.forEach(function (n, i) { if (/^_notas(!|$)/.test(n)) delete r.valueRanges[i].values; }); return r; });
}, { open: 1, perezoso: true, abrioPor: /_notas/, solo: ESEN });
compararLecturas('la relectura de fechas falla', rica.file, function (w) {
  batchQue(w, function (real, id, o) { if (o.dateTimeRenderOption === 'SERIAL_NUMBER') throw new Error('x'); return real(id, o); });
}, { open: 1, perezoso: false, abrioPor: /sin batch/, solo: ESEN });
compararLecturas('fecha CON hora en _clases (duda)', rica.file, function (w) {
  pestana(w, '_clases').data[1][3] = new Date(Date.parse('2025-09-01T08:15:00Z')); w.gas.guardar();
}, { open: 1, perezoso: true, abrioPor: /_clases/, solo: ESEN });
compararLecturas('otro dispositivo mueve filas de _notas entre las dos llamadas', rica.file, function (w) {
  batchQue(w, function (real, id, o) {
    var r = real(id, o);
    o.ranges.forEach(function (n, i) { var v = r.valueRanges[i].values; if (/^_notas!\d/.test(n) && v && v[0]) v[0][0] = 'u_otrafila'; });
    return r;
  });
}, { open: 1, perezoso: true, abrioPor: /_notas/, solo: new RegExp('\\(' + rica.uid + '\\)$') }); // la unidad con notas
compararLecturas('excepción imprevista en la vía perezosa', rica.file, null, {
  open: 1, perezoso: false, abrioPor: /imprevisto/, solo: ESEN,
  retocar: function (ctx) { ctx.hojaDeLectura_ = function () { throw new Error('fallo imprevisto'); }; } });
compararLecturas('marca de esquema desactualizada', rica.file, function (w) {
  w.gas.datos.props.user.esquemaOk = '1:' + w.id();
}, { open: 1, perezoso: false, solo: ESEN, uno: true });
compararLecturas('numeración de unidades pendiente (migración que escribe)', rica.file, function (w) {
  delete w.gas.datos.props.user.unidadesNumeradas;
}, { open: 1, perezoso: false, solo: /^getEvaluacionCompleta\(/, uno: true });
compararLecturas('cuaderno inexistente', rica.file, function (w) {
  var u = w.gas.datos.props.user, cfg = /ESQUEMA_VERSION:\s*(\d+)/.exec(fs.readFileSync(path.join(REPO, 'Config.gs'), 'utf8'))[1];
  u.cuadernoId = u.cuadernoIdMirror = 'ss_noexiste'; u.esquemaOk = cfg + ':ss_noexiste';
}, { open: 2, error: true, solo: ESEN });
compararLecturas('el cuaderno no abre cuando hace falta (relanza sin repetir)', rica.file, function (w) {
  batchQue(w, function (real, id, o) { var r = real(id, o); o.ranges.forEach(function (n, i) { if (/^_notas(!|$)/.test(n)) delete r.valueRanges[i].values; }); return r; });
  var S = w.gas.globals.SpreadsheetApp;
  S.openById = function () { w.gas.contadores.openById++; throw new Error('Servicio no disponible'); };
}, { open: 2, error: true, solo: /^getRejilla\(/ });
// Ninguna escritura sale de la vía perezosa: se corta ANTES de escribir.
(function () {
  var w = mundo(rica.file), antes = hojas(w);
  var r = w.ejecutar(function (ctx) {
    var pz = ctx.cuadernoPerezoso_(), V = ctx.leerBatchHojas_(pz.id, ['_notas'], {}), out = [];
    pz.servir(V, { _notas: 2 });
    var intenta = function (f) { try { f(); out.push('escribió'); } catch (e) { out.push(e.escrituraPerezosa ? 'cortada' : 'otro: ' + e); } };
    intenta(function () { pz.ss.getSheetByName('_notas').getRange(2, 2).setValue('x'); });
    intenta(function () { pz.ss.getSheetByName('_notas').appendRow(['a', 'b']); });
    intenta(function () { pz.ss.getSheetByName('_asistencia').getRange(1, 1).setValue('x'); }); // no vino: hoja de verdad, protegida
    intenta(function () { pz.ss.insertSheet('nueva'); });
    return out;
  });
  ok(!r.error && r.r.every(function (x) { return x === 'cortada'; }) && !diff(hojas(w), antes),
    'modo lectura: setValue, appendRow, escribir en una hoja abierta de verdad e insertSheet se cortan sin escribir (' + (r.r || r.error) + ')');
})();

// Guardado intacto tras abrir clase y unidad por la vía perezosa.
function abrirYGuardar(siempre) {
  return function (ctx) {
    if (siempre) SIEMPRE_L(ctx);
    var u = ctx.getUnidadConClase(ev0, rica.uid), rej = u.rejilla, al = rej.alumnos[0].id, act = rej.actividades[0].actividadId;
    var items = JSON.parse(JSON.stringify(rej.items || {}));
    (items[act] = items[act] || {})[al] = 3;
    return { n: ctx.guardarNotasUnidad(rica.uid, items, rej.items || {}),
      c: ctx.setComentarioCelda(rica.uid, act, al, 'Nuevo comentario'),
      a: ctx.setAsistencia(ev0, '2026-11-16', al, 'R') };
  };
}
var GR1 = mundo(rica.file), ev0 = pestana(GR1, '_unidades').data.filter(function (f) { return f && f[0] === rica.uid; })[0][1];
var GR2 = mundo(rica.file), ga1 = GR1.ejecutar(abrirYGuardar(true)), ga2 = GR2.ejecutar(abrirYGuardar(false));
ok(!ga1.error && !ga2.error && JSON.stringify(ga1.r) === JSON.stringify(ga2.r) && !diff(hojas(GR2), hojas(GR1)),
  'guardar notas, comentario y asistencia tras abrir por la vía perezosa (misma ejecución): mismas respuestas y hoja IDÉNTICA' +
  (ga1.error || ga2.error ? ' (' + (ga1.error || ga2.error) + ')' : ''));
ok(ga2.open === 1, '  y solo el guardado abre la hoja (openById ' + ga2.open + ')');
var GR3 = mundo(rica.file), GR4 = mundo(rica.file);
GR3.ejecutar(function (c) { SIEMPRE_L(c); return c.getRejilla(rica.uid); }); GR4.ejecutar(function (c) { return c.getRejilla(rica.uid); });
var g3 = GR3.ejecutar(function (c) { var g = abrirYGuardar(true); return g(c); }), g4 = GR4.ejecutar(function (c) { var g = abrirYGuardar(true); return g(c); });
ok(!g3.error && !g4.error && !diff(hojas(GR4), hojas(GR3)), 'en ejecuciones aparte, la hoja tras guardar también es idéntica');

// VOLUMEN: un cuaderno de varios cursos (80 unidades × 30 alumnos/as × 15 columnas, algunas
// troceadas): abrir UNA unidad no debe traerse los bloques de todas.
function baseMuchasUnidades() {
  var w = mundo(), e = pestana(w, '_evaluaciones').data[1][0];
  var r = w.ejecutar(function (ctx) {
    var cl = ctx.getEvaluacionCompleta(e).clase;
    for (var u = 0; u < 79; u++) ctx.crearUnidad(e, 'Unidad ' + (u + 2));
    return cl.alumnos.map(function (a) { return a.id; });
  });
  if (r.error) throw new Error('baseMuchasUnidades: ' + r.error);
  var als = r.r;
  while (als.length < 30) als.push('al_' + als.length); // notas de 30 (las de más, como si fueran bajas)
  var uds = pestana(w, '_unidades').data.slice(1).filter(function (f) { return f && f[0] && f[1] === e; }).map(function (f) { return f[0]; });
  var r2 = w.ejecutar(function (ctx) {
    uds.forEach(function (uid, k) {
      var acts = ctx.crearActividades(uid, Array.from({ length: 15 }, function (_, j) { return { nombre: 'Act ' + j, tipo: 'items', numItems: 4, criterios: [] }; }));
      var items = {};
      acts.forEach(function (a, j) {
        var m = items[a.actividadId] = {};
        als.forEach(function (id, n) { m[id] = (j < 4 && k % 20 === 0) ? 'Observación larga ' + n + ' ' + 'texto '.repeat(78) : (n + j) % 5; });
      });
      ctx.guardarNotasUnidad(uid, items, {});
      ctx.setComentarioCelda(uid, acts[1].actividadId, als[0], 'Comentario de la unidad ' + k);
    });
  });
  if (r2.error) throw new Error('baseMuchasUnidades: ' + r2.error);
  w.gas.guardar();
  var trozadas = pestana(w, '_notas').data.filter(function (f) { return f && String(f[2] || '').charAt(0) === '~'; }).length;
  return { file: w.file, uid: uds[40], e: e, n: uds.length, trozadas: trozadas,
    notas: JSON.stringify(pestana(w, '_notas').data).length };
}
var mu = baseMuchasUnidades();
console.log('    (base con ' + mu.n + ' unidades, ' + mu.trozadas + ' bloques troceados, _notas = ' + mu.notas + ' caracteres)');
compararLecturas('80 unidades: abrir clase y unidad', mu.file, null, { open: 0, perezoso: true, solo: ESEN });
(function () {
  var w = mundo(mu.file), V = w.gas.globals.Sheets.Spreadsheets.Values, real = V.batchGet, chars = 0;
  var porRango = {};
  V.batchGet = function (id, o) {
    var r = real(id, o);
    chars += JSON.stringify(r).length;
    (r.valueRanges || []).forEach(function (vr, i) {
      var k = o.ranges[i].replace(/!\d+:\d+$/, '!filas') + (o.dateTimeRenderOption === 'SERIAL_NUMBER' ? ' (2ª)' : '');
      porRango[k] = (porRango[k] || 0) + JSON.stringify(vr.values || []).length;
    });
    return r;
  };
  var medir = function (f) { chars = 0; var x = w.ejecutar(f); return { c: chars, open: x.open, error: x.error }; };
  var rj = medir(function (c) { return c.getRejilla(mu.uid); }), pr = porRango;
  porRango = {};
  var ev = medir(function (c) { return c.getEvaluacionCompleta(mu.e); });
  var uc = medir(function (c) { return c.getUnidadConClase(mu.e, mu.uid); });
  console.log('    batch (caracteres devueltos): getRejilla ' + rj.c + ' · getEvaluacionCompleta ' + ev.c + ' · getUnidadConClase ' + uc.c +
    ' (pestaña _notas entera: ' + mu.notas + ')');
  console.log('    getRejilla por rango: ' + Object.keys(pr).sort(function (a, b) { return pr[b] - pr[a]; })
    .map(function (k) { return k + ' ' + pr[k]; }).join(' · '));
  var deNotas = Object.keys(pr).filter(function (k) { return /^_notas/.test(k); }).reduce(function (m, k) { return m + pr[k]; }, 0);
  ok(!rj.error && !rj.open && deNotas < mu.notas / 4, 'abrir UNA unidad trae de _notas solo sus ids y su fila (0 openById): ' +
    (rj.error || '') + deNotas + ' caracteres frente a ' + mu.notas + ' de _notas');
})();

// ── e) En paralelo (UrlFetchApp.fetchAll contra la API REST de Sheets) ───────────────────
console.log('e) En paralelo (fetchAll a la API REST)');
// La API REST responde EXACTAMENTE lo mismo que el servicio avanzado (todas las pestañas, ambos
// formatos de fecha) y sheetsEnParalelo_ lo devuelve tal cual, con la zona horaria.
(function () {
  [null, baseConFechas('Atlantic/Canary'), rica.file].forEach(function (b, k) {
    var w = mundo(b), nombres = ss0(w).sheets.map(function (x) { return x.name; });
    var r = w.ejecutar(function (ctx) {
      var id = ctx.propUsuario_('cuadernoId'), out = [];
      ['FORMATTED_STRING', 'SERIAL_NUMBER'].forEach(function (f) {
        var adv = ctx.Sheets.Spreadsheets.Values.batchGet(id, { ranges: nombres, valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: f });
        var par = ctx.sheetsEnParalelo_(id, [{ ranges: nombres, fechas: f }, { zona: true }]);
        out.push(JSON.stringify(adv) === JSON.stringify(par && par[0]) && par[1] === ctx.Sheets.Spreadsheets.get(id, {}).properties.timeZone);
      });
      // URL de más de 2 KB: no se intenta (null → en serie).
      var largo = ctx.sheetsEnParalelo_(id, [{ ranges: Array.from({ length: 200 }, function (_, i) { return '_notas!' + (i + 2) + ':' + (i + 2); }), fechas: 'SERIAL_NUMBER' }]);
      out.push(largo === null);
      return out;
    });
    ok(!r.error && r.r.every(Boolean), 'base ' + k + ': REST = servicio avanzado (' + nombres.length + ' pestañas, FORMATTED_STRING y SERIAL_NUMBER, y zona) y URL larga → null' + (r.error ? ' (' + r.error + ')' : ' ' + r.r));
  });
})();

/** Varios arranques seguidos en el MISMO mundo frente al de siempre en otra copia: estado idéntico y viajes. */
function arranquesSeguidos(nombre, base, prep, cuantos, entre) {
  var B = mundo(base), A = mundo(base), res = [];
  [A, B].forEach(function (w) { if (prep) prep(w); });
  for (var i = 0; i < cuantos; i++) {
    if (entre && entre[i]) [A, B].forEach(function (w) { entre[i](w); });
    var n = A.ejecutar(NORMAL), p = B.ejecutar(PEREZOSO), d = p.r && n.r ? diff(sinPerf(p.r), sinPerf(n.r)) : (p.error || n.error);
    var pf = (p.r && p.r._perf) || {};
    ok(!d && !p.error && pf.viajes === p.viajes, nombre + ' #' + (i + 1) + ': estado IDÉNTICO al de siempre · ' + p.viajes + ' viajes (batchGet ' + p.batch +
      ', get ' + p.get + ', fetchAll ' + p.fa + ' con ' + p.rest + ' REST), openById ' + p.open + ' · _perf ' + pf.viajes + '/' + (pf.paralelo || 0) + (d ? ' — ' + d : ''));
    res.push({ p: p, n: n, B: B });
  }
  var dh = diff(hojas(B), hojas(A));
  ok(!dh, nombre + ': la hoja queda IGUAL' + (dh ? ' — ' + dh : ''));
  return res;
}
var antesPar = { viajes: 0 };
['Europe/Madrid', 'Atlantic/Canary'].forEach(function (tz) {
  var r = arranquesSeguidos('fechas Date (' + tz + ')', baseConFechas(tz), null, 3);
  ok(r[0].p.viajes === 2 && r[1].p.viajes === 1 && r[1].p.fa === 1 && r[1].p.rest === 3 && !r[1].p.get && !r[1].p.batch && r[2].p.viajes === 1,
    tz + ': 1er arranque 2 viajes (batch + fechas con la zona en paralelo); 2º y 3º, 1 solo viaje (3 peticiones en paralelo) y ningún get de zona en serie');
});
arranquesSeguidos('base sin fechas', null, null, 2).forEach(function (x, i) {
  ok(x.p.viajes === 1 && !x.p.fa, 'base sin fechas #' + (i + 1) + ': 1 viaje por el servicio avanzado, como hoy (sin fetchAll)');
});
// El profe cambia la zona horaria de su hoja ENTRE arranques: en Sheets las fechas son días
// (no instantes), así que getValues da la medianoche en la zona NUEVA. La zona nunca se guarda:
// se pide en cada arranque (en paralelo), así que sale bien a la primera.
function cambiarZona(tz) {
  return function (w) {
    var ss = ss0(w), viejo = ss.timeZone;
    ss.sheets.forEach(function (sh) {
      (sh.data || []).forEach(function (f) {
        (f || []).forEach(function (v, j) {
          if (Object.prototype.toString.call(v) === '[object Date]') {
            var dia = new Intl.DateTimeFormat('en-CA', { timeZone: viejo, year: 'numeric', month: '2-digit', day: '2-digit' }).format(v);
            f[j] = medianoche(dia, tz);
          }
        });
      });
    });
    ss.timeZone = tz; w.gas.guardar();
  };
}
var rz = arranquesSeguidos('zona horaria cambiada (Madrid → Tokio → Canarias)', baseConFechas('Europe/Madrid'), null, 4,
  { 2: cambiarZona('Asia/Tokyo'), 3: cambiarZona('Atlantic/Canary') });
ok(rz[2].p.viajes === 1 && rz[3].p.viajes === 1 && !rz[2].p.open && !rz[3].p.open,
  'tras cambiar la zona, 1 viaje y 0 openById (la zona llega fresca en el mismo fetchAll)');
var calT = rz[2].p.r.planner.calendario, calC = rz[3].p.r.planner.calendario;
console.log('    calendario en Tokio: ' + calT.inicio + '…' + calT.fin + ' · en Canarias: ' + calC.inicio + '…' + calC.fin + ' (iguales que el camino de siempre)');

// fetchAll que falla (de varias formas): vuelta al servicio avanzado en serie, como hoy.
/** Sustituye la respuesta de las peticiones a la API REST de Sheets (el resto de fetchAll, tal cual). */
function restQue(w, fn) {
  var U = w.gas.globals.UrlFetchApp, f = U.fetchAll;
  U.fetchAll = function (rs) {
    var es = function (q) { return /^https:\/\/sheets\.googleapis\.com\//.test(q.url || q); };
    if (!rs.some(es)) return f(rs);
    return fn(f, rs);
  };
}
function http(code, txt) { return { getResponseCode: function () { return code; }, getContentText: function () { return txt; } }; }
var FALLOS = {
  'fetchAll lanza (sin permiso de conexión externa)': function (w) { restQue(w, function () { throw new Error('No tienes permiso para llamar a UrlFetchApp.fetchAll.'); }); },
  'la API REST responde 500': function (w) { restQue(w, function (f, rs) { return f(rs).map(function () { return http(500, '{}'); }); }); },
  'solo la zona responde 403': function (w) { restQue(w, function (f, rs) { return f(rs).map(function (r, i) { return /fields=/.test(rs[i].url) ? http(403, '{}') : r; }); }); },
  'respuesta incompleta (falta un rango)': function (w) { restQue(w, function (f, rs) { return f(rs).map(function (r) { var j = JSON.parse(r.getContentText()); if (j.valueRanges) j.valueRanges.pop(); return http(200, JSON.stringify(j)); }); }); },
  'JSON roto': function (w) { restQue(w, function (f, rs) { return f(rs).map(function () { return http(200, '<html>'); }); }); },
  'token no válido (401)': function (w) { w.gas.globals.ScriptApp.getOAuthToken = function () { return 'otro'; }; }
};
Object.keys(FALLOS).forEach(function (k) {
  // 1er arranque normal (pone la marca); el 2º y el 3º ya intentan el paralelo, que falla.
  var r = arranquesSeguidos('arranque, ' + k, baseConFechas('Europe/Madrid'), null, 3, { 1: FALLOS[k] });
  ok(r[1].p.batch === 2 && r[1].p.get === 1 && r[1].p.fa <= 1 && r[2].p.batch === 2 && !r[1].p.open,
    '  ' + k + ': vuelve a lo de hoy (2 batchGet + 1 get en serie, tras UN intento fallido: fetchAll ' + r[1].p.fa + ') sin abrir la hoja');
  compararLecturas('lecturas, ' + k, rica.file, FALLOS[k], { open: 0, perezoso: true, solo: ESEN });
});
// Lecturas de las bases con fechas: el get de zona en serie desaparece.
var tR = compararLecturas('lecturas en paralelo (base rica, Canarias)', baseRica('Atlantic/Canary').file, null, { open: 0, perezoso: true });
ok(tR.get === 0 && tR.fa > 0, 'lecturas con fechas: ' + tR.get + ' get en serie (la zona va en paralelo con la relectura: ' + tR.fa + ' fetchAll)');

// ── f) unidad incrustada en doGet ───────────────────────────────────────────────────
console.log('f) Unidad incrustada en doGet');
(function () {
  function pagina(w, param, retocar) {
    var j = w.ejecutar(function (c) { return c.doGet({ parameter: param }).getContent(); }, retocar);
    var m = j.r && /window\.__UNIDAD__ = (.*);\n/.exec(j.r), a = j.r && /window\.__ARRANQUE__ = (.*);\n/.exec(j.r);
    j.unidad = m ? JSON.parse(m[1]) : undefined;
    j.arranque = a ? JSON.parse(a[1]) : undefined;
    return j;
  }
  var w, u;
  [['base de la maqueta', DB], ['base rica', rica.file]].forEach(function (b) {
    w = mundo(b[1]); u = pestana(w, '_unidades').data.slice(1).filter(function (f) { return f && f[0]; });
    w.ejecutar(PEREZOSO); // marcas del primer arranque, como en producción
    var malos = [], abre = 0;
    u.forEach(function (f) {
      var d = pagina(w, { v: 'unidad', id: f[0], eid: f[1] });
      var g = w.ejecutar(function (c) { return c.getUnidadConClase(f[1], f[0]); });
      var inc = d.unidad && d.unidad.r, dd = d.error ? d.error : !inc ? 'sin unidad' :
        (d.unidad.id !== f[0] || d.unidad.eid !== f[1]) ? 'ids' : diff(sinPerf(inc), sinPerf(g.r));
      if (dd || !inc._perf || !inc._perf.perezoso) malos.push(f[0] + ': ' + (dd || 'sin _perf perezoso'));
      abre += d.open;
    });
    ok(!malos.length, b[0] + ': doGet con v=unidad incrusta lo MISMO que getUnidadConClase (' + u.length + ' unidades)' + (malos.length ? ' — ' + malos[0] : ''));
    ok(!abre, b[0] + ': doGet con unidad, openById ' + abre);
  });
  var sin = pagina(w, {}), ev = pagina(w, { v: 'evaluacion', id: u[0][1] }), con = pagina(w, { v: 'unidad', id: u[0][0], eid: u[0][1] });
  console.log('    viajes a Sheets de doGet: sin vista ' + sin.viajes + ' · v=evaluacion ' + ev.viajes + ' · v=unidad ' + con.viajes);
  ok(sin.unidad === null && ev.unidad === null && sin.viajes === ev.viajes && con.viajes > sin.viajes,
    'sin unidad en la URL: __UNIDAD__ null y ni un viaje más (' + sin.viajes + ')');
  ok(!diff(sinPerf(con.arranque), sinPerf(sin.arranque)), 'el estado incrustado es el mismo con o sin unidad');
  var falta = pagina(w, { v: 'unidad', id: u[0][0] });
  ok(falta.unidad === null, 'URL de unidad sin eid: __UNIDAD__ null (el cliente la pide)');
  var fuera = pagina(w, { v: 'unidad', id: 'unidad_no_existe', eid: u[0][1] });
  var gf = w.ejecutar(function (c) { return c.getUnidadConClase(u[0][1], 'unidad_no_existe'); });
  ok(!fuera.error && fuera.arranque && fuera.arranque.usuario &&
    (gf.error ? fuera.unidad === null : !diff(sinPerf(fuera.unidad.r), sinPerf(gf.r))),
    'unidad inexistente: ' + (gf.error ? 'getUnidadConClase lanza («' + gf.error.slice(0, 50) + '») → __UNIDAD__ null' : 'lo mismo que getUnidadConClase') + ' y el estado intacto');
  var exc = pagina(w, { v: 'unidad', id: u[0][0], eid: u[0][1] }, function (c) {
    c.getUnidadConClase = function () { throw new Error('fallo simulado'); };
  });
  ok(!exc.error && exc.unidad === null && !diff(sinPerf(exc.arranque), sinPerf(sin.arranque)),
    'excepción al calcular la unidad: __UNIDAD__ null y el estado incrustado intacto');
  // Coste en el servidor: tiempo de doGet con y sin unidad (emulador, 20 repeticiones).
  function ms(param) {
    var t = Date.now();
    for (var i = 0; i < 20; i++) pagina(w, param);
    return (Date.now() - t) / 20;
  }
  console.log('    doGet (emulador, media de 20): sin unidad ' + ms({}).toFixed(1) + ' ms · con unidad ' +
    ms({ v: 'unidad', id: u[0][0], eid: u[0][1] }).toFixed(1) + ' ms');
})();

console.log('Resumen lecturas: ' + tL.n + ' llamadas de la base · perezosa ' + tL.open + ' openById + ' + tL.batch + ' batchGet + ' + tL.get +
  ' get + ' + tL.fa + ' fetchAll = ' + tL.viajes + ' viajes · siempre ' + tL.openS + ' openById');
console.log('Resumen: arranque de siempre ' + r0.n.open + ' openById + ' + r0.n.batch + ' batchGet + ' + r0.n.get +
  ' get · perezoso ' + r0.p.open + ' openById + ' + r0.p.batch + ' batchGet + ' + r0.p.get + ' get');
fs.rmSync(TMP, { recursive: true, force: true });
