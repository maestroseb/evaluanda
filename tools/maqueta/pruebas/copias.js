// Copias de seguridad y cambio de cuaderno (sin servidor ni Playwright): node pruebas/copias.js
// Cada «ejecución» en un contexto nuevo, como Apps Script, y con un reloj que avanza a mano. El emulador
// responde como el permiso 'drive.file': de lo que no se creó con la API de Drive, «no encontrado».
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os');
var REPO = process.env.REPO || path.resolve(__dirname, '..', '..', '..'), crearGas = require('../gas');
function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }
var SCRIPTS = fs.readdirSync(REPO).filter(function (f) { return /\.gs$/.test(f); }).sort().map(function (f) {
  return new vm.Script(fs.readFileSync(path.join(REPO, f), 'utf8'), { filename: f });
});
var TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'copias-')), H = 3600000, reloj;
class Reloj extends Date {
  constructor() { if (arguments.length) super(...arguments); else super(reloj); }
  static now() { return reloj; }
  static [Symbol.hasInstance](x) { return x instanceof Date; }
}
function mundo(n, vacio) {
  reloj = Date.parse('2026-11-02T08:00:00Z');
  var ref, gas = crearGas({ repo: REPO, db: path.join(TMP, n + '.json'), global: function () { return ref; } }), M = {
    st: gas.datos, props: function () { return gas.datos.props.user; },
    ej: function (fn, retocar) { // una ejecución
      ref = vm.createContext(Object.assign({}, gas.globals, { Date: Reloj }));
      ref.Utilities = Object.assign(Object.create(gas.globals.Utilities), { sleep: function () {} });
      SCRIPTS.forEach(function (s) { s.runInContext(ref); });
      if (retocar) retocar(ref);
      try { return { r: fn(ref) }; } catch (e) { return { error: String(e && e.message || e) }; }
    },
    vivas: function () { return Object.keys(M.st.drive || {}).filter(function (id) { return M.st.ss[id] && !M.st.drive[id].trashed && !/Recuperación/.test(M.st.ss[id].name); }); },
    lista: function () { return JSON.parse(M.props().respaldos || '[]').map(function (c) { return c.id; }); },
    dia: function (retocar) { reloj += 24 * H; return M.ej(function (c) { return c.respaldoAutomatico(); }, retocar); }
  };
  if (!vacio) M.ej(function (c) { c.crearDatosEjemplo(); return c.getEstadoInicial(); });
  return M;
}
/** Cambia un método de un servicio en esta ejecución. */
function cambiar(c, ruta, fn) {
  var p = ruta.split('.'), ult = p.pop(), o = p.reduce(function (x, k) { return x[k]; }, c), antes = o[ult];
  o[ult] = function () { return fn.call(o, antes, arguments); };
  return function () { o[ult] = antes; };
}
function lanza(msg) { return function () { throw new Error(msg); }; }
function datos(ss) { return JSON.stringify(ss.sheets.map(function (s) { return [s.name, s.data]; })); }

// 1) Un mes: 7 vivas, todas en la carpeta e iguales al cuaderno
var m = mundo('mes');
for (var i = 0; i < 30; i++) m.dia();
var car = m.props().carpetaRespaldos, cuad = m.props().cuadernoId;
ok(m.vivas().length === 7 && m.vivas().every(function (id) { return m.st.drive[id].parents[0] === car; }), '30 días: 7 copias vivas, todas en la carpeta');
ok(m.lista().length === 7 && JSON.stringify(m.lista().slice().sort()) === JSON.stringify(m.vivas().sort()), 'la lista para restaurar son esas 7');
ok(datos(m.st.ss[m.lista()[0]]) === datos(m.st.ss[cuad]), 'la copia tiene las mismas pestañas y datos');
ok(Object.keys(m.st.ss).length === 32, 'nada más suelto (salvo el archivo de recuperación)');
var n0 = m.vivas().length; m.ej(function (c) { return c.respaldoAutomatico(); });
ok(m.lista().length === 7 && n0 === 7, 'el mismo día no se repite');

