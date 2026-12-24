// Genera el código de la API del conector de IA (MCP): el Api.gs que cada profe
// pega en su propio proyecto de Apps Script.
//
// Por qué se GENERA: la API tiene que crear unidades, actividades, carpetas y
// rúbricas, y clonar unidades, con las MISMAS reglas que la app (numeración UD,
// adaptación de criterios al nivel, rúbricas deduplicadas…). Reescribirlas a
// mano en la API acabaría desincronizándose. Así que se empaquetan los módulos
// reales de la app (Datos, Unidades, Actividades, Rubricas…) dentro de una
// función, con:
//   · propiedades VIRTUALES: el proyecto de la API tiene su propio almacén, no
//     el de la app; lo que los módulos leen de ahí se les da desde la
//     configuración que la app incrusta al descargarlo (puntero al cuaderno,
//     marcas de migración), de CIF_KEY (la clave de cifrado) y del cuaderno (el
//     curso activo), y lo que escriben se queda en memoria (nunca toca la app);
//   · los módulos que la API no necesita (papelera, Drive, informes…) como
//     sustitutos que fallan con un error claro si algo llegara a usarlos;
//   · la capa de acciones (api.js), que es lo único que se expone.
//
// El paquete NO se publica: sale de la propia app (Ajustes › Conector de IA),
// para quien ya la usa. Ver docs/mcp/README.md.
//
// Uso: node tools/mcp/construir.js [salida]   (por defecto, mcp-api.html en la raíz)
// La salida es base64 de {version, codigo, manifiesto} (y aparte, mcp-version.html
// con la versión): las lee Mcp.gs.
'use strict';
var fs = require('fs'), path = require('path'), crypto = require('crypto');

var AQUI = __dirname;
var REPO_POR_DEFECTO = path.resolve(AQUI, '..', '..');

// Módulos de la app que viajan en el paquete (en este orden, el alfabético de la
// app). Los que no están y se nombran desde estos quedan como sustitutos.
var MODULOS = ['Calendario', 'Clases', 'Comentarios', 'Config', 'Cripto', 'Curriculo', 'Cursos',
  'Datos', 'Evaluaciones', 'Instancia', 'MapaPropio', 'Notas', 'Planner', 'Rubricas', 'Tareas',
  'Unidades', 'Actividades'];

// Funciones de módulos ausentes que la API sí recorre y que deben ser inocuas
// (no hacer nada) en vez de fallar. Imágenes: al editar una sesión, la app manda
// a la papelera de Drive las imágenes que su descripción deja de usar; la API no
// borra nada (y no tiene permiso de Drive).
var INOCUAS = { Imagenes: ['papelearHuerfanas_'] };

// Propiedades del usuario que leen los módulos y ya están resueltas en la API:
// las marcas de migración y el puntero/clave/curso van en propiedadesVirtuales_
// (exterior.js); el resto son preferencias que la API no necesita (sin ellas, el
// valor por defecto) o memos que solo duran la llamada.
var PROPS_CONOCIDAS = ['backfillCursos', 'backfillPlanner', 'nombresTexto', 'unidadesNumeradas', 'esquemaOk',
  'cuadernoId', 'cuadernoIdMirror', 'cifKey', 'cursoActivo', 'colsRapidas', 'escalasPersonales', 'notasRev',
  'mcpDescargada']; // (Cursos.fijar_: la API no cambia de curso)

function leer_(repo, f) { return fs.readFileSync(path.join(repo, f), 'utf8'); }

/** Nombres definidos en lo alto de cada .gs de la app: {nombre: archivo}. */
function definiciones_(repo) {
  var def = {};
  fs.readdirSync(repo).filter(function (f) { return /\.gs$/.test(f); }).forEach(function (f) {
    var s = leer_(repo, f), m, re = /^(?:function|var)\s+([A-Za-z0-9_$]+)/gm;
    while ((m = re.exec(s))) if (!def.hasOwnProperty(m[1])) def[m[1]] = f;
  });
  return def;
}

/** Sin comentarios (aproximado, solo para buscar nombres usados). */
function sinComentarios_(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
}

/**
 * Sustitutos de lo que nombran los módulos incluidos y vive en archivos que no
 * viajan: un módulo (objeto) cuyas funciones fallan, o una función suelta que falla.
 */
function sustitutos_(repo, incluidos) {
  var def = definiciones_(repo), usados = {};
  incluidos.forEach(function (f) {
    (sinComentarios_(leer_(repo, f)).match(/[A-Za-z_$][A-Za-z0-9_$]*/g) || []).forEach(function (id) {
      if (Object.prototype.hasOwnProperty.call(def, id) && incluidos.indexOf(def[id]) < 0) usados[id] = def[id];
    });
  });
  return Object.keys(usados).sort().map(function (id) {
    var esModulo = new RegExp('^var\\s+' + id + '\\s*=\\s*\\(function', 'm').test(leer_(repo, usados[id]));
    if (esModulo) {
      var inocuas = INOCUAS[id] || [];
      return 'var ' + id + ' = noDisponible_(' + JSON.stringify(id) + ', ' + JSON.stringify(inocuas) + ');';
    }
    if (/^[A-Z][A-Z0-9_]*$/.test(id)) return 'var ' + id + ' = {};'; // constante (p. ej. un catálogo)
    return 'function ' + id + '() { throw new Error(' +
      JSON.stringify('Esto no se puede hacer desde la IA (' + id + '). Hazlo desde la app.') + '); }';
  }).join('\n');
}

