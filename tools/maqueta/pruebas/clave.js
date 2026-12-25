// Clave de cifrado y archivo de recuperación (sin servidor ni Playwright): node pruebas/clave.js
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os');
var REPO = process.env.REPO || path.resolve(__dirname, '..', '..', '..'), crearGas = require('../gas');
function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }
var SCRIPTS = fs.readdirSync(REPO).filter(function (f) { return /\.gs$/.test(f); }).sort().map(function (f) {
  return new vm.Script(fs.readFileSync(path.join(REPO, f), 'utf8'), { filename: f });
});
var TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'clave-'));
function mundo(n, vacio) {
  var ref, gas = crearGas({ repo: REPO, db: path.join(TMP, n + '.json'), global: function () { return ref; } }), M = {
    st: gas.datos, props: function () { return gas.datos.props.user; },
    ej: function (fn, retocar) { // una ejecución, con sus globales nuevas
      ref = vm.createContext(Object.assign({}, gas.globals));
      ref.Utilities = Object.assign(Object.create(gas.globals.Utilities), { sleep: function () {} });
      SCRIPTS.forEach(function (s) { s.runInContext(ref); });
      if (retocar) retocar(ref);
      try { return { r: fn(ref) }; } catch (e) { return { error: String(e && e.message || e) }; }
    },
    hoja: function (n) { return M.st.ss[M.props().cuadernoId].sheets.filter(function (s) { return s.name === n; })[0]; },
    meta: function (k) { return (M.hoja('_meta').data.filter(function (f) { return f && f[0] === k; })[0] || [])[1]; },
    archivos: function () { return Object.keys(M.st.ss).filter(function (id) { return /Recuperación/.test(M.st.ss[id].name); }); },
    nombres: function () { return M.ej(function (c) {
      var ss = c.abrirCuaderno_();
      return c.Clases.listar_(ss).map(function (k) { return c.Clases.obtener_(ss, k.claseId).alumnos.map(function (a) { return a.nombre; }); });
    }); },
    fondo: function (r) { return M.ej(function (c) { return c.respaldoAutomatico(); }, r); }
  };
  if (!vacio) M.ej(function (c) { c.crearDatosEjemplo(); return c.getEstadoInicial(); });
  return M;
}
function lanza(m) { return function () { throw new Error(m); }; }
var j = JSON.stringify;

// 1) El archivo se crea solo, una vez, con lo necesario
var m = mundo('a'), bien = j(m.nombres().r), k0 = m.props().cifKey;
ok(k0 && bien.length > 50 && !/dañado/.test(bien), 'hay clave y los nombres se leen');
m.fondo(); m.fondo(); var arch = m.archivos();
ok(arch.length === 1 && m.meta('recuperacion') === arch[0] && m.meta('claveHuella'), 'el archivo se crea una sola vez y el cuaderno lo recuerda');
var cont = j(m.st.ss[arch[0]].sheets[0].data);
ok(cont.indexOf(k0) > 0 && cont.indexOf(m.props().cuadernoId) > 0, 'lleva la clave y el cuaderno');
ok(j(m.st.ss[m.props().cuadernoId]).indexOf(k0) < 0, 'el cuaderno NO lleva la clave');

// 2) Se pierde solo la clave, o todas las propiedades menos el puntero: se recupera sola
delete m.props().cifKey; ok(j(m.nombres().r) === bien && m.props().cifKey === k0, 'sin clave: la recupera de su archivo');
delete m.props().cifKey; delete m.props().recuperacion;
ok(j(m.nombres().r) === bien && m.props().cifKey === k0, 'y también si solo la recuerda el cuaderno');

// 3) Sin clave ni archivo: no se inventa otra ni se cambia nada
var trozo = m.st.ss[arch[0]]; delete m.st.ss[arch[0]]; delete m.props().cifKey;
var foto = j(m.st.ss[m.props().cuadernoId]), r = m.nombres();
ok(/^Falta la clave de tu cuaderno/.test(r.error) && !m.props().cifKey, 'sin archivo: avisa y no crea otra clave');
r = m.ej(function (c) { return c.Apuntes.guardar_(c.abrirCuaderno_(), { id: 'nota1', titulo: 'x', html: 'y' }); });
ok(/Falta la clave/.test(r.error) && j(m.st.ss[m.props().cuadernoId]) === foto, 'ni deja escribir con otra: el cuaderno sigue igual');
m.st.ss[arch[0]] = trozo;
ok(j(m.nombres().r) === bien, 'cuando el archivo vuelve, todo se lee');