// 2) Fallos: nada a medias, reintento a la hora y aviso a los días
var quita, r;
m.dia(function (c) { quita = cambiar(c, 'SpreadsheetApp.openById', function (a, x) { if (x[0] !== cuad) throw new Error('Service timed out'); return a.apply(null, x); }); }); quita();
ok(m.vivas().length === 7 && !m.props().respaldoCurso && m.props().respaldoFallo, 'si falla a medias, el archivo se retira');
m.ej(function (c) { c.respaldoAutomatico(); }); ok(m.vivas().length === 7 && m.props().respaldoFallo, 'no se reintenta en cada apertura');
m.dia(); // racha limpia
reloj += 14 * 24 * H; // vacaciones
var d = [0, 1, 2, 3].map(function () { var r = m.dia(function (c) { quita = cambiar(c, 'Drive.Files.create', lanza('Internal error')); }).r; quita(); return r; });
ok(!d[0] && !d[1] && !d[2], 'los primeros días no avisa, tampoco tras unas vacaciones'); ok(d[3] === 3, 'tras varios días sin copia, avisa (' + d + ')');
m.dia(); ok(!m.props().respaldoFallo && m.vivas().length === 7, 'y se recupera sola');
quita = null; var carp = Object.keys(m.st.drive).filter(function (x) { return /^dir_/.test(x); }).length;
m.dia(function (c) { quita = cambiar(c, 'Drive.Files.get', lanza('Internal error')); }); quita();
ok(Object.keys(m.st.drive).filter(function (x) { return /^dir_/.test(x); }).length === carp, 'un fallo pasajero no crea otra carpeta');

// 3) Ejecución cortada y dos a la vez
reloj += 24 * H;
var cortada = m.ej(function (c) { return c.Drive.Files.create({ name: 'a medias', mimeType: 'application/vnd.google-apps.spreadsheet', parents: [car] }).id; }).r;
m.props().respaldoCurso = JSON.stringify({ t: reloj, id: cortada });
ok(m.ej(function (c) { return c.copiaDeSeguridadAhora(); }).r.enCurso && /Ya se está haciendo/.test(m.ej(function (c) { return c.restaurarRespaldo(m.lista()[0]); }).error), 'con una copia en marcha, no empieza otra');
reloj += 2 * H; m.ej(function (c) { c.respaldoAutomatico(); });
ok(m.st.drive[cortada].trashed && m.vivas().length === 7 && m.lista().indexOf(cortada) < 0, 'la que se cortó se retira en la siguiente');

var avisos = [];
for (i = 0; i < 5; i++) avisos.push(m.dia(function (c) { // el corte no pasa por el catch: queda respaldoCurso
  m.props().respaldoCurso = JSON.stringify({ t: reloj - 2 * H }); quita = cambiar(c, 'Drive.Files.create', lanza('x'));
}).r), quita();
ok(avisos[4] >= 3, 'si siempre se corta, también avisa (' + avisos + ')'); m.dia();
var q3; m.dia(function (c) {
  quita = cambiar(c, 'SpreadsheetApp.openById', function (a, x) { if (x[0] !== cuad) throw new Error('timeout'); return a.apply(null, x); });
  q3 = cambiar(c, 'Drive.Files.update', lanza('Internal error'));
}); quita(); q3();
ok(m.vivas().length === 8, 'si tampoco se deja tirar…'); m.dia(); ok(m.vivas().length === 7, '…se retira en la siguiente');

// 4) Las de antes (ss.copy): la app no las ve; salen de la lista sin quedarse pendientes para siempre
var v = mundo('viejas'), viejas = [];
v.ej(function (c) { for (var i = 0; i < 7; i++) viejas.push(c.SpreadsheetApp.create('Evaluanda — Cuaderno — Copia ' + i).getId()); });
v.props().respaldos = JSON.stringify(viejas.map(function (id, i) { return { id: id, fecha: '2026-10-0' + (7 - i) + ' 10:00' }; }));
for (i = 0; i < 9; i++) v.dia();
ok(v.vivas().length === 7 && v.lista().every(function (id) { return viejas.indexOf(id) < 0; }) && JSON.parse(v.props().respaldosPend).length === 0, 'las copias antiguas dejan sitio a las nuevas');

