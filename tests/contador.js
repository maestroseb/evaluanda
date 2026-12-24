// Contador de uso (docs/contador/Codigo.gs) sobre el emulador de la maqueta.
'use strict';
var fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
var REPO = path.join(__dirname, '..');

module.exports = function (ok) {
  var gas = require('../tools/maqueta/gas.js')({ repo: REPO, usuario: function () { return 'autor@x.es'; },
    db: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'contador-')), 'db.json'), global: function () { return con; } });
  var con = vm.createContext(Object.assign({}, gas.globals)), hoy = '2026-12-01';
  vm.runInContext(fs.readFileSync(path.join(REPO, 'docs/contador/Codigo.gs'), 'utf8') + '\nhoy_ = function () { return __hoy(); }; json_ = function (o) { return o; };',
    Object.assign(con, { __hoy: function () { return hoy; } }));
  function ping(correo, nombre, token) {
    return con.doPost({ postData: { contents: JSON.stringify({ token: token || con.TOKEN, correo: correo, nombre: nombre, version: 7 }) } });
  }
  function hoja(n) { return gas.datos.ss[gas.datos.props.script.hojaId].sheets.filter(function (x) { return x.name === n; })[0]; }
  function llenas(n) { return hoja(n).data.slice(1).filter(function (f) { return f && f.some(function (v) { return v !== '' && v != null; }); }); }
  function usuario(c) { return con.consolidar().filas.filter(function (f) { return f[0] === c; })[0]; }

  ok(ping('a@x.es', 'Ana').ok === false, 'con el token de la plantilla no se registra nada');
  con.TOKEN = 'secreto';
  ok(ping('a@x.es', 'Ana', 'otro').ok === false && !gas.datos.props.script.hojaId, 'con otro token, tampoco');
  var F = '=IMPORTXML("http://x.es","/")';
  ping(' A@x.es ', 'Ana'); ping('a@x.es', 'Ana'); ping('b@x.es', F);
  hoy = '2026-12-02'; ping('a@x.es', 'Ana G.');
  ok(usuario('a@x.es').join() === 'a@x.es,Ana G.,2026-12-01,2026-12-02,2,7', 'primer y último acceso, y un día de uso por fecha');
  ok(usuario('b@x.es')[1] === F && JSON.stringify(gas.datos.ss).indexOf('#ERROR!') < 0, 'un nombre que empieza por «=» entra y se consolida como texto');
  ok(llenas('accesos').length === 0 && usuario('a@x.es')[4] === 2, '«accesos» queda vacía y repetir la consolidación no cuenta de más');
  hoy = '2026-12-03'; ping('a@x.es', 'Ana G.');
  hoja('accesos').max = hoja('accesos').data.length;
  ok(usuario('a@x.es')[4] === 3 && llenas('accesos').length === 0, 'se vacía aunque los accesos ocupen la hoja entera');
  hoja('usuarios').max = hoja('usuarios').data.length;
  ping('c@x.es', 'Cris');
  ok(con.consolidar().filas.length === 3 && llenas('usuarios').length === 3, 'un usuario nuevo cabe aunque «usuarios» esté llena');
  hoja('usuarios').data[1] = ['', '', '', '', '', '']; ping('c@x.es', 'Cris');
  ok(con.consolidar().filas.length === 2 && llenas('usuarios').length === 2, 'una fila en blanco por medio no duplica ni cuenta como usuario');
  hoja('accesos').data.splice(1, hoja('accesos').data.length, [vm.runInContext('new Date(2026, 11, 5, 12)', con), 'c@x.es', 'Cris', 7]);
  ok(usuario('c@x.es')[3] === '2026-12-05', 'los accesos antiguos, que Sheets convirtió en fecha, también valen');
  var id = gas.datos.props.script.hojaId;
  con.SpreadsheetApp = Object.assign({}, gas.globals.SpreadsheetApp, { openById: function () { throw new Error('servicio'); } });
  ok(ping('a@x.es', 'Ana').ok === false && gas.datos.props.script.hojaId === id, 'un fallo pasajero al abrir la hoja no crea otra');
  con.SpreadsheetApp = gas.globals.SpreadsheetApp;
};
