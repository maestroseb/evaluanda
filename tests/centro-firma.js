// Cargos del centro y fichas de diversidad: lo que un miembro escriba a mano en la
// hoja no da permisos (CentroFirma.gs). Los .gs reales, con varias cuentas, sobre
// el emulador de la maqueta.
'use strict';
var fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
var REPO = path.join(__dirname, '..');

module.exports = function (ok) {
  var ctx, yo = '';
  var gas = require('../tools/maqueta/gas.js')({ repo: REPO, usuario: function () { return yo; },
    db: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cfirma-')), 'db.json'), global: function () { return ctx; } });
  var scripts = fs.readdirSync(REPO).filter(function (f) { return /\.gs$/.test(f); }).sort().map(function (f) {
    return new vm.Script(fs.readFileSync(path.join(REPO, f), 'utf8'), { filename: f });
  });
  var ANA = 'ana@x.es', LUIS = 'luis@x.es', EVA = 'eva@x.es', PEPA = 'pepa@x.es';
  /** Una llamada del cliente: ejecución nueva, como esa cuenta. Devuelve el resultado o { error }. */
  function como(email, fn) {
    yo = email;
    ctx = vm.createContext(Object.assign({}, gas.globals));
    scripts.forEach(function (s) { s.runInContext(ctx); });
    vm.runInContext('nombreDe_ = function () { return "Muñoz " + Session.getActiveUser().getEmail().split("@")[0]; };' +
      'CONFIG.FLAGS.centro = "*"; CONFIG.FLAGS.diversidad = "*";', ctx);
    try { return JSON.parse(JSON.stringify(ctx[fn].apply(null, [].slice.call(arguments, 2)) || null)); }
    catch (e) { return { error: e.message }; }
  }
  function hoja(id, n) { return gas.datos.ss[id].sheets.filter(function (s) { return s.name === n; })[0].data; }
  function filaDe(id, email) { return hoja(id, '_roster').filter(function (r) { return r && r[0] === email; })[0]; }
  function sinCache() { gas.datos.cache = Object.create(null); Object.keys(cache).forEach(function (k) { delete cache[k]; }); }
  var cache = gas.datos.cache;
  function rol(email) { sinCache(); return como(email, 'centroVista').rol; }
  function copia(x) { return JSON.parse(JSON.stringify(x)); }

  function montar(nombre) {
    var id = como(ANA, 'centroCrear', { nombre: nombre }).codigo;
    como(ANA, 'centroInvitar', id, [LUIS, EVA, PEPA]);
    [LUIS, EVA, PEPA].forEach(function (e) { como(e, 'centroUnir', id); });
    return id;
  }

  // --- centro nuevo: nace firmado ---
  var id = montar('CEIP Uno');
  ok(rol(ANA) === 'admin' && rol(LUIS) === 'miembro' && rol(EVA) === 'miembro', 'centro nuevo: invitar y unirse, con sus cargos');
  ok(!como(ANA, 'centroCambiarRol', id, EVA, 'jefatura').error && rol(EVA) === 'jefatura' && rol(LUIS) === 'miembro' && rol(ANA) === 'admin',
    'cambiar un cargo: surte efecto y los demás conservan el suyo');
  ok(/administrador/.test(como(LUIS, 'centroCambiarRol', id, LUIS, 'admin').error), 'un miembro no cambia cargos por la app');

  filaDe(id, LUIS)[2] = 'admin';
  ok(rol(LUIS) === '' && /administrador/.test(como(LUIS, 'centroInvitar', id, ['z@x.es']).error || ''), 'subirse a admin en la hoja: la fila deja de valer');
  sinCache();
  ok(como(ANA, 'centroVista').alteradas === 1, 'administración ve que hay una fila cambiada a mano');
  hoja(id, '_roster').push([LUIS, 'x', 'admin', 'activo', '', '', filaDe(id, ANA)[6]]);
  ok(rol(LUIS) === '', 'copiar la firma de otra persona no sirve');
  hoja(id, '_roster').pop();
  filaDe(id, LUIS)[2] = 'miembro';
  ok(rol(LUIS) === 'miembro', 'al devolver el valor original, vuelve a valer');

  como(ANA, 'centroCambiarRol', id, LUIS, 'admin');
  var deAdmin = copia(filaDe(id, LUIS));
  como(ANA, 'centroCambiarRol', id, LUIS, 'miembro');
  deAdmin.forEach(function (v, i) { filaDe(id, LUIS)[i] = v; });
  ok(rol(LUIS) !== 'admin', 'pegar una fila firmada de cuando era admin no devuelve el cargo');
  var rev = como(ANA, 'centroRevision', id);
  ok(rev.miembros.length === 4 && rev.miembros.filter(function (m) { return !m.ok; }).length === 1, 'la revisión señala solo la fila cambiada');
  ok(/administrador/.test(como(EVA, 'centroRevision', id).error), 'solo revisa administración');
  var roles = {}; roles[LUIS] = 'miembro'; roles[EVA] = 'jefatura'; roles[PEPA] = 'miembro';
  ok(!como(ANA, 'centroConfirmar', id, { huella: rev.huella, roles: roles }).error && rol(LUIS) === 'miembro' && rol(EVA) === 'jefatura', 'volver a confirmar repara la fila');

  // --- fichas ---
  var alu = como(LUIS, 'diversidadCrear', { nombre: 'Íñigo Peña', curso: '1-2', profesionales: [{ email: LUIS, papel: 'PT' }] }).alumnoId;
  ok(como(LUIS, 'diversidadFicha', alu).nombre === 'Íñigo Peña' && como(EVA, 'diversidadVista').alumnos.length === 1 &&
    como(PEPA, 'diversidadVista').alumnos.length === 0, 'ficha: la ve quien la crea y jefatura; el resto, no');
  var fDiv = hoja(id, '_diversidad')[1], buena = copia(fDiv);
  ok(!como(LUIS, 'diversidadGuardar', alu, { nombre: 'Íñigo Peña', iniciales: 'I.P.', curso: '3 A', profesionales: [{ email: LUIS, papel: 'AL' }] }).error &&
    como(LUIS, 'diversidadVista').alumnos[0].curso === '3 A', 'guardar una ficha la vuelve a firmar');
  buena = copia(fDiv);
  // Pepa se añade a la ficha y la desvía a un archivo suyo.
  yo = PEPA; var suyo = gas.globals.SpreadsheetApp.create('mío').getId(); gas.datos.ss[suyo].editores.push(LUIS, EVA, ANA);
  fDiv[4] = JSON.stringify([{ email: LUIS, papel: 'PT' }, { email: PEPA, papel: 'PT' }]);
  sinCache();
  ok(como(PEPA, 'diversidadVista').alumnos.length === 0 && !!como(PEPA, 'diversidadFicha', alu).error, 'añadirse a mano a una ficha no la deja ver');
  fDiv[4] = buena[4]; fDiv[3] = suyo; sinCache();
  ok(!!como(LUIS, 'diversidadRegistrar', alu, { contenido: 'dato' }).error && gas.datos.ss[suyo].sheets.length === 1, 'desviar una ficha a otro archivo: no se escribe en él');
  ok(como(ANA, 'diversidadVista').alteradas === 1, 'administración ve que hay una ficha cambiada a mano');
  hoja(id, '_diversidad').splice(1, 0, [alu, 'I.P.', '', suyo, '[]', PEPA, '', '', 'x']);
  hoja(id, '_diversidad')[2][3] = buena[3]; sinCache();
  ok(!como(LUIS, 'diversidadGuardar', alu, { nombre: 'Íñigo Peña', profesionales: [{ email: LUIS, papel: 'PT' }] }).error &&
    hoja(id, '_diversidad')[1][3] === suyo && hoja(id, '_diversidad')[2][3] === buena[3], 'un id repetido encima no suplanta a la ficha buena al guardar');
  // La caché común no se sirve a quien Drive ya no deja entrar.
  sinCache(); como(LUIS, 'diversidadFicha', alu);
  gas.datos.ss[buena[3]].editores = [LUIS];
  ok(/acceso/.test(como(EVA, 'diversidadFicha', alu).error), 'ficha en caché: sin acceso en Drive no se sirve');
  gas.datos.ss[buena[3]].editores.push(EVA, ANA);

  // --- eliminar y ceder ---
  var dePepa = copia(filaDe(id, PEPA));
  como(ANA, 'centroEliminarMiembro', id, PEPA);
  hoja(id, '_roster').push(dePepa);
  ok(rol(PEPA) !== 'miembro' && gas.datos.ss[id].editores.indexOf(PEPA) < 0, 'eliminado: sin acceso, y volver a pegar su fila no lo readmite');
  ok(/principal/.test(como(ANA, 'centroCambiarRol', id, ANA, 'miembro').error) && /principal/.test(como(ANA, 'centroSalir', id).error), 'no se queda sin administrador principal');
  como(ANA, 'centroTraspasarAdmin', id, EVA);
  ok(rol(EVA) === 'admin' && rol(ANA) === 'miembro', 'ceder la administración');
  ok(!como(LUIS, 'centroSalir', id).error && !como(LUIS, 'centroUnir', id).error && rol(LUIS) === 'miembro', 'salir y volver a unirse');

  // --- quién confirma a un administrador ---
  id = montar('CEIP Admins');
  function porConf(email) { sinCache(); return como(email, 'centroVista').porConfirmar.map(function (m) { return m.email; }).join(); }
  ok(!como(ANA, 'centroCambiarRol', id, LUIS, 'admin').propuesto && rol(LUIS) === 'admin', 'el principal nombra admin directamente');
  ok(!como(LUIS, 'centroCambiarRol', id, EVA, 'jefatura').error && rol(EVA) === 'jefatura', 'un admin confirmado confirma jefatura');
  ok(como(LUIS, 'centroCambiarRol', id, PEPA, 'admin').propuesto === true && rol(PEPA) === 'miembro', 'otro admin solo propone: aún no administra');
  ok(porConf(ANA) === PEPA && porConf(EVA) === PEPA && porConf(LUIS) === '' && porConf(PEPA) === '', 'lo ven por confirmar el principal y jefatura, nadie más');
  ok(!!como(LUIS, 'centroConfirmarAdmin', id, PEPA, true).error && !!como(PEPA, 'centroConfirmarAdmin', id, PEPA, true).error && rol(PEPA) === 'miembro',
    'ni quien propone ni la propia persona pueden confirmarlo');
  ok(!como(EVA, 'centroConfirmarAdmin', id, PEPA, true).error && rol(PEPA) === 'admin' && porConf(ANA) === '', 'jefatura lo confirma');
  ok(!!como(EVA, 'centroConfirmarAdmin', id, LUIS, true).error && !!como(EVA, 'centroCambiarRol', id, EVA, 'admin').error, 'jefatura no confirma lo no propuesto ni se nombra admin');
  como(ANA, 'centroCambiarRol', id, PEPA, 'miembro'); como(LUIS, 'centroCambiarRol', id, PEPA, 'admin');
  ok(!como(ANA, 'centroConfirmarAdmin', id, PEPA, false).error && rol(PEPA) === 'miembro' && porConf(EVA) === '', 'el principal lo rechaza');
  como(LUIS, 'centroCambiarRol', id, EVA, 'admin');
  ok(rol(EVA) === 'jefatura' && !!como(EVA, 'centroConfirmarAdmin', id, EVA, true).error, 'jefatura propuesta como admin no se confirma a sí misma');
  filaDe(id, PEPA)[5] = 'admin';
  ok(porConf(ANA) === EVA && rol(PEPA) === '', 'proponerse a mano en la hoja no sirve');
  rev = como(LUIS, 'centroRevision', id);
  roles = {}; roles[EVA] = 'jefatura'; roles[PEPA] = 'admin';
  ok(!como(LUIS, 'centroConfirmar', id, { huella: rev.huella, roles: roles }).error && rol(PEPA) === 'miembro' && porConf(ANA) === PEPA && rol(ANA) === 'admin',
    'desde la revisión, un admin no principal tampoco nombra admins');
  ok(!!como(LUIS, 'centroEliminarMiembro', id, ANA).error && !!como(LUIS, 'centroTraspasarAdmin', id, LUIS).error && rol(ANA) === 'admin', 'al principal no lo quita ni sustituye otro admin');
  hoja(id, '_roster').splice(hoja(id, '_roster').indexOf(filaDe(id, ANA)), 1);
  ok(rol(ANA) === 'admin', 'borrar la fila del principal no le quita el cargo');

  // --- centros de antes de las firmas: lo que ya hay se da por confirmado ---
  function antiguo(id) {
    hoja(id, '_roster').forEach(function (r) { r.length = 5; });
    if (gas.datos.ss[id].sheets.some(function (s) { return s.name === '_diversidad'; })) hoja(id, '_diversidad').forEach(function (r) { r.length = 8; });
    delete gas.datos.props.script['CENTRO_EP_' + id];
    sinCache();
  }
  id = montar('CEIP Dos');
  alu = como(LUIS, 'diversidadCrear', { nombre: 'Ana B', profesionales: [] }).alumnoId;
  como(ANA, 'centroCambiarRol', id, EVA, 'jefatura'); como(ANA, 'centroCambiarRol', id, PEPA, 'admin');
  antiguo(id);
  ok(como(LUIS, 'centroVista').rol === 'miembro' && rol(EVA) === 'jefatura' && rol(PEPA) === 'admin' && rol(ANA) === 'admin' && como(ANA, 'centroVista').alteradas === 0,
    'centro anterior: conserva todos los cargos sin confirmar nada');
  ok(como(LUIS, 'diversidadFicha', alu).nombre === 'Ana B' && como(EVA, 'diversidadVista').alumnos.length === 1 && como(ANA, 'diversidadVista').alteradas === 0,
    'centro anterior: las fichas siguen abiertas');
  ok(como(LUIS, 'centroVista').principal === ANA, 'el principal es el propietario del archivo, entre quien entre primero');
  filaDe(id, LUIS)[2] = 'admin';
  ok(rol(LUIS) === '', 'centro anterior: desde entonces, subirse a mano no sirve');

  // --- Unidad compartida: no hay propietario; principal, el admin anotado ---
  id = montar('CEIP Tres');
  gas.datos.ss[id].dueno = ''; antiguo(id);
  ok(rol(LUIS) === 'miembro' && como(LUIS, 'centroVista').principal === ANA && !como(ANA, 'centroCambiarRol', id, EVA, 'jefatura').error && rol(EVA) === 'jefatura',
    'Unidad compartida: misma protección, con el admin que ya había');
  gas.datos.ss[id].dueno = ANA;

  // --- planificación compartida (mismas cuentas): un texto que empieza por «=» no entra como fórmula ---
  id = montar('CEIP Cuatro');
  var F = '=IMPORTXML("http://x.es","/")', U = '=HYPERLINK("http://x.es")';
  function mia(e) { sinCache(); return como(e, 'listarSesiones').filter(function (x) { return x.titulo === F; }); }
  var u = como(LUIS, 'crearPlanUnidad', U, 'Lengua', '3º EP');
  como(LUIS, 'crearSesion', { titulo: F, descripcion: F, paginas: F, deberes: F, unidadId: u.unidadId, asignaciones: [] });
  var ses = mia(LUIS)[0] || {};
  ok(ses.descripcion === F && ses.paginas === F && ses.deberes === F, 'planificador: título, descripción, páginas y deberes entran como texto');
  como(LUIS, 'editarSesion', ses.sesionId, { titulo: F, descripcion: F + '2', paginas: F, unidadId: u.unidadId, asignaciones: [] });
  ok((mia(LUIS)[0] || {}).descripcion === F + '2', 'planificador: al editar, también');
  ok(!como(LUIS, 'planCompartidoSembrar', 'Lengua', '3º EP', []).error, 'compartir la unidad');
  sinCache();
  var bajada = como(EVA, 'planCompartidoDescargar', 'Lengua', '3º EP', U, []);
  ok(bajada && bajada.creadas === 1 && bajada.unidad === U && mia(EVA).length === 1 && mia(EVA)[0].descripcion === F + '2',
    'un compañero se la descarga: llega como texto, nombre de la unidad incluido');
  sinCache();
  bajada = como(EVA, 'planCompartidoDescargar', 'Lengua', '3º EP', U, []);
  ok(bajada && bajada.actualizadas === 1 && mia(EVA).length === 1, 'al volver a descargarla se actualiza, sin duplicarse ni volverse fórmula');
  ok(JSON.stringify(gas.datos.ss).indexOf('#ERROR!') < 0, 'ninguna celda ha quedado como fórmula');

  // --- segunda revisión independiente ---
  id = montar('CEIP Cinco');
  como(ANA, 'centroCambiarRol', id, EVA, 'jefatura');
  alu = como(LUIS, 'diversidadCrear', { nombre: "'Ana López", profesionales: [{ email: PEPA, papel: 'PT' }] }).alumnoId;
  sinCache();
  ok(como(LUIS, 'diversidadVista').alumnos.length === 1, 'un nombre con apóstrofo delante no hace invisible la ficha');
  function div() { return hoja(id, '_diversidad'); }
  function veFichas(e) { sinCache(); return como(e, 'diversidadVista').alumnos.length; }
  var conPepa = copia(div()[1]), otra = como(LUIS, 'diversidadCrear', { nombre: 'Leo', profesionales: [] }).alumnoId;
  como(LUIS, 'diversidadGuardar', alu, { nombre: 'Ana López', profesionales: [] });
  ok(veFichas(PEPA) === 0 && veFichas(LUIS) === 2, 'quitar a una profesional: deja de verla y las demás fichas siguen valiendo');
  var sinPepa = copia(div()[1]); div()[1] = conPepa;
  ok(veFichas(PEPA) === 0 && como(ANA, 'diversidadVista').alteradas === 1, 'pegar su fila antigua no se la devuelve, y administración lo ve');
  div()[1] = sinPepa;
  var deLeo = copia(div()[2]);
  ok(!como(LUIS, 'diversidadBorrar', otra).error && veFichas(LUIS) === 1, 'borrar una ficha');
  div().push(deLeo);
  ok(veFichas(LUIS) === 1, 'pegar una ficha borrada no la recupera');
  div().pop();
  // Copia de la fila buena, encima, con otra profesional.
  var falsa = copia(sinPepa); falsa[4] = JSON.stringify([{ email: PEPA, papel: 'PT' }]);
  div().splice(1, 0, falsa); sinCache();
  rev = como(ANA, 'centroRevision', id);
  ok(rev.fichas.filter(function (f) { return !f.aviso; }).map(function (f) { return f.fila; }).join() === '3', 'revisión: la buena sale aceptada y la copia falsa, con aviso');
  roles = {}; roles[LUIS] = 'miembro'; roles[EVA] = 'jefatura'; roles[PEPA] = 'miembro';
  ok(!como(ANA, 'centroConfirmar', id, { huella: rev.huella, roles: roles, fichas: [2, 3] }).error && veFichas(PEPA) === 0 && veFichas(LUIS) === 1,
    'aun marcando las dos, gana la buena');
  div().splice(1, 1);
  div()[1][4] = JSON.stringify([{ email: PEPA, papel: 'PT' }]); sinCache();
  ok(!!como(ANA, 'centroRevision', id).fichas[0].aviso, 'cambiar solo los profesionales también sale con aviso');
  ok(['5', '{}', '[null]', 'x'].every(function (v) { div()[1][4] = v; sinCache(); return !como(ANA, 'centroRevision', id).error; }), 'una celda mal formada no impide revisar');
  // Quitar una fila repetida en mayúsculas no echa a la persona real.
  hoja(id, '_roster').push(['LUIS@x.es', 'L', 'admin', 'activo', '', '', '']); sinCache();
  rev = como(ANA, 'centroRevision', id);
  como(ANA, 'centroConfirmar', id, { huella: rev.huella, roles: roles, fichas: [2] });
  ok(gas.datos.ss[id].editores.indexOf(LUIS) >= 0 && rol(LUIS) === 'miembro' && !filaDe(id, 'LUIS@x.es'), 'quitar una fila repetida no echa a la persona real');
  filaDe(id, LUIS)[3] = 'baja'; sinCache();
  ok(como(ANA, 'centroVista').alteradas === 1 && como(ANA, 'centroRevision', id).miembros.some(function (m) { return m.email === LUIS && !m.ok; }), 'dar de baja a alguien a mano también se avisa');
  filaDe(id, LUIS)[3] = 'activo';
  como(ANA, 'centroCambiarRol', id, LUIS, 'admin');
  ok(!!como(LUIS, 'centroCambiarRol', id, LUIS, 'jefatura').error, 'un admin no se pasa a jefatura (podría confirmar a quien propuso)');
  // Pestaña protegida al estrenar la firma: mensaje claro y, cuando entra quien puede, funciona.
  antiguo(id);
  var clave = 'CENTRO_EP_' + id, firmar = gas.globals.LockService.getScriptLock;
  gas.globals.LockService.getScriptLock = function () { throw new Error('protegida'); };
  ok(/administra/.test(como(LUIS, 'centroRevision', id).error), 'si no se puede preparar el centro, lo dice claro');
  gas.globals.LockService.getScriptLock = firmar;
  ok(rol(ANA) === 'admin' && !!gas.datos.props.script[clave], 'y se prepara cuando entra quien puede');
  gas.datos.props.script[clave] = gas.datos.props.script[clave].replace(/^(\d+)\.\d+/, '$1');
  ok(rol(ANA) === 'admin' && veFichas(EVA) === 1, 'vale la marca de la primera versión publicada (sin época de fichas)');

  // Editar tampoco crea fórmulas.
  var cl = como(LUIS, 'crearClase', { nombre: F, curso: '3º EP', alumnos: [] });
  ok(!cl.error && !como(LUIS, 'editarClase', cl.claseId, { nombre: F + '3', color: '' }).error, 'editar un grupo');
  var f0 = como(LUIS, 'diversidadGuardarApartado', como(LUIS, 'diversidadVista').alumnos[0].alumnoId, 'medidas', '= ritmo');
  ok(!f0.error, 'guardar un apartado de la ficha');
  como(ANA, 'centroCambiarRol', id, LUIS, 'jefatura');
  ok(!como(LUIS, 'centroGuardarAusencias', [{ email: EVA, motivo: F }], []).error, 'marcar una ausencia');
  ok(JSON.stringify(gas.datos.ss).indexOf('#ERROR!') < 0, 'al editar tampoco queda ninguna fórmula');
};