// 5) Restaurar
var nota = function (c) { return c.abrirCuaderno_().getSheetByName('_clases').getDataRange().getValues().length; }, filas = v.ej(nota).r, r5 = v.lista()[6];
v.ej(function (c) { c.abrirCuaderno_().getSheetByName('_clases').appendRow(['x', 'Otra']); });
ok(v.ej(nota).r === filas + 1 && v.ej(function (c) { return c.restaurarRespaldo(r5); }).r.ok && v.ej(nota).r === filas, 'restaurar la más antigua recupera sus datos');
ok(v.lista().length === 8 && !v.st.drive[r5].trashed, 'y restaurar no retira ninguna copia, tampoco la elegida');
var hoja = function (n) { return v.st.ss[v.props().cuadernoId].sheets.filter(function (s) { return s.name === n; })[0]; };
v.ej(function (c) { var s = c.abrirCuaderno_().getSheetByName('_asistencia'); for (var i = 0; i < 60; i++) s.appendRow(['e' + i]); });
var conAsis = v.ej(function (c) { return c.copiaDeSeguridadAhora(); }).r.id;
v.ej(function (c) { var s = c.abrirCuaderno_().getSheetByName('_asistencia'); s.deleteRows(12, s.getMaxRows() - 11); });
r = v.ej(function (c) { return c.restaurarRespaldo(conAsis); });
ok(!r.error && hoja('_asistencia').data.filter(function (f) { return f && /^e\d/.test(f[0]); }).length === 60, 'restaurar más filas de las que caben amplía la hoja');
v.dia(); ok(v.lista().length === 7, 'la copia siguiente vuelve a dejar 7');

// 6) Un fallo pasajero al abrir el cuaderno NO lo cambia por una copia
var suyo = v.props().cuadernoId;
function abre(retocar) { return v.ej(function (c) { return c.abrirCuaderno_().getId(); }, retocar); }
var no = function (c) { quita = cambiar(c, 'SpreadsheetApp.openById', function (a, x) { if (x[0] === suyo) throw new Error('Service Spreadsheets failed'); return a.apply(null, x); }); };
r = abre(no); quita();
ok(/No pudimos abrir/.test(r.error) && v.props().cuadernoId === suyo && abre().r === suyo, 'fallo pasajero: avisa y conserva el cuaderno');
var q2; r = abre(function (c) { no(c); q2 = cambiar(c, 'Sheets.Spreadsheets.get', lanza('The service is currently unavailable')); }); quita(); q2();
ok(/No pudimos abrir/.test(r.error) && v.props().cuadernoId === suyo, 'y también si Sheets tampoco responde');

v.st.ss[suyo].name = 'Evaluanda — Cuaderno — Copia 2026-10-01 10:00'; v.dia();
ok(v.st.ss[suyo].name === 'Evaluanda — Cuaderno', 'el cuaderno en uso no se queda con nombre de copia');

