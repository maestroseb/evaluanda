// Aligera cliente.html (JS) , estilos.html y estilos-impresion.html (CSS) antes de subirlos a Apps Script.
//
// Los dos van incrustados en CADA carga de la app y llevan cientos de KB de
// comentarios y sangría. Este script SOLO QUITA: comentarios, sangría, espacios
// finales y líneas en blanco. En cliente.html, además, acorta los nombres internos
// (variables y funciones que no salen de su ámbito) y quita los espacios sobrantes
// entre símbolos. Cadenas, plantillas (`…`), propiedades y saltos de línea con código
// quedan byte a byte como en el original, que es lo que Apps Script sirve bien. (Un
// minificador de verdad —esbuild— reescribía cadenas y Apps Script servía el resultado
// roto: «SyntaxError: Invalid or unexpected token» y la app no arrancaba.)
//
// Comprobaciones (si alguna falla, el script aborta y no se sube nada):
//   · JS: los tokens del resultado son idénticos a los del original (acorn).
//   · Nombres: cada identificador sigue apuntando a la misma variable que antes
//     (eslint-scope); si algo no cuadra, se sube sin acortar.
//   · CSS: esbuild minifica original y resultado al mismo texto.
'use strict';
var fs = require('fs');
var acorn = require('acorn');
var esbuild = require('esbuild');

function analizar_(code) {
  var tokens = [], comentarios = [];
  acorn.parse(code, {
    ecmaVersion: 'latest', sourceType: 'script',
    onToken: tokens, onComment: comentarios
  });
  return { tokens: tokens, comentarios: comentarios };
}

/** ¿Cae la posición `pos` DENTRO de un token (cadena o plantilla multilínea)? */
function dentroDeToken_(tokens) {
  var largos = tokens.filter(function (t) { return t.end - t.start > 1; });
  var i = 0;
  // Las posiciones se consultan en orden creciente: basta un cursor.
  return function (pos) {
    while (i < largos.length && largos[i].end <= pos) i++;
    return i < largos.length && largos[i].start < pos && pos < largos[i].end;
  };
}

/** Quita sangría, espacios finales y líneas vacías, sin tocar el interior de tokens. */
function limpiarLineas_(code, dentro) {
  var out = [], pos = 0;
  code.split('\n').forEach(function (linea) {
    var ini = pos, fin = pos + linea.length;
    pos = fin + 1;
    var protIni = dentro(ini), protFin = dentro(fin);
    if (!protIni) linea = linea.replace(/^[ \t]+/, '');
    if (!protFin) linea = linea.replace(/[ \t]+$/, '');
    if (linea === '' && !protIni) return;
    out.push(linea);
  });
  return out.join('\n');
}

function aligerarJs_(code) {
  var a = analizar_(code);
  // 1) Fuera comentarios. Uno con salto de línea deja un salto (cuenta para la
  //    inserción automática de «;»); uno en línea, un espacio (no pega tokens).
  var partes = [], pos = 0;
  a.comentarios.forEach(function (c) {
    partes.push(code.slice(pos, c.start));
    var txt = code.slice(c.start, c.end);
    partes.push(c.type === 'Block' ? (txt.indexOf('\n') >= 0 ? '\n' : ' ') : '');
    pos = c.end;
  });
  partes.push(code.slice(pos));
  var sinCom = partes.join('');
  // 2) Sangría y líneas vacías (recalculando tokens sobre el texto nuevo).
  var res = limpiarLineas_(sinCom, dentroDeToken_(analizar_(sinCom).tokens));
  // 3) Prueba: misma secuencia de tokens que el original.
  var t1 = a.tokens, t2 = analizar_(res).tokens;
  if (t1.length !== t2.length) throw new Error('JS: distinto número de tokens');
  for (var i = 0; i < t1.length; i++) {
    if (t1[i].type.label !== t2[i].type.label || String(t1[i].value) !== String(t2[i].value) ||
        code.slice(t1[i].start, t1[i].end) !== res.slice(t2[i].start, t2[i].end)) {
      throw new Error('JS: el token ' + i + ' ha cambiado');
    }
  }
  return res;
}

