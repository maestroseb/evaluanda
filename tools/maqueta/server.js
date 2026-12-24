// Servidor de la maqueta: ejecuta los .gs reales sobre el emulador y sirve ui.html.
// Uso: node server.js [puerto]   (REPO por defecto: la raíz de este repositorio)
'use strict';
var fs = require('fs'), path = require('path'), http = require('http'), vm = require('vm');
var REPO = process.env.REPO || path.resolve(__dirname, '..', '..');
var DB = path.join(__dirname, 'db.json');
var PUERTO = +process.argv[2] || 8080;
var LATENCIA = +(process.env.LAT || 120); // ms, simula el viaje a Apps Script

// CUENTAS=1: varias cuentas (el módulo Centro). Cada llamada a /run puede llevar `como: 'nombre.apellido@…'`;
// sin él, y en la página, es la del profe de ejemplo. Necesita una base creada también con CUENTAS=1.
var PROFE = 'profe@demo.es', cuenta = PROFE;

var ctx;
var gas = require('./gas')({ repo: REPO, db: DB, global: function () { return ctx; }, usuario: process.env.CUENTAS ? function () { return cuenta; } : null });
var SCRIPTS = fs.readdirSync(REPO).filter(function (f) { return /\.gs$/.test(f); }).sort().map(function (f) {
  return new vm.Script(fs.readFileSync(path.join(REPO, f), 'utf8'), { filename: f });
});
// Cada petición es una EJECUCIÓN nueva, como en Apps Script: las variables globales
// (cuaderno ya abierto, propiedades leídas…) se reinician; los datos siguen en `gas`.
function nuevaEjecucion() {
  ctx = vm.createContext(Object.assign({}, gas.globals));
  SCRIPTS.forEach(function (s) { s.runInContext(ctx); });
  // El nombre de cada cuenta sale de su correo: «ana.gil@…» → «Ana Gil».
  if (process.env.CUENTAS) ctx.nombreDe_ = function () { return cuenta.split('@')[0].replace(/(^|\.)(.)/g, function (_, p, l) { return (p && ' ') + l.toUpperCase(); }); };
  // EXTERNO=1: CSS y JS como en producción, desde /codigo/ (carga-externa.html).
  if (process.env.EXTERNO) ctx.EXTERNO_ = externo().datos;
  // FLAGS=a,b abre esas banderas en pruebas a todo el mundo (p. ej. un módulo aún en privado).
  (process.env.FLAGS || '').split(',').filter(Boolean).forEach(function (f) { ctx.CONFIG.FLAGS[f.trim()] = '*'; });
}
nuevaEjecucion();

if (!fs.existsSync(DB)) {
  console.log('Creando datos de ejemplo…');
  ctx.crearDatosEjemplo();
  gas.guardar();
}

var SHIM = '<script>(function(){var q=new URLSearchParams(location.search),p={};q.forEach(function(v,k){p[k]=v;});' +
  'function corredor(ok,ko,u){return new Proxy({},{get:function(_,fn){' +
  'if(fn==="withSuccessHandler")return function(f){return corredor(f,ko,u);};' +
  'if(fn==="withFailureHandler")return function(f){return corredor(ok,f,u);};' +
  'if(fn==="withUserObject")return function(x){return corredor(ok,ko,x);};' +
  'return function(){var args=[].slice.call(arguments);window.__llamadas=(window.__llamadas||[]);window.__llamadas.push(fn);' +
  'fetch("/run",{method:"POST",body:JSON.stringify({fn:fn,args:args})}).then(function(r){return r.json();}).then(function(r){' +
  'if(r.error){if(ko)ko(new Error(r.error),u);}else if(ok)ok(r.res,u);},' +
  // Sin red (o petición cortada) Apps Script llama al manejador de fallo con este error.
  'function(){if(ko)ko(new Error("NetworkError: Connection failure due to HTTP 0"),u);});};}});}' +
  'window.google={script:{run:corredor(),url:{getLocation:function(cb){cb({parameter:p,hash:""});}},' +
  'history:{push:function(){},replace:function(){},setChangeHandler:function(){}},host:{close:function(){},setHeight:function(){},setWidth:function(){},editor:{focus:function(){}}}}};})();</script>';

function externo() {
  var x = require('../../.github/workflows/externalizar.js'), a = x.archivos(REPO);
  return { archivos: a, datos: x.datos(a, 'http://localhost:' + PUERTO + '/codigo/') };
}
function enviar(res, code, tipo, cuerpo) { res.writeHead(code, { 'Content-Type': tipo }); res.end(cuerpo); }

http.createServer(function (req, res) {
  var url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/run') {
    var b = '';
    req.on('data', function (c) { b += c; });
    req.on('end', function () {
      var m = JSON.parse(b), out;
      try {
        cuenta = m.como || PROFE;
        nuevaEjecucion();
        if (typeof ctx[m.fn] !== 'function' || /_$/.test(m.fn)) throw new Error('Función no disponible: ' + m.fn);
        out = { res: ctx[m.fn].apply(null, m.args) };
        gas.guardar();
      } catch (e) {
        console.error('[run] ' + m.fn + ': ' + (e && e.stack || e));
        out = { error: String(e && e.message || e) };
      }
      setTimeout(function () { enviar(res, 200, 'application/json', JSON.stringify(out === undefined ? {} : out)); }, LATENCIA);
    });
    return;
  }
  // Llamadas caras hechas desde que arrancó (pruebas: aperturas de la hoja, lecturas…).
  if (url.pathname === '/contadores') return enviar(res, 200, 'application/json', JSON.stringify(gas.contadores));
  if (url.pathname.indexOf('/codigo/') === 0) {
    var ex = externo().archivos, js = /\.js$/.test(url.pathname);
    res.setHeader('Access-Control-Allow-Origin', '*');
    return enviar(res, 200, js ? 'text/javascript' : 'text/css', ex[js ? 'js' : 'css'].texto);
  }
  if (url.pathname === '/') {
    var p = {}; url.searchParams.forEach(function (v, k) { p[k] = v; });
    try {
      cuenta = PROFE;
      nuevaEjecucion();
      var html = ctx.doGet({ parameter: p }).getContent();
      return enviar(res, 200, 'text/html; charset=utf-8', html.replace(/<head>/i, '<head>' + SHIM));
    } catch (e) { console.error(e); return enviar(res, 500, 'text/plain', String(e.stack)); }
  }
  var f = path.join(REPO, 'docs', path.basename(url.pathname));
  if (fs.existsSync(f)) return enviar(res, 200, 'image/png', fs.readFileSync(f));
  enviar(res, 404, 'text/plain', 'no');
}).listen(PUERTO, function () { console.log('Maqueta en http://localhost:' + PUERTO); });