// 7) Si de verdad ya no existe, se adopta la última copia; y el anterior se puede recuperar
var guardado = v.st.ss[suyo], ult = v.lista()[0]; delete v.st.ss[suyo];
r = abre(function (c) { quita = cambiar(c, 'SpreadsheetApp.openById', function (a, x) { if (x[0] === ult) throw new Error('Service failed'); return a.apply(null, x); }); }); quita();
ok(/última copia/.test(r.error) && !v.props().cuadernoId, 'si la última copia falla un momento, no se conforma con otra más vieja');
r = abre(function (c) { quita = cambiar(c, 'Sheets.Spreadsheets.get', lanza('unavailable')); c.Datos.asegurarEsquema_ = lanza('timeout'); }); quita();
ok(r.error && v.lista()[0] === ult, 'si se corta al adoptarla, sigue en la lista');
v.st.drive[ult].trashed = true;
ok(abre().r === ult && v.props().cuadernoIdHuerfano === suyo, 'cuaderno borrado: sigue con la última copia');
ok(v.st.drive[ult].parents[0] === 'root' && !v.st.drive[ult].trashed && v.lista().indexOf(ult) < 0, 'que sale de la carpeta y de la lista de copias');
ok(v.ej(function (c) { return c.listarRespaldos(); }).r.anterior === null, 'sin cuaderno anterior que abra, no se ofrece');
v.st.ss[suyo] = guardado;
var l = v.ej(function (c) { return c.listarRespaldos(); }).r;
ok(l.anterior && l.anterior.id === suyo && /^\d{4}-\d\d-\d\d$/.test(l.anterior.desde), 'si existe, se ofrece con su fecha');
v.ej(function (c) { return c.revincularCuaderno(suyo); });
ok(abre().r === suyo && v.ej(function (c) { return c.listarRespaldos(); }).r.anterior.id === ult, 'se vuelve a él, y se puede deshacer');
ok(v.ej(function (c) { return c.listarRespaldos(); }).r.anterior.desde === '', 'y ya no dice que la app no pudo abrirlo');
var deLista = v.lista()[3]; v.ej(function (c) { return c.revincularCuaderno(deLista); });
for (i = 0; i < 9; i++) v.dia();
ok(abre().r === deLista && !v.st.drive[deLista].trashed && v.lista().indexOf(deLista) < 0, 'una copia revinculada a mano nunca se poda');
fs.rmSync(TMP, { recursive: true });

// 6) Altas: cortadas a medias no pierden el cuaderno ni crean otro, y no se copia un cuaderno vacío
function arranca(w, retocar) { return w.ej(function (c) { return c.getEstadoInicial(); }, retocar); }
var CORTES = {
  'creando pestañas': function (c) { var n = 0, f = c.Datos.inicializarEsquema_; c.Datos.inicializarEsquema_ = function (ss) {
    var ins = ss.insertSheet; ss.insertSheet = function () { if (++n > 9) throw new Error('corte'); return ins.apply(ss, arguments); }; return f(ss); }; },
  'antes de crear ninguna': function (c) { c.Datos.inicializarEsquema_ = lanza('corte'); },
  'al terminar el esquema': function (c) { var f = c.Datos.inicializarEsquema_; c.Datos.inicializarEsquema_ = function (ss) { f(ss); throw new Error('corte'); }; }
};
Object.keys(CORTES).forEach(function (k, i) {
  var a = mundo('alta' + i, true), t = a.ej(function (c) { return c.abrirCuaderno_().getId(); }, CORTES[k]), e = arranca(a), ids = Object.keys(a.st.ss);
  var hojas = ids.length === 1 && a.st.ss[ids[0]].sheets.map(function (s) { return s.name; });
  ok(t.error && !e.error && hojas && a.ej(function (c) { return Object.keys(c.ESQUEMA); }).r.every(function (h) { return hojas.indexOf(h) >= 0; }),
    'alta cortada ' + k + ': sigue con el mismo cuaderno, completo' + (e.error ? ' (' + e.error + ')' : ''));
});
var nv = mundo('nuevo', true), e1 = arranca(nv);
ok(!e1.error && e1.r.ultimoRespaldo === reloj, 'recién llegado: el cliente no pide copia');
reloj += H; nv.ej(function (c) { c.respaldoAutomatico(); }); ok(!nv.vivas().length, 'ni se copia el cuaderno vacío');
nv.dia(); ok(nv.vivas().length === 1, 'al día siguiente ya se copia');
var suya = nv.props().cuadernoId; delete nv.props().cuadernoId; delete nv.props().cuadernoIdMirror;
nv.props().respaldos = '[]';
ok(!arranca(nv).error && nv.props().cuadernoId === suya && nv.props().cuadernoIdMirror === suya, 'quien quedó bloqueado por un alta cortada vuelve a entrar');