var RESERVADAS = ('arguments await break case catch class const continue debugger default delete do else enum eval export extends false ' +
  'finally for function if implements import in instanceof interface let new null package private protected public return static super ' +
  'switch this throw true try typeof var void while with yield as is of').split(' ');

/** Ámbitos del código: variables en orden, a qué variable apunta cada posición y claves abreviadas ({a}). */
function ambitos_(code) {
  var ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', ranges: true });
  var abreviadas = new Set();
  (function ver(n) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(ver); return; }
    if (n.type === 'Property' && n.shorthand) abreviadas.add(n.key.range[0]);
    Object.keys(n).forEach(function (k) { if (k !== 'range') ver(n[k]); });
  })(ast);
  var global = require('eslint-scope').analyze(ast, { ecmaVersion: 2022, sourceType: 'script' }).globalScope;
  var vars = [], apunta = new Map(); // posición → índice de su variable
  (function baja(s) {
    if (s !== global) {
      if (s.dynamic || s.type === 'with') throw new Error('nombres: ámbito dinámico (eval / with)');
      s.variables.forEach(function (v) {
        if (v.name === 'arguments' && !v.defs.length) return;
        if (!s.isStrict && (s.type === 'block' || s.type === 'switch') && v.defs.some(function (d) { return d.type === 'FunctionName'; })) {
          throw new Error('nombres: función dentro de un bloque sin modo estricto: ' + v.name);
        }
        v.identifiers.concat(v.references.map(function (r) { return r.identifier; }))
          .forEach(function (id) { apunta.set(id.range[0], vars.length); });
        vars.push(v);
      });
    }
    s.childScopes.forEach(baja);
  })(global);
  return { global: global, vars: vars, apunta: apunta, abreviadas: abreviadas };
}

/** Nombre corto nº i: a, b… _, a0, a1… */
function nombreCorto_(i) {
  var A = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ$_', B = A + '0123456789';
  var n = A[i % A.length];
  for (i = Math.floor(i / A.length); i > 0; i = Math.floor((i - 1) / B.length)) n += B[(i - 1) % B.length];
  return n;
}

function acortarNombres_(code) {
  var a = ambitos_(code), nuevos = new Map();
  var fijos = new Set(RESERVADAS);
  a.global.variables.forEach(function (v) { fijos.add(v.name); });
  a.global.through.forEach(function (r) { fijos.add(r.identifier.name); }); // document, google…
  function usos(v) { return v.references.length; }
  // Un nombre vale si, dentro del ámbito, no se usa ninguna variable de fuera que ya lo tenga.
  (function baja(s) {
    var ocupados = new Set(), i = 0;
    s.through.forEach(function (r) { if (nuevos.has(r.resolved)) ocupados.add(nuevos.get(r.resolved)); });
    s.variables.slice().sort(function (x, y) { return usos(y) - usos(x); }).forEach(function (v) {
      if (s === a.global || (v.name === 'arguments' && !v.defs.length)) return;
      while (fijos.has(nombreCorto_(i)) || ocupados.has(nombreCorto_(i))) i++;
      nuevos.set(v, nombreCorto_(i++));
    });
    s.childScopes.forEach(baja);
  })(a.global);
  var sitios = Array.from(a.apunta.keys()).sort(function (x, y) { return x - y; }), partes = [], pos = 0;
  sitios.forEach(function (ini) {
    var v = a.vars[a.apunta.get(ini)], fin = ini + v.name.length;
    if (code.slice(ini, fin) !== v.name) throw new Error('nombres: no cuadra ' + v.name);
    partes.push(code.slice(pos, ini), (a.abreviadas.has(ini) ? v.name + ':' : '') + nuevos.get(v)); // {a} → {a:b}
    pos = fin;
  });
  var res = partes.join('') + code.slice(pos);
  // Prueba: los mismos identificadores, en el mismo orden, apuntan a las mismas variables; lo de fuera, igual.
  var b = ambitos_(res);
  function orden(x) {
    return Array.from(x.apunta.keys()).sort(function (p, q) { return p - q; }).map(function (p) { return x.apunta.get(p); }).join();
  }
  function fuera(x) { return x.global.through.map(function (r) { return r.identifier.name; }).join(); }
  if (orden(a) !== orden(b) || fuera(a) !== fuera(b)) throw new Error('nombres: el resultado no equivale al original');
  return res;
}

