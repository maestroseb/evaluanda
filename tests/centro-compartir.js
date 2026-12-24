// Centro: compartir programaciones, las clases de hoy y las ausencias. Los .gs
// reales, con varias cuentas, sobre el emulador de la maqueta.
'use strict';
var fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
var REPO = path.join(__dirname, '..');

module.exports = function (ok) {
  console.log('\nCentro: compartir, clases de hoy y ausencias');
  var ctx, yo = '', correos = [];
  var gas = require('../tools/maqueta/gas.js')({ repo: REPO, usuario: function () { return yo; },
    db: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ccomp-')), 'db.json'), global: function () { return ctx; } });
  var scripts = fs.readdirSync(REPO).filter(function (f) { return /\.gs$/.test(f); }).sort().map(function (f) {
    return new vm.Script(fs.readFileSync(path.join(REPO, f), 'utf8'), { filename: f });
  });
  function como(email, fn) {
    yo = email;
    ctx = vm.createContext(Object.assign({}, gas.globals, { MailApp: { sendEmail: function (m) { correos.push(m); } } }));
    scripts.forEach(function (s) { s.runInContext(ctx); });
    vm.runInContext('nombreDe_ = function () { return "Doc " + Session.getActiveUser().getEmail().split("@")[0]; }; CONFIG.FLAGS.centro = "*";', ctx);
    try { return JSON.parse(JSON.stringify(ctx[fn].apply(null, [].slice.call(arguments, 2)) || null)); }
    catch (e) { return { error: e.message }; }
  }
  function hoja(id, n) { return gas.datos.ss[id].sheets.filter(function (s) { return s.name === n; })[0].data; }
  function sinCache() { Object.keys(gas.datos.cache).forEach(function (k) { delete gas.datos.cache[k]; }); }

  var ANA = 'ana@x.es', LUIS = 'luis@x.es', EVA = 'eva@x.es', PEPA = 'pepa@x.es';
  var id = como(ANA, 'centroCrear', { nombre: 'CEIP Uno' }).codigo;
  como(ANA, 'centroInvitar', id, [LUIS, EVA, PEPA]);
  [LUIS, EVA].forEach(function (e) { como(e, 'centroUnir', id); });
  como(ANA, 'centroCambiarRol', id, EVA, 'jefatura');
  var hoy = como(ANA, 'centroVista').ausencias.fecha, dow = (new Date(hoy + 'T12:00:00Z').getUTCDay() + 6) % 7;

  // Luis: Lengua (dos tramos hoy, dos sesiones), Matemáticas (con unidades) y Tutoría (sin ellas), en 3º A.
  var CUR = '3º Primaria', g = como(LUIS, 'crearClase', { nombre: '3º A', curso: CUR, alumnos: [{ nombre: 'Uno, Alumno' }] });
  function clase(area, horas) {
    var ev = como(LUIS, 'crearEvaluacion', { claseId: g.claseId, area: area }), m = {};
    m[ev.evalId] = horas.map(function (h) { return { dia: dow, hora: h[0], fin: h[1] }; });
    como(LUIS, 'guardarHorarios', m);
    return ev.evalId;
  }
  var len = clase('Lengua', [['09:00', '09:45'], ['11:00', '11:45']]), mat = clase('Matemáticas', [['10:00', '10:45']]);
  clase('Tutoría', [['12:00', '12:45']]);
  function unidad(n, area) { var r = como(LUIS, 'crearPlanUnidad', n, area, CUR); return r.unidadId || (r.unidad && r.unidad.unidadId) || r; }
  function sesion(t, u, ev, extra) {
    return como(LUIS, 'crearSesion', Object.assign({ titulo: t, tipo: 'clase', unidadId: u, asignaciones: [{ evalId: ev, fecha: hoy, estado: 'pendiente' }] }, extra));
  }
  var uL = unidad('Cuentos', 'Lengua'), uM = unidad('Fracciones', 'Matemáticas');
  var s1 = sesion('Leemos', uL, len, { descripcion: '<p>Lectura en <b>voz alta</b></p>', paginas: '12-13', deberes: 'ficha 2' }), s2 = sesion('Escribimos', uL, len), s3 = sesion('Mitades', uM, mat);
  /** crearSesion lleva al siguiente día lectivo lo que cae en fin de semana: aquí todo es hoy. */
  function fijarHoy() {
    Object.keys(gas.datos.ss).forEach(function (k) { gas.datos.ss[k].sheets.forEach(function (h) {
      var c = h.data[0] ? h.data[0].indexOf('asignaciones') : -1;
      if (c >= 0) h.data.slice(1).forEach(function (r) { if (r && r[c]) r[c] = String(r[c]).replace(/\d{4}-\d{2}-\d{2}/g, hoy); });
    }); });
  }
  fijarHoy();
  ok(!s1.error && !s2.error && !s3.error, 'datos de partida' + (s1.error || s2.error || s3.error || ''));

  var info = como(LUIS, 'centroPublicarInfo');
  ok(info.areas.map(function (a) { return a.area + a.nUnidades + (a.publicado || ''); }).join() === 'Lengua1,Matemáticas1' && info.autoSync === false, 'mis áreas, sin compartir');
  var v = como(LUIS, 'centroCompartir', { poner: [{ area: 'Lengua', curso: CUR }], quitar: [] });
  ok(!v.error && v.programaciones.length === 1 && v.programaciones[0].mia && v.programaciones[0].email === LUIS, 'compartir un área: solo esa ' + (v.error || ''));
  var h = v.clasesHoy.map(function (x) { return [x.hora, x.fin, x.area, x.grupo, x.unidad, x.titulo].join('|'); });
  ok(h.join('\n') === ['09:00|09:45|Lengua|3º A|Cuentos|Leemos', '10:00|10:45|Matemáticas|3º A||', '11:00|11:45|Lengua|3º A|Cuentos|Escribimos', '12:00|12:45|Tutoría|3º A||'].join('\n'),
    'clases de hoy: los dos tramos con su sesión; de lo no compartido, solo la clase\n' + h.join('\n'));
  ok(!/descripcion|paginas|deberes/.test(JSON.stringify(v.clasesHoy)), 'el detalle no viaja en la vista');
  var d = como(EVA, 'centroAgendaDia', LUIS);
  ok(d.length === 4 && d[0].descripcion === 'Lectura en voz alta' && d[0].paginas === '12-13' && d[0].deberes === 'ficha 2', 'la sustitución lleva la explicación, sin etiquetas');
  ok(JSON.stringify(hoja(id, '_agenda')).indexOf('Alumno') < 0 && JSON.stringify(hoja(id, '_publicaciones')).indexOf('Alumno') < 0, 'no viaja alumnado');

  // Cambios sin compartir.
  ok(como(LUIS, 'centroPublicarInfo').areas[0].cambios === 0, 'recién compartida: al día');
  como(LUIS, 'editarSesion', s1.sesionId, { titulo: 'Leemos juntos', tipo: 'clase', unidadId: uL, asignaciones: [{ evalId: len, fecha: hoy, estado: 'pendiente' }] }); fijarHoy();
  sesion('Extra', uL, len); fijarHoy();
  info = como(LUIS, 'centroPublicarInfo').areas[0];
  ok(info.cambiada && info.cambios === 2, 'una cambiada y una nueva: 2 sesiones (' + info.cambios + ')');
  var ver = hoja(id, '_publicaciones')[1][8], pub = hoja(id, '_publicaciones')[1][0];
  como(LUIS, 'centroCompartir', { poner: [{ area: 'Lengua', curso: CUR }] });
  ok(como(LUIS, 'centroPublicarInfo').areas[0].cambios === 0 && hoja(id, '_publicaciones')[1][8] === ver + 1 && hoja(id, '_publicaciones')[1][0] === pub, 'actualizar: misma programación, al día');
  var foto = JSON.stringify([hoja(id, '_publicaciones'), hoja(id, '_agenda')]);
  como(LUIS, 'centroCompartir', { poner: [{ area: 'Lengua', curso: CUR }] });
  ok(JSON.stringify([hoja(id, '_publicaciones'), hoja(id, '_agenda')]) === foto, 'sin cambios no se reescribe nada');

  // La nocturna solo actualiza lo que ya se comparte.
  como(LUIS, 'centroCompartir', { auto: true });
  como(LUIS, 'editarPlanUnidad', uL, 'Cuentos que viajan', 'Lengua', CUR);
  como(LUIS, 'centroSyncNocturno'); sinCache();
  v = como(LUIS, 'centroVista');
  ok(v.programaciones.length === 1 && como(ANA, 'centroProgramacion', v.programaciones[0].pubId).contenido.unidades[0].nombre === 'Cuentos que viajan', 'cada noche: solo lo ya compartido, y al día');

  // Calendario.
  var cal = como(ANA, 'centroSesiones', hoy, hoy);
  ok(cal.length === 1 && cal[0].uds.join() === 'Cuentos que viajan' && cal[0].ses.length === 3 && cal[0].ses[0][0] === hoy, 'calendario: sesiones con su unidad');
  ok(como(ANA, 'centroSesiones', '2001-01-01', '2001-01-31').length === 0, 'calendario: fuera de fechas, nada');

  // Las clases de otra persona no se tocan; días pasados fuera.
  var ag = hoja(id, '_agenda');
  ag.push([ANA, hoy, '08:00', '3-4', '', '']);
  ag.push([ANA, '2020-01-01', '09:00', 'Vieja', '', '']);
  como(LUIS, 'editarSesion', s1.sesionId, { titulo: 'Otra', tipo: 'clase', unidadId: uL, asignaciones: [{ evalId: len, fecha: hoy, estado: 'pendiente' }] }); fijarHoy();
  como(LUIS, 'centroCompartir', { poner: [{ area: 'Lengua', curso: CUR }] }); sinCache();
  ag = hoja(id, '_agenda').filter(function (r) { return r && r[0] === ANA; });
  ok(ag.length === 1 && ag[0][3] === '3-4' && ag[0][2] === '08:00', 'conserva las clases de los demás y quita las pasadas');

  // Año escolar: lo de otros años no se mezcla.
  hoja(id, '_publicaciones').push(['pub_vieja', EVA, 'Inglés', CUR, '2019-2020', 'Inglés', '{}', '2020-05-01T00:00:00Z', 1],
    ['pub_prop', EVA, 'Música', CUR, 'cur_abc', 'Música', '{}', '2020-05-01T00:00:00Z', 1], ['pub_ok', EVA, 'EF', CUR, 'cur_abc', 'EF', '{}', new Date().toISOString(), 1]);
  sinCache();
  ok(como(ANA, 'centroVista').programaciones.map(function (p) { return p.area; }).sort().join() === 'EF,Lengua', 'no se enseñan las programaciones de años anteriores');

  // Ausencias, de una vez.
  ok(/jefatura/.test(como(LUIS, 'centroGuardarAusencias', [{ email: EVA, motivo: '' }], []).error), 'un miembro no marca ausencias');
  v = como(EVA, 'centroGuardarAusencias', [{ email: LUIS, motivo: '=1+1' }, { email: ANA, motivo: '' }, { email: 'otro@x.es', motivo: '' }], []);
  ok(v.ausencias.ausentes.map(function (a) { return a.email; }).sort().join() === ANA + ',' + LUIS, 'jefatura marca a dos; quien no es del centro no entra ' + (v.error || ''));
  v = como(EVA, 'centroGuardarAusencias', [{ email: LUIS, motivo: 'Médico' }], [ANA]);
  ok(v.ausencias.ausentes.length === 1 && v.ausencias.ausentes[0].motivo === 'Médico' && hoja(id, '_ausencias').filter(Boolean).length === 2, 'cambiar el motivo y quitar, sin duplicar');

  // Puesto.
  ok(!como(LUIS, 'centroPuesto', id, LUIS, 'Tutoría de 3ºA').error && !!como(LUIS, 'centroPuesto', id, EVA, 'x').error && !como(ANA, 'centroPuesto', id, EVA, '=Inglés').error, 'puesto: el propio, o el de cualquiera si administras');
  como(ANA, 'centroCambiarRol', id, EVA, 'miembro'); sinCache();
  v = como(ANA, 'centroVista');
  function de(e) { return v.roster.filter(function (m) { return m.email === e; })[0]; }
  ok(de(LUIS).puesto === 'Tutoría de 3ºA' && de(EVA).puesto === 'Inglés' && de(EVA).rol === 'miembro' && v.alteradas === 0, 'el puesto sigue tras cambiar cargos y no altera la firma');

  // Recordatorio.
  correos = [];
  ok(/jefatura/.test(como(LUIS, 'centroRecordar', ANA).error) && /entrado/.test(como(ANA, 'centroRecordar', PEPA).error), 'recordar: solo administración o jefatura, y a quien ya ha entrado');
  ok(!como(ANA, 'centroRecordar', EVA).error && /ya se le ha/.test(como(ANA, 'centroRecordar', EVA).error) && correos.length === 1 && correos[0].to === EVA, 'recordar: un correo, sin repetirlo enseguida');

  // Retirar todo: fuera las programaciones y las clases.
  v = como(LUIS, 'centroCompartir', { quitar: [{ area: 'Lengua', curso: CUR }] });
  ok(!v.programaciones.some(function (p) { return p.mia; }) && !v.clasesHoy.some(function (x) { return x.email === LUIS; }), 'dejar de compartir todo quita también las clases');
  ok(/No hay unidades/.test(como(LUIS, 'centroCompartir', { poner: [{ area: 'Tutoría', curso: CUR }] }).error), 'sin unidades no hay nada que compartir');

  // De otro curso mío de este año, y con el nivel convertido en fecha por la hoja: se ve como mía, se actualiza sin repetirse y se retira.
  function mias() { return hoja(id, '_publicaciones').filter(function (r) { return r && r[1] === LUIS; }); }
  hoja(id, '_publicaciones').push(['pub_otro', LUIS, 'Lengua', CUR, 'cur_abc', 'Lengua', '{}', new Date().toISOString(), 1]); sinCache();
  v = como(LUIS, 'centroCompartir', { poner: [{ area: 'Lengua', curso: CUR }] });
  ok(mias().length === 1 && mias()[0][0] === 'pub_otro' && mias()[0][4] !== 'cur_abc', 'compartir lo de otro curso de este año lo actualiza, no lo repite');
  mias()[0][4] = 'cur_abc'; sinCache();
  ok(!!como(LUIS, 'centroPublicarInfo').areas[0].publicado && !como(LUIS, 'centroCompartir', { quitar: [{ area: 'Lengua', curso: CUR }] }).error && !mias().length, 'y se puede dejar de compartir');

  // Un claustro grande cabe en la caché, y lo publicado de nuevo no se sirve viejo.
  var muchas = [];
  for (var n = 0; n < 60; n++) muchas.push({ nombre: 'Unidad con eñes y tildes áéíóú ' + n, orden: n, sesiones: [{ titulo: "Sesión 'uno'", fecha: hoy, orden: 0 }] });
  for (n = 0; n < 100; n++) hoja(id, '_publicaciones').push(['pub_g' + n, EVA, 'Área ' + n, CUR, '', 'Área ' + n, JSON.stringify({ unidades: muchas }), new Date().toISOString(), 1]);
  sinCache(); v = como(ANA, 'centroVista');
  var guardadas = hoja(id, '_publicaciones').splice(1), total = v.programaciones.length;
  ok(JSON.stringify(v.programaciones).length > 200000 && Object.keys(gas.datos.cache).every(function (k) { return Buffer.byteLength(String(gas.datos.cache[k])) < 100000; }), 'caché: ninguna clave pasa de 100 KB');
  ok(como(ANA, 'centroVista').programaciones.length === total, 'caché: un claustro grande se sirve sin volver a leer la hoja');
  hoja(id, '_publicaciones').push.apply(hoja(id, '_publicaciones'), guardadas);
  var antes = como(ANA, 'centroProgramacion', 'pub_g0'), fila = hoja(id, '_publicaciones').filter(function (r) { return r && r[0] === 'pub_g0'; })[0];
  Object.keys(gas.datos.cache).forEach(function (k) { if (/^c:vf:/.test(k)) delete gas.datos.cache[k]; });
  fila[6] = '{"unidades":[]}'; fila[7] = new Date(Date.now() + 1000).toISOString();
  ok(antes.contenido.unidades.length === 60 && !como(ANA, 'centroProgramacion', 'pub_g0').contenido.unidades.length, 'una programación republicada no sale vieja de la caché');
  // Trozos: ninguno empieza por lo que la hoja interpretaría, y juntos dan lo mismo.
  var raro = new Array(400).join("ab'=😀-c"), partir = /function partirTexto_\([\s\S]*?\n  \}/.exec(fs.readFileSync(path.join(REPO, 'Centro.gs'), 'utf8'))[0],
    tr = vm.runInNewContext('(' + partir + ')')(raro, 7);
  ok(tr.join('') === raro && tr.slice(1).every(function (x) { return !/^['=\-\uDC00-\uDFFF]/.test(x) && x.length <= 7; }), 'el texto partido no pierde nada');

  como(LUIS, 'centroCompartir', { poner: [{ area: 'Lengua', curso: CUR }] });
  // Fuera del centro: nada.
  como(ANA, 'centroEliminarMiembro', id, LUIS);
  v = como(ANA, 'centroVista');
  ok(!v.clasesHoy.some(function (x) { return x.email === LUIS; }) && !como(ANA, 'centroAgendaDia', LUIS).length, 'las clases de quien se fue ya no salen');
  ok([['centroSesiones', hoy, hoy], ['centroAgendaDia', EVA], ['centroPublicarInfo'], ['centroRecordar', EVA], ['centroCompartir', { quitar: [] }]].every(function (a) { return !!como.apply(null, [LUIS].concat(a)).error; }) &&
    !(como(LUIS, 'centroVista').clasesHoy || []).length, 'quien ya no es miembro no lee ni escribe');
};
if (require.main === module) module.exports(function (c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; });
