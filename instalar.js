// Instala Evaluanda en tu cuenta de Google (npm run instalar-app) o la actualiza
// (npm run actualizar-app). Guía: docs/instalar.md.
//
// Prepara una copia en .construido/ (con el código aligerado), la sube con clasp —la
// herramienta oficial de Google— y la publica como aplicación web. Lo que identifica tu
// instalación queda en instalacion.json: guárdalo, hace falta para actualizar.
'use strict';
var fs = require('fs'), path = require('path'), cp = require('child_process'), crypto = require('crypto');
var RAIZ = __dirname, OBRA = path.join(RAIZ, '.construido'), DATOS = path.join(RAIZ, 'instalacion.json');
var CLASP = path.join(RAIZ, 'node_modules', '@google', 'clasp', 'build', 'src', 'index.js');
var API = 'https://script.google.com/home/usersettings';

function parar(m) { console.error('\n✗ ' + m); process.exit(1); }
function paso(m) { console.log('\n▸ ' + m); }

/** Ejecuta clasp en la copia. Devuelve lo que escribe; `ver`: en pantalla (para iniciar sesión). */
function clasp(args, ver) {
  var r = cp.spawnSync(process.execPath, [CLASP].concat(args), { cwd: OBRA, encoding: 'utf8', stdio: ver ? 'inherit' : ['ignore', 'pipe', 'pipe'] });
  var s = (r.stdout || '') + (r.stderr || '');
  if (/has not enabled the Apps Script API/i.test(s)) {
    parar('Falta activar la API de Apps Script en tu cuenta: abre ' + API + ', actívala, espera un minuto y repite.');
  }
  return { ok: r.status === 0, texto: s.trim() };
}
function preguntar(rl, texto) { return new Promise(function (ok) { rl.question(texto, function (r) { ok(r.trim()); }); }); }

/** Copia de la app lista para subir, con el acceso elegido. */
function construir(acceso) {
  fs.mkdirSync(OBRA, { recursive: true });
  fs.readdirSync(OBRA).forEach(function (f) { if (/\.(gs|html|json)$/.test(f)) fs.unlinkSync(path.join(OBRA, f)); });
  try { cp.execFileSync(process.execPath, [path.join(RAIZ, 'tools', 'mcp', 'construir.js')], { stdio: 'pipe' }); }
  catch (e) { console.log('  Aviso: no se pudo preparar el conector de IA; el resto de la app no cambia.'); }
  var app = fs.readdirSync(RAIZ).filter(function (f) { return /\.(gs|html)$/.test(f) && f !== 'Despliegue.gs'; }).sort();
  var h = crypto.createHash('sha256');
  app.forEach(function (f) {
    var t = fs.readFileSync(path.join(RAIZ, f));
    h.update(f).update(t);
    fs.writeFileSync(path.join(OBRA, f), t);
  });
  var m = JSON.parse(fs.readFileSync(path.join(RAIZ, 'appsscript.json'), 'utf8'));
  m.webapp.access = acceso;
  fs.writeFileSync(path.join(OBRA, 'appsscript.json'), JSON.stringify(m, null, 2) + '\n');
  // Huella de la versión: la app la usa para no mezclar resultados guardados por otra.
  fs.writeFileSync(path.join(OBRA, 'Despliegue.gs'), "var DESPLIEGUE_ = '" + h.digest('hex').slice(0, 40) + "';\n");
  try { cp.execFileSync(process.execPath, [path.join(RAIZ, '.github', 'workflows', 'minificar.js')], { cwd: OBRA, stdio: 'pipe' }); }
  catch (e) {
    ['cliente.html', 'estilos.html', 'estilos-impresion.html'].forEach(function (f) { fs.copyFileSync(path.join(RAIZ, f), path.join(OBRA, f)); });
    console.log('  Aviso: no se pudo aligerar el código; funciona igual, pero tarda algo más en abrir.');
  }
}

function cuenta() { var m = /[\w.+-]+@[\w.-]+/.exec(clasp(['login', '--status']).texto); return m ? m[0].replace(/\.$/, '') : ''; }