/** Espacios que no separan nada («a = b» → «a=b»). Los saltos de línea se quedan. */
function quitarEspacios_(code) {
  var SIMBOLO = /[(){}\[\],;:?=<>&|!*%]/, t1 = analizar_(code).tokens, partes = [], pos = 0;
  t1.forEach(function (t, i) {
    var hueco = code.slice(pos, t.start);
    // («a-- > b» se deja: pegado formaría «-->», el cierre de un comentario HTML.)
    var sobra = i && /^ +$/.test(hueco) && !(code[t.start] === '>' && code[pos - 1] === '-') && t.type.label !== 'template' && t1[i - 1].type.label !== 'template' &&
      (SIMBOLO.test(code[pos - 1]) || SIMBOLO.test(code[t.start]));
    partes.push(sobra ? '' : hueco, code.slice(t.start, t.end));
    pos = t.end;
  });
  var res = partes.join('') + code.slice(pos), t2 = analizar_(res).tokens;
  if (t1.length !== t2.length || t1.some(function (t, i) {
    return t.type.label !== t2[i].type.label || code.slice(t.start, t.end) !== res.slice(t2[i].start, t2[i].end);
  })) throw new Error('espacios: los tokens han cambiado');
  return res;
}

/** cliente.html: aligerado y, si se puede con garantías, con los nombres cortos. */
function aligerarCliente_(code) {
  var base = aligerarJs_(code);
  try { return quitarEspacios_(acortarNombres_(base)); }
  catch (e) { console.log('::warning::Sin acortar nombres: ' + e.message); return base; }
}

function aligerarCss_(code) {
  // Comentarios fuera de cadenas (máquina de estados mínima).
  var out = '', i = 0, q = null;
  while (i < code.length) {
    var ch = code[i];
    if (q) {
      out += ch;
      if (ch === '\\') { out += code[i + 1] || ''; i += 2; continue; }
      if (ch === q) q = null;
      i++;
    } else if (ch === '"' || ch === "'") { q = ch; out += ch; i++; }
    else if (ch === '/' && code[i + 1] === '*') {
      var fin = code.indexOf('*/', i + 2);
      if (fin < 0) throw new Error('CSS: comentario sin cerrar');
      var antes = out.slice(-1), despues = code[fin + 2] || '';
      // Pegado a texto por los dos lados, un espacio evita unir dos palabras.
      out += (/\S/.test(antes) && /\S/.test(despues)) ? ' ' : '';
      i = fin + 2;
    } else { out += ch; i++; }
  }
  var res = out.split('\n').map(function (l) { return l.trim(); })
    .filter(function (l) { return l !== ''; }).join('\n');
  // Prueba: esbuild deja original y resultado en el mismo CSS mínimo.
  function min(c) { return esbuild.transformSync(c, { loader: 'css', minify: true, legalComments: 'none' }).code; }
  if (min(code) !== min(res)) throw new Error('CSS: el resultado no equivale al original');
  return res;
}

function procesar(archivo, etiqueta, fn) {
  var src = fs.readFileSync(archivo, 'utf8');
  var m = src.match(new RegExp('^<' + etiqueta + '>\\n([\\s\\S]*)\\n</' + etiqueta + '>\\s*$'));
  if (!m || m[1].indexOf('</' + etiqueta) >= 0) throw new Error(archivo + ': se esperaba un único <' + etiqueta + '> que envuelva todo el archivo');
  var out = '<' + etiqueta + '>\n' + fn(m[1]) + '\n</' + etiqueta + '>\n';
  fs.writeFileSync(archivo, out);
  console.log(archivo + ': ' + src.length + ' → ' + out.length + ' bytes');
}

// También lo usa tools/mcp/construir.js (código de la API del conector de IA).
module.exports = { aligerarJs_: aligerarJs_ };

if (require.main === module) {
  procesar('cliente.html', 'script', aligerarCliente_);
  procesar('estilos.html', 'style', aligerarCss_);
  procesar('estilos-impresion.html', 'style', aligerarCss_);
}