// Lectura incompleta de propiedades: no estrena clave
r = m.ej(function (c) { c.propUsuario_('tema'); c.propsUsuarioMemo_ = {cuadernoId: m.props().cuadernoId, esquemaOk: m.props().esquemaOk}; c.Cripto.cifrar('x'); });
ok(!r.error && m.props().cifKey === k0, 'una lectura incompleta de Google no cambia la clave');

// 4) Cuaderno de antes (sin huella ni archivo): tampoco estrena clave
var v = mundo('viejo'), kv = v.props().cifKey; v.nombres(); delete v.props().cifKey;
ok(/Falta la clave/.test(v.nombres().error), 'cuaderno sin archivo todavía: también se para');
r = v.ej(function (c) { return c.empezarSinClave(); });
ok(r.r && !r.r.recuperada && v.props().cifKey !== kv && /dañado/.test(j(v.nombres().r)), 'seguir sin clave: funciona y los nombres salen dañados');

// 5) Lo ilegible no se machaca al guardar
var n = mundo('notas'), u = n.ej(function (c) {
  var ss = c.abrirCuaderno_(), uid = c.abrirCuaderno_().getSheetByName('_unidades').getDataRange().getValues()[1][0];
  c.Notas.guardar_(ss, uid, { a1: { x: 'Trabaja bien', y: 7 } }); return uid;
}).r;
var crudo = function () { return JSON.parse(n.hoja('_notas').data.filter(function (f) { return f && f[0] === u; })[0][1]); }, ct = crudo().a1.x, kn = n.props().cifKey;
delete n.props().cifKey; n.ej(function (c) { return c.empezarSinClave(); });
n.ej(function (c) { var ss = c.abrirCuaderno_(), b = c.Notas.leer_(ss, u), d = JSON.parse(j(b)); d.a1.y = 9; c.Notas.guardar_(ss, u, d, b); });
ok(crudo().a1.y === 9 && crudo().a1.x === ct, 'con base: cambia la nota y conserva la observación cifrada');
n.ej(function (c) { var ss = c.abrirCuaderno_(), d = c.Notas.leer_(ss, u); d.a1.y = 5; c.Notas.guardar_(ss, u, d); });
ok(crudo().a1.y === 5 && crudo().a1.x === ct, 'y sin base también');
n.props().cifKey = kn; ok(n.ej(function (c) { return c.Notas.leer_(c.abrirCuaderno_(), u); }).r.a1.x === 'Trabaja bien', 'con la clave buena, se vuelve a leer');

// 6) Otra instalación (propiedades vacías): con el enlace del archivo vuelve todo
var enlace = 'https://docs.google.com/spreadsheets/d/' + arch[0] + '/edit#gid=0', suyo = m.props().cuadernoId, unid = j(m.hoja('_unidades').data);
Object.keys(m.props()).forEach(function (k) { delete m.props()[k]; });
m.ej(function (c) { c.crearDatosEjemplo(); return c.getEstadoInicial(); });
var otro = m.props().cuadernoId, kOtra = m.props().cifKey;
ok(otro !== suyo && kOtra !== k0, 'la otra instalación empieza con otro cuaderno y otra clave');
var bienOtro = j(m.nombres().r);
r = m.ej(function (c) { return c.recuperarConArchivo(enlace); });
ok(!r.error && m.props().cuadernoId === suyo && j(m.nombres().r) === bien, 'con el enlace vuelve el cuaderno y se leen los nombres' + (r.error ? ' ' + r.error : ''));
m.ej(function (c) { return c.getEstadoInicial(); });
ok(j(m.hoja('_unidades').data) === unid, 'y las unidades no se renumeran');
r = m.ej(function (c) { return c.revincularCuaderno(otro); });
ok(!r.error && j(m.nombres().r) === bienOtro && m.props().cifKey === kOtra, 'se puede volver al otro, con su clave' + (r.error ? ' ' + r.error : ''));
m.ej(function (c) { return c.revincularCuaderno(suyo); }); ok(j(m.nombres().r) === bien, 'y de vuelta');
var na = m.archivos().length; m.fondo(); m.fondo(); ok(m.archivos().length === na, 'sin archivos repetidos (' + na + ')');