/** Sube la copia y la publica (la misma dirección si ya había una). Guarda los datos según los va sabiendo. */
function publicar(d) {
  fs.writeFileSync(path.join(OBRA, '.clasp.json'), JSON.stringify({ scriptId: d.scriptId }) + '\n');
  paso('Subiendo el código…');
  var r = clasp(['push', '-f']);
  if (!r.ok || !/Pushed \d+ files/i.test(r.texto)) parar('Google no ha aceptado el código:\n' + r.texto);
  paso('Publicando…');
  r = clasp(['deploy', '-d', 'Evaluanda ' + new Date().toISOString().slice(0, 10)].concat(d.implementacion ? ['-i', d.implementacion] : []));
  var m = /-\s+(AKfyc[\w-]+)\s+@/.exec(r.texto);
  if (!r.ok || !m) parar('El código está subido, pero no se ha podido publicar. Repite con «npm run actualizar-app».\n' + r.texto);
  d.implementacion = m[1];
  guardar(d);
}
function guardar(d) { fs.writeFileSync(DATOS, JSON.stringify(d, null, 2) + '\n'); }

async function principal() {
  if (!fs.existsSync(CLASP)) parar('Falta un paso: ejecuta antes «npm install» en esta carpeta.');
  var actualizar = process.argv.indexOf('--actualizar') >= 0;
  var d = fs.existsSync(DATOS) ? JSON.parse(fs.readFileSync(DATOS, 'utf8')) : null;
  if (actualizar && !d) parar('No encuentro instalacion.json. Cópialo a esta carpeta desde la que usaste para instalar.');
  if (!actualizar && d) parar('Aquí ya hay una instalación. Para ponerla al día: npm run actualizar-app');
  fs.mkdirSync(OBRA, { recursive: true });
  var rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });

  var correo = cuenta();
  if (correo && !(d && d.cuenta === correo)) {
    if (!/^s/i.test(await preguntar(rl, '\nSesión iniciada como ' + correo + '. ¿Usar esta cuenta? (s/n) '))) correo = '';
  }
  if (!correo) {
    rl.pause();
    paso('Inicia sesión en el navegador con la cuenta que será dueña de la app.');
    clasp(['login'], true);
    rl.resume();
    correo = cuenta();
    if (!correo) parar('No se ha podido iniciar sesión.');
  }
  if (d && d.cuenta !== correo) parar('Esta instalación es de ' + d.cuenta + ', y has entrado como ' + correo + '.');

  if (!d) {
    var r = await preguntar(rl, '\n¿Quién podrá usar la app?\n  1) Solo cuentas @' + correo.split('@')[1] + '\n' +
      (/@g\.educaand\.es$/.test(correo) ? '     (son las de todos los centros públicos de Andalucía, no solo las del tuyo)\n' : '') +
      '  2) Cualquier persona con cuenta de Google\nEscribe 1 o 2: ');
    if (r !== '1' && r !== '2') parar('Respuesta no válida; no se ha creado nada.');
    d = { cuenta: correo, acceso: r === '1' ? 'DOMAIN' : 'ANYONE' };
  }
  rl.close();

  paso('Preparando la app…');
  construir(d.acceso);
  if (!d.scriptId) {
    paso('Creando el proyecto en tu cuenta…');
    var c = path.join(OBRA, '.clasp.json');
    if (fs.existsSync(c)) fs.unlinkSync(c);
    var n = clasp(['create', '--type', 'standalone', '--title', 'Evaluanda']);
    if (!fs.existsSync(c)) parar('No se ha podido crear el proyecto:\n' + n.texto);
    d.scriptId = JSON.parse(fs.readFileSync(c, 'utf8')).scriptId;
    guardar(d);
  }
  publicar(d);
  console.log('\n✓ Listo. Esta es la dirección de tu Evaluanda:\n\n  https://script.google.com/macros/s/' + d.implementacion + '/exec\n');
  console.log(actualizar ? 'El profesorado ya tiene la versión nueva al recargar.'
    : 'Ábrela tú antes que nadie: la primera vez pregunta la comunidad autónoma.\nGuarda una copia de instalacion.json: hace falta para actualizar.');
}
principal().catch(function (e) { parar(e.message); });
