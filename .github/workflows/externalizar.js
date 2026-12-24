// Saca el CSS y el JS (ya aligerados) a la web pública, para que el navegador los guarde
// entre visitas. Los nombres llevan la huella del contenido: cada versión es un archivo nuevo.
//   node externalizar.js preparar <carpeta de la web>  → escribe codigo/*.js y codigo/*.css
//   node externalizar.js esperar [ya]                  → espera a que estén publicados (`ya`: no
//     hubo nada nuevo que subir, así que se mira sin la pausa inicial) y
//     añade EXTERNO_ a Despliegue.gs. Sin esa línea, la app los lleva incrustados.
'use strict';
var fs = require('fs'), path = require('path'), crypto = require('crypto');
var WEB = 'https://evaluanda.github.io/codigo/', GUARDAR = 20; // versiones que se conservan por tipo
var RAIZ = path.join(__dirname, '..', '..');

/** {js, css}: nombre, contenido y huella de integridad de cada archivo. */
function archivos(raiz) {
  function uno(origen, ext, envolver) {
    var m = fs.readFileSync(path.join(raiz, origen), 'utf8').match(/^<(\w+)>\n([\s\S]*)\n<\/\1>\s*$/);
    if (!m || m[2].indexOf('</' + m[1]) >= 0) throw new Error(origen + ': se esperaba una única etiqueta que envuelva todo el archivo');
    var txt = envolver(m[2]);
    return { nombre: crypto.createHash('sha256').update(txt).digest('hex').slice(0, 16) + ext, texto: txt,
      sri: 'sha384-' + crypto.createHash('sha384').update(txt).digest('base64') };
  }
  return {
    // Si el respaldo ya arrancó la app, el externo que llega tarde no la arranca otra vez.
    js: uno('cliente.html', '.js', function (t) { return 'if(!window.App){\n' + t + '\n}\n'; }),
    css: uno('estilos.html', '.css', function (t) { return t + '\n'; })
  };
}
function datos(a, base) {
  return { js: { url: base + a.js.nombre, sri: a.js.sri }, css: { url: base + a.css.nombre, sri: a.css.sri } };
}

function preparar(web) {
  var a = archivos(RAIZ), dir = path.join(web, 'codigo'), lista = path.join(dir, 'versiones.json');
  fs.mkdirSync(dir, { recursive: true });
  var v = fs.existsSync(lista) ? JSON.parse(fs.readFileSync(lista, 'utf8')) : { js: [], css: [] };
  ['js', 'css'].forEach(function (t) {
    fs.writeFileSync(path.join(dir, a[t].nombre), a[t].texto);
    v[t] = [a[t].nombre].concat(v[t].filter(function (n) { return n !== a[t].nombre; }));
    v[t].splice(GUARDAR).forEach(function (n) { fs.rmSync(path.join(dir, path.basename(n)), { force: true }); });
  });
  fs.writeFileSync(lista, JSON.stringify(v, null, 1) + '\n');
}

async function esperar(ya) {
  var a = archivos(RAIZ), fin = Date.now() + 12 * 60000;
  // Sin prisa: preguntar antes de que exista deja un 404 guardado unos minutos en la CDN.
  if (!ya) await new Promise(function (r) { setTimeout(r, 60000); });
  for (var t of ['js', 'css']) {
    for (;;) {
      var ok = await fetch(WEB + a[t].nombre, { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.text() : null; }).catch(function () { return null; });
      if (ok === a[t].texto) break;
      if (Date.now() > fin) throw new Error(a[t].nombre + ' no se ha publicado a tiempo');
      await new Promise(function (r) { setTimeout(r, 20000); });
    }
  }
  fs.appendFileSync(path.join(RAIZ, 'Despliegue.gs'), 'var EXTERNO_ = ' + JSON.stringify(datos(a, WEB)) + ';\n');
}

module.exports = { archivos: archivos, datos: datos };
if (require.main === module) {
  Promise.resolve(process.argv[2] === 'preparar' ? preparar(process.argv[3]) : esperar(process.argv[3] === 'ya'))
    .catch(function (e) { console.error(e.message); process.exit(1); });
}