// 7) Comprobaciones antes de cambiar nada
var antes = j(m.props());
ok(/no es el de recuperación/.test(m.ej(function (c) { return c.recuperarConArchivo(suyo); }).error), 'un archivo cualquiera no vale');
ok(/Pega el enlace/.test(m.ej(function (c) { return c.recuperarConArchivo('hola que tal'); }).error), 'ni un texto');
m.st.ss[otro].dueno = 'otra@demo.es';
ok(/otra persona/.test(m.ej(function (c) { return c.revincularCuaderno(otro); }).error), 'ni el cuaderno de otra persona');
delete m.st.ss[otro].dueno;
delete m.props()['cifKey_' + otro]; antes = j(m.props()); var guard = {}; m.archivos().forEach(function (id) { guard[id] = m.st.ss[id]; if (j(guard[id]).indexOf(kOtra) > 0) delete m.st.ss[id]; });
ok(/No tenemos la clave/.test(m.ej(function (c) { return c.revincularCuaderno(otro); }).error) && j(m.props()) === antes, 'sin la clave de ese cuaderno, no se cambia');

// 8) Archivo borrado o cambiado, y cortes
var w = mundo('w'); w.fondo(); var a1 = w.archivos()[0];
function vieja() { var p = JSON.parse(w.props().recuperacion); p.t = 0; w.props().recuperacion = j(p); }
w.st.drive[a1].trashed = true; vieja(); w.fondo(); ok(w.archivos().length === 2, 'si se tira a la papelera, se hace otro');
var a2 = w.meta('recuperacion'); vieja(); var get; w.fondo(function (c) { get = c.Drive.Files.get; c.Drive.Files.get = lanza('Internal error'); }); w.ej(function (c) { c.Drive.Files.get = get; });
ok(w.archivos().length === 2, 'un fallo pasajero no lo repite');
w.st.ss[a2].sheets[0].data[5][1] = 'OTRA'; vieja(); w.fondo();
ok(w.archivos().length === 3 && w.st.ss[a2].sheets[0].data[5][1] === 'OTRA', 'un archivo cambiado no se pisa: se hace otro');
var x = mundo('x'); var fl; x.fondo(function (c) { fl = c.SpreadsheetApp.flush; c.SpreadsheetApp.flush = lanza('corte'); }); x.ej(function (c) { c.SpreadsheetApp.flush = fl; }); x.fondo();
ok(x.archivos().length === 1 && x.meta('recuperacion') === x.archivos()[0], 'si se corta al crearlo, sigue con el mismo');
var nv = mundo('nuevo', true); nv.ej(function (c) { return c.getEstadoInicial(); }); nv.fondo();
ok(!nv.archivos().length && !nv.ej(function (c) { return c.archivoRecuperacion(); }).error && nv.archivos().length === 1, 'recién llegado: sin archivo hasta que hay clave; a mano, sí');
// 9) Lo que encontró la revisión independiente
var t = mundo('tras'), pasado = t.ej(function (c) {
  var ss = c.abrirCuaderno_(), cl = c.Clases.listar_(ss)[0].claseId, al = c.Clases.obtener_(ss, cl).alumnos[0].id;
  c.Clases.setMarcas_(ss, cl, al, [{ ic: 'estrella', d: 'Gafas' }]);
  var un = ss.getSheetByName('_unidades').getDataRange().getValues()[1][0], act = null;
  c.Notas.guardar_(ss, un, (function () { act = ss.getSheetByName('_actividades').getDataRange().getValues().filter(function (f) { return f.indexOf(un) >= 0; })[0][0]; var o = {}; o[act] = {}; o[act][al] = 'Obs propia'; return o; })());
  return { cl: cl, al: al, ids: c.Clases.listar_(ss).map(function (k) { return k.claseId; }) };
});
r = t.ej(function (c) { return c.importarGrupos(JSON.parse(JSON.stringify(c.exportarGrupos(pasado.r.ids)))); });
ok(!pasado.error && !r.error, 'recibir grupos con observaciones escritas' + (pasado.error || r.error ? ': ' + (pasado.error || r.error) : ''));
var kt = t.props().cifKey; t.fondo(); var at = t.archivos()[0], guardado = t.st.ss[at]; delete t.st.ss[at]; delete t.props().cifKey;
t.ej(function (c) { return c.empezarSinClave(); });
r = t.ej(function (c) { var ss = c.abrirCuaderno_(); return c.Clases.actualizarAlumnos_(ss, pasado.r.cl, c.Clases.obtener_(ss, pasado.r.cl).alumnos.concat([{ nombre: 'Nueva, Ana' }])); });
var filaT = t.hoja('_clases').data.filter(function (f) { return f && f[0] === pasado.r.cl; })[0];
ok(!r.error && /"marcas":"enc2:/.test(filaT[4]), 'las marcas ilegibles se conservan al editar la lista' + (r.error || ''));
t.st.ss[at] = guardado; r = t.ej(function (c) { return c.recuperarConArchivo(at); });
ok(/clave anterior/.test(r.error), 'archivo con la clave antigua: lo dice, no finge recuperar');
var hs = t.ej(function (c) { var o = []; for (var i = 0; i < 300; i++) o.push(c.Cripto.huella_('k' + i)); return o; }).r;
ok(hs.every(function (h) { return /^h\w{12}$/.test(h); }), 'la huella nunca parece una fórmula');
r = t.ej(function (c) { var v = c.Cripto.cifrar('Ñandú, José María').split(':'); c.Cripto.fijarClave_('otra'); return c.Cripto.descifrar('enc:' + v[1] + ':' + v[3]); });
ok(r.r === '(dato dañado)', 'formato antiguo con otra clave: dañado, no basura');
r = t.ej(function (c) { // nombre en formato antiguo e ilegible: no se machaca al editar la lista
  var ss = c.abrirCuaderno_(), sh = ss.getSheetByName('_clases'), n = c.Datos.filaDeId_(sh, pasado.r.cl), l = JSON.parse(sh.getRange(n, 5).getValue()), v = l[0].nombre.split(':');
  l[0].nombre = 'enc:' + v[1] + ':' + v[3]; sh.getRange(n, 5).setValue(JSON.stringify(l));
  c.Clases.actualizarAlumnos_(ss, pasado.r.cl, c.Clases.obtener_(ss, pasado.r.cl).alumnos);
  return JSON.parse(sh.getRange(n, 5).getValue())[0].nombre === l[0].nombre;
});
ok(r.r === true, 'un nombre ilegible en formato antiguo tampoco se machaca' + (r.error || ''));
// Corte al cambiar de cuaderno: clave y puntero van juntos
m.archivos(); Object.keys(guard).forEach(function (id) { m.st.ss[id] = guard[id]; });
var sp; antes = j(m.props()); r = m.ej(function (c) { return c.revincularCuaderno(otro); }, function (c) {
  sp = c.ponerPropsUsuario_; c.ponerPropsUsuario_ = function (o) { if (o.cuadernoId) throw new Error('corte'); return sp(o); };
});
if (r.error !== 'corte') console.log(r);
ok(r.error === 'corte' && m.props().cuadernoId === suyo && m.props().cifKey === k0, 'un corte al cambiar no mezcla cuaderno y clave');
delete m.st.ss[suyo]; r = m.ej(function (c) { return c.recuperarConArchivo(Object.keys(guard).filter(function (id) { return j(guard[id]).indexOf(kOtra) > 0; })[0]); });
ok(!r.error && m.props().cuadernoId === otro && j(m.nombres().r) === bienOtro && m.props()['cifKey_' + suyo] === k0, 'se recupera aunque el cuaderno de ahora no abra, y su clave se aparta' + (r.error || ''));
fs.rmSync(TMP, { recursive: true });