/**
 * Quita comentarios y sangría (minificar.js: mismo resultado token a token). Si
 * no está acorn (en local), el código va tal cual: funciona igual, solo pesa más.
 */
function aligerar_(codigo) {
  var min;
  try { min = require('../../.github/workflows/minificar.js'); require('acorn'); } catch (e) { return codigo; }
  return min.aligerarJs_(codigo);
}

function construir(opts) {
  opts = opts || {};
  var repo = opts.repo || REPO_POR_DEFECTO;
  var archivos = MODULOS.map(function (m) { return m + '.gs'; });
  var exterior = leer_(AQUI, 'exterior.js'), capa = leer_(AQUI, 'api.js');
  // La capa y lo exterior comparten ámbito con los módulos: un nombre repetido
  // pisaría una función de la app sin avisar.
  var def = definiciones_(repo), choques = [];
  [exterior, capa].forEach(function (s) {
    var m, re = /^(?:function|var)\s+([A-Za-z0-9_$]+)/gm;
    while ((m = re.exec(s))) if (archivos.indexOf(def[m[1]]) >= 0) choques.push(m[1] + ' (' + def[m[1]] + ')');
  });
  if (choques.length) throw new Error('La capa de la API repite nombres de la app: ' + choques.join(', '));
  // Propiedades del usuario que leen los módulos: en la API son virtuales (exterior.js).
  // Una nueva hay que clasificarla: si es una marca de migración de una vez, va en
  // la base de propiedadesVirtuales_ (si no, la migración correría en CADA llamada).
  var nuevas = [];
  archivos.forEach(function (f) {
    var m, re = /propUsuario_\('([A-Za-z0-9_]+)'/g, src = leer_(repo, f);
    while ((m = re.exec(src))) if (PROPS_CONOCIDAS.indexOf(m[1]) < 0 && nuevas.indexOf(m[1]) < 0) nuevas.push(m[1]);
  });
  if (nuevas.length) throw new Error('Propiedades de usuario nuevas en los módulos de la API: ' + nuevas.join(', ') +
    '. Clasifícalas en tools/mcp/construir.js (PROPS_CONOCIDAS) y, si son marcas de migración, en exterior.js.');
  var cuerpo = [
    '// ---- Módulos de Evaluanda (copia exacta de los de la app) ----',
    archivos.map(function (f) { return '// ==== ' + f + ' ====\n' + leer_(repo, f); }).join('\n'),
    '// ---- Lo que la API no necesita (falla con un error claro si se usara) ----',
    sustitutos_(repo, archivos),
    '// ---- Capa de la API ----',
    capa
  ].join('\n');
  // Los módulos ven PropertiesService como el virtual (parámetro que tapa al de
  // Apps Script); la capa recibe además el real, para sus propiedades del script.
  // La cabecera (qué es, licencia, cómo configurarlo) se conserva al aligerar.
  var cab = (exterior.match(/^\/\*\*[\s\S]*?\*\/\n/) || [''])[0];
  var codigo = exterior.slice(cab.length) + '\n' +
    'var MCP_ = (function (PropertiesService, PROPS_REALES_) {\n' + cuerpo +
    '\nreturn { doPost: doPost_, doGet: doGet_ };\n' +
    '})(propiedadesVirtuales_(PropertiesService, MCP_CONFIG_), PropertiesService);\n';
  // Dos versiones: la del código entero (antes de aligerar, para que no dependa de si
  // había acorn), que distingue cualquier cambio; y la FUNCIONAL, la de lo que ve la
  // IA (capa, herramientas, manifiesto), que es la que Ajustes ofrece actualizar.
  // Un arreglo dentro de un módulo de la app no la cambia: no hace falta avisar a
  // cada profe por cada despliegue.
  function hash(t) { return crypto.createHash('sha256').update(t).digest('hex').slice(0, 10); }
  var manifiesto = leer_(AQUI, 'appsscript.json');
  var version = hash(codigo), funcional = hash(capa + exterior + manifiesto);
  if (opts.aligerar !== false) codigo = aligerar_(codigo);
  codigo = (cab + codigo).replace('__VERSION__', funcional);
  return { version: version, funcional: funcional, codigo: codigo, manifiesto: manifiesto };
}

module.exports = { construir: construir, MODULOS: MODULOS };

if (require.main === module) {
  var salida = process.argv[2] || path.join(REPO_POR_DEFECTO, 'mcp-api.html');
  var r = construir();
  fs.writeFileSync(salida, Buffer.from(JSON.stringify(r)).toString('base64') + '\n');
  // Solo la versión, aparte: Ajustes la compara con la de la API del profe sin
  // tener que leer (ni decodificar) el paquete entero.
  fs.writeFileSync(path.join(path.dirname(salida), 'mcp-version.html'), r.funcional + '\n');
  console.log('API del conector ' + r.funcional + ' (código ' + r.version + '): ' + r.codigo.length + ' bytes → ' + salida);
}
