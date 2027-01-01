#!/usr/bin/env node
/**
 * Tests de Evaluanda. Se ejecutan con Node (sin dependencias):
 *
 *     node tests/tests.js
 *
 * Comprueban las tres piezas más delicadas del proyecto EXTRAYENDO el código
 * real de los ficheros fuente (no copias que puedan quedarse desfasadas):
 *
 *  1. MOTOR DE NOTAS: el cliente (cliente.html) y el servidor (Resumen.gs)
 *     calculan por duplicado ("espejo"). Aquí se puntúa la misma batería de
 *     casos con ambos y se exige que coincidan, además de contrastar valores
 *     esperados fijados a mano. Si alguien cambia una regla en un lado y
 *     olvida el otro, esto falla.
 *  2. CRIPTO: cifrar→descifrar recupera el texto, el tag detecta valores
 *     corruptos/manipulados, y el formato antiguo (enc:) se sigue leyendo.
 *  3. PROMOCIÓN: el remapeo de criterios entre niveles funciona con los
 *     códigos REALES del mapa curricular (si el formato de códigos cambiara,
 *     esto avisa antes que ningún profe).
 *
 * El workflow de despliegue los ejecuta antes de sincronizar con Apps Script.
 *
 * (Sin 'use strict' a propósito: el eval directo debe declarar las funciones
 * extraídas en este mismo scope, y el modo estricto lo impide.)
 */

var fs = require('fs');
var path = require('path');
var RAIZ = path.join(__dirname, '..');

var fallos = 0, pruebas = 0;
function ok(cond, msg) {
  pruebas++;
  if (!cond) { fallos++; console.error('  ✗ ' + msg); }
}
function aprox(a, b) {
  if (a == null || b == null) return a == null && b == null;
  return Math.abs(a - b) < 1e-9;
}

/** Código de una función (o un `var X = {...}`) por llaves balanceadas. */
function bloque(src, firma, conPuntoYComa) {
  var i = src.indexOf(firma);
  if (i < 0) throw new Error('No se encontró en el fuente: ' + firma);
  var j = src.indexOf('{', i), depth = 0;
  for (var k = j; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}') {
      depth--;
      if (!depth) return src.slice(i, k + 1) + (conPuntoYComa ? ';' : '');
    }
  }
  throw new Error('Llaves sin cerrar en: ' + firma);
}

// Globales de Datos.gs que usan los normalizadores de varios módulos (también los montados con new Function).
var datosS = fs.readFileSync(path.join(RAIZ, 'Datos.gs'), 'utf8');
global.colorHex_ = eval('(' + bloque(datosS, 'function colorHex_(') + ')');
global.idSeguro_ = eval('(' + bloque(datosS, 'function idSeguro_(') + ')');
global.sinFormula_ = eval('(' + bloque(datosS, 'function sinFormula_(') + ')');
global.sinFormulas_ = eval('(' + bloque(datosS, 'function sinFormulas_(') + ')');

// ════════════════════════════════════════════════════════════════════
// 1. MOTOR DE NOTAS (cliente ↔ servidor)
// ════════════════════════════════════════════════════════════════════
console.log('1. Motor de notas (cliente vs. servidor)');

var htm = fs.readFileSync(path.join(RAIZ, 'cliente.html'), 'utf8');
var cli = '';
htm.replace(/<script[^>]*>([\s\S]*?)<\/script>/g, function (m, s) { cli += s; return m; });

// Cliente: catálogo de tipos + funciones de puntuación reales.
eval(bloque(cli, 'var TIPOS_ACT = {', true));
eval(bloque(cli, 'function tipoDe(act)'));
eval(bloque(cli, 'function esEscala_(tipo)'));
eval(bloque(cli, 'function nivelesDe_(a)'));
eval(bloque(cli, 'function notaDeValor_(act, v)'));
eval(bloque(cli, 'function rubMaxPts_(def)'));
eval(bloque(cli, 'function notaRubrica_(def, picks, filtro)'));
eval(bloque(cli, 'function codsInd_(e)'));

// Servidor: escalas + puntuación reales de Resumen.gs.
var srv = fs.readFileSync(path.join(RAIZ, 'Resumen.gs'), 'utf8');
eval(bloque(srv, 'var NOTAS_ESCALA = {', true));
eval(bloque(srv, 'function notaActividad_(items, rubricas, act, alId, cod)'));
eval(bloque(srv, 'function rubMax_(def)'));
eval(bloque(srv, 'function notaRub_(def, picks, filtro)'));
eval(bloque(srv, 'function notaRubricaCrit_(def, act, picks, cod)'));
// Rubricas.codsInd_ (criterios de un indicador, varios con «|») del servidor real.
var Rubricas = { codsInd_: eval('(' + bloque(fs.readFileSync(path.join(RAIZ, 'Rubricas.gs'), 'utf8'), 'function codsInd_(e)') + ')') };

var RUBRICA = {
  niveles: [{ etiqueta: 'Exc', valor: 4 }, { etiqueta: 'Bien', valor: 3 },
            { etiqueta: 'Suf', valor: 2 }, { etiqueta: 'Insuf', valor: 1 }],
  indicadores: [{ texto: 'A', peso: 40 }, { texto: 'B', peso: 30 },
                { texto: 'C', peso: 20 }, { texto: 'D', peso: 10 }]
};

/** Nota del SERVIDOR para (actividad, valor, criterio). */
function notaServidor(a, v, cod) {
  var items = {}; items[a.actividadId] = { al: v };
  return notaActividad_(items, { r1: RUBRICA }, a, 'al', cod);
}
/**
 * Nota del CLIENTE: espejo de notaActividadCrit (cliente.html) sin su estado
 * global; la puntuación de verdad la hacen las funciones extraídas arriba.
 */
function notaCliente(a, v, cod) {
  if (tipoDe(a) === 'rubrica') {
    if (v == null || typeof v !== 'object') return null;
    var mapa = a.rubMap || [];
    if (mapa.length) {
      return notaRubrica_(RUBRICA, v, function (i) { return codsInd_(mapa[i]).indexOf(cod) >= 0; });
    }
    return notaRubrica_(RUBRICA, v, null);
  }
  var x = v;
  if (x != null && typeof x === 'object') {
    x = (a.desglose && cod != null && x[cod] != null) ? x[cod] : null;
  }
  return notaDeValor_(a, x);
}

/** Un caso: mismo resultado en ambos lados y (si se da) el valor esperado. */
function caso(nombre, a, v, cod, esperado) {
  a = Object.assign({ actividadId: 'a1', criterios: ['C1'], numItems: 0 }, a);
  var c = notaCliente(a, v, cod), s = notaServidor(a, v, cod);
  ok(aprox(c, s), nombre + ': cliente=' + c + ' ≠ servidor=' + s);
  if (arguments.length >= 5) ok(aprox(c, esperado), nombre + ': da ' + c + ', esperado ' + esperado);
}

// items (proporción sobre numItems, con topes)
caso('items 7/10', { tipo: 'items', numItems: 10 }, 7, 'C1', 7);
caso('items 0/10', { tipo: 'items', numItems: 10 }, 0, 'C1', 0);
caso('items pasa del máximo', { tipo: 'items', numItems: 10 }, 12, 'C1', 10);
caso('items sin numItems', { tipo: 'items', numItems: 0 }, 5, 'C1', null);
caso('items vacío', { tipo: 'items', numItems: 10 }, null, 'C1', null);
caso('items con texto (obs. residual)', { tipo: 'items', numItems: 10 }, 'hola', 'C1', null);
caso('items con objeto residual (sin desglose)', { tipo: 'items', numItems: 10 }, { C1: 7 }, 'C1', null);
// nota directa (0-10 con topes)
caso('nota 8,5', { tipo: 'nota' }, 8.5, 'C1', 8.5);
caso('nota >10', { tipo: 'nota' }, 11, 'C1', 10);
caso('nota <0', { tipo: 'nota' }, -2, 'C1', 0);
// check
caso('check sí', { tipo: 'check' }, 1, 'C1', 10);
caso('check no', { tipo: 'check' }, 0, 'C1', 0);
// contador (proporción solo si tiene máximo)
caso('contador sin máximo', { tipo: 'contador', numItems: 0 }, 3, 'C1', null);
caso('contador 3/5', { tipo: 'contador', numItems: 5 }, 3, 'C1', 6);
// escalas (se guarda el Nº de nivel, desde 1)
[2.5, 5, 6, 7.5, 9.5].forEach(function (n, i) {
  caso('escala nivel ' + (i + 1), { tipo: 'escala' }, i + 1, 'C1', n);
});
[2, 4, 6, 8, 10].forEach(function (n, i) {
  caso('escalaInf nivel ' + (i + 1), { tipo: 'escalaInf' }, i + 1, 'C1', n);
});
[0, 5, 10].forEach(function (n, i) {
  caso('escalaBRM nivel ' + (i + 1), { tipo: 'escalaBRM' }, i + 1, 'C1', n);
});
caso('escala nivel fuera de rango', { tipo: 'escala' }, 6, 'C1', null);
// escala personalizada: la columna lleva sus niveles; nivel sin nota = no puntúa
var ESC_P = { id: 'e1', nombre: 'Material', niveles: [
  { id: 'n1', cod: 'NO', nombre: 'No trae', nota: 0 },
  { id: 'n2', cod: 'OLV', nombre: 'Olvidado', nota: null },
  { id: 'n3', cod: 'SÍ', nombre: 'Trae', nota: 10 } ] };
caso('personal nivel 1', { tipo: 'personal', escala: ESC_P }, 1, 'C1', 0);
caso('personal nivel sin nota', { tipo: 'personal', escala: ESC_P }, 2, 'C1', null);
caso('personal nivel 3', { tipo: 'personal', escala: ESC_P }, 3, 'C1', 10);
caso('personal fuera de rango', { tipo: 'personal', escala: ESC_P }, 4, 'C1', null);
// observación: nunca puntúa
caso('texto nunca puntúa', { tipo: 'texto' }, 7, 'C1', null);
// desglose (objeto {criterio: valor}; cada criterio recibe SU valor)
var actD = { tipo: 'items', numItems: 10, desglose: true, criterios: ['C1', 'C2'] };
caso('desglose C1', actD, { C1: 7, C2: 3 }, 'C1', 7);
caso('desglose C2', actD, { C1: 7, C2: 3 }, 'C2', 3);
caso('desglose criterio sin valor', actD, { C1: 7 }, 'C2', null);
caso('desglose con nota única de antes', actD, 6, 'C1', 6);
// rúbrica (picks {índiceIndicador: nivel 1-based}; ponderada por pesos, /10)
var actR = { tipo: 'rubrica', rubricaId: 'r1', criterios: ['C1'], rubMap: [] };
caso('rúbrica todo al máximo', actR, { 0: 1, 1: 1, 2: 1, 3: 1 }, 'C1', 10);
caso('rúbrica todo al mínimo', actR, { 0: 4, 1: 4, 2: 4, 3: 4 }, 'C1', 2.5);
caso('rúbrica mixta ponderada', actR, { 0: 1, 1: 2, 2: 3, 3: 4 }, 'C1', 7.5);
caso('rúbrica parcial (solo A)', actR, { 0: 1 }, 'C1', 10);
caso('rúbrica sin evaluar', actR, {}, 'C1', null);
var actRM = { tipo: 'rubrica', rubricaId: 'r1', criterios: ['C1', 'C2'],
  rubMap: ['C1', 'C2', 'C1', 'C2'] };
caso('rúbrica por indicador (C1: A+C)', actRM, { 0: 1, 1: 1, 2: 3, 3: 1 }, 'C1',
  (4 / 4 * 40 + 2 / 4 * 20) / 60 * 10);
// Varios criterios por indicador («|»): A cuenta en C1 y en C2.
var actRV = { tipo: 'rubrica', rubricaId: 'r1', criterios: ['C1', 'C2'], rubMap: ['C1|C2', 'C2', '', ' C1 '] };
caso('rúbrica: indicador con dos criterios (C1: A+D)', actRV, { 0: 1, 1: 4, 2: 1, 3: 4 }, 'C1', (40 + 1 / 4 * 10) / 50 * 10);
caso('rúbrica: indicador con dos criterios (C2: A+B)', actRV, { 0: 1, 1: 4, 2: 1, 3: 4 }, 'C2', (40 + 1 / 4 * 30) / 70 * 10);
caso('rúbrica: indicador sin criterio no cuenta', actRV, { 2: 1 }, 'C1', null);
caso('rúbrica por indicador (C2: B+D)', actRM, { 0: 1, 1: 1, 2: 3, 3: 1 }, 'C2', 10);

// ════════════════════════════════════════════════════════════════════
// 2. CRIPTO (ida y vuelta, integridad y formato antiguo)
// ════════════════════════════════════════════════════════════════════
console.log('2. Cripto (cifrado de nombres)');

var crypto = require('crypto');
function aFirmados(buf) { return Array.from(buf).map(function (x) { return x > 127 ? x - 256 : x; }); }
var almacenProps = {}; // singleton: la clave debe persistir entre llamadas
global.Utilities = {
  base64Encode: function (x) { // Apps Script admite byte[] o cadena
    if (typeof x === 'string') return Buffer.from(x, 'utf8').toString('base64');
    return Buffer.from(x.map(function (b) { return b & 0xff; })).toString('base64');
  },
  base64Decode: function (s) { return aFirmados(Buffer.from(s, 'base64')); },
  computeHmacSha256Signature: function (msg, key) {
    return aFirmados(crypto.createHmac('sha256', key).update(msg, 'utf8').digest());
  },
  getUuid: function () { return crypto.randomUUID(); },
  formatDate: function (d, tz, fmt) { // solo el caso 'UTC' + 'yyyy-MM-dd' que usa el planner
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
  },
  newBlob: function (x) {
    if (typeof x === 'string') {
      return { getBytes: function () { return aFirmados(Buffer.from(x, 'utf8')); } };
    }
    return { getDataAsString: function () {
      return Buffer.from(x.map(function (b) { return b & 0xff; })).toString('utf8');
    } };
  }
};
global.PropertiesService = { getUserProperties: function () {
  return {
    getProperty: function (k) { return almacenProps[k] || null; },
    getProperties: function () { return Object.assign({}, almacenProps); },
    setProperties: function (o) { Object.keys(o).forEach(function (k) { this.setProperty(k, o[k]); }, this); }, setProperty: function (k, v) { almacenProps[k] = v; }
  };
} };
global.Logger = { log: function () {} };
// Cripto lee la clave con propUsuario_ (memo + reintento de Datos.gs).
// (En un ámbito propio: otros apartados definen su propio propUsuario_ de prueba.)
var datosSrcC = fs.readFileSync(path.join(RAIZ, 'Datos.gs'), 'utf8');
var propsC = new Function(['var propsUsuarioMemo_ = null;', bloque(datosSrcC, 'function reintentar_('), bloque(datosSrcC, 'function propUsuario_('),
  bloque(datosSrcC, 'function ponerPropsUsuario_('), 'return { reintentar_: reintentar_, propUsuario_: propUsuario_, ponerPropsUsuario_: ponerPropsUsuario_ };'].join('\n'))();
(function (reintentar_) {
  var esperas = [], intentos = 0, sleepAntes = global.Utilities.sleep;
  global.Utilities.sleep = function (ms) { esperas.push(ms); };
  var r = reintentar_(function () { if (++intentos < 3) throw new Error('Se ha producido un error de servidor mientras se leía del almacenamiento. Código de error: INTERNAL.'); return 'ok'; });
  ok(r === 'ok' && intentos === 3 && esperas.join() === '250,500', 'reintentar_: un fallo pasajero de lectura se repite (2 veces, espera creciente) y sale bien');
  intentos = 0;
  var lanzo = false; try { reintentar_(function () { intentos++; throw new Error('INTERNAL'); }); } catch (e) { lanzo = true; }
  ok(lanzo && intentos === 3, 'reintentar_: si sigue fallando, tras 3 intentos se propaga el error (no se inventa un valor)');
  global.Utilities.sleep = sleepAntes;
})(propsC.reintentar_);

// Cripto es un módulo IIFE: se extrae desde su declaración hasta el })();
var criptoSrc = fs.readFileSync(path.join(RAIZ, 'Cripto.gs'), 'utf8');
var iniC = criptoSrc.indexOf('var Cripto');
var Cripto = new Function('propUsuario_', 'ponerPropsUsuario_', criptoSrc.slice(iniC, criptoSrc.indexOf('})();', iniC) + 5) + '\nreturn Cripto;')(
  propsC.propUsuario_, propsC.ponerPropsUsuario_);
Cripto.fijarClave_(Cripto.nuevaClave_()); // sin clave la pide a Recuperacion.gs (tools/maqueta/pruebas/clave.js)

var nombres = ['García Pérez, Lucía', 'Ye, Xin Yi (Sofía)', 'Ñoño Ávila, José'];
nombres.forEach(function (n) {
  var enc = Cripto.cifrar(n);
  ok(enc.indexOf('enc2:') === 0, 'cifra al formato nuevo: ' + enc.slice(0, 8));
  ok(Cripto.descifrar(enc) === n, 'ida y vuelta de «' + n + '»');
});
// Dos cifrados del mismo nombre no coinciden (nonce por valor).
ok(Cripto.cifrar('Ana') !== Cripto.cifrar('Ana'), 'nonce por valor (cifrados distintos)');
// Un valor manipulado se detecta (no se devuelve basura silenciosa).
var enc = Cripto.cifrar('María');
var roto = enc.slice(0, -2) + (enc.slice(-2) === 'AA' ? 'BB' : 'AA');
ok(Cripto.descifrar(roto) === '(dato dañado)', 'tag detecta manipulación');
// El formato ANTIGUO (enc:<nonce>:<b64>, sin tag) se sigue leyendo.
var p = enc.split(':'); // enc2, nonce, tag, b64
ok(Cripto.descifrar('enc:' + p[1] + ':' + p[3]) === 'María', 'lee el formato antiguo');
// Texto plano y vacíos pasan tal cual.
ok(Cripto.descifrar('Pepe') === 'Pepe', 'texto plano intacto');
ok(Cripto.cifrar('') === '' && Cripto.cifrar(null) === null, 'vacíos intactos');

// ════════════════════════════════════════════════════════════════════
// 3. PROMOCIÓN (remapeo con los códigos reales del mapa curricular)
// ════════════════════════════════════════════════════════════════════
console.log('3. Promoción (remapeo de criterios con el mapa real)');

var pro = fs.readFileSync(path.join(RAIZ, 'Promocion.gs'), 'utf8');
eval(bloque(pro, 'function digitoNivel_(curso)'));
eval(bloque(pro, 'function remapearCriterios_(criterios, dOrigen, dDestino, validos)'));

var mapa = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'mapa-curricular.json'), 'utf8'));
var porCurso = {};
mapa.forEach(function (c) { (porCurso[c.curso] || (porCurso[c.curso] = [])).push(c.codigo); });

var origen = '4º Primaria', destino = '5º Primaria';
if (porCurso[origen] && porCurso[destino]) {
  var dO = digitoNivel_(origen), dD = digitoNivel_(destino);
  ok(dO === '4' && dD === '5', 'dígito de nivel de "' + origen + '"/"' + destino + '"');
  // El formato que asume el remapeo (2º token = nivel) debe seguir vigente.
  var conPatron = porCurso[origen].filter(function (c) { return c.split('.')[1] === dO; });
  ok(conPatron.length / porCurso[origen].length > 0.9,
    'el 2º token de los códigos de ' + origen + ' es el nivel (¿cambió el formato del mapa?)');
  var validos = {};
  porCurso[destino].forEach(function (c) { validos[c] = true; });
  var remap = remapearCriterios_(conPatron, dO, dD, validos);
  ok(remap.length / conPatron.length > 0.8,
    'remapeo 4º→5º: solo ' + remap.length + '/' + conPatron.length + ' con equivalente');
  remap.forEach(function (c) {
    if (!validos[c]) { ok(false, 'remapeado a código inexistente: ' + c); }
  });
} else {
  ok(false, 'el mapa no trae ' + origen + ' o ' + destino);
}
// Infantil (sin dígito de nivel): el remapeo devuelve vacío, sin romperse.
ok(remapearCriterios_(['CA.02.1.1'], '', '5', {}).length === 0, 'Infantil → sin remapeo');

// ════════════════════════════════════════════════════════════════════
// 3b. ADAPTADOR de criterios al IMPORTAR una unidad en otro nivel
//     (Curriculo.adaptador: keep si ya vale, remapea por nivel, conserva
//      el original si no hay equivalente; unión para Mixto/ACS).
// ════════════════════════════════════════════════════════════════════
console.log('\n3b. Adaptador de criterios al importar unidades (Curriculo.adaptador)');

var cur = fs.readFileSync(path.join(RAIZ, 'Curriculo.gs'), 'utf8');
// Stub de criteriosDe con el MAPA REAL (mismo filtrado área+niveles que el real).
function criteriosDe(curso, area, propias, niveles) {
  var setNiv = null;
  if (niveles && niveles.length) { setNiv = {}; niveles.forEach(function (n) { setNiv[n] = true; }); }
  return mapa.filter(function (f) {
    if (f.area !== area) return false;
    if (!setNiv) return f.curso === curso;
    return !!setNiv[f.curso];
  }).map(function (f) { return { codigo: f.codigo }; });
}
eval(bloque(cur, 'function adaptador_(area, niveles, propias, soltarSinMapear)')); // usa digitoNivel_/criteriosDe en scope

var areaLCL = 'Lengua Castellana y Literatura';
var hay56 = criteriosDe(null, areaLCL, [], ['5º Primaria']).some(function (c) { return c.codigo === 'LCL.5.1.1'; }) &&
            criteriosDe(null, areaLCL, [], ['6º Primaria']).some(function (c) { return c.codigo === 'LCL.6.1.1'; });
if (hay56) {
  var ad6 = adaptador_(areaLCL, ['6º Primaria'], []);
  var r1 = ad6.lista(['LCL.5.1.1']);
  ok(r1.out.length === 1 && r1.out[0] === 'LCL.6.1.1' && r1.remapeados === 1 && r1.sinMapear === 0,
    'importar 5º→6º remapea LCL.5.1.1 → LCL.6.1.1');
  var r2 = ad6.lista(['LCL.6.1.1']);
  ok(r2.out.length === 1 && r2.out[0] === 'LCL.6.1.1' && r2.remapeados === 0,
    'un criterio que ya vale en 6º se conserva sin remapear');
  ok(ad6.uno('LCL.5.1.1') === 'LCL.6.1.1' && ad6.uno('') === '',
    'adaptador.uno remapea un solo código (para el mapa de rúbrica)');
  // Mixto/ACS (niveles 5º y 6º): un criterio de 4º se adapta a AMBOS (unión).
  var adMix = adaptador_(areaLCL, ['5º Primaria', '6º Primaria'], []);
  var r4 = adMix.lista(['LCL.4.1.1']);
  ok(r4.out.indexOf('LCL.5.1.1') >= 0 && r4.out.indexOf('LCL.6.1.1') >= 0,
    'Mixto 5º+6º: un criterio de 4º se adapta a ambos niveles (unión)');
  // Un criterio que ya vale en uno de los niveles del Mixto se conserva tal cual.
  var r5 = adMix.lista(['LCL.5.1.1']);
  ok(r5.out.indexOf('LCL.5.1.1') >= 0 && r5.remapeados === 0, 'Mixto: criterio de un nivel presente se conserva');
  // Sin equivalente: por defecto (importar) se CONSERVA; con soltarSinMapear (clonar) se DESCARTA.
  var rSin = ad6.lista(['LCL.9.9.9']);
  ok(rSin.out.length === 1 && rSin.out[0] === 'LCL.9.9.9' && rSin.sinMapear === 1,
    'importar: un criterio sin equivalente se conserva (queda «no evaluado»)');
  var adSoltar = adaptador_(areaLCL, ['6º Primaria'], [], true);
  var rDrop = adSoltar.lista(['LCL.9.9.9']);
  ok(rDrop.out.length === 0 && rDrop.sinMapear === 1,
    'clonar: un criterio sin equivalente se deja sin asociar (soltarSinMapear)');
  var rOk = adSoltar.lista(['LCL.5.1.1']);
  ok(rOk.out.length === 1 && rOk.out[0] === 'LCL.6.1.1',
    'clonar: un criterio con equivalente se remapea igualmente (5º→6º)');
} else {
  ok(false, 'el mapa no trae LCL en 5º/6º de Primaria (revisa data/mapa-curricular.json)');
}
// Sin equivalente (código inventado): se CONSERVA el original y cuenta como sinMapear.
var adX = adaptador_(areaLCL, ['6º Primaria'], []);
var rZ = adX.lista(['ZZZ.5.9.9']);
ok(rZ.out.length === 1 && rZ.out[0] === 'ZZZ.5.9.9' && rZ.sinMapear === 1 && rZ.remapeados === 0,
  'sin equivalente → se conserva el original (nunca se pierde)');

// ════════════════════════════════════════════════════════════════════
// 4. AGREGADO PONDERADO (FP: RA + pesos; sin pesos = media simple exacta)
// ════════════════════════════════════════════════════════════════════
console.log('4. Agregado ponderado (RA y pesos de FP)');

eval(bloque(srv, 'function agregadoPonderado_(notas, pesos)'));
// El texto del RA, corregido en «Criterios propios», llega al Resumen: solo el de esta clase.
(function () {
  var Curriculo = { esMixto: function () { return false; }, areas: function (x) { return [x]; } };
  eval(bloque(srv, 'function pesosCriterios_('));
  eval(bloque(cli, 'function raCorto_(') + bloque(cli, 'function raNombre_('));
  var fila = function (area, ra, cod, t) { return { curso: 'G', area: area, competencia: ra, codigo: cod, raTexto: t }; }, tx = {};
  pesosCriterios_([{ codigo: 'a', competencia: 'RA1: Vieja' }, { codigo: 'b', competencia: 'RA2' }],
    [fila('Otra', 'RA1: Vieja', 'a', 'De otro módulo'), fila('M', 'RA1: Vieja', 'a', 'Corregida'), fila('M', 'RA2', 'b', '')], { curso: 'G', area: 'M' }, tx);
  ok(raNombre_({ raTextos: tx }, 'RA1: Vieja') === 'RA1: Corregida' && raNombre_({ raTextos: tx }, 'RA2') === 'RA2' && raNombre_({}, 'LCL.1') === 'LCL.1' &&
    raNombre_({ raTextos: { 'MO.1': 'Texto' } }, 'MO.1') === 'MO.1: Texto', 'Resumen: el RA sale con su texto corregido');
})();

// Sin pesos (Primaria): idéntico a la media simple, y sin RA en la salida.
var r1 = agregadoPonderado_({ a: 4, b: 6, c: 8 }, {});
ok(aprox(r1.final, 6), 'sin pesos → media simple (6)');
ok(Object.keys(r1.ras).length === 0, 'sin pesos → sin notas de RA');
ok(agregadoPonderado_({}, {}).final === null, 'sin notas → final null');

// FP: dos RA con pesos 30/70 y pesos de criterio dentro del RA1.
var pesosFP = {
  'RA1.a': { ra: 'RA1', pRA: 30, pCr: 20 },
  'RA1.b': { ra: 'RA1', pRA: 30, pCr: 80 },
  'RA2.a': { ra: 'RA2', pRA: 70, pCr: '' }
};
var r2 = agregadoPonderado_({ 'RA1.a': 10, 'RA1.b': 5, 'RA2.a': 8 }, pesosFP);
ok(aprox(r2.ras.RA1, (10 * 20 + 5 * 80) / 100), 'nota RA1 ponderada por criterio (6)');
ok(aprox(r2.ras.RA2, 8), 'nota RA2 (un criterio)');
ok(aprox(r2.final, (6 * 30 + 8 * 70) / 100), 'final ponderada por RA (7.4)');

// RA sin evaluar aún: se renormaliza sobre lo evaluado (proyección).
var r3 = agregadoPonderado_({ 'RA1.a': 10, 'RA1.b': 5 }, pesosFP);
ok(aprox(r3.final, 6), 'RA2 sin notas → renormaliza sobre RA1');

// RA sin pesos: media simple de criterios dentro del RA, y RA a peso 1.
var r4 = agregadoPonderado_(
  { x: 4, y: 8, z: 6 },
  { x: { ra: 'RA1', pRA: '', pCr: '' }, y: { ra: 'RA1', pRA: '', pCr: '' }, z: { ra: 'RA2', pRA: '', pCr: '' } });
ok(aprox(r4.ras.RA1, 6) && aprox(r4.final, 6), 'RA sin pesos → medias simples por grupo');

// Primaria/ESO: competencias con distinto nº de criterios. La nota final es la
// media de las competencias (como Séneca), NO la media plana de los criterios.
// Aquí: CE.1 = media(10,0)=5 ; CE.2 = media(6,6,6)=6 ; final = (5+6)/2 = 5,5
// (la media plana de los 5 criterios sería 5,6, distinta).
var rc = agregadoPonderado_(
  { a1: 10, a2: 0, b1: 6, b2: 6, b3: 6 },
  { a1: { ra: 'CE.1', pRA: '', pCr: '' }, a2: { ra: 'CE.1', pRA: '', pCr: '' },
    b1: { ra: 'CE.2', pRA: '', pCr: '' }, b2: { ra: 'CE.2', pRA: '', pCr: '' }, b3: { ra: 'CE.2', pRA: '', pCr: '' } });
ok(aprox(rc.ras['CE.1'], 5) && aprox(rc.ras['CE.2'], 6) && aprox(rc.final, 5.5),
  'competencias: media de competencias (5,5), no media plana de criterios (5,6)');

// Mixto: un criterio propio con RA + uno del mapa central (sin entrada en pesos).
var r5 = agregadoPonderado_({ 'RA1.a': 10, 'LCL.3.1': 4 }, { 'RA1.a': { ra: 'RA1', pRA: '', pCr: '' } });
ok(aprox(r5.final, 7), 'criterio sin RA cuenta como grupo propio');

// Nota acumulada: lo no evaluado cuenta 0 (y sin nada evaluado, no hay nota).
eval(bloque(srv, 'function notasAcumuladas_(notas, todosCods)'));
var ac = notasAcumuladas_({ a: 6 }, ['a', 'b', 'c']);
ok(aprox(agregadoPonderado_(ac, {}).final, 2), 'acumulada: 6 de 3 criterios → 2');
ok(agregadoPonderado_(notasAcumuladas_({}, ['a', 'b']), {}).final === null,
  'acumulada: sin nada evaluado → null');
var ac2 = notasAcumuladas_({ viejo: 8 }, ['a']); // criterio ya fuera del mapa
ok(aprox(agregadoPonderado_(ac2, {}).final, 4), 'acumulada: criterio borrado del mapa cuenta');

// ════════════════════════════════════════════════════════════════════
// 5. IMPORTADOR DE SESIONES (texto pegado → sesiones del planificador)
// ════════════════════════════════════════════════════════════════════
// El parser es tolerante a propósito, pero hay un contrato que NO puede
// romperse: lo que exporta la app tiene que volver a entrar tal cual, y el
// formato que se le pide a la IA tiene que reconocerse entero.
console.log('');
console.log('5. Importador de sesiones');

eval(bloque(cli, 'function rubStripMd_(raw)'));
eval(bloque(cli, 'function codigosDe_(txt)'));
eval(bloque(cli, 'function sesionDeLinea_(txt)'));
eval(bloque(cli, 'function parsearSesiones_(texto)'));

// El formato que las instrucciones para la IA piden literalmente.
var pIa = parsearSesiones_(
  '- **Los ecosistemas: salida al parque** (criterios: CE.5.1, CE.5.2)\n' +
  '  Recogida de muestras y cuaderno de campo.\n' +
  '  Material: lupa y libreta.\n' +
  '- **Puesta en común** (criterios: CE.5.3)\n' +
  '  Cada grupo expone lo observado.');
ok(pIa.length === 2, 'IA: dos sesiones');
ok(pIa[0].titulo === 'Los ecosistemas: salida al parque', 'IA: título sin las marcas **');
ok(pIa[0].criterios.join() === 'CE.5.1,CE.5.2', 'IA: criterios del paréntesis');
ok(pIa[0].descripcion.split('\n').length === 2, 'IA: descripción multilínea completa');

// Ida y vuelta: lo que produce «Exportar» se vuelve a reconocer.
var pExp = parsearSesiones_(
  '# Planificación · unidades\n\n## U3 · Los ecosistemas · 5º\n\n' +
  '- [x] **Salida al parque** (5º A · 2026-01-12 · criterios: CE.5.1, CE.5.2)\n' +
  '  Recogida de muestras.\n' +
  '- [ ] **Puesta en común** (5º A · 2026-01-14)\n' +
  '  Exposición por grupos.');
ok(pExp.length === 2, 'export: los encabezados ## no cuentan como sesión');
ok(pExp[0].titulo === 'Salida al parque', 'export: la casilla [x] no ensucia el título');
ok(pExp[0].fecha === '2026-01-12', 'export: fecha recuperada del paréntesis');
ok(pExp[1].criterios.length === 0, 'export: sin criterios queda vacío, no inventa');

// Lista "a pelo", sin viñetas: cada línea es una sesión.
var pLlano = parsearSesiones_('Sesión 1: Introducción\nSesión 2: Cadenas tróficas');
ok(pLlano.length === 2 && pLlano[0].titulo === 'Introducción',
  'sin viñetas: una sesión por línea, sin el «Sesión N:»');

// Un paréntesis que NO es metadatos no puede comerse parte del título.
var pParen = parsearSesiones_('- Trabajo con mapas (Andalucía)\n  criterios: CE.4.1; CE.4.2\n  Mapas mudos.');
ok(pParen[0].titulo === 'Trabajo con mapas (Andalucía)', 'paréntesis normal se conserva');
ok(pParen[0].criterios.join() === 'CE.4.1,CE.4.2', 'criterios en línea aparte');
ok(pParen[0].descripcion === 'Mapas mudos.', 'la línea de criterios no va a la descripción');

// ════════════════════════════════════════════════════════════════════
// 5b. IMPORTADOR DE SÉNECA (CSV de RA, criterios y ponderaciones → filas)
// ════════════════════════════════════════════════════════════════════
// Séneca exporta tres CSV distintos; el parser tiene que cruzarlos por el
// número de RA y la letra del CE, y respetar textos con comas (van entre
// comillas). Si cambia el formato de Séneca, esto avisa.
console.log('');
console.log('5b. Importador de Séneca');

var mapaSrc = fs.readFileSync(path.join(RAIZ, 'MapaPropio.gs'), 'utf8');
eval(bloque(mapaSrc, 'function parseCSV_(texto, sep)'));
eval(bloque(mapaSrc, 'function sepCSV_(texto)'));
eval(bloque(mapaSrc, 'function numPeso_(v)'));
eval(bloque(mapaSrc, 'function prefijoDeArea_(area)'));
eval(bloque(mapaSrc, 'function repartir_(n)'));
eval(bloque(mapaSrc, 'function rellenarPesosSeneca_(filas)'));
eval(bloque(mapaSrc, 'function parsearSeneca_(csvCriterios, csvPonRA, csvPonCE)'));

var senCrit =
  '"Curso","Módulo Profesional","Resultado de Aprendizaje","Criterios de Evaluación"\n' +
  '"2º EVE","Sistemas de Seguridad y Confortabilidad","1. Caracteriza la funcionalidad.","a) Se han identificado, con cuidado, los elementos."\n' +
  '"2º EVE","Sistemas de Seguridad y Confortabilidad","1. Caracteriza la funcionalidad.","b) Se ha identificado el funcionamiento."\n' +
  '"2º EVE","Sistemas de Seguridad y Confortabilidad","2. Localiza averías.","a) Se ha identificado el elemento."';
var senRA =
  '"Nº Resultado","Denominación","Ponderación %"\n' +
  '"SSC.1","Caracteriza la funcionalidad.","25"\n' +
  '"SSC.2","Localiza averías.","20"';
var senCE =
  '"Nº Resultado","Denominación","Ponderación %"\n' +
  '"SSC.1.a","Se han identificado los elementos.","10"\n' +
  '"SSC.1.b","Se ha identificado el funcionamiento.","35"';

var sen = parsearSeneca_(senCrit, senRA, senCE);
ok(sen.ok && sen.filas.length === 3, 'Séneca: tres criterios, cabecera descartada');
ok(sen.filas[0][2] === 'SSC.1' && sen.filas[0][3] === 25, 'Séneca: RA etiquetado y con su peso');
ok(sen.filas[0][4] === 'SSC.1.a' && sen.filas[0][6] === 10, 'Séneca: código y peso de criterio cruzados');
ok(sen.filas[0][5] === 'Se han identificado, con cuidado, los elementos.',
  'Séneca: texto con comas dentro de comillas intacto');
ok(sen.filas[1][4] === 'SSC.1.b' && sen.filas[1][6] === 35, 'Séneca: segundo criterio del RA1');
ok(sen.filas[2][2] === 'SSC.2' && sen.filas[2][4] === 'SSC.2.a' && sen.filas[2][6] === 100,
  'Séneca: RA2 sin ponderación de CE se reparte a 100 (único criterio)');
ok(sen.filas[0][0] === '2º EVE' && sen.filas[0][1] === 'Sistemas de Seguridad y Confortabilidad',
  'Séneca: curso y módulo desde el CSV de criterios');
ok(sen.filas[0][7] === 'Caracteriza la funcionalidad.' && sen.filas[2][7] === 'Localiza averías.',
  'Séneca: guarda el texto completo del RA (8ª columna)');

// Sin los CSV de ponderación: prefijo derivado del área y reparto equitativo a 100.
var senSolo = parsearSeneca_(senCrit, '', '');
ok(senSolo.ok && senSolo.filas[0][4] === 'SSC.1.a',
  'Séneca: sin ponderaciones, código con prefijo derivado del área (SSC)');
ok(senSolo.filas[0][3] === 50 && senSolo.filas[2][3] === 50,
  'Séneca: sin ponderación de RA, se reparte 100 entre los 2 RA (50/50)');
ok(senSolo.filas[0][6] === 50 && senSolo.filas[1][6] === 50 && senSolo.filas[2][6] === 100,
  'Séneca: sin ponderación de CE, se reparte 100 dentro de cada RA');
ok(parsearSeneca_('', senRA, senCE).ok === false,
  'Séneca: sin el CSV de criterios (obligatorio) no importa');

// Ponderación de CE en VARIOS ficheros (uno por RA): se concatenan y las
// cabeceras intermedias se ignoran por el patrón del código.
var senCE2 = senCE + '\n"Nº Resultado","Denominación","Ponderación %"\n' +
  '"SSC.2.a","Se ha identificado el elemento.","77"';
var senMulti = parsearSeneca_(senCrit, senRA, senCE2);
ok(senMulti.ok && senMulti.filas[2][6] === 77,
  'Séneca: varios CSV de ponderación de CE concatenados (2ª cabecera ignorada)');

// El reparto de enteros siempre suma 100 (aunque no sea divisible).
ok(repartir_(7).reduce(function (a, c) { return a + c; }, 0) === 100 && repartir_(7)[0] === 15,
  'repartir_: 7 partes suman 100 (15,15,14,14,14,14,14)');
ok(repartir_(3).reduce(function (a, c) { return a + c; }, 0) === 100,
  'repartir_: 3 partes suman 100');

// Criterios propios: lo pegado, la vista previa y la forma en que se agrupan.
var MP = (function () {
  var HOJAS = {}, sinFormulas_ = function (f) { return f; };
  eval(mapaSrc.replace('var MapaPropio =', 'MapaPropio =').replace(/\n\/\*\* Criterios propios del profe: \{[\s\S]*$/, ''));
  return MapaPropio;
})();
var fp = ['curso\tmódulo\tRA\tpeso RA\tcódigo\ttexto\tpeso criterio',
  '1º Cocina\tBase\tRA1: Recibe\t30\tRA1.a\tUno\t33,5', '1º Cocina\tBase\tRA1: Recibe\t30%\tRA1.b\tDos\t66,5',
  '1º Cocina\tBase\tRA2: Prepara\t70', '1º Cocina\tBase\tRA2: Prepara\t70\tRA2.a\tTres\tmucho'].join('\n');
var rev = MP.revisar_({ texto: fp });
ok(rev.ok && rev.bloques.length === 1 && rev.bloques[0].ras.length === 1 && rev.bloques[0].ras[0].criterios.length === 2,
  'criterios propios: la tabla pegada se agrupa por módulo y RA, sin la cabecera');
ok(rev.bloques[0].ras[0].peso === 30 && rev.bloques[0].ras[0].criterios[0].peso === 33.5, 'criterios propios: pesos con coma y con %');
ok(rev.descartadas.length === 2 && /^Línea 4: .*falta el código y el texto/.test(rev.descartadas[0]) && /^Línea 5: .*peso del criterio/.test(rev.descartadas[1]),
  'criterios propios: una fila a medias se descarta con su motivo (no se lee como otro formato)');
var seis = MP.revisar_({ texto: 'C\tM\tRA1\t40\tRA1.a\tTexto' }).bloques[0].ras[0];
ok(seis.ra === 'RA1' && seis.peso === 40 && seis.criterios[0].codigo === 'RA1.a' && seis.criterios[0].texto === 'Texto', 'criterios propios: 6 columnas, sin el peso del criterio');
var seisSinRA = MP.revisar_({ texto: 'C\tM\tCE1\t1.1\tTexto A\t20' }).bloques[0].ras[0];
ok(seisSinRA.peso === '' && seisSinRA.criterios[0].codigo === '1.1' && seisSinRA.criterios[0].peso === 20, 'criterios propios: 6 columnas con código numérico no lo toma por peso');
ok(MP.revisar_({ texto: fp + '\n3º\tReligión\tREL.1\tTexto' }).bloques.length === 2, 'criterios propios: una fila corta pero completa vale entre filas largas');
var escrito = null, hojaMP = { getDataRange: function () { return { getValues: function () { return [[]]; } }; }, getLastRow: function () { return 1; }, getRange: function () { return { setValues: function (v) { escrito = v; } }; } };
MP.importar_({ getSheetByName: function () { return hojaMP; } }, { texto: 'C\tM\tRA1\t30\ta\tT\t\nC\tM\tRA1\t\tb\tU\t' });
ok(escrito && escrito[1][3] === 30, 'criterios propios: el peso del RA se guarda en todas sus filas');
var cuatro = MP.revisar_({ texto: '3º Primaria\tReligión\tREL.3.1\tTexto' }).bloques[0].ras[0];
ok(cuatro.ra === '' && cuatro.peso === '' && cuatro.criterios[0].codigo === 'REL.3.1', 'criterios propios: 4 columnas, sin RA ni pesos');
ok(MP.revisar_({ texto: 'C\tM\tRA1\t\ta\tT\t\tTexto del RA' }).bloques[0].ras[0].raTexto === 'Texto del RA', 'criterios propios: 8ª columna, el texto del RA');
ok(/^Código repetido/.test(MP.revisar_({ texto: 'C\tM\ta\tT\nC\tM\ta\tU' }).error) && !MP.revisar_({ texto: '' }).ok, 'criterios propios: código repetido o nada que leer');
ok(MP.revisar_({ criterios: senCrit, pesosRA: senRA, pesosCE: senCE }).bloques[0].ras.length === 2, 'criterios propios: vista previa de Séneca');

// ════════════════════════════════════════════════════════════════════
// 6. ACTA DE UN EVENTO (HTML de la descripción → texto del documento)
// ════════════════════════════════════════════════════════════════════
// La descripción se guarda como HTML del editor enriquecido, pero el acta es
// un Doc: si se colaran etiquetas, el profe se las encontraría en el acta.
console.log('');
console.log('6. Acta de un evento');

var plan = fs.readFileSync(path.join(RAIZ, 'Planner.gs'), 'utf8');
eval(bloque(plan, 'function textoPlano_(html)'));

ok(textoPlano_('Reunión <b>urgente</b>') === 'Reunión urgente', 'acta: quita las etiquetas');
ok(textoPlano_('<ul><li>Uno</li><li>Dos</li></ul>') === '• Uno\n• Dos',
  'acta: las listas pasan a viñetas de texto');
ok(textoPlano_('a<br>b') === 'a\nb', 'acta: los <br> son saltos de línea');
ok(textoPlano_('Lengua &amp; Literatura') === 'Lengua & Literatura', 'acta: entidades HTML');
ok(textoPlano_('') === '' && textoPlano_(null) === '', 'acta: descripción vacía no rompe');
ok(textoPlano_('Sin etiquetas  ') === 'Sin etiquetas', 'acta: texto plano legado intacto');

// Misma unidad aunque una lleve el número en el nombre («U1 · …»): cliente y servidor, igual.
var mismaSrv = new Function(bloque(plan, 'function partesNombreU_(x)') + bloque(plan, 'function mismaUnidadU_(a, b)') + '\nreturn mismaUnidadU_;')();
var mismaCli = new Function(bloque(htm, 'function partesNombreUd_(x)') + bloque(htm, 'function mismaUnidadUd_(a, b)') + '\nreturn mismaUnidadUd_;')();
[['U1 · Los ecosistemas', 'Los ecosistemas', true], ['UD01 - Los  ecosistemas ', 'los ecosistemas', true],
  ['U1 ·Ecosistemas', 'Ecosistemas', true], ['Ud 3 • Plantas', 'plantas', true], ['Tema 3: La noticia', 'La noticia', true],
  ['2. Poesía', 'Poesía', true], ['SdA 4 El cómic', 'El cómic', true], ['U1 · Repaso', 'U3 · Repaso', false],
  ['Tema 1 Repaso', 'Tema 2 Repaso', false], ['U2 · Repaso', 'UD02 Repaso', true], ['1.1 Fracciones', 'Fracciones', false],
  ['Tema 3', '3', false], ['Uno y dos', 'Uno y dos', true], ['', '', false]].forEach(function (c) {
  ok(mismaSrv(c[0], c[1]) === c[2] && mismaCli(c[0], c[1]) === c[2],
    'unidad: «' + c[0] + '» y «' + c[1] + '» ' + (c[2] ? 'son' : 'no son') + ' la misma (cliente y servidor)');
});

// Hora de un evento/reunión: lo que llega del navegador se blinda antes de
// guardarlo (un <input type="time"> puede venir vacío, con segundos o a mano).
eval(bloque(plan, 'function horaValida_(v)'));
ok(horaValida_('9:05') === '09:05', 'hora: se normaliza a dos dígitos');
ok(horaValida_('17:00') === '17:00', 'hora: formato correcto intacto');
ok(horaValida_('') === '' && horaValida_(null) === '', 'hora: vacía es vacía');
ok(horaValida_('25:00') === '' && horaValida_('12:99') === '', 'hora: fuera de rango se descarta');
ok(horaValida_('mañana') === '' && horaValida_('17:00:30') === '', 'hora: basura se descarta');

// ════════════════════════════════════════════════════════════════════
// 6b. CONTADOR DE USO: el resumen (doGet) es solo del autor
// ════════════════════════════════════════════════════════════════════
console.log('\n6b. Contador de uso: el resumen es solo del autor');
(function () {
  var contador = fs.readFileSync(path.join(RAIZ, 'docs/contador/Codigo.js'), 'utf8');
  /** Abre /exec con ese visitante y ese autor: qué servicio responde y cuántas veces consolida. */
  function visitar(visita, autor) {
    var r = { via: '', consolidado: 0 };
    var usuario = function (correo) { return function () { return { getEmail: function () { return correo; } }; }; };
    var salida = function (via) { return function (txt) { r.via += via; r.txt = txt; return r; }; };
    new Function('Session', 'ContentService', 'HtmlService', 'consolidar', 'resumen_',
      bloque(contador, 'function esAutor_(') + bloque(contador, 'function doGet(') + '\nreturn doGet;')(
      { getActiveUser: usuario(visita), getEffectiveUser: usuario(autor) },
      { createTextOutput: salida('texto') }, { createHtmlOutput: salida('html') },
      function () { r.consolidado++; return {}; },
      function () { return { total: 7, activos30: 5, nuevos30: 2, url: 'URL-HOJA' }; })();
    return r;
  }
  [['', 'autor@x.es', 'sin identificar'], ['otro@x.es', 'autor@x.es', 'otra cuenta'], ['', '', 'ningún correo']].forEach(function (c) {
    var r = visitar(c[0], c[1]);
    // En texto: una página de HtmlService daría google.script.run al visitante.
    ok(r.via === 'texto' && r.consolidado === 0 && !/URL-HOJA|\d/.test(r.txt), 'contador: rechazado sin consolidar ni cifras (' + c[2] + ')');
  });
  var a = visitar('autor@x.es', 'autor@x.es');
  ok(a.via === 'html' && a.consolidado === 1 && /URL-HOJA/.test(a.txt), 'contador: el autor ve el resumen');
  ok(JSON.parse(fs.readFileSync(path.join(RAIZ, 'docs/contador/appsscript.json'), 'utf8')).oauthScopes
    .indexOf('https://www.googleapis.com/auth/userinfo.email') >= 0, 'contador: el manifiesto pide el permiso para leer el correo');
})();

// ════════════════════════════════════════════════════════════════════
// 7. MCP: Markdown ⇄ HTML (lo que escribe y lee la IA)
// ════════════════════════════════════════════════════════════════════
// El editor guarda HTML de una lista blanca y la IA habla Markdown. La
// traducción va en los dos sentidos: si fallara al leer, la IA le quitaría el
// formato a una sesión existente con solo editarle el título.
console.log('');
console.log('7. MCP: Markdown ⇄ HTML (sin pérdidas)');

var apiMcp = fs.readFileSync(path.join(RAIZ, 'tools/mcp/api.js'), 'utf8');
var Md_ = eval(bloque(apiMcp, 'var Md_ = (function').replace(/^var Md_ = /, '') + ')()');

// Ida y vuelta SIN PÉRDIDAS con todo lo que guarda el editor (forma de limpiarNodos_).
[
  '<p>Hola <b>negrita</b> e <i>cursiva</i>, <u>sub</u>, <s>tach</s>, <mark>res</mark></p>',
  '<h1>T1</h1><h2>T2</h2><h3>T3</h3><p>texto</p>',
  '<p><a href="https://x.es/a?b=1&amp;c=2" target="_blank" rel="noopener">enlace</a> y <a href="mailto:a@b.es" target="_blank" rel="noopener">correo</a></p>',
  '<ul><li>uno</li><li>dos<ul><li>dos.a</li><li>dos.b</li></ul></li><li>tres</li></ul>',
  '<ol start="3"><li>tres</li><li>cuatro</li></ol>',
  '<ul class="rt-check"><li data-done="1">hecho</li><li>pendiente</li></ul>',
  '<ul class="rt-check"><li>a<ul class="rt-check"><li data-done="1">b</li></ul></li></ul>',
  '<p><img src="https://x.es/i.png" data-w="300"></p><p><img data-drive="abcDEF123"></p>' +
    '<p><img data-yt="dQw4w9WgXcQ" src="https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg"></p>',
  '<p>a</p><p><br></p><p>b<br>c</p>',
  '<p>Precio 5*3 = 15, snake_case, [corchetes] y &lt;etiqueta&gt; &amp; ~~no~~ ==no==</p>',
  '<p># no título</p><p>- no lista</p><p>1. no lista</p>',
  '<p>ver https://x.es suelto</p>',
  '<p><i>cursiva con <b>negrita</b> dentro</i></p>',
  '<p><b>DICTADO</b></p><ol><li>Uno</li><li>Dos</li></ol>',
  '<ul><li><br></li></ul>',
  '<ul><li>uno</li></ul><ol><li>dos</li></ol>',
  // Lo que deja el editor al escribir con naturalidad: negrita con cursiva, Mayús+Intro…
  '<p><b>neg <i>ci</i></b></p>', '<p><b><i>x</i></b></p>', '<p><b>a</b><i>b</i></p>',
  '<p>a<br><br>b</p>', '<p>a<br><br></p>', '<p>a<br></p>', '<h2>uno<br>dos</h2>', '<ul><li>a<br><br>b</li></ul>'
].forEach(function (h) {
  ok(Md_.aHtml(Md_.deHtml(h)) === h && Md_.editable(h), 'md ida y vuelta: ' + h.slice(0, 60));
});
// Lo que escribe la IA.
[
  ['Trabajamos **sustantivos**', '<p>Trabajamos <b>sustantivos</b></p>'],
  ['- Uno\n- Dos', '<ul><li>Uno</li><li>Dos</li></ul>'],
  ['**DICTADO**\n1. Uno\n2. Dos', '<p><b>DICTADO</b></p><ol><li>Uno</li><li>Dos</li></ol>'],
  ['Una.\nOtra.\n\nAparte.', '<p>Una.<br>Otra.</p><p>Aparte.</p>'],
  ['# Hola\n- [ ] a\n- [x] b', '<h1>Hola</h1><ul class="rt-check"><li>a</li><li data-done="1">b</li></ul>'],
  ['ver https://x.es/f.pdf.', '<p>ver <a href="https://x.es/f.pdf" target="_blank" rel="noopener">https://x.es/f.pdf</a>.</p>'],
  ['Ojo con <u>esto</u>', '<p>Ojo con <u>esto</u></p>'],
  // Nada de lo que escriba la IA cuela etiquetas ni atributos en el cuaderno.
  ['<script>alert(1)</script>', '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>'],
  ['<p><img src=x onerror=alert(1)><a href="javascript:x">y</a></p>', '<p>y</p>'],
  // Un Markdown que menciona una etiqueta sigue siendo Markdown.
  ['Usa la etiqueta <p> en **HTML**\nlinea2', '<p>Usa la etiqueta &lt;p&gt; en <b>HTML</b><br>linea2</p>']
].forEach(function (c) {
  ok(Md_.aHtml(c[0]) === c[1], 'md → html: ' + JSON.stringify(c[0]) + ' (' + Md_.aHtml(c[0]) + ')');
});
ok(Md_.aHtml('') === '' && Md_.aHtml(null) === '', 'md: vacío es vacío');
ok(Md_.deHtml('Texto plano\nantiguo') === 'Texto plano\nantiguo' && Md_.editable('Texto plano') &&
  Md_.deHtml('uno\n# dos') === 'uno\n\\# dos', 'md: texto plano antiguo (sin convertir en título sus líneas)');
ok(Md_.editable('<p><i>a</i><i>b</i></p>') && Md_.aHtml(Md_.deHtml('<p><i>a</i><i>b</i></p>')) === '<p><i>ab</i></p>',
  'md: dos marcas iguales seguidas se juntan (se ven igual)');

// ════════════════════════════════════════════════════════════════════
// 8. EDITOR DE SESIÓN: un solo editor, y siempre el correcto
// ════════════════════════════════════════════════════════════════════
// El mismo formulario se pinta en el modal y en el panel de la vista Unidades.
// Los dos usan los mismos ids (#ses-titulo, #ses-unidad, .planner-asig-fecha…),
// así que si coexisten, document.getElementById devuelve el del PANEL (va antes
// en ui.html) y guardar desde el modal escribía los datos de otra sesión encima:
// dos sesiones iguales el mismo día y una perdida. Esto lo vigila.
console.log('8. Editor de sesión (modal vs. panel de Unidades)');

// -- 8.1 Ninguna función del editor puede mirar al documento entero ----------
var FUNCS_EDITOR = ['function firmaEditorSesion_(', 'function hayEditorSesion_(',
  'function guardarSesion_(', 'function descEditorValor_(', 'function sesTipoElegido_(',
  'function sesTipoCambiado(', 'function refrescarCriteriosSesion_(',
  'function pintarCriteriosSesion_(', 'function sesSeparar(',
  'function recargarCategorias_(', 'function horChkCambiada('];
FUNCS_EDITOR.forEach(function (f) {
  var src = bloque(htm, f);
  ok(!/document\.getElementById\(['"]ses-/.test(src), f + ' no busca #ses-* en todo el documento');
  ok(!/document\.querySelector(All)?\(['"]\.planner-asig/.test(src),
    f + ' no busca .planner-asig-* en todo el documento');
  ok(!/\bval\(['"]ses-/.test(src), f + ' no usa val() con campos del editor');
});

// -- 8.2 Abrir el modal retira antes el editor del panel ---------------------
ok(/function abrirModalSesion_[\s\S]{0,200}cerrarEditorPanel_\(\)/.test(htm),
  'abrirModalSesion_ cierra primero el editor del panel');
var cerrarPanel = bloque(htm, 'function cerrarEditorPanel_(');
ok(cerrarPanel.indexOf('autoguardarSesion_()') > 0, 'cerrarEditorPanel_ guarda lo que hubiera a medias');
ok(cerrarPanel.indexOf("sesUnidadSel = ''") > 0, 'cerrarEditorPanel_ deja el panel sin sesión abierta');
ok(bloque(htm, 'function cerrarModal(').indexOf('panelTrasModal') > 0,
  'cerrarModal devuelve al panel la sesión que tenía');

// -- 8.3 El tipo se bloquea en una sesión ya programada --------------------
// Convertir en evento una sesión de clase con fechas le borra de golpe las
// clases, las fechas y los criterios: no puede pasar por un toque despistado.
eval(bloque(htm, 'function motivoTipoBloqueado_('));
var conFecha = { sesionId: 'ses_1', tipo: 'clase',
  asignaciones: [{ evalId: 'e1', fecha: '2026-09-10' }] };
ok(!!motivoTipoBloqueado_(conFecha), 'sesión de clase con fecha: tipo bloqueado');
ok(!motivoTipoBloqueado_({ sesionId: 'ses_1', tipo: 'clase',
  asignaciones: [{ evalId: 'e1', fecha: '' }] }), 'sin fecha se puede cambiar de tipo');
ok(!motivoTipoBloqueado_({ sesionId: 'ses_1', tipo: 'clase', asignaciones: [] }),
  'sesión sin clases asignadas: se puede cambiar');
ok(!motivoTipoBloqueado_({ tipo: 'clase', asignaciones: [{ evalId: 'e1', fecha: '2026-09-10' }] }),
  'sesión nueva (aún sin guardar): no hay nada que perder');
ok(!motivoTipoBloqueado_({ sesionId: 'ses_1', tipo: 'reunion',
  asignaciones: [{ evalId: '', fecha: '2026-09-10' }] }), 'una reunión no se bloquea');
// El bloqueo llega al selector: los OTROS tipos salen deshabilitados, el actual no.
eval(bloque(htm, 'function tipoSelectorHtml_('));
function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
var segBloq = tipoSelectorHtml_('clase', motivoTipoBloqueado_(conFecha));
ok((segBloq.match(/disabled/g) || []).length === 2, 'se bloquean Evento y Reunión, no Sesión');
ok(segBloq.indexOf('quítale antes las fechas') > 0, 'el bloqueo explica por qué');
ok(tipoSelectorHtml_('clase', '').indexOf('disabled') < 0, 'sin motivo, nada bloqueado');

// -- 8.4 edRaiz_ elige la raíz correcta (DOM de mentira, solo lo que usa) ----
function elem(id, hijos, oculto) {
  return {
    id: id, hidden: !!oculto, hijos: hijos || [],
    querySelector: function (sel) {
      var enc = null;
      (function rec(n) {
        n.hijos.forEach(function (h) {
          if (!enc && (sel === '#' + h.id || (h.clase && sel === '.' + h.clase))) enc = h;
          if (!enc) rec(h);
        });
      })(this);
      return enc;
    }
  };
}
function conCampo(id, clase, valor) {
  var campo = elem('ses-titulo'); campo.valor = valor;
  var e = elem(id, [campo]); e.clase = clase; return e;
}
var modal = conCampo('modal-fondo', null, 'la del modal');
var panel = conCampo(null, 'pl-uni-detail', 'la del panel');
var doc = elem(null, [panel, modal]);   // ojo al orden: el panel va ANTES
doc.getElementById = function (id) { return doc.querySelector('#' + id); };
var INERTE = { __inerte: true, querySelector: function () { return null; } };
doc.createElement = function () { return INERTE; };
// La función real, con `document` apuntando a nuestro DOM de mentira. edRaiz_
// usa edInerte_/edInerteEl_, así que se evalúan juntas.
var edRaiz_ = new Function('document',
  'var edInerteEl_ = null;' +
  bloque(htm, 'function edInerte_(') +
  'return (' + bloque(htm, 'function edRaiz_(') + ');')(doc);
modal.hidden = false;
ok(edRaiz_() === modal, 'con el modal abierto, el editor activo es el del modal');
modal.hidden = true;
ok(edRaiz_() === panel, 'con el modal cerrado, el editor activo es el del panel');
modal.hidden = false; modal.hijos = [];   // modal abierto pero SIN formulario (p. ej. confirmar)
ok(edRaiz_() === panel, 'un modal sin formulario de sesión no secuestra al panel');
// Ni modal ni panel con formulario: NADA (nunca `document`). Un modal cerrado
// deja su formulario colgando en #modal-cuerpo; buscar en todo el documento lo
// leería y guardaría unos datos encima de otros.
panel.hijos = []; modal.hijos = [];
ok(edRaiz_() === INERTE, 'sin editor visible, edRaiz_ devuelve un nodo inerte, no el documento');
var srcEd = bloque(htm, 'function edRaiz_(');
ok(!/\|\|\s*document\b/.test(srcEd) && !/return\s+document\b/.test(srcEd),
  'edRaiz_ no cae nunca a `document`');

// -- 8.5 El editor cerrado no puede resucitar y escribir sobre otra sesión ---
// Al cambiar de vista o cerrar el modal, el formulario se retira del DOM y el
// contexto se limpia; el formulario lleva la sesión a la que pertenece, y el
// autoguardado se niega a escribir si no coincide.
var srcCerrar = bloque(htm, 'function cerrarModal(');
ok(/modal-cuerpo[\s\S]*innerHTML\s*=\s*''/.test(srcCerrar),
  'cerrarModal vacía #modal-cuerpo (no deja formulario colgando)');
var srcModo = bloque(htm, 'function plannerModo(');
ok(srcModo.indexOf('cerrarModal()') > 0, 'plannerModo cierra el modal abierto antes de cambiar de vista');
ok(/editorSesionCtx\s*=\s*null/.test(srcModo), 'plannerModo limpia el contexto del editor al cambiar de vista');
ok(bloque(htm, 'function sesionFormHtml_(').indexOf('data-ses-id="') > 0,
  'el formulario lleva marcada la sesión a la que pertenece');
ok(bloque(htm, 'function autoguardarSesion_(').indexOf('editorCoincide_(') > 0,
  'el autoguardado comprueba que el formulario es el de la sesión que edita');

// -- 8.6 Red de seguridad al pintar: una sesión nunca sale dos veces el mismo día
var srcEntradas = bloque(htm, 'function entradasPlanner_(');
ok(/vistas\[k\]/.test(srcEntradas) && /return/.test(srcEntradas),
  'entradasPlanner_ colapsa asignaciones repetidas (misma clase y fecha)');
// Ejercitada: una sesión con la MISMA asignación repetida da una sola entrada.
// (El filtro por curso académico ya lo hace el SERVIDOR: sesionesCache llega
// filtrado al curso activo, así que entradasPlanner_ no vuelve a filtrar.)
var entradasPlanner_ = new Function('sesionesCache',
  bloque(htm, 'function entradasPlanner_(') + ' return entradasPlanner_();');
var repetida = [{ sesionId: 's1', asignaciones: [
  { evalId: 'e1', fecha: '2026-07-27' }, { evalId: 'e1', fecha: '2026-07-27' },
  { evalId: 'e1', fecha: '2026-07-27' }, { evalId: 'e1', fecha: '2026-07-29' }] }];
ok(entradasPlanner_(repetida).length === 2,
  'cuatro asignaciones (tres iguales) → dos entradas, no cuatro');

// ════════════════════════════════════════════════════════════════════
// 9. FUSIÓN ENTRE DISPOSITIVOS (móvil y ordenador a la vez)
// ════════════════════════════════════════════════════════════════════
// Tener la app abierta en dos sitios es lo normal. Si al guardar se escribiera
// la sesión entera, el último en guardar impondría su foto completa —incluida
// la parte anticuada que no tocó— y borraría lo hecho en el otro dispositivo.
// fundir_ compara con la BASE (cómo estaba al abrir ese editor) y solo escribe
// lo que ese dispositivo ha cambiado de verdad.
console.log('9. Fusión entre dispositivos');

eval(bloque(plan, 'function clave_(') + bloque(plan, 'function claveA_(') +
     bloque(plan, 'function fundirAsigs_(') + bloque(plan, 'function fundir_('));

function ses(campos) {
  return Object.assign({ titulo: 'T', descripcion: 'D', tipo: 'clase', unidadId: 'u1',
    paginas: '', deberes: '', categoria: '', criterios: ['CE.1'], asignaciones: [] }, campos);
}
function asig(evalId, fecha, estado) {
  return { evalId: evalId, fecha: fecha, estado: estado || 'pendiente', observaciones: '' };
}

// -- 9.1 El caso que perdía datos: el móvil autoguarda su foto vieja --------
var base    = ses({ descripcion: 'vieja' });
var guardado = ses({ descripcion: 'la que acabo de escribir en el PC' });
var movil   = ses({ descripcion: 'vieja' });        // el móvil no la ha tocado
var r = fundir_(guardado, base, movil);
ok(r.descripcion === 'la que acabo de escribir en el PC',
  'el dispositivo que no tocó la descripción no la pisa');

// -- 9.2 Lo que sí se ha tocado, prevalece ---------------------------------
r = fundir_(ses({ titulo: 'del PC' }), ses({ titulo: 'T' }), ses({ titulo: 'del móvil' }));
ok(r.titulo === 'del móvil', 'lo último que se edita es lo que vale');

// -- 9.3 Cada uno toca un campo distinto: no se pierde ninguno -------------
r = fundir_(ses({ titulo: 'nuevo título del PC' }), ses({}), ses({ descripcion: 'nueva del móvil' }));
ok(r.titulo === 'nuevo título del PC' && r.descripcion === 'nueva del móvil',
  'dos campos distintos a la vez: se conservan los dos');

// -- 9.4 Criterios: el orden no cuenta como cambio -------------------------
r = fundir_(ses({ criterios: ['CE.1', 'CE.2'] }), ses({ criterios: ['CE.1'] }),
            ses({ criterios: ['CE.1'] }));
ok(r.criterios.join() === 'CE.1,CE.2', 'criterios sin tocar: valen los del otro dispositivo');
r = fundir_(ses({ criterios: ['CE.9'] }), ses({ criterios: ['CE.1', 'CE.2'] }),
            ses({ criterios: ['CE.2', 'CE.1'] }));
ok(r.criterios.join() === 'CE.9', 'reordenar los criterios no es tocarlos');

// -- 9.5 Fechas: clase a clase --------------------------------------------
// En el PC se cambió la fecha de 3ºB; en el móvil, la de 3ºA. Las dos valen.
r = fundir_(
  ses({ asignaciones: [asig('a', '2026-07-27'), asig('b', '2026-09-01')] }),  // guardado (PC movió 3ºB)
  ses({ asignaciones: [asig('a', '2026-07-27'), asig('b', '2026-07-29')] }),  // base común
  ses({ asignaciones: [asig('a', '2026-10-05'), asig('b', '2026-07-29')] })); // móvil movió 3ºA
var f = {}; r.asignaciones.forEach(function (a) { f[a.evalId] = a.fecha; });
ok(f.a === '2026-10-05' && f.b === '2026-09-01', 'cada clase conserva su fecha más reciente');

// El caso exacto del fallo: el dispositivo con la foto vieja NO devuelve la fecha atrás.
r = fundir_(ses({ asignaciones: [asig('a', '2026-07-30')] }),
            ses({ asignaciones: [asig('a', '2026-07-27')] }),
            ses({ asignaciones: [asig('a', '2026-07-27')] }));
ok(r.asignaciones[0].fecha === '2026-07-30', 'una foto vieja no devuelve la fecha a donde estaba');

// -- 9.6 El estado (hecha/aplazada) no lo toca el editor -------------------
r = fundir_(ses({ asignaciones: [asig('a', '2026-07-27', 'hecha')] }),
            ses({ asignaciones: [asig('a', '2026-07-27')] }),
            ses({ asignaciones: [asig('a', '2026-10-05')] }));
ok(r.asignaciones[0].estado === 'hecha' && r.asignaciones[0].fecha === '2026-10-05',
  'cambiar la fecha no borra el «hecha» marcado en otro sitio');

// -- 9.7 Marcar y desmarcar clases ----------------------------------------
// Añadida aquí (no estaba en mi base) → entra. Añadida allí → se conserva.
r = fundir_(ses({ asignaciones: [asig('a', '2026-07-27'), asig('c', '2026-07-28')] }),
            ses({ asignaciones: [asig('a', '2026-07-27')] }),
            ses({ asignaciones: [asig('a', '2026-07-27'), asig('b', '2026-07-29')] }));
var ids = r.asignaciones.map(function (x) { return x.evalId; }).sort().join();
ok(ids === 'a,b,c', 'clases añadidas en los dos sitios: se quedan las dos');
// Desmarcada aquí a propósito → se va (es un acto explícito, no una foto vieja).
r = fundir_(ses({ asignaciones: [asig('a', '2026-07-27'), asig('b', '2026-07-29')] }),
            ses({ asignaciones: [asig('a', '2026-07-27'), asig('b', '2026-07-29')] }),
            ses({ asignaciones: [asig('a', '2026-07-27')] }));
ok(r.asignaciones.length === 1 && r.asignaciones[0].evalId === 'a', 'desmarcar una clase la quita');

// -- 9.8 Cambiar de tipo: las asignaciones no son comparables --------------
r = fundir_(ses({ asignaciones: [asig('a', '2026-07-27')] }), ses({}),
            ses({ tipo: 'reunion', asignaciones: [{ evalId: '', fecha: '2026-09-09', hora: '17:00' }] }));
ok(r.tipo === 'reunion' && r.asignaciones.length === 1 && r.asignaciones[0].hora === '17:00',
  'al pasar a reunión mandan las asignaciones del que lo cambia');

// -- 9.9 El servidor sigue aceptando guardados sin base (MCP, pestañas viejas)
ok(/function editar_\(ss, sesionId, payload, base\)/.test(plan), 'editar_ acepta la base');
ok(/if \(base\) limpio = fundir_\(/.test(plan), 'sin base se guarda la sesión completa, como antes');
// Y toda escritura sube la revisión, que es de lo que se entera el otro dispositivo.
['crearSesion', 'crearSesiones', 'editarSesion', 'eliminarSesion', 'duplicarSesion',
 'moverSesion', 'desplazarSesion', 'fijarFechasSesiones'].forEach(function (fn) {
  ok(bloque(plan, 'function ' + fn + '(').indexOf('Planner.tocar_()') > 0,
    fn + ' sube la revisión');
});

// -- 9.10 Separación por curso académico (v37): el servidor filtra por curso
//         activo, con regla fail-safe (sin curso = se ve) y eventos generales.
eval(bloque(plan, 'function sesionDeCurso_('));
eval(bloque(plan, 'function unidadDeCurso_('));
eval(bloque(plan, 'function cursoSesion_('));
var Cursos = { activo_: function () { return '2025-2026'; } }; // stub para cursoSesion_
ok(sesionDeCurso_({ tipo: 'clase', cursoAcademico: '2025-2026' }, '2025-2026'),
  'una clase del curso activo se muestra');
ok(!sesionDeCurso_({ tipo: 'clase', cursoAcademico: '2024-2025' }, '2025-2026'),
  'una clase de otro curso NO se muestra');
ok(sesionDeCurso_({ tipo: 'clase', cursoAcademico: '' }, '2025-2026'),
  'una clase sin curso (fail-safe) se muestra siempre');
ok(sesionDeCurso_({ tipo: 'reunion', cursoAcademico: '2024-2025' }, '2025-2026'),
  'un evento/reunión es general y se muestra en cualquier curso');
ok(unidadDeCurso_({ cursoAcademico: '2025-2026' }, '2025-2026') &&
   !unidadDeCurso_({ cursoAcademico: '2024-2025' }, '2025-2026') &&
   unidadDeCurso_({ cursoAcademico: '' }, '2025-2026'),
  'la unidad se filtra por curso (fail-safe: sin curso se ve)');
// La sesión NUEVA se etiqueta: clase → curso activo; evento/reunión → general.
ok(cursoSesion_('clase', '') === '2025-2026', 'una clase nueva toma el curso activo');
ok(cursoSesion_('clase', '2024-2025') === '2024-2025', 'respeta el curso que pasa el cliente');
ok(cursoSesion_('reunion', '2025-2026') === '', 'un evento/reunión nace general (sin curso)');
// Notas de tramo sin clase: son del curso (como una clase), no generales.
ok(cursoSesion_('tramo', '') === '2025-2026', 'una nota de tramo toma el curso activo');
ok(!sesionDeCurso_({ tipo: 'tramo', cursoAcademico: '2024-2025' }, '2025-2026'),
  'la nota de tramo de otro curso no se lista');

// ════════════════════════════════════════════════════════════════════
console.log('\n11. Planner: hueco siguiente al empujar (siguienteFechaClase_)');
eval(bloque(plan, 'function isoADate_('));
eval(bloque(plan, 'function dateAIso_('));
eval(bloque(plan, 'function diaSemUtc_('));
eval(bloque(plan, 'function esLectivo_('));
eval(bloque(plan, 'function siguienteFechaClase_('));
// 2026-08-05 es miércoles. Semana completa (L-V): el siguiente es el jueves.
ok(siguienteFechaClase_('2026-08-05', [0,1,2,3,4], {}) === '2026-08-06', 'miércoles → jueves (semana completa)');
// Viernes → salta el fin de semana al lunes.
ok(siguienteFechaClase_('2026-08-07', [0,1,2,3,4], {}) === '2026-08-10', 'viernes → lunes (salta el finde)');
// Horario solo lunes/miércoles/viernes (0,2,4): desde el miércoles va al viernes.
ok(siguienteFechaClase_('2026-08-05', [0,2,4], {}) === '2026-08-07', 'con horario L-X-V, miércoles → viernes');
// Festivo el jueves: desde el miércoles (semana completa) salta al viernes.
ok(siguienteFechaClase_('2026-08-05', [0,1,2,3,4], { '2026-08-06': true }) === '2026-08-07', 'salta el festivo del jueves');
// Sin horario definido: cualquier día lectivo vale (miércoles → jueves).
ok(siguienteFechaClase_('2026-08-05', [], {}) === '2026-08-06', 'sin horario: siguiente día lectivo');

// ════════════════════════════════════════════════════════════════════
console.log('\n11a. Planner: clase partida (dos tramos el mismo día) al empujar/tirar');
eval(['capDia_', 'sigHueco_', 'claveHueco_', 'mapaHuecos_', 'moverAsig_', 'cascada_',
  'hacerHueco_', 'pushMem_', 'pullMem_'].map(function (fn) { return bloque(plan, 'function ' + fn + '('); }).join('\n'));
// Horario: lunes con DOS tramos (Mates partida) y miércoles con uno.
var diasP = [0, 0, 2];
ok(capDia_(diasP, '2026-08-03') === 2, 'lunes partido: 2 huecos');
ok(capDia_(diasP, '2026-08-05') === 1, 'miércoles: 1 hueco');
ok(capDia_(diasP, '2026-08-04') === 1, 'fuera del horario: 1 hueco (mín.)');
function sesP_(spec) { // { A: '2026-08-03', … } en orden de secuencia
  return Object.keys(spec).map(function (id) {
    return { sesionId: id, asignaciones: [{ evalId: 'ev1', fecha: spec[id] }] };
  });
}
function fechasP_(lista) {
  var o = {}; lista.forEach(function (s) { o[s.sesionId] = s.asignaciones[0].fecha; }); return o;
}
function byIdP_(lista) { var o = {}; lista.forEach(function (s) { o[s.sesionId] = s; }); return o; }
// Crear la 2ª sesión del lunes partido: cabe, NO empuja a la primera.
var lp = sesP_({ A: '2026-08-03', X: '2026-08-03', C: '2026-08-05' }), tq = {};
hacerHueco_('ev1', '2026-08-03', mapaHuecos_(lp, 'ev1', 'X'), diasP, {}, byIdP_(lp), tq);
ok(JSON.stringify(fechasP_(lp)) === JSON.stringify({ A: '2026-08-03', X: '2026-08-03', C: '2026-08-05' }) &&
  !Object.keys(tq).length, 'la 2ª sesión del día partido no mueve nada');
// Tercera sesión el lunes (lleno): la del último tramo pasa al siguiente hueco, en cascada.
lp = sesP_({ A: '2026-08-03', B: '2026-08-03', X: '2026-08-03', C: '2026-08-05', D: '2026-08-10' });
hacerHueco_('ev1', '2026-08-03', mapaHuecos_(lp, 'ev1', 'X'), diasP, {}, byIdP_(lp), {});
var fp = fechasP_(lp);
ok(fp.A === '2026-08-03' && fp.B === '2026-08-05' && fp.C === '2026-08-10' && fp.D === '2026-08-10',
  'día lleno: B→miércoles, C→lunes siguiente (1er tramo), D se queda en su 2º tramo');
// Bloquear el lunes: salen las dos del día y el resto corre un hueco cada una.
lp = sesP_({ A: '2026-08-03', B: '2026-08-03', C: '2026-08-05', D: '2026-08-10' });
var festP = { '2026-08-03': true };
pushMem_('ev1', '2026-08-03', mapaHuecos_(lp, 'ev1', null), diasP, festP, byIdP_(lp), {});
fp = fechasP_(lp);
ok(fp.A === '2026-08-05' && fp.B === '2026-08-10' && fp.C === '2026-08-10' && fp.D === '2026-08-12',
  'día bloqueado: sus dos sesiones salen y la secuencia corre por huecos');
// Liberar el lunes: vuelve exactamente a como estaba (rellena los DOS tramos).
pullMem_('ev1', '2026-08-03', mapaHuecos_(lp, 'ev1', null), diasP, {}, byIdP_(lp), {});
fp = fechasP_(lp);
ok(fp.A === '2026-08-03' && fp.B === '2026-08-03' && fp.C === '2026-08-05' && fp.D === '2026-08-10',
  'día liberado: se rellenan sus dos tramos y la secuencia vuelve atrás');
// Tirar no cruza un hueco intencionado: con el miércoles vacío, lo de después no se mueve.
lp = sesP_({ A: '2026-08-03', D: '2026-08-10' });
pullMem_('ev1', '2026-08-03', mapaHuecos_(lp, 'ev1', null), diasP, {}, byIdP_(lp), {});
ok(fechasP_(lp).D === '2026-08-10', 'tirar se detiene en un hueco vacío tras el día');
// Reordenar por huecos: la secuencia A,B,C,D llena lunes (2), miércoles y lunes siguiente.
var hP = { f: '2026-08-03', k: 0 }, secP = [];
for (var iP = 0; iP < 4; iP++) { secP.push(hP.f); hP = sigHueco_(hP, diasP, {}); }
ok(secP.join(',') === '2026-08-03,2026-08-03,2026-08-05,2026-08-10', 'huecos consecutivos respetan los dos tramos del lunes');

// ════════════════════════════════════════════════════════════════════
console.log('\n11b. Horario: varios tramos por día, con inicio y fin (horarioValido_)');
var evalSrcH = fs.readFileSync(path.join(RAIZ, 'Evaluaciones.gs'), 'utf8');
eval(bloque(evalSrcH, 'function horarioValido_('));
// Dos tramos el MISMO día (primera hora y más tarde): antes se perdía uno.
var hv = horarioValido_([{ dia: 3, hora: '09:00', fin: '09:30' }, { dia: 3, hora: '12:00', fin: '13:00' }]);
ok(hv.length === 2, 'dos tramos el mismo día se conservan');
ok(hv[0].hora === '09:00' && hv[0].fin === '09:30', 'primer tramo con inicio y fin');
ok(hv[1].hora === '12:00' && hv[1].fin === '13:00', 'segundo tramo con inicio y fin');
// Tramos exactamente repetidos (día+inicio+fin) se descartan.
ok(horarioValido_([{ dia: 1, hora: '09:00', fin: '10:00' }, { dia: 1, hora: '09:00', fin: '10:00' }]).length === 1,
  'un tramo repetido exacto se descarta');
// Fin anterior o igual al inicio no vale (se ignora el fin).
ok(horarioValido_([{ dia: 0, hora: '10:00', fin: '09:00' }])[0].fin === '', 'un fin anterior al inicio se ignora');
// Orden: por día y, dentro del día, por hora de inicio.
var ho = horarioValido_([{ dia: 2, hora: '12:00' }, { dia: 2, hora: '09:00' }, { dia: 0, hora: '11:00' }]);
ok(ho[0].dia === 0 && ho[1].hora === '09:00' && ho[2].hora === '12:00', 'ordena por día y luego por inicio');
// Compatibilidad: un horario antiguo (sin fin) sigue valiendo, con fin ''.
ok(horarioValido_([{ dia: 4, hora: '08:00' }])[0].fin === '', 'horario antiguo sin fin → fin vacío');

console.log('\n11c. Tramos sin clase del horario (normalizarTramoNL_)');
eval(bloque(plan, 'function colorValido_('));
eval(bloque(plan, 'function nuevoIdTramoNL_('));
eval(bloque(plan, 'function normalizarTramoNL_('));
var us = {};
var tnl = normalizarTramoNL_({ dia: 1, hora: '11:30', fin: '12:00', etiqueta: 'Recreo', recreo: true }, us);
ok(tnl && tnl.etiqueta === 'Recreo' && tnl.recreo === true, 'tramo sin clase válido conserva etiqueta y flag banda');
ok(/^\w/.test(tnl.id), 'se le asigna un id');
ok(normalizarTramoNL_({ dia: 9, hora: '10:00' }, {}) === null, 'un día fuera de rango se descarta');
ok(normalizarTramoNL_({ dia: 1, etiqueta: 'Refuerzo', anotable: true }, {}).anotable === true,
  '«Permitir anotar» se conserva');
ok(normalizarTramoNL_({ dia: 1, etiqueta: 'Recreo', recreo: true, anotable: true }, {}).anotable === false,
  'una banda (recreo) nunca es anotable');
// El orden de los tipos que deja el profe se respeta al volver a leerlos.
var PROP_TRAMOS_NL = 'x', guardadoNL = JSON.stringify([
  { id: 'a', dia: 0, hora: '12:00', etiqueta: 'TDE' }, { id: 'b', dia: 4, etiqueta: 'TDE' },
  { id: 'c', dia: 0, hora: '09:00', etiqueta: 'Refuerzo' }, { id: 'd', dia: 2, hora: '09:00', etiqueta: 'TDE' }]);
function propUsuario_() { return guardadoNL; }
eval(bloque(plan, 'function listarTramosNoLectivos_('));
ok(listarTramosNoLectivos_().map(function (t) { return t.id; }).join('') === 'adbc',
  'tramos sin clase: se respeta el orden de los tipos y, dentro, día y hora');
ok(normalizarTramoNL_({ dia: 2 }, {}).etiqueta === 'Sin clase', 'sin etiqueta usa «Sin clase» por defecto');
ok(normalizarTramoNL_({ dia: 0, color: '#ff8800' }, {}).color === '#ff8800', 'conserva un color válido');
ok(normalizarTramoNL_({ dia: 0, color: 'rojo' }, {}).color === '#6b7280', 'un color inválido cae al gris por defecto');

// ════════════════════════════════════════════════════════════════════
console.log('\n10. Cifrado incremental del alumnado (editar lista)');
var clasesSrc = fs.readFileSync(path.join(RAIZ, 'Clases.gs'), 'utf8');
eval(bloque(clasesSrc, 'function ponerMarcasCif_(') + bloque(clasesSrc, 'function serializarReusando_('));
var ctA = Cripto.cifrar('García, Ana'), ctB = Cripto.cifrar('López, Beto');
var cifPrev = { a1: ctA, a2: ctB }, planoPrev = { a1: 'García, Ana', a2: 'López, Beto' };
var salida = JSON.parse(serializarReusando_(
  [{ id: 'a1', nombre: 'García, Ana' }, { id: 'a2', nombre: 'López, Beto' }, { id: 'a3', nombre: 'Nuevo, Niño' }],
  cifPrev, planoPrev));
ok(salida[0].nombre === ctA && salida[1].nombre === ctB, 'reutiliza el cifrado de los que no cambian');
ok(salida[2].nombre.indexOf('enc2:') === 0 && salida[2].nombre !== ctA, 'cifra solo al alumno nuevo');
ok(salida.every(function (a) { return Cripto.descifrar(a.nombre) != null; }), 'toda la lista se descifra bien');
var sal2 = JSON.parse(serializarReusando_([{ id: 'a1', nombre: 'García, Ana María' }], cifPrev, planoPrev));
ok(sal2[0].nombre !== ctA && Cripto.descifrar(sal2[0].nombre) === 'García, Ana María', 'un renombrado se re-cifra');
var sal3 = JSON.parse(serializarReusando_([{ id: 'x', nombre: 'Plano, Uno' }], { x: 'Plano, Uno' }, { x: 'Plano, Uno' }));
ok(sal3[0].nombre.indexOf('enc2:') === 0, 'un nombre en texto plano previo se cifra (no se reutiliza)');

// ════════════════════════════════════════════════════════════════════
console.log('\n12. Multinivel (grupos Mixto)');
var resumenSrc = fs.readFileSync(path.join(RAIZ, 'Resumen.gs'), 'utf8');
var curriculoSrc = fs.readFileSync(path.join(RAIZ, 'Curriculo.gs'), 'utf8');
var evaluacionesSrc = fs.readFileSync(path.join(RAIZ, 'Evaluaciones.gs'), 'utf8');

// 12a. El filtro «este criterio aplica a este alumno/a» (por nivel EFECTIVO)
// coincide en servidor y cliente, tanto en Mixto como en ACS de clase ordinaria.
var cursoDeCod = { 'LCL.5.4.1': '5º Primaria', 'LCL.3.4.1': '3º Primaria', 'PROPIO.X': '' };
var info = { 'LCL.5.4.1': { curso: '5º Primaria' }, 'LCL.3.4.1': { curso: '3º Primaria' }, 'PROPIO.X': {} };
eval(bloque(resumenSrc, 'function nivelEfectivo_('));
eval(bloque(resumenSrc, 'function critAplicaAlumno_('));
var critAplSrv = critAplicaAlumno_;
eval(bloque(cli, 'function nivelEfectivoRejilla_('));
eval(bloque(cli, 'function critAplicaAlumno_('));
var critAplCli = critAplicaAlumno_;
var rejilla; // global que usa el cliente para el nivel efectivo
function parCli(cod, al) { return critAplCli(cod, al, info); }

// Escenario Mixto (el "curso" del grupo no es un nivel real).
rejilla = { curso: 'Mixto', porNivel: true, criteriosInfo: info };
var al5 = { nivel: '5º Primaria' }, alSin = {};
ok(critAplSrv('LCL.5.4.1', al5, cursoDeCod, 'Mixto', true) === true && parCli('LCL.5.4.1', al5) === true,
  'Mixto: criterio 5º aplica a alumno 5º (servidor y cliente)');
ok(critAplSrv('LCL.3.4.1', al5, cursoDeCod, 'Mixto', true) === false && parCli('LCL.3.4.1', al5) === false,
  'Mixto: criterio 3º NO aplica a alumno 5º');
ok(critAplSrv('LCL.5.4.1', alSin, cursoDeCod, 'Mixto', true) === false && parCli('LCL.5.4.1', alSin) === false,
  'Mixto: alumno sin nivel no recibe criterios con nivel');
ok(critAplSrv('PROPIO.X', al5, cursoDeCod, 'Mixto', true) === true && parCli('PROPIO.X', al5) === true,
  'criterio sin curso conocido aplica a todos (fallback seguro)');

// Escenario ACS en clase ordinaria (grupo 5º con un alumno adaptado a 3º).
rejilla = { curso: '5º Primaria', porNivel: true, criteriosInfo: info };
var alOrd = {};                          // sin nivel propio → nivel efectivo = 5º (el del grupo)
var alAcs = { nivel: '3º Primaria', acs: true };
ok(critAplSrv('LCL.5.4.1', alOrd, cursoDeCod, '5º Primaria', false) === true && parCli('LCL.5.4.1', alOrd) === true,
  'ACS: criterio 5º aplica al alumnado ordinario (nivel del grupo)');
ok(critAplSrv('LCL.3.4.1', alOrd, cursoDeCod, '5º Primaria', false) === false && parCli('LCL.3.4.1', alOrd) === false,
  'ACS: criterio 3º NO aplica al alumnado ordinario');
ok(critAplSrv('LCL.3.4.1', alAcs, cursoDeCod, '5º Primaria', false) === true && parCli('LCL.3.4.1', alAcs) === true,
  'ACS: criterio 3º aplica al alumno con ACS a 3º');
ok(critAplSrv('LCL.5.4.1', alAcs, cursoDeCod, '5º Primaria', false) === false && parCli('LCL.5.4.1', alAcs) === false,
  'ACS: criterio 5º NO aplica al alumno con ACS a 3º');

// 12b. Curriculo.esMixto reconoce el curso reservado y solo ese.
eval(bloque(curriculoSrc, 'function esMixto_('));
ok(esMixto_('Mixto') === true, 'esMixto_ reconoce «Mixto»');
ok(esMixto_('  Mixto ') === true, 'esMixto_ tolera espacios');
ok(esMixto_('5º Primaria') === false && esMixto_('') === false, 'esMixto_ es falso para cursos reales');

// 12b-bis. Los niveles de un grupo Mixto = cursos distintos de su alumnado (para
// limitar los criterios a esos niveles y no a toda la etapa/otras etapas).
eval(bloque(curriculoSrc, 'function nivelesDeAlumnos_('));
var nivs = nivelesDeAlumnos_([
  { id: 'a', nombre: 'A', nivel: '1º Primaria' },
  { id: 'b', nombre: 'B', nivel: '5º Primaria' },
  { id: 'c', nombre: 'C', nivel: '1º Primaria' }, // repetido
  { id: 'd', nombre: 'D' }                          // sin nivel
]);
ok(nivs.length === 2 && nivs.indexOf('1º Primaria') >= 0 && nivs.indexOf('5º Primaria') >= 0,
  'niveles del grupo: distintos y sin vacíos');
ok(nivelesDeAlumnos_([]).length === 0, 'sin alumnado, sin niveles');

// 12c. La agrupación por nivel (rejilla Y resumen) ordena de menor a mayor con
// separadores; «Sin nivel» al final y conserva el índice ORIGINAL (para el
// informe). En un grupo normal, una entrada por alumno/a sin separadores.
eval(bloque(cli, 'function ordenCurso_('));
eval(bloque(cli, 'function agruparAlumnadoPorNivel_('));
var alsMix = [
  { id: 'a', nombre: 'Zeta', nivel: '6º Primaria' },
  { id: 'b', nombre: 'Yolanda', nivel: '5º Primaria' },
  { id: 'c', nombre: 'Xavi' } // sin nivel
];
var filas = agruparAlumnadoPorNivel_('Mixto', alsMix);
ok(filas.length === 6, 'Mixto: 3 separadores + 3 alumnos');
ok(filas[0].sep && filas[0].label === '5º Primaria' && filas[1].al.id === 'b' && filas[1].i === 1,
  'primero el bloque de 5º, con su índice original');
ok(filas[2].sep && filas[2].label === '6º Primaria' && filas[3].al.id === 'a' && filas[3].i === 0,
  'después el bloque de 6º, con su índice original');
ok(filas[4].sep && filas[4].label === 'Sin nivel' && filas[5].al.id === 'c' && filas[5].i === 2,
  '«Sin nivel» al final');
var filasN = agruparAlumnadoPorNivel_('5º Primaria', [{ id: 'a', nombre: 'Ana' }, { id: 'b', nombre: 'Bea' }]);
ok(filasN.length === 2 && !filasN[0].sep && filasN[1].al.id === 'b' && filasN[1].i === 1,
  'grupo normal: sin separadores');

// 12d. El nivel del alumnado sobrevive a serializar→deserializar (va en claro).
eval(bloque(clasesSrc, 'function normalizarAlumnos_('));
eval(bloque(clasesSrc, 'function serializar_('));
eval(bloque(clasesSrc, 'function deserializar_('));
eval(bloque(clasesSrc, 'function parse_('));
var _idSeq = 0;
var Datos = { nuevoId_: function () { return 'gen' + (++_idSeq); } }; // stub (ids nuevos)
var normal = normalizarAlumnos_([
  { id: 'a', nombre: 'Uno', nivel: '5º Primaria' },
  { nombre: 'Dos' }
]);
ok(normal[0].nivel === '5º Primaria' && !('nivel' in normal[1]), 'normalizar conserva nivel solo cuando existe');
var ronda = deserializar_(serializar_(normal));
ok(ronda[0].nivel === '5º Primaria' && ronda[0].nombre === 'Uno', 'nivel y nombre se recuperan tras cifrar');
ok(!('nivel' in ronda[1]) && ronda[1].nombre === 'Dos', 'sin nivel no se inventa uno');
ok(!('acs' in ronda[0]), 'el grupo ya no lleva ACS por alumno (la ACS es por clase)');

// 12d-bis. Los niveles del grupo (para acotar áreas) salen del JSON en claro,
// distintos y sin vacíos.
eval(bloque(clasesSrc, 'function nivelesDe_('));
var jsonAl = JSON.stringify([
  { id: 'a', nombre: 'enc2:x', nivel: '1º Primaria' },
  { id: 'b', nombre: 'enc2:y', nivel: '5º Primaria' },
  { id: 'c', nombre: 'enc2:z', nivel: '1º Primaria' },
  { id: 'd', nombre: 'enc2:w' }
]);
var nivsGrupo = nivelesDe_(jsonAl);
ok(nivsGrupo.length === 2 && nivsGrupo.indexOf('1º Primaria') >= 0 && nivsGrupo.indexOf('5º Primaria') >= 0,
  'niveles del grupo: distintos, en claro, sin vacíos');

// 12e. Casilla «no aplica»: una actividad CRITERIAL solo aplica al alumnado con
// criterios de su nivel efectivo; una INFORMATIVA (sin criterios), a todos. Sin
// porNivel (grupo normal sin excepciones), siempre aplica.
eval(bloque(cli, 'function rejillaPorNivel_('));
eval(bloque(cli, 'function actAplicaAlumno_('));
rejilla = { curso: 'Mixto', porNivel: true, criteriosInfo: {
  'LCL.5.4.1': { curso: '5º Primaria' }, 'LCL.6.4.1': { curso: '6º Primaria' } } };
var alCinco = { id: 'x', nivel: '5º Primaria' };
ok(actAplicaAlumno_({ criterios: ['LCL.5.4.1'] }, alCinco) === true, 'actividad de 5º aplica a alumno de 5º');
ok(actAplicaAlumno_({ criterios: ['LCL.6.4.1'] }, alCinco) === false, 'actividad solo de 6º NO aplica a alumno de 5º');
ok(actAplicaAlumno_({ criterios: ['LCL.5.4.1', 'LCL.6.4.1'] }, alCinco) === true, 'con criterios de 5º y 6º, aplica al de 5º');
ok(actAplicaAlumno_({ criterios: [] }, alCinco) === true, 'actividad informativa (sin criterios) aplica a todos');
rejilla = { curso: '5º Primaria', porNivel: false, criteriosInfo: {} };
ok(actAplicaAlumno_({ criterios: ['LCL.6.4.1'] }, alCinco) === true, 'sin porNivel (grupo normal): siempre aplica');

// 12f. La ACS es por CLASE: alumnosConAcs_ aplica el nivel de referencia (y marca
// acs) al alumnado con adaptación en esa área; el resto queda igual. En un grupo
// normal ignora niveles «sueltos» heredados; en Mixto conserva el nivel base.
eval(bloque(evaluacionesSrc, 'function alumnosConAcs_('));
var Curriculo = { esMixto: function (c) { return String(c || '').trim() === 'Mixto'; } }; // stub
var evAcsMix = {
  curso: 'Mixto',
  acs: { b: '2º Primaria' },
  clase: { alumnos: [
    { id: 'a', nombre: 'Ana' },                       // sin nivel ni ACS
    { id: 'b', nombre: 'Beto', nivel: '5º Primaria' }, // base 5º, pero ACS a 2º en esta área
    { id: 'c', nombre: 'Cira', nivel: '4º Primaria' }  // nivel base Mixto, sin ACS
  ] } };
var alsAcs = alumnosConAcs_(evAcsMix);
ok(!('nivel' in alsAcs[0]) && !alsAcs[0].acs, 'sin nivel ni ACS: queda igual');
ok(alsAcs[1].nivel === '2º Primaria' && alsAcs[1].acs === true, 'ACS: el nivel de referencia gana y se marca acs');
ok(alsAcs[2].nivel === '4º Primaria' && !alsAcs[2].acs, 'Mixto sin ACS: conserva su nivel base');
// Grupo normal (no Mixto): un nivel suelto heredado se ignora si no es ACS.
var alsOrd = alumnosConAcs_({ curso: '5º Primaria', acs: {},
  clase: { alumnos: [{ id: 'x', nombre: 'X', nivel: '3º Primaria' }] } });
ok(!('nivel' in alsOrd[0]) && !alsOrd[0].acs, 'grupo normal: se ignora un nivel suelto heredado');

// ════════════════════════════════════════════════════════════════════
// 13. PONDERACIÓN Y ÁREA SIN CRITERIOS (cliente ↔ servidor)
// ════════════════════════════════════════════════════════════════════
console.log('');
console.log('13. Ponderación por peso y modo sin criterios');

// Media ponderada: espejo cliente (mediaPonderada) ↔ servidor (mediaPon_).
eval(bloque(cli, 'function mediaPonderada(pares)'));
eval(bloque(cli, 'function pesoDe_(a)'));
eval(bloque(srv, 'function mediaPon_(pares)'));
eval(bloque(srv, 'function pesoAct_(a)'));

// Con pesos iguales (por defecto) = media simple exacta.
var paresIg = [{ n: 8, w: 1 }, { n: 6, w: 1 }, { n: 4, w: 1 }];
ok(aprox(mediaPonderada(paresIg), 6) && aprox(mediaPon_(paresIg), 6),
  'pesos iguales → media simple (6), cliente y servidor');

// Con pesos distintos: (8·3 + 4·1) / (3+1) = 7.
var paresW = [{ n: 8, w: 3 }, { n: 4, w: 1 }];
ok(aprox(mediaPonderada(paresW), 7) && aprox(mediaPon_(paresW), 7),
  'media ponderada 8(×3)+4(×1) = 7, cliente y servidor');

// Peso 0 excluye esa actividad; si todo es peso 0 → null (nada cuenta).
ok(aprox(mediaPonderada([{ n: 9, w: 0 }, { n: 5, w: 2 }]), 5),
  'peso 0 se ignora en la media');
ok(mediaPonderada([{ n: 9, w: 0 }]) === null && mediaPon_([]) === null,
  'sin peso efectivo → null');

// pesoDe_/pesoAct_: vacío o no numérico = 1; negativo = 1; 0 y positivos tal cual.
[['', 1], [null, 1], [undefined, 1], ['x', 1], [-3, 1], [0, 0], [2, 2], [1.5, 1.5]]
  .forEach(function (par) {
    var a = { peso: par[0] };
    ok(pesoDe_(a) === par[1] && pesoAct_(a) === par[1],
      'peso «' + par[0] + '» → ' + par[1] + ' (cliente y servidor)');
  });

// ════════════════════════════════════════════════════════════════════
console.log('\n14. Carpetas de columnas');
var actSrc = fs.readFileSync(path.join(RAIZ, 'Actividades.gs'), 'utf8');
eval(bloque(actSrc, 'function carpetaNorm_('));
ok(carpetaNorm_('  Examen   tema 3 ') === 'Examen tema 3', 'carpeta: recorta y colapsa espacios');
ok(carpetaNorm_(null) === '' && carpetaNorm_('x'.repeat(60)).length === 40, 'carpeta: vacía o máx. 40');
var uniSrc = fs.readFileSync(path.join(RAIZ, 'Unidades.gs'), 'utf8');
eval(bloque(uniSrc, 'function carpetasNorm_('));
var cpN = carpetasNorm_('[{"id":"cp_1","nombre":" Examen ","color":"#AABBCC"},{"id":"cp_1","nombre":"dup"},{"id":"","nombre":"x"}]');
ok(cpN.length === 1 && cpN[0].nombre === 'Examen' && cpN[0].color === '#aabbcc',
  'carpetas de la unidad: normaliza, sin ids repetidos ni vacíos');
var rejilla = { unidad: { unidadId: 'u1', carpetas: [{ id: 'cp_x', nombre: 'Examen', color: '' }] }, actividades: [
  { actividadId: 'a', carpeta: 'cp_x' }, { actividadId: 'b', carpeta: '' },
  { actividadId: 'c', carpeta: 'cp_x' }, { actividadId: 'd', carpeta: 'Viejo' },
  { actividadId: 'e', carpeta: 'cp_borrada' }] };
var localStorage = { getItem: function () { return '{"cp_x":1}'; } };
eval(['carpetasRej_', 'carpetasVacias_', 'carpetaDe_', 'carpetasPlegadas_', 'claveCarpetas_', 'tramosCarpetas_', 'reagruparCarpetas_', 'carpetaPorFecha_']
  .map(function (fn) { return bloque(htm, 'function ' + fn + '('); }).join('\n'));
ok(carpetasRej_().map(function (c) { return c.id; }).join(',') === 'cp_x,Viejo',
  'una carpeta de v42 (solo nombre) se reconoce; un id que ya no existe, no');
ok(tramosCarpetas_().map(function (t) { return t.carpeta + ':' + t.cols.length; }).join(',') === 'cp_x:1,:1,cp_x:1,Viejo:1,:1',
  'solo las columnas CONTIGUAS de una carpeta forman un tramo');
ok(tramosCarpetas_()[0].plegada && !tramosCarpetas_()[3].plegada, 'la carpeta recuerda si está plegada');
ok(reagruparCarpetas_() && rejilla.actividades.map(function (x) { return x.actividadId; }).join('') === 'acbde',
  'reagrupar junta las columnas de cada carpeta donde está la primera');
ok(!reagruparCarpetas_(), 'si ya están juntas, no se reordena');
rejilla.actividades = [{ actividadId: 'x', carpeta: 'cp_x', fecha: '2026-11-14' }, { actividadId: 'y', carpeta: 'cp_x', fecha: '2026-11-12' },
  { actividadId: 'z', carpeta: 'cp_x', fecha: '2026-11-14' }, { actividadId: 'w', carpeta: '' }];
ok(reagruparCarpetas_() && rejilla.actividades.map(function (x) { return x.actividadId; }).join('') === 'yxzw',
  'carpeta con todas sus columnas fechadas: por fecha (las del mismo día, en su orden)');
rejilla.actividades.splice(1, 0, { actividadId: 'v', carpeta: 'cp_x' }); // y v x z w
ok(!reagruparCarpetas_(), 'con alguna columna sin fecha, la carpeta conserva el orden manual');
rejilla.unidad.carpetas.push({ id: 'cp_vacia', nombre: 'Examen 2', color: '' });
var tVacia = tramosCarpetas_().pop();
ok(tVacia.carpeta === 'cp_vacia' && !tVacia.cols.length, 'una carpeta sin columnas sale al final, vacía');

console.log('\n15. Fusión de notas por celda y columnas de cálculo');
var notasSrc = fs.readFileSync(path.join(RAIZ, 'Notas.gs'), 'utf8');
eval(bloque(notasSrc, 'function fundir_('));
var fN = fundir_({ a: { x: 1, y: 2, z: 3 } }, { a: { x: 1, y: 2 } }, { a: { x: 5, w: 9 } });
ok(JSON.stringify(fN) === '{"a":{"x":5,"z":3,"w":9}}',
  'fusión: aplica solo lo cambiado (x), borra lo quitado (y) y conserva lo ajeno (z)');
ok(JSON.stringify(fundir_({ a: { x: 7 } }, {}, { a: { y: 1 } })) === '{"a":{"x":7,"y":1}}',
  'fusión sin base: añade lo mío y nunca borra lo de otro dispositivo');
eval(bloque(actSrc, 'var OPS_CALCULO_', true) + '\n' + bloque(actSrc, 'function calculoNorm_('));
var cN = calculoNorm_('{"op":"ponderada","fuentes":["a","a","b"]}');
ok(cN.op === 'puntos' && cN.fuentes.join() === 'a,b',
  'cálculo: op desconocida (o la antigua «ponderada») → puntos; fuentes sin repetir');

console.log('\n16. Notas de Google Classroom: emparejar y convertir');
var gcSrc = fs.readFileSync(path.join(RAIZ, 'Classroom.gs'), 'utf8');
eval(bloque(gcSrc, 'function claveNombre_(') + '\n' + bloque(gcSrc, 'function emparejar_(') + '\n' +
  bloque(gcSrc, 'function valorEnColumna_('));
ok(claveNombre_('Pérez López, Ana') === claveNombre_('ana perez  lopez'),
  'nombre: sin tildes, signos ni mayúsculas y sin importar el orden');
var gcAl = [{ id: 'a1', nombre: 'Pérez López, Ana' }, { id: 'a2', nombre: 'Ruiz, Luis' },
  { id: 'a3', nombre: 'Gil, Eva' }, { id: 'a4', nombre: 'Gil, Eva' }];
var gcGc = [{ userId: 'u1', nombre: 'Ana Perez Lopez' }, { userId: 'u2', nombre: 'Luis Ruiz Sanz' },
  { userId: 'u3', nombre: 'Eva Gil' }, { userId: 'u9', nombre: 'Otro' }];
var gcM = emparejar_(gcAl, gcGc, { a2: 'u2', a3: 'u_baja' });
ok(gcM.a1 === 'u1' && gcM.a2 === 'u2', 'empareja por nombre y por el mapa guardado');
ok(!gcM.a3 && !gcM.a4, 'dos alumnos/as con el mismo nombre no se emparejan solos');
ok(valorEnColumna_(null, 7 / 9) === 7.78 && valorEnColumna_({ tipo: 'items', numItems: 4 }, 0.8) === 3 &&
  valorEnColumna_({ tipo: 'check' }, 1) === null && valorEnColumna_(null, 1.2) === 10,
  'conversión: Nota directa con 2 decimales, Ítems en medios, tope en 10 y otros tipos no');

console.log('\n17. Borrado de filas agrupado (deleteRows)');
eval(bloque(fs.readFileSync(path.join(RAIZ, 'Datos.gs'), 'utf8'), 'function borrarFilas_('));
var bfFilas = [], bfLlamadas = 0;
for (var bfI = 1; bfI <= 30; bfI++) bfFilas.push('f' + bfI);
var bfHoja = { deleteRows: function (ini, n) { bfLlamadas++; bfFilas.splice(ini - 1, n); } };
borrarFilas_(bfHoja, [12, 5, 6, 7, 20, 11, 13, 30]);
ok(bfFilas.join() === ['f1', 'f2', 'f3', 'f4', 'f8', 'f9', 'f10', 'f14', 'f15', 'f16', 'f17', 'f18',
  'f19', 'f21', 'f22', 'f23', 'f24', 'f25', 'f26', 'f27', 'f28', 'f29'].join(),
  'borra justo las filas pedidas (desordenadas) sin descolocar las demás');
ok(bfLlamadas === 4, 'agrupa las consecutivas: 8 filas en 4 llamadas (' + bfLlamadas + ')');
bfLlamadas = 0; borrarFilas_(bfHoja, []);
ok(bfLlamadas === 0, 'sin filas no llama a la hoja');

console.log('\n18. Horarios: escritura agrupada (guardarHorarios_)');
var evSrc = fs.readFileSync(path.join(RAIZ, 'Evaluaciones.gs'), 'utf8');
eval(bloque(evSrc, 'function horarioValido_(') + '\n' + bloque(evSrc, 'function guardarHorarios_('));
// Hoja simulada: col 1 = ids, col 11 = horario; cuenta lecturas y escrituras.
var ghCol = { 2: 'h-a', 3: 'h-b', 4: 'h-c', 5: 'h-d' }, ghIds = ['a', 'b', 'c', 'd'], ghOps = [];
var ghHoja = {
  getLastRow: function () { return 5; },
  getRange: function (f, c, n) {
    return {
      getValues: function () {
        ghOps.push('leer' + c);
        var o = []; for (var i = 0; i < n; i++) o.push([c === 1 ? ghIds[f - 2 + i] : ghCol[f + i]]); return o;
      },
      setValues: function (v) { ghOps.push('escribir' + c); v.forEach(function (x, i) { ghCol[f + i] = x[0]; }); }
    };
  }
};
function hoja_() { return ghHoja; }
guardarHorarios_(null, { b: [{ dia: 1, hora: '09:00' }], d: [], zz: [{ dia: 2 }] });
ok(ghCol[2] === 'h-a' && ghCol[4] === 'h-c' && ghCol[5] === '[]' &&
  JSON.parse(ghCol[3])[0].dia === 1 && JSON.parse(ghCol[3])[0].hora === '09:00',
  'escribe solo las clases del mapa (la intermedia y una inexistente no se tocan)');
ok(ghOps.join() === 'leer1,leer11,escribir11', 'varias clases: una lectura y una escritura de la col 11 (' + ghOps + ')');
ghOps = []; guardarHorarios_(null, { a: [] });
ok(ghOps.join() === 'leer1,escribir11' && ghCol[2] === '[]', 'una sola clase: sin lectura extra');

// ════════════════════════════════════════════════════════════════════
console.log('\n19. Dictado por voz: números y nombres');
eval(['normBuscar_', 'enteroVoz_', 'numeroVoz_', 'interpretarVoz_', 'fonVoz_', 'casiVoz_', 'buscarAlumnoVoz_']
  .map(function (fn) { return bloque(htm, 'function ' + fn + '('); }).join('\n'));
eval(htm.slice(htm.indexOf('var NUM_VOZ_ = '), htm.indexOf('/** Entero en t[i]'))); // NUM_VOZ_, CMD_VOZ_, RELLENO_VOZ_, FRAC_VOZ_
function numsVoz(txt) { return interpretarVoz_(txt).map(function (x) { return x.n != null ? x.n : x.cmd || x.nombre.join(' '); }).join('|'); }
ok(numsVoz('siete y medio') === '7.5', 'siete y medio → 7,5');
ok(numsVoz('cinco coma cinco') === '5.5', 'cinco coma cinco → 5,5');
ok(numsVoz('seis coma veinticinco') === '6.25', 'seis coma veinticinco → 6,25');
ok(numsVoz('siete con cero cinco') === '7.05', 'siete con cero cinco → 7,05');
ok(numsVoz('8,5 9.25 7 coma 05') === '8.5|9.25|7.05', 'cifras con coma o punto');
ok(numsVoz('treinta y cinco') === '35', 'treinta y cinco → 35');
ok(numsVoz('7 y media, ocho y tres cuartos') === '7.5|8.75', 'y media / y tres cuartos');
ok(numsVoz("7'5") === '7.5', "7'5 → 7,5");
ok(numsVoz('Lucía tiene un siete, ponle un 8,5 y un uno') === 'lucia|7|8.5|1', '«un» ante número es artículo; muletillas fuera');
ok(numsVoz('siete y ocho') === '7|8', 'dos notas seguidas con «y»');
ok(numsVoz('diez, nueve. dieciséis') === '10|9|16', 'puntuación y tildes');
ok(numsVoz('Lucía Gómez siete siguiente ocho y medio atrás borrar parar') === 'lucia gomez|7|sig|8.5|atras|borrar|parar',
  'nombre, notas y órdenes en orden');
var filasV = [{ nom: 'gomez ruiz, lucia', txt: 'A' }, { nom: 'garcia lopez, lucia', txt: 'B' }, { nom: 'perez, mario', txt: 'C' }];
ok(buscarAlumnoVoz_(['mario'], filasV).i === 2, 'nombre único');
ok(buscarAlumnoVoz_(['lucia', 'gomez'], filasV).i === 0, 'nombre + apellido desempata');
ok(buscarAlumnoVoz_(['lucia'], filasV).varios.join() === 'A,B', 'nombre repetido → pregunta');
ok(buscarAlumnoVoz_(['marta'], filasV) === null, 'nadie con ese nombre');
ok(buscarAlumnoVoz_(['gar'], filasV).i === 1, 'comienzo de palabra (3+ letras)');
ok(buscarAlumnoVoz_(['lola'], [{ nom: 'ruiz, maria dolores (lola)', txt: 'D' }]).i === 0, 'apodo entre paréntesis');
var filasF = [{ nom: 'diaz, yeray', txt: 'Y' }, { nom: 'vega, izan', txt: 'I' }, { nom: 'cano, maria', txt: 'Ma' }, { nom: 'cano, mario', txt: 'Mo' }];
ok(buscarAlumnoVoz_(['yerai'], filasF).i === 0, 'suena igual: Yerai → Yeray');
ok(buscarAlumnoVoz_(['isan'], filasF).i === 1 && buscarAlumnoVoz_(['bega'], filasF).i === 1, 'suena igual: Isan, Bega');
ok(buscarAlumnoVoz_(['yeran'], filasF).i === 0, 'casi igual (una letra): Yeran → Yeray');
ok(buscarAlumnoVoz_(['maria'], filasF).i === 2 && buscarAlumnoVoz_(['mario'], filasF).i === 3, 'lo exacto gana a lo aproximado');
ok(buscarAlumnoVoz_(['eva'], [{ nom: 'gil, ana', txt: 'A' }]) === null, 'palabras cortas: sin aproximación');

// ════════════════════════════════════════════════════════════════════
console.log('\n20. Carpetas vacías en su sitio');
ok(carpetasNorm_([{ id: 'cp_1', nombre: 'A', pos: 'act_9' }, { id: 'cp_2', nombre: 'B' }])
  .map(function (c) { return c.pos || '-'; }).join() === 'act_9,-', 'el servidor conserva pos (y no la inventa)');
localStorage = { getItem: function () { return '{}'; } };
rejilla = { unidad: { unidadId: 'u2', carpetas: [{ id: 'cp_f', nombre: 'F' },
  { id: 'cp_v', nombre: 'V', pos: 'a' }, { id: 'cp_w', nombre: 'W', pos: '^' }, { id: 'cp_z', nombre: 'Z', pos: 'borrada' }] },
  actividades: [{ actividadId: 'a', carpeta: '' }, { actividadId: 'b', carpeta: 'cp_f' }, { actividadId: 'c', carpeta: '' }] };
ok(tramosCarpetas_().map(function (t) { return t.carpeta || t.cols[0].a.actividadId; }).join() === 'cp_w,a,cp_v,cp_f,c,cp_z',
  'vacía tras su columna, al principio con ^, y al final si su columna ya no está');

// ════════════════════════════════════════════════════════════════════
console.log('\n21. Forma de cálculo de carpetas y columnas de cálculo');
var aggCli = new Function(bloque(htm, 'function agregarNotas_(') + '\nreturn agregarNotas_;')();
var aggSrv = new Function(bloque(srv, 'function agregarNotas_(') + '\nreturn agregarNotas_;')();
ok(bloque(htm, 'function agregarNotas_(').replace(/\s+/g, ' ') === bloque(srv, 'function agregarNotas_(').replace(/\s+/g, ' '),
  'agregarNotas_ idéntica en cliente y servidor');
// Columnas: ítems 4/5 (nota 8), ítems 5/5 (10), ítems 3/5 (6) con peso 2.
var regsC = [{ n: 8, tope: 5, w: 1 }, { n: 10, tope: 5, w: 1 }, { n: 6, tope: 5, w: 2 }];
var esperado = { media: 8, puntos: 8, max: 10, min: 6, ponderada: 7.5 };
Object.keys(esperado).forEach(function (op) {
  ok(aprox(aggCli(op, regsC), esperado[op]) && aprox(aggSrv(op, regsC), esperado[op]), 'carpeta ' + op + ' → ' + esperado[op]);
});
ok(aprox(aggCli('suma', regsC), 12) && aprox(aggCli('suma', regsC, true), 8), 'suma: 12 puntos; como nota (conNota), por puntos = 8');
ok(aprox(aggCli('puntos', [{ n: 10, tope: 2, w: 1 }, { n: 5, tope: 10, w: 1 }]), 70 / 12), 'por puntos pesa más la columna con más ítems');
ok(aggCli('media', []) === null && aggCli('ponderada', [{ n: 5, tope: 10, w: 0 }]) === null, 'sin notas (o sin peso) → vacío');
ok(carpetasNorm_([{ id: 'c', nombre: 'C', calc: 'puntos' }, { id: 'd', nombre: 'D', calc: 'raro' }, { id: 'e', nombre: 'E', calc: 'max' }])
  .map(function (c) { return c.calc || '-'; }).join() === 'suma,-,max', 'el servidor guarda solo formas válidas («puntos» → «suma»)');

// ════════════════════════════════════════════════════════════════════
console.log('\n22. Banco de rúbricas: escrituras sin relecturas, uso en el curso activo, compartir por archivo, pegar tablas y pesos antiguos');
/** Hoja en memoria que anota cada lectura (rango) y cada escritura. */
function hojaFalsa(filas) {
  var h = { data: filas.map(function (f) { return f.slice(); }), lecturas: [], escrituras: 0 };
  function ancho() { return h.data.reduce(function (m, f) { return Math.max(m, f.length); }, 0); }
  function rango(r, c, nr, nc) {
    return {
      getValues: function () {
        h.lecturas.push([r, c, nr, nc]);
        var out = [];
        for (var i = 0; i < nr; i++) {
          var f = [];
          for (var j = 0; j < nc; j++) { var v = (h.data[r - 1 + i] || [])[c - 1 + j]; f.push(v == null ? '' : v); }
          out.push(f);
        }
        return out;
      },
      setValue: function (v) { this.setValues([[v]]); },
      setValues: function (vs) {
        h.escrituras++;
        vs.forEach(function (f, i) { f.forEach(function (v, j) { (h.data[r - 1 + i] = h.data[r - 1 + i] || [])[c - 1 + j] = v; }); });
      }
    };
  }
  h.getLastRow = function () { return h.data.length; };
  h.getRange = function (r, c, nr, nc) {
    if (typeof r === 'string') { var m = r.split(':'); return rango(+m[0], 1, m[1] - m[0] + 1, Math.max(26, ancho())); } // «ini:fin»: filas enteras
    return rango(r, c, nr || 1, nc || 1);
  };
  h.getDataRange = function () { return rango(1, 1, h.data.length, ancho()); };
  h.appendRow = function (f) { h.escrituras++; h.data.push(f.slice()); };
  h.getMaxColumns = function () { return Math.max(h.maxCols || 26, ancho()); };
  h.insertColumnsAfter = function (c, n) { h.maxCols = c + n; };
  h.getMaxRows = function () { return Math.max(h.maxRows || 1000, h.data.length); };
  h.insertRowsAfter = function (f, n) { h.maxRows = f + n; };
  h.deleteRow = function (i) { h.escrituras++; h.data.splice(i - 1, 1); };
  return h;
}
var datosSrc = fs.readFileSync(path.join(RAIZ, 'Datos.gs'), 'utf8');
var rubSrc = fs.readFileSync(path.join(RAIZ, 'Rubricas.gs'), 'utf8');
var papeladas = [], idSeq = 0;
var DatosStub = {
  filaDeId_: new Function(bloque(datosSrc, 'function filaDeId_(sh, id)') + '\nreturn filaDeId_;')(),
  unirBloque_: new Function(bloque(datosSrc, 'function unirBloque_(fila)') + '\nreturn unirBloque_;')(),
  nuevoId_: function (pre) { return pre + '_' + (++idSeq); }
};
var PapeleraStub = { papelearRubrica_: function (ss, row) { papeladas.push(row); return 'p_' + papeladas.length; } };
global.textoNombreCelda_ = function (v) { return String(v == null ? '' : v); };
var HOJAS_T = { RUBRICAS: '_rubricas', ACTIVIDADES: '_actividades', UNIDADES: '_unidades', EVALUACIONES: '_evaluaciones',
  CLASES: '_clases', NOTAS: '_notas' };
// «En uso» = la regla REAL de la app: Clases/Evaluaciones.listar_ y Cursos.filtrar_ (curso activo 2026-2027).
global.propUsuario_ = function (k) { return k === 'cursoActivo' ? '2026-2027' : null; };
['Clases', 'Evaluaciones', 'Cursos'].forEach(function (m) {
  global[m] = new Function('HOJAS', 'Datos', fs.readFileSync(path.join(RAIZ, m + '.gs'), 'utf8') + '\nreturn ' + m + ';')(HOJAS_T, DatosStub);
});
var Rub = new Function('HOJAS', 'Datos', 'Papelera', rubSrc + '\nreturn Rubricas;')(HOJAS_T, DatosStub, PapeleraStub);
var CAB_R = ['rubricaId', 'nombre', 'indicadores', 'niveles', 'criterios', 'creado', 'orden'];
var NIV2 = JSON.stringify([{ etiqueta: 'Mal', valor: 1 }, { etiqueta: 'Bien', valor: 2 }]);
var shR = hojaFalsa([CAB_R,
  ['r1', 'Uno', JSON.stringify([{ texto: 'A', peso: 100 }]), NIV2, '["C1"]', 'x', 2],
  ['r2', 'Dos', JSON.stringify([{ texto: 'B', peso: 1 }, { texto: 'C', peso: 1 }]), NIV2, '[]', 'x', 1]]);
var shA = hojaFalsa([['actividadId', 'unidadId', 'nombre', 'criterios', 'numItems', 'orden', 'tipo', 'desglose', 'rubricaId'],
  ['a1', 'u1', 'Col', '[]', 1, 1, 'rubrica', '', 'r1']]);
var shU = hojaFalsa([['unidadId', 'evalId', 'nombre', 'orden', 'carpetas'], ['u1', 'e1', 'Unidad 1', 1, ''], ['u2', 'e2', 'Unidad 2', 1, '']]);
var shE = hojaFalsa([['evalId', 'claseId', 'area', 'creado', 'color', 'icono', 'nombre', 'orden', 'cursoAcademico', 'archivado'],
  ['e1', 'c1', 'Lengua Castellana', 'x', '', '', 'Lengua', 1, '2026-2027'], ['e2', 'c1', 'Matemáticas', 'x', '', '', '', 2, '2026-2027']]);
var shC = hojaFalsa([['claseId', 'nombre', 'curso', 'creado', 'alumnos', 'color', 'icono', 'orden', 'cursoAcademico', 'bajas', 'archivado'],
  ['c1', '3º A', '3º Prim.', 'x', JSON.stringify([{ id: 'al1', nombre: 'enc2:x' }, { id: 'al2', nombre: 'enc2:y' }, { id: 'al3', nombre: 'enc2:z' }]),
    '', '', 1, '2026-2027']]);
var shN = hojaFalsa([['unidadId', 'items'], ['u9', '{}'],
  ['u1', JSON.stringify({ a1: { al1: { 0: 2 }, al2: {}, al3: '', exAl: { 0: 1 } } })],
  ['u2', JSON.stringify({ a2: { al1: { 0: 1 }, al3: { 0: 2 } } })]]);
var HOJAS_R = { _rubricas: shR, _actividades: shA, _unidades: shU, _evaluaciones: shE, _clases: shC, _notas: shN };
var ssR = { getSheetByName: function (n) { return HOJAS_R[n]; } };

var lst = Rub.listar_(ssR);
ok(lst.map(function (r) { return r.rubricaId; }).join() === 'r2,r1', 'listar_: en su orden');
ok(lst[0].indicadores.length === 2 && lst[0].niveles.length === 2 && !('criterios' in lst[0]) && !('creado' in lst[0]) && !('usos' in lst[0]),
  'listar_: rúbricas completas (indicadores y niveles), sin campos que el cliente no usa');
ok(lst[1].columnas.length === 1 && lst[0].columnas.length === 0 && lst[0].otros === 0 && lst[1].otros === 0,
  'listar_: las columnas que usan cada rúbrica (1 y «sin usar»)');
var c0 = lst[1].columnas[0];
ok(c0.actId === 'a1' && c0.nombre === 'Col' && c0.unidadId === 'u1' && c0.unidad === 'Unidad 1' && c0.evalId === 'e1' &&
  c0.clase === '3º A' && c0.curso === '3º Prim.' && c0.materia === 'Lengua', 'listar_: cada columna dice su unidad, clase, curso y materia');
ok(shA.lecturas.length === 1 && shA.lecturas[0][1] === 1 && shA.lecturas[0][3] === 9 &&
  shU.lecturas.length === 1 && shU.lecturas[0][3] === 3 && shE.lecturas.length === 1 && shC.lecturas.length === 1 && !shN.lecturas.length,
  'listar_: una lectura de cada hoja (de _actividades y _unidades, solo sus primeras columnas) y sin mirar las notas');
shA.data.push(['a2', 'u2', 'Col 2', '[]', 1, 2, 'rubrica', '', 'r1'], ['a3', 'u2', 'Notas', '[]', 1, 3, 'items', '', '']);
var lst2 = Rub.listar_(ssR);
ok(lst2[1].columnas.length === 2 && lst2[1].columnas[1].materia === 'Matemáticas',
  'listar_: varias columnas con la misma rúbrica; las que no son de rúbrica no cuentan; sin nombre propio, la materia es el área');
[shA, shU, shE, shC].forEach(function (h) { h.lecturas = []; });
shA.data.splice(1); shA.data.push(['a3', 'u2', 'Notas', '[]', 1, 3, 'items', '', '']);
ok(Rub.listar_(ssR).every(function (r) { return !r.columnas.length; }) && !shU.lecturas.length && !shE.lecturas.length && !shC.lecturas.length,
  'listar_: si ninguna rúbrica se usa, no lee unidades, clases ni evaluaciones');
shA.data.splice(1); shA.data.push(['a1', 'u1', 'Col', '[]', 1, 1, 'rubrica', '', 'r1'], ['a2', 'u2', 'Col 2', '[]', 1, 2, 'rubrica', '', 'r1'],
  ['a3', 'u2', 'Notas', '[]', 1, 3, 'items', '', '']);

// evaluados_: alumnado con algo evaluado en cada columna (del grupo actual), leyendo solo lo justo.
shN.lecturas = [];
var evd = Rub.evaluados_(ssR, [{ a: 'a1', u: 'u1', e: 'e1' }, { a: 'a2', u: 'u2', e: 'e2' }, { a: 'a4', u: 'u4', e: 'e1' }]);
ok(evd.a1.join() === '1,3', 'evaluados_: cuenta solo casillas con algo (no {} ni \'\') y solo del alumnado del grupo');
ok(evd.a2.join() === '2,3' && evd.a4.join() === '0,3', 'evaluados_: otra unidad; una unidad sin notas da 0');
ok(shN.lecturas.length === 2 && shN.lecturas[0][3] === 1 && shN.lecturas[1][0] === 3 && shN.lecturas[1][2] === 2,
  'evaluados_: de _notas, la columna de ids y, en UNA lectura, las filas de las unidades implicadas');
ok(Object.keys(Rub.evaluados_(ssR, [])).length === 0 && shN.lecturas.length === 2, 'evaluados_ sin columnas: no lee nada');

// Solo el curso activo y lo vivo: otro curso, clase archivada, unidad o clase borradas (huérfanas).
shC.data.push(['c0', '3º A', '3º Prim.', 'x', JSON.stringify([{ id: 'al9' }]), '', '', 2, '2025-2026']);
shE.data.push(['e0', 'c0', 'Lengua Castellana', 'x', '', '', 'Lengua', 3, '2025-2026'],
  ['eArch', 'c1', 'Inglés', 'x', '', '', '', 4, '2026-2027', 1], ['eSinG', 'cBorrado', 'Música', 'x', '', '', '', 5, '2026-2027']);
shU.data.push(['u0', 'e0', 'Unidad vieja', 1, ''], ['uArch', 'eArch', 'U', 1, ''], ['uHuer', 'eBorrada', 'U', 1, ''], ['uSinG', 'eSinG', 'U', 1, '']);
var filasA = shA.data.length;
shA.data.push(['b1', 'u0', 'Año pasado', '[]', 1, 1, 'rubrica', '', 'r2'], ['b2', 'uArch', 'Archivada', '[]', 1, 1, 'rubrica', '', 'r2'],
  ['b3', 'uBorrada', 'Unidad borrada', '[]', 1, 1, 'rubrica', '', 'r2'], ['b4', 'uHuer', 'Clase borrada', '[]', 1, 1, 'rubrica', '', 'r2'],
  ['b5', 'uSinG', 'Grupo borrado', '[]', 1, 1, 'rubrica', '', 'r2']);
var lst3 = Rub.listar_(ssR), r2u = lst3[0], r1u = lst3[1];
ok(r2u.rubricaId === 'r2' && !r2u.columnas.length && r2u.otros === 2,
  'listar_: «sin usar» este curso; cuenta aparte (otros) la de otro curso y la archivada, no las huérfanas');
ok(r1u.columnas.length === 2 && r1u.otros === 0, 'listar_: las columnas del curso activo siguen igual');
var evd2 = Rub.evaluados_(ssR, [{ a: 'a1', u: 'u1', e: 'e1' }, { a: 'b1', u: 'u0', e: 'e0' }, { a: 'b2', u: 'uArch', e: 'eArch' }]);
ok(evd2.a1.join() === '1,3' && !('b1' in evd2) && !('b2' in evd2), 'evaluados_: solo columnas de clases en uso del curso activo');
var errOtros = '';
try { Rub.eliminar_(ssR, 'r2'); } catch (e) { errOtros = e.message; }
ok(/2 columna/.test(errOtros) && shR.data.some(function (f) { return f[0] === 'r2'; }),
  'eliminar_: no borra una rúbrica usada en otro curso o en una clase archivada');
shA.data.splice(filasA, 2); // quedan solo las huérfanas
ok(Rub.listar_(ssR)[0].otros === 0, 'listar_: las columnas huérfanas no cuentan');
shA.data.splice(filasA); shA.lecturas = []; shR.lecturas = [];
shA.data.splice(2, 2); shA.lecturas = []; shR.lecturas = [];
ok(Object.keys(Rub.porIds_(ssR, {})).length === 0 && shR.lecturas.length === 0, 'porIds_ sin ids: no lee la hoja');

shR.lecturas = []; shR.escrituras = 0;
var cr = Rub.crear_(ssR, { nombre: ' Nueva ', indicadores: [{ texto: 'X', peso: 100 }], niveles: JSON.parse(NIV2) });
ok(cr.nombre === 'Nueva' && cr.orden === 3 && cr.indicadores[0].texto === 'X' && /^rub_/.test(cr.rubricaId),
  'crear_: devuelve lo creado (orden al final)');
ok(shR.lecturas.length === 1 && shR.lecturas[0][1] === 7 && shR.lecturas[0][3] === 1 && shR.escrituras === 1,
  'crear_: solo lee la columna «orden» y escribe una vez');

shR.lecturas = []; shR.escrituras = 0;
var ed = Rub.editar_(ssR, 'r1', { nombre: 'Uno bis', indicadores: [{ texto: 'A', peso: 100 }], niveles: JSON.parse(NIV2) });
ok(ed.rubricaId === 'r1' && ed.nombre === 'Uno bis' && shR.data[1][1] === 'Uno bis' && shR.data[1][6] === 2,
  'editar_: guarda y devuelve lo validado (sin tocar el orden)');
ok(shR.lecturas.length === 1 && shR.lecturas[0][3] === 1 && shR.escrituras === 1, 'editar_: una lectura (columna de ids) y una escritura');

shR.lecturas = []; shR.escrituras = 0;
var du = Rub.duplicar_(ssR, 'r2');
ok(du.nombre === 'Dos (copia)' && du.indicadores.length === 2 && du.orden === 4 && du.rubricaId !== 'r2', 'duplicar_: copia al final');
ok(shR.lecturas.length === 1 && shR.escrituras === 1, 'duplicar_: una lectura y una escritura');

var errUso = '';
try { Rub.eliminar_(ssR, 'r1'); } catch (e) { errUso = e.message; }
ok(/1 columna/.test(errUso) && shR.data.some(function (f) { return f[0] === 'r1'; }), 'eliminar_: no borra una rúbrica en uso');
ok(shA.lecturas.length === 1 && shA.lecturas[0][3] === 9, 'eliminar_: una lectura de _actividades (la misma cuenta que el banco)');
shR.lecturas = [];
var el = Rub.eliminar_(ssR, 'r2');
ok(el.papeleraId === 'p_1' && papeladas[0][0] === 'r2' && papeladas[0][1] === 'Dos' &&
  !shR.data.some(function (f) { return f[0] === 'r2'; }), 'eliminar_: a la papelera (fila completa) y borrada; devuelve su papeleraId');
ok(shR.lecturas.length === 2, 'eliminar_: localiza la fila una sola vez (ids + la fila)');

// Compartir: el archivo que exporta el cliente y su importación en el servidor.
eval(bloque(cli, 'function rubPortable_(r)'));
eval(bloque(cli, 'function sobreRubricas_(lista)'));
var RUB_ARCHIVO_TIPO_ = /RUB_ARCHIVO_TIPO_ = '([^']+)'/.exec(cli)[1], RUB_ARCHIVO_VERSION_ = 1;
var banco = Rub.listar_(ssR); // tal cual lo tiene el cliente (con dónde se usa)
var sobre = sobreRubricas_(banco);
ok(sobre.tipo === 'evaluanda.rubricas' && sobre.version === 1 && sobre.app === 'Evaluanda' && !isNaN(Date.parse(sobre.exportado)) &&
  sobre.rubricas.length === banco.length && banco.length >= 3, 'exportar: sobre versionado {tipo, version, app, exportado, rubricas}');
ok(sobre.rubricas.every(function (r) {
  return Object.keys(r).sort().join() === 'indicadores,niveles,nombre' &&
    r.indicadores.every(function (i) { return Object.keys(i).sort().join() === 'celdas,peso,texto'; });
}), 'exportar: solo el contenido (sin ids, ni dónde se usa, ni criterios)');
shR.lecturas = []; shR.escrituras = 0;
var filasAntes = shR.data.length, impR = Rub.importar_(ssR, JSON.parse(JSON.stringify(sobre)));
ok(!impR.creadas.length && impR.repetidas === banco.length && shR.data.length === filasAntes && shR.escrituras === 0,
  'importar_: las idénticas a una del banco no se duplican (aunque la del banco guarde criterios)');
var otra = JSON.parse(JSON.stringify(sobre));
otra.rubricas[0].indicadores[0].celdas = ['Otro descriptor'];             // mismo nombre, otro contenido
otra.rubricas.push({ nombre: '  Nueva del compi ', rubricaId: 'r1', indicadores: [{ texto: 'Z', peso: '50', celdas: [1, null] }],
  niveles: [{ etiqueta: 'No', valor: '0' }, { etiqueta: 'Sí', valor: 1 }, { etiqueta: '', valor: 9 }], columnas: [{ actId: 'a1' }] });
otra.rubricas.push(JSON.parse(JSON.stringify(otra.rubricas[otra.rubricas.length - 1]))); // repetida en el archivo
otra.rubricas.push({ nombre: 'Rota', indicadores: [], niveles: [] });
var dup1 = JSON.parse(JSON.stringify(sobre.rubricas[1])); dup1.repetir = true; otra.rubricas.push(dup1); // la que ya tienes, a propósito
var maxOrden = Math.max.apply(null, shR.data.slice(1).map(function (f) { return Number(f[6]) || 0; }));
shR.lecturas = []; shR.escrituras = 0;
var imp2 = Rub.importar_(ssR, otra), cn = imp2.creadas.map(function (r) { return r.nombre; });
var nom0 = sobre.rubricas[0].nombre, nom1 = sobre.rubricas[1].nombre;
ok(cn.join('|') === [nom0 + ' (importada)', 'Nueva del compi', nom1 + ' (importada)'].join('|'),
  'importar_: nombre ya usado con otro contenido → «(importada)»; repetida en el archivo, solo una vez (' + cn.join('|') + ')');
ok(imp2.repetidas === banco.length && imp2.invalidas === 1, 'importar_: cuenta repetidas e inválidas');
var nueva = imp2.creadas[1];
ok(/^rub_/.test(nueva.rubricaId) && nueva.indicadores[0].peso === 50 && nueva.indicadores[0].celdas.join() === '1,' &&
  nueva.niveles.length === 2 && nueva.niveles[0].valor === 0 && !('columnas' in nueva),
  'importar_: ids nuevos y contenido saneado como al crear (validarYNormalizar_)');
ok(imp2.creadas.map(function (r) { return r.orden - maxOrden; }).join() === '1,2,3' && shR.data.length === filasAntes + 3,
  'importar_: entran al final del banco, en el orden del archivo');
ok(shR.lecturas.length === 1 && shR.escrituras === 1, 'importar_: una lectura del banco y una sola escritura para todas');
var imp3 = Rub.importar_(ssR, { tipo: 'evaluanda.rubricas', version: 1, rubricas: [{ nombre: nom0 + ' (importada)',
  indicadores: otra.rubricas[0].indicadores, niveles: otra.rubricas[0].niveles }] });
ok(imp3.repetidas === 1 && !imp3.creadas.length, 'importar_: reimportar lo ya importado no duplica');
[[null, /no es un archivo de rúbricas/], [{ tipo: 'evaluanda.unidad', unidad: {} }, /no es un archivo de rúbricas/],
  [{ tipo: 'evaluanda.rubricas', version: 99, rubricas: [{}] }, /versión más nueva/],
  [{ tipo: 'evaluanda.rubricas', version: 1, rubricas: [] }, /ninguna rúbrica/],
  [{ tipo: 'evaluanda.rubricas', version: 1, rubricas: [{ nombre: 'X' }] }, /Ninguna rúbrica del archivo es válida/]].forEach(function (c) {
  var msg = '';
  shR.escrituras = 0;
  try { Rub.importar_(ssR, c[0]); } catch (e) { msg = e.message; }
  ok(c[1].test(msg) && !shR.escrituras, 'importar_: archivo no válido → error claro («' + msg + '»)');
});

(function () { // reordenar niveles: solo se recoloca si lo guardado era de verdad el orden de antes (un reintento no)
  var A = [{ etiqueta: 'Alto', valor: 4 }, { etiqueta: 'Medio', valor: 2 }, { etiqueta: 'Bajo', valor: 0 }], B = A.slice().reverse();
  ok(Rub.esReorden_(A, B, [3, 2, 1]) && !Rub.esReorden_(B, B, [3, 2, 1]) && !Rub.esReorden_(A, A, [1, 2, 3]) &&
    !Rub.esReorden_(A, B, [3, 3, 1]) && !Rub.esReorden_(A, B.slice(1), [2, 1]), 'esReorden_: invertir sí; reintento, sin cambios o mal formado, no');
})();
// «Pegar una tabla»: TSV/CSV/«;»/Markdown con 2 o más niveles.
var FNS_PEGAR = ['function rubStripMd_(raw)', 'function parsePipeLine_(line)', 'function tryParseConcatenated_(lines)',
  'function parseDelimitedQuoted_(raw, delim)', 'function smartParse_(raw)', 'function detectHeader_(rows)',
  'function parseLevelHeader_(cell)', 'function puntosPorDefecto_(n)', 'function puntosNiveles_(puntos, hayPuntos, n)',
  'function pesoIndicador_(t)', 'function parsearRubricaPegada(texto)'];
for (var fp = 0; fp < FNS_PEGAR.length; fp++) eval(bloque(cli, FNS_PEGAR[fp])); // eval directo: quedan en este scope
function pegada(t) {
  var r = parsearRubricaPegada(t);
  return r ? r.niveles.map(function (n) { return n.etiqueta + '=' + n.valor; }).join(',') + ' | ' +
    r.indicadores.map(function (i) { return [i.texto].concat(i.celdas).join('/'); }).join(' · ') : null;
}
ok(pegada('Criterio\tBien\tMal\nOrden\tOrdenado\tDesordenado\nLimpieza\tLimpio\tSucio') ===
  'Bien=1,Mal=2 | Orden/Ordenado/Desordenado · Limpieza/Limpio/Sucio', 'TSV con 2 niveles');
ok(pegada('\tBien\tMal\r\nOrden\tOrdenado\tDesordenado\r\n') === 'Bien=1,Mal=2 | Orden/Ordenado/Desordenado',
  'TSV de Sheets: esquina vacía en la cabecera y saltos de Windows');
ok(pegada('Criterio\tExcelente (4)\tInsuficiente (1)\t\t\nOrden\t"Todo\nordenado"\tNada\t\t\n"Limpieza\nfinal"\tLimpio\tSucio\t\t') ===
  'Excelente=4,Insuficiente=1 | Orden/Todo\nordenado/Nada · Limpieza\nfinal/Limpio/Sucio',
  'TSV: puntos en la cabecera, celdas multilínea entrecomilladas y columnas vacías al final');
ok(pegada('Rúbrica de exposición\nCriterio\tA\tB\tC\nVoz\t1\t2\t3') === 'A=1,B=2,C=3 | Voz/1/2/3', 'TSV: con un título encima y 3 niveles');
ok(pegada('Criterio;Excelente (4);Bien (2)\nOrden;Todo, ordenado;"Poco;\nnada"') === 'Excelente=4,Bien=2 | Orden/Todo, ordenado/Poco;\nnada',
  'CSV con «;» (comas en el texto) y celda entrecomillada');
ok(pegada('Criterio,Excelente,Bien\nOrden,"Sí, todo",No') === 'Excelente=1,Bien=2 | Orden/Sí, todo/No', 'CSV con comas');
ok(pegada('| Criterio | Excelente | Bien |\n|---|---|---|\n| Orden | a | b |') === 'Excelente=1,Bien=2 | Orden/a/b', 'Markdown con 2 niveles');
ok(pegada('Criterio\tA\tB\nTamaño\tPantalla 5" grande\tPequeña') === 'A=1,B=2 | Tamaño/Pantalla 5" grande/Pequeña',
  'una comilla en mitad de una celda es texto');
(function () { // CSV de una rúbrica con peso «(16,67%)» y nombre+descripción pegados al copiar
  var r = parsearRubricaPegada('Criterio (Peso),EXCELLENTE (4),NECESITA MEJORAR (1.75),MUY DEFICIENTE (0)\n' +
    '"ContenidoAdecuación a los objetivos (16,67%)","Todo, bien.",Regular.,"Nada, mal."\n"Gramática(16,65%)",Bien.,Regular.,Mal.\nOrden,A,B,C');
  ok(r && r.niveles.map(function (n) { return n.etiqueta + '=' + n.valor; }).join() === 'EXCELLENTE=4,NECESITA MEJORAR=1.75,MUY DEFICIENTE=0' &&
    r.indicadores.map(function (i) { return i.texto + '·' + i.peso; }).join('|') === 'Contenido: Adecuación a los objetivos·16.67|Gramática·16.65|Orden·1' &&
    r.indicadores[0].celdas[0] === 'Todo, bien.', 'CSV: peso «(16,67%)» y nombre pegado a su descripción');
})();
ok(pesoIndicador_('Contenido\n16,67 %\nAdecuación').peso === 16.67 && pesoIndicador_('Contenido\n16,67 %\nAdecuación').texto === 'Contenido\nAdecuación' &&
  pesoIndicador_('Uso del (50%) tiempo').peso === 1 && pesoIndicador_('Responde más del 80%').texto === 'Responde más del 80%' &&
  pesoIndicador_('PowerPoint claro').texto === 'PowerPoint claro' && pesoIndicador_('YouTube').texto === 'YouTube', 'peso del indicador: en su línea, al final o ninguno');
ok(parsearRubricaPegada('Solo\tuna') === null && parsearRubricaPegada('  \n ') === null, 'sin 2 niveles o vacío: null');

// Pesos antiguos (no suman 100): el % mostrado es proporcional y la nota no cambia.
eval(bloque(cli, 'function pesosPct_(indicadores, total)'));
ok(pesosPct_([{ peso: 1 }, { peso: 1 }, { peso: 1 }]).join() === '34,33,33', 'pesos 1/1/1 → 34/33/33');
ok(pesosPct_([{ peso: 50 }, { peso: 30 }, { peso: 20 }]).join() === '50,30,20', 'pesos que ya suman 100: igual');
ok(pesosPct_([{ peso: 2 }, { peso: 1 }, { peso: 0 }]).join() === '67,33,0', 'proporcional; el peso 0 sigue en 0');
ok(pesosPct_([{}, {}]).join() === '50,50', 'sin pesos: a partes iguales');
ok(pesosPct_([{ peso: 20 }, { peso: 20 }, { peso: 10 }], 61).join() === '25,24,12', 'reparte otro total (61) en proporción, sumando justo eso');
var defLeg = { niveles: [{ valor: 1 }, { valor: 2 }, { valor: 4 }], indicadores: [{ peso: 1 }, { peso: 3 }] };
var defNorm = { niveles: defLeg.niveles, indicadores: pesosPct_(defLeg.indicadores).map(function (w) { return { peso: w }; }) };
ok(aprox(notaRubrica_(defLeg, { 0: 2, 1: 3 }, null), notaRubrica_(defNorm, { 0: 2, 1: 3 }, null)), 'normalizar los pesos no cambia la nota');

// rejilla_: solo se construyen las rúbricas de las columnas de la clase.
var actSrc = fs.readFileSync(path.join(RAIZ, 'Actividades.gs'), 'utf8');
eval(bloque(actSrc, 'function idsRubricaDe_('));
var datosActR = [['h'], ['a1', 'u1', '', '', '', '', 'rubrica', '', 'r1'], ['a2', 'u2', '', '', '', '', 'rubrica', '', 'r2'],
  ['a3', 'u9', '', '', '', '', 'rubrica', '', 'r3'], ['a4', 'u1', '', '', '', '', 'items', '', '']];
ok(Object.keys(idsRubricaDe_(datosActR, 'u1', { u2: true })).sort().join() === 'r1,r2', 'idsRubricaDe_: la unidad y sus hermanas, no otras clases');

// Centro: sin ser miembro activo no hay rol (la caché compartida no pasa por Drive).
console.log('\n23. Centro: solo miembros activos leen la caché compartida');
var cenSrc = fs.readFileSync(path.join(RAIZ, 'Centro.gs'), 'utf8');
eval(bloque(cenSrc, 'function rolEn_('));
var pRost = { roster: [{ email: 'a@x', rol: 'admin', estado: 'activo' }, { email: 'b@x', rol: 'docente', estado: 'baja' }] };
ok(rolEn_(pRost, 'a@x') === 'admin', 'rolEn_: miembro activo → su rol');
ok(rolEn_(pRost, 'b@x') === '' && rolEn_(pRost, 'z@x') === '' && rolEn_({}, 'a@x') === '', 'rolEn_: de baja, eliminado o sin roster → \'\'');
ok(/exigirMiembro_\(cId\)\.programaciones/.test(cenSrc) && /if \(!miRol\) return vacia/.test(cenSrc), 'vista_ y programacion_ exigen ser miembro');
var pcSrc = fs.readFileSync(path.join(RAIZ, 'PlanCompartido.gs'), 'utf8');
ok((pcSrc.match(/Centro\.exigirMiembro_\(cId\)/g) || []).length === 2, 'PlanCompartido: estado_ y listar_ exigen ser miembro');
// Las marcas de versión del cuaderno solo suben: un código más viejo no lo abre (ni lo rebaja).
(function () {
  var HOJAS = { META: '_meta' }, CONFIG = { ESQUEMA_VERSION: 59, MCP_COMPAT: 2 }, filas;
  eval(bloque(fs.readFileSync(path.join(RAIZ, 'Datos.gs'), 'utf8'), 'function exigirVersion_('));
  var ss = { getSheetByName: function () { return { getDataRange: function () { return { getValues: function () { return filas; } }; } }; } };
  function lanza() { try { exigirVersion_(ss); return ''; } catch (e) { return e.versionNueva ? e.message : 'OTRO'; } }
  filas = [['clave', 'valor'], ['esquemaVersion', 59], ['mcpCompat', 2]];
  ok(lanza() === '', 'exigirVersion_: cuaderno de la misma versión → se abre');
  filas = [['clave', 'valor'], ['esquemaVersion', 40]];
  ok(lanza() === '', 'exigirVersion_: cuaderno antiguo → se abre (se migra)');
  filas = [['clave', 'valor'], ['esquemaVersion', 60], ['mcpCompat', 2]];
  ok(lanza() === '', 'exigirVersion_: más nuevo pero compatible (aditivo) → se abre: «Volver atrás» sirve');
  filas = [['clave', 'valor'], ['esquemaVersion', 61], ['mcpCompat', 3]];
  ok(/versión más nueva.*v61; esta es la v59/.test(lanza()), 'exigirVersion_: cambio no aditivo (mcpCompat mayor) → no se abre');
  var d = fs.readFileSync(path.join(RAIZ, 'Datos.gs'), 'utf8');
  ok(/esquemaOk'\) === marca\) return;\n\s*var previas = exigirVersion_\(ss\);/.test(d) && /Math\.max\(CONFIG\.ESQUEMA_VERSION, previas\.esquemaVersion/.test(d) && (d.match(/\.versionNueva\) throw e2?;/g) || []).length === 2,
    'abrirCuaderno_: el aviso de versión nueva no se confunde con un fallo al abrir');
})();
// Centro firmado por OTRA instalación: esta no lo vuelve a firmar (daría por bueno un admin puesto a mano en la hoja).
(function () {
  var CENTRO_ESQUEMA = { _roster: ['email', 'nombre', 'rol', 'estado', 'unido', 'propuesto', 'firma', 'puesto'] };
  var meta = {}, ScriptApp = { getScriptId: function () { return 'MIA'; } };
  function getMeta_(ss, k) { return meta[k] || ''; }
  eval(bloque(cenSrc, 'function exigirSinFirmas_('));
  function hoja(firmas) {
    return { getSheetByName: function () { return { getLastRow: function () { return firmas.length + 1; },
      getRange: function () { return { getValues: function () { return firmas.map(function (f) { return [f]; }); } }; } }; } };
  }
  function lanza(ss) { try { exigirSinFirmas_(ss); return ''; } catch (e) { return e.message; } }
  ok(lanza(hoja(['', ''])) === '' && lanza(hoja([])) === '', 'exigirSinFirmas_: claustro sin firmas (centro antiguo) → se puede firmar');
  meta = { instalacionId: 'OTRA', instalacion: 'https://script.google.com/macros/s/OTRA/exec' };
  ok(/Entra por su enlace: https:\/\/script\.google\.com\/macros\/s\/OTRA\/exec/.test(lanza(hoja(['', '1.abc']))), 'exigirSinFirmas_: firmado por otra → manda a su enlace');
  meta.instalacion = 'https://script.google.com/a/macros/g.educaand.es/s/OTRA/exec';
  ok(/Entra por su enlace: https:\/\/script\.google\.com\/a\/macros\/g\.educaand\.es\/s\/OTRA\/exec/.test(lanza(hoja(['1.abc']))), 'exigirSinFirmas_: enlace de cuenta Workspace (/a/macros/dominio) → se enseña');
  meta.instalacion = 'javascript:alert(1)';
  ok(/Pide a quien lo administra/.test(lanza(hoja(['1.abc']))), 'exigirSinFirmas_: enlace de _meta que no es de Apps Script → no se enseña');
  meta = { instalacionId: 'MIA' };
  ok(lanza(hoja(['1.abc'])) === '', 'exigirSinFirmas_: lo firmó esta misma (perdió su estado) → se rehace como antes');
  ok(/exigirSinFirmas_\(ss\); \/\/ fuera del try/.test(cenSrc) && /estado_\(cId\)\) return; \/\/ otra persona acaba de hacerlo\n\s*exigirSinFirmas_\(ss\);/.test(cenSrc),
    'Centro: abrir_ y firmarExistente_ (bajo el lock) comprueban las firmas de otra instalación');
})();
// La descripción de otro docente se analiza en un documento inerte: en el de la página, un <img onerror> se dispara antes de limpiarlo.
(function () {
  var vivos = 0, inertes = 0;
  function div() { return { innerHTML: '', querySelectorAll: function () { return []; } }; }
  var docFalso = { createElement: function () { vivos++; return div(); },
    implementation: { createHTMLDocument: function () { return { createElement: function () { inertes++; return div(); } }; } } };
  new Function('document', bloque(htm, 'function centroHtmlSeguro_(') + ' return centroHtmlSeguro_;')(docFalso)('<p>x</p>');
  ok(vivos === 0 && inertes === 1, 'centroHtmlSeguro_: analiza el HTML ajeno en un documento inerte, no en el de la página');
})();
// El id de sesión sale de una hoja que escribe todo el centro: en el HTML va como dato, nunca dentro del JS del onchange.
(function () {
  function pintar(id) {
    return new Function('id', bloque(cli, 'function esc(s)') + bloque(cli, 'function pcFechaSes_(') +
      bloque(cli, 'function pcPintarSesiones_(') +
      'var pcDatos = { sesiones: [{ sesionId: id, unidad: "U", titulo: "T" }] }, pcEspacio = { area: "A", curso: "C" },' +
      ' pcGrupos, pcGruposOrden, pcAbiertas = { U: true }, pcExcluidas = {}, html;' +
      'function etqMatCurso_() { return "A C"; } function pcCuerpo_(h) { html = h; }' +
      'pcPintarSesiones_(); return html;')(id);
  }
  /** Quita del HTML el id escapado; lo que queda no puede depender del id. */
  function sinId(id) {
    var e = id.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    var partes = pintar(id).split('data-pcs="' + e + '"');
    return partes.length === 2 ? partes.join('data-pcs=""') : null;
  }
  var base = sinId('pcs_1a2b3c4d');
  ok(base && base.indexOf(' onchange="App.pcToggleSesion(this.dataset.pcs)">') > 0, 'pcPintarSesiones_: la casilla lee el id de data-pcs');
  ok(base && ['"><img src=x onerror=alert(1)>', "');alert(1);//", '&#39;);alert(1);//', '\\'].every(function (id) { return sinId(id) === base; }),
    'pcPintarSesiones_: un id manipulado no sale de su atributo ni entra en el onchange');
})();
// Centro: la hoja la edita cualquier miembro. Correos, pubId, nombres, horas… llegan a los handlers como dato, nunca como código.
(function () {
  var malo = 'x\');globalThis.colado=1;//"><img src=x onerror=globalThis.colado=1>';
  eval(bloque(cenSrc, 'function contenidoDeFila_(') + bloque(cenSrc, 'function leerPublicaciones_('));
  var ssPub = { getSheetByName: function () { return { getDataRange: function () { return { getValues: function () {
    return [['pubId'], [malo, 'a@x', 'Mat', '5', '', 'T', '{}', '', 1], ['pub_ab12cd34', 'b@x', 'Mat', '5', '', 'T', '{}', '', 1]];
  } }; } }; } };
  var ids = leerPublicaciones_(ssPub).map(function (p) { return p.pubId; });
  ok(!/["'<>`\\]/.test(ids[0]) && ids[1] === 'pub_ab12cd34', 'leerPublicaciones_: pubId saneado; el normal, intacto');

  // El cliente, por su cuenta: el módulo entero, con un documento de mentira que apunta todo el HTML que se pinta.
  var pintado = [], nodos = {}, cola = {};
  function nodo() {
    var h = '';
    return { get innerHTML() { return h; }, set innerHTML(v) { h = v; pintado.push(v); }, classList: { toggle: function () {} }, contains: function () { return false; },
      querySelector: function () { return nodo(); }, focus: function () {}, getBoundingClientRect: function () { return { left: 0 }; }, value: '' };
  }
  var doc = { getElementById: function (id) { return nodos[id] || (nodos[id] = nodo()); }, querySelectorAll: function () { return []; }, activeElement: null, addEventListener: function () {}, contains: function () { return true; } };
  var util = ['esc', 'normBuscar_', 'ordenCurso_', 'nRub_', 'centroOpt_', 'isoLocal_', 'minutosHora_', 'diaSemanaIso_'].map(function (f) { return bloque(cli, 'function ' + f + '('); });
  var ini = cli.indexOf('  // ---- la VISTA «Centro»: Hoy, Programaciones'), fin = cli.indexOf('  // ---------- criterios propios: módulo revelado');
  ok(ini > 0 && fin > ini, 'el módulo del centro está en el cliente');
  var modulo = cli.slice(ini, fin);
  var C = new Function('document', 'pintado', 'cola', 'window', util.join('\n') + '\n' + modulo + `
    var vistaActual = 'vista-centro', centroCache = null, divCache, calendarioCache = null, finDeslizAnim_ = null;
    var DIAS_SEM = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'], MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    function nada() { return ''; }
    var svgUI = nada, spinner = nada, avisoOk = nada, cerrarModal = nada, mandoMovil_ = nada, esFestivo_ = nada, refrescarCentroAccesos_ = nada, reducirMovimiento_ = function () { return true; };
    var itemsVisIndice_ = function () { return []; }, hoyAsis_ = function () { return isoLocal_(new Date()); }, iniciales = function (n) { return n.slice(0, 2); }, fechaCorta_ = function (f) { return f; };
    function areaTxt_(a) { return String(a || ''); }
    function areasDeEval_(a) { return [a]; }
    function diaSemana() {}
    function setInterval() {}
    function abrirModal(t, h) { pintado.push(h); }
    function menuFlotante_(id, h) { pintado.push(h); }
    function llamarConFallo_(fn, args, bien) { if (cola[fn]) bien(cola[fn]); }
    function abrirModalDiferido_(t, fn, args, bien) { bien(cola[fn]); }
    return { aplicar: aplicarVistaCentro_, tab: function (t) { ce_.tab = t; pintarCentro_(); }, cal: function (m, cu) { ce_.cal = m; ce_.cu = cu; pintarCentro_(); }, agr: ceAgr, faltas: ceFaltas,
      hoja: ceHoja, comp: centroPublicarUI, puesto: cePuesto, menu: function (e) { menuGenteCe({ dataset: { email: e } }); }, centros: menuCentro, ses: function () { ceSesion(0); }, sinCentro: function () { centroVistaCache.estado.activo = ''; pintarCentro_(); },
      inv: centroInvitar, grupo: grupoCe_, horas: horasCe_, sigla: sigCe_, sel: function () { return ce_.sel; } };`)(doc, pintado, cola, { scrollTo: function () {} });
  var d = new Date(), hoy = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  var persona = function (rol, estado) { return { email: malo, nombre: malo, rol: rol, estado: estado, puesto: malo }; };
  var clase = function (g, hora) { return { email: malo, hora: hora, fin: '10:00', clase: malo, area: malo, curso: g, grupo: malo, unidad: malo, titulo: malo }; };
  cola.centroProgramacion = { pubId: malo, area: malo, curso: malo, autor: malo, actualizado: malo,
    contenido: { unidades: [{ nombre: malo, sesiones: [{ titulo: malo, fecha: hoy, paginas: malo, deberes: malo }, { titulo: malo, fecha: malo }] }] } };
  cola.centroSesiones = [{ pubId: malo, uds: [malo], ses: [[hoy, 0, malo], [malo, 0, malo]] }];
  cola.centroAgendaDia = [Object.assign(clase('3º', '09:00'), { descripcion: malo, paginas: malo, deberes: malo }), clase(malo, malo)];
  cola.centroPublicarInfo = { areas: [{ area: malo, curso: malo, nUnidades: 1, publicado: malo, cambiada: true, cambios: 2 }], autoSync: false };
  C.aplicar({ nombre: malo, rol: 'admin', principal: 'yo@x', estado: { activo: malo, yo: 'yo@x', centros: [{ id: malo, nombre: malo }] }, porConfirmar: [persona('miembro', 'activo')], alteradas: 1,
    roster: [persona('miembro', 'activo'), persona('jefatura', 'invitado')], ausencias: { ausentes: [{ email: malo, nombre: malo, motivo: malo }], puedoMarcar: true },
    clasesHoy: [clase('3º', '09:00'), clase(malo, malo)],
    programaciones: [{ pubId: malo, area: malo, curso: malo, autor: malo, email: malo, mia: true, actualizado: malo, uds: [[malo, hoy]] }] });
  ['hoy', 'prog', 'claustro', 'cal'].forEach(C.tab);
  [['dia', ''], ['semana', ''], ['mes', ''], ['dia', malo], ['semana', malo], ['mes', malo]].forEach(function (x) { C.cal(x[0], x[1]); });
  C.tab('prog'); C.agr('p'); C.ses(); C.faltas(); C.hoja(malo); C.comp(); C.puesto(malo); C.menu(malo); C.centros(); C.inv(); C.sinCentro();
  var todo = pintado.join('\n');
  ok(pintado.length > 25 && todo.split('onerror=globalThis').length > 60 && todo.indexOf('<img') < 0, 'todo lo que pinta el centro va escapado (' + pintado.length + ' trozos)');
  function decod(x) { return x.replace(/&#39;/g, '\'').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); }
  var n = 0, sucios = [], vistos = {};
  (todo.match(/<[a-z0-9]+ [^>]*>/g) || []).forEach(function (tag) {
    var on = / on[a-z]+="([^"]*)"/.exec(tag);
    if (!on) return;
    n++;
    if (/colado/.test(decod(on[1]))) sucios.push(tag);
    var dato = / data-(?:email|id|pub)="([^"]*)"/.exec(tag);
    if (dato && /dataset/.test(on[1]) && decod(dato[1]) === malo) vistos[/App\.(\w+)/.exec(on[1])[1]] = 1;
  });
  ok(n > 60 && !sucios.length, 'ningún dato de la hoja entra en el código de un botón (' + n + ' botones) ' + (sucios[0] || ''));
  ok(['centroConfirmarAdmin', 'ceHoja', 'centroReenviar', 'centroEliminar', 'cePuesto', 'elegirCe', 'usarCentro'].filter(function (f) { return !vistos[f]; }).length <= 1, 'correos e identificadores llegan intactos, como dato: ' + Object.keys(vistos));
  ok(globalThis.colado === undefined, 'nada de la hoja se ejecuta');

  console.log('\n23b. Centro: grupos, horas y siglas de «Hoy»');
  var g = function (grupo, curso, cl) { var r = C.grupo({ grupo: grupo, curso: curso, clase: cl }); return r && r.etq; };
  [['3º A', '3º Primaria', '3ºA'], ['3ºB', '3º Primaria', '3ºB'], ['3.º A', '3º Primaria', '3ºA'], ['3A', '3º Primaria', '3ºA'], ['Lengua 3º A', '3º Primaria', '3ºA'], ['3º de Primaria B', '3º Primaria', '3ºB'],
    ['1º ESO B', '1º ESO', '1ºB ESO'], ['4 años A', '4 años', null], ['Los delfines', '3º Primaria', null], ['4º A', '3º Primaria', null], ['3º', '3º Primaria', '3º'], ['3º Primaria', '3º Primaria', '3º'],
    ['3º avanzado', '3º Primaria', null], ['', '', null], ['12 A', '2º Primaria', null]].forEach(function (x) {
    var r = g(x[0], x[1]);
    ok(x[0] === '4 años A' ? /^4( años |º)A$/.test(r) : r === x[2], 'grupo «' + x[0] + '» (' + x[1] + ') → ' + r);
  });
  ok(g('Mis peques', '3º Primaria', 'Lengua 3ºC') === '3ºC', 'si el grupo no lo dice, vale el nombre de la clase');
  var h = C.horas([{ hora: '09:00', fin: '09:45' }, { hora: '09:05', fin: '09:45' }, { hora: '09:00', fin: '09:50' }, { hora: '09:45', fin: '10:30' }, { hora: 'x' }, { hora: '12:00' }], 9 * 60 + 47);
  ok(h.map(function (x) { return x.h + (x.ya ? '*' : x.pas ? '-' : ''); }).join() === '09:00-,09:45*,12:00', 'horas: junta 9:00 y 9:05, y sabe cuál es la de ahora');
  ok(['Matemáticas', 'Educación Física', 'Educación Plástica y Visual', 'Primera Lengua Extranjera: Inglés', 'Conocimiento del Medio', 'Educación en Valores', ''].map(C.sigla).join() === 'MAT,EF,PLÁ,ING,CON,VAL,·', 'siglas de las áreas');
})();

// Clase globalizada (Infantil): varias áreas en una clase; sus criterios son la unión.
console.log('\n24. Clase globalizada: varias áreas en una clase');
(function () {
  var SEP_AREAS = '|'; // el separador real se comprueba abajo
  eval(bloque(curriculoSrc, 'function areas_(') + bloque(curriculoSrc, 'function criteriosDe('));
  var leerFilas_ = function () { return [
    { curso: 'Infantil', area: 'A1', codigo: 'A.1', competencia: 'A' },
    { curso: 'Infantil', area: 'A2', codigo: 'B.1', competencia: 'B' },
    { curso: 'Infantil', area: 'A3', codigo: 'C.1', competencia: 'C' }]; };
  ok(areas_('A1').length === 1 && areas_('A1|A2').join() === 'A1,A2' && areas_('').length === 0, 'areas_: una, varias o ninguna');
  var dos = criteriosDe('Infantil', 'A1|A2', []);
  ok(dos.map(function (c) { return c.codigo; }).join() === 'A.1,B.1' && dos[0].area === 'A1', 'criteriosDe: unión de las áreas, cada criterio con su área');
  ok(criteriosDe('Infantil', 'A1', [])[0].area === undefined, 'criteriosDe: una clase normal no cambia (sin área por criterio)');
  eval(bloque(cli, 'function siglasArea_('));
  ok(siglasArea_('Descubrimiento y Exploración del Entorno') === 'DEE' && siglasArea_('Crecimiento en Armonía') === 'CA', 'siglasArea_: siglas del mapa');
  eval(bloque(cli, 'function areasDeEval_(') + bloque(cli, 'function areaTxt_('));
  ok(areaTxt_('Crecimiento en Armonía|Descubrimiento y Exploración del Entorno') === 'Globalizada (CA · DEE)' && areaTxt_('Lengua') === 'Lengua' && areaTxt_('') === '',
    'areaTxt_: una globalizada se muestra con las siglas de sus áreas; las demás, igual');
  ok(/var SEP_AREAS = '\|';/.test(cli) && /var SEP_AREAS = '\|';/.test(curriculoSrc), 'mismo separador de áreas en cliente y servidor');
})();

// Reintento automático: solo el rechazo por ejecuciones simultáneas (nunca errores propios ni el cupo diario).
eval(bloque(cli, 'function esSaturado_('));
ok(esSaturado_({ message: 'Too many simultaneous invocations: Spreadsheets' }) && esSaturado_({ message: 'Hay demasiadas invocaciones simultáneas' }),
  'esSaturado_: reintenta el rechazo por simultáneas (inglés y español)');
ok(!esSaturado_({ message: 'La descripción es demasiado larga.' }) && !esSaturado_({ message: 'Service invoked too many times for one day' }),
  'esSaturado_: no reintenta errores propios ni el cupo diario');

// Evaluador de rúbrica: si queda como estaba (abrir y cerrar, o cambiar y deshacer), no se guarda.
eval(bloque(cli, 'function mismosPicks_('));
ok(mismosPicks_({}, null) && mismosPicks_({ 0: 2, 1: 3 }, { 1: '3', 0: 2 }) && mismosPicks_({ 0: 2, 1: null }, { 0: 2 }),
  'mismosPicks_: vacío = sin valor; el orden y el tipo (2 / «2») no cuentan');
ok(!mismosPicks_({ 0: 2 }, { 0: 3 }) && !mismosPicks_({ 0: 2 }, {}) && !mismosPicks_({ 0: 2 }, { 0: 2, 1: 1 }),
  'mismosPicks_: otro nivel, quitar o añadir un indicador sí es un cambio');

// Nombre por fecha: con fecha, una actividad sin nombre se llama «Sáb 14/11» (y (2), (3)… si se repite).
(function () {
  var rejilla = { actividades: [{ actividadId: 'a', nombre: 'Sáb 14/11', fecha: '2026-11-14' },
    { actividadId: 'b', nombre: 'Sáb 14/11 (2)', fecha: '2026-11-14' }, { actividadId: 'c', nombre: 'Dictado', fecha: '2026-11-14' }] };
  eval(cli.match(/var DIAS_ACT_ = [^;]*;/)[0] + ['fmtFechaAct_', 'nombreFechaAct_', 'esNombreFechaAct_', 'nombreFechaLibre_']
    .map(function (f) { return bloque(cli, 'function ' + f + '('); }).join('\n'));
  ok(nombreFechaAct_('2026-11-14') === 'Sáb 14/11' && nombreFechaAct_('2026-11-16') === 'Lun 16/11' && nombreFechaAct_('') === '',
    'nombreFechaAct_: día abreviado + dd/mm; sin fecha, vacío');
  ok(esNombreFechaAct_(rejilla.actividades[0]) && esNombreFechaAct_(rejilla.actividades[1]) && !esNombreFechaAct_(rejilla.actividades[2]),
    'esNombreFechaAct_: reconoce el automático (también con (2)); uno propio, no');
  ok(!esNombreFechaAct_({ nombre: 'Sáb 14/11', fecha: '2026-11-15' }) && !esNombreFechaAct_({ nombre: 'Sáb 14/11 (repaso)', fecha: '2026-11-14' }),
    'esNombreFechaAct_: con otra fecha o un añadido propio deja de ser automático');
  eval(bloque(cli, 'function nombreEsSuFecha_('));
  ok(['12.11', '12/11', '12-11-2026', '12/11/26', 'Jue 12/11', 'jue. 12.11', 'Jue 12/11 (2)'].every(function (n) {
    return nombreEsSuFecha_({ nombre: n, fecha: '2026-11-12' }); }) &&
    !nombreEsSuFecha_({ nombre: '12.11', fecha: '2026-12-11' }) && !nombreEsSuFecha_({ nombre: 'Dictado 12/11', fecha: '2026-11-12' }),
    'nombreEsSuFecha_: «12.11», «12/11/26», «Jue 12/11»… dicen su fecha; otro día o un texto propio, no');
  ok(nombreFechaLibre_('2026-11-14') === 'Sáb 14/11 (3)' && nombreFechaLibre_('2026-11-14', 'a') === 'Sáb 14/11' &&
    nombreFechaLibre_('2026-11-16') === 'Lun 16/11', 'nombreFechaLibre_: numera si se repite, sin contarse a sí misma');
})();

// Columnas rápidas: criterios adaptados al nivel de la clase y saneado de las plantillas.
(function () {
  var rejilla = { criteriosInfo: { 'CE.5.4.1': {}, 'CE.5.4.2': {}, 'LCL.5.1.1': {} } };
  eval(bloque(cli, 'function adaptarCritsClase_('));
  var r = adaptarCritsClase_(['CE.6.4.1', 'LCL.5.1.1', 'CE.6.9.9', 'MAT.6.1.1']);
  ok(r.out.join(',') === 'CE.5.4.1,LCL.5.1.1' && r.sin === 2,
    'adaptarCritsClase_: 6.4.1 → 5.4.1, el que existe se queda y sin equivalente se suelta');
  var actS = fs.readFileSync(path.join(RAIZ, 'Actividades.gs'), 'utf8');
  var Utilities = { getUuid: function () { return 'abcdef12-3456'; } };
  eval(actS.match(/var MAX_COLS_RAPIDAS_[^;]*;/)[0] + actS.match(/var TIPOS_COL_RAPIDA_[\s\S]*?\};/)[0] +
    ['textoCorto_', 'colRapidaNorm_', 'iniColRapida_', 'pesoNorm_', 'carpetaNorm_', 'escalaNorm_']
      .map(function (f) { return bloque(actS, 'function ' + f + '('); }).join('\n'));
  ok(colorHex_('#2E7D57') === '#2e7d57' && colorHex_('red"><img src=x>') === '' && colorHex_('#2e7d57;x:1') === '' && colorHex_(null) === '',
    'colorHex_: solo #rrggbb; lo demás (un traspaso manipulado) queda sin color');
  ok(idSeguro_(' LCL.5.1.1 ') === 'LCL.5.1.1' && idSeguro_('A"><img src=\'x\'>') === 'Aimg src=x' && idSeguro_(null) === '',
    'idSeguro_: sin comillas ni < > (va en atributos HTML)');
  ok(sinFormulas_(['=IMAGE(1)', 'a=b', 3, '']).join('|') === "'=IMAGE(1)|a=b|3|", 'sinFormulas_: un texto que empieza por «=» no entra como fórmula');
  var t = colRapidaNorm_({ nombre: '  Diario  ', color: '#2E7D57', carpeta: ' Diario ', cols: [
    { nombre: '', tipo: 'check', criterios: ['A.1', 'A.1', 'B.2'] }, { nombre: 'Media', tipo: 'calculo' },
    { tipo: 'items', numItems: 0 }, { tipo: 'texto', criterios: ['A.1'] }] });
  ok(t && t.nombre === 'Diario' && t.color === '#2e7d57' && t.carpeta === 'Diario' && t.fecha === true && t.id === 'cr_abcdef12',
    'colRapidaNorm_: recorta, normaliza color y carpeta; fecha por defecto e id nuevo');
  ok(t.cols.length === 2 && t.cols[0].criterios.join() === 'A.1,B.2' && t.cols[1].tipo === 'texto' && !t.cols[1].criterios.length,
    'colRapidaNorm_: fuera cálculo e ítems sin nº; criterios sin repetir; Observación sin criterios');
  var sinF = colRapidaNorm_({ nombre: 'X', fecha: false, cols: [{ tipo: 'nota' }] });
  ok(sinF.cols[0].nombre === 'Columna' && colRapidaNorm_({ nombre: 'Y', cols: [{ tipo: 'personal' }] }) === null,
    'colRapidaNorm_: sin fecha cada columna lleva nombre; personalizada sin escala no vale');
  var ini = colRapidaNorm_({ nombre: 'I', cols: [{ tipo: 'check', ini: 1 }, { tipo: 'escalaBRM', ini: 3 }, { tipo: 'items', numItems: 4, ini: 9 }, { tipo: 'texto', ini: 1 }] });
  ok(ini.cols[0].ini === 1 && ini.cols[1].ini === 3 && ini.cols[2].ini === 4 && ini.cols[3].ini === null,
    'colRapidaNorm_: valor inicial por tipo (check, nivel de escala, número con tope; Observación sin él)');
  var iniMal = colRapidaNorm_({ nombre: 'J', cols: [{ tipo: 'check', ini: 2 }, { tipo: 'escala', ini: 6 }, { tipo: 'nota', ini: -1 }, { tipo: 'nota', ini: '' }] });
  ok(iniMal.cols.every(function (c) { return c.ini === null; }) && colRapidaNorm_({ nombre: 'K', cols: [{ tipo: 'nota', ini: 12 }] }).cols[0].ini === 10,
    'colRapidaNorm_: valores iniciales imposibles se descartan; la nota se topa en 10');
})();

// Plano de clase: validación del servidor y geometría del cliente (mesas, grupos, bloques).
(function () {
  var plS = fs.readFileSync(path.join(RAIZ, 'Planos.gs'), 'utf8');
  eval(plS.match(/var MAX_CHARS = \d+;/)[0] + bloque(plS, 'function serializar_('));
  var lanza = function (d) { try { serializar_(d); return false; } catch (e) { return true; } };
  ok(lanza(null) && lanza({}) && lanza({ planos: 'x' }) && !lanza({ planos: [] }),
    'Planos.serializar_: exige un objeto con lista de planos');
  ok(lanza({ planos: [], relleno: new Array(MAX_CHARS + 10).join('x') }), 'Planos.serializar_: rechaza un plano demasiado grande');
  var datosS = fs.readFileSync(path.join(RAIZ, 'Datos.gs'), 'utf8'), cfgS = fs.readFileSync(path.join(RAIZ, 'Config.gs'), 'utf8');
  ok(/_planos: \['claseId', 'datos', 'actualizado'\]/.test(datosS) && /PLANOS: '_planos'/.test(cfgS), 'Esquema: pestaña _planos registrada');
  ok(/_notasEval: \['evalId', 'datos'\]/.test(datosS) && /NOTAS_EVAL: '_notasEval'/.test(cfgS), 'Esquema: pestaña _notasEval registrada');

  eval(cli.match(/var PLZ = \d+, PAD = \d+, HUE = \d+, FONDO = \d+;/)[0] + cli.match(/var SEP = \{[^;]*\};/)[0] + cli.match(/var ARRIBA = \d+, MARGEN = \d+;/)[0] + cli.match(/var socGeoFirma = '', socGeo = null;/)[0] + cli.match(/var GIROS_ = \{[^;]*\};/)[0] +
    ['function nid(', 'function tamDe(', 'function pieza(', 'function huella(', 'function cm10_(', 'function rejilla_(', 'function enU_(', 'function mobiliario(', 'function generarConf(', 'function asientosDe(', 'function rango(', 'function patron(', 'function tamEquipos_(', 'function empujar_(', 'function fijarPlazas_(', 'function crecerEnSuFila_(', 'function medidasAula_(', 'function anadirPlazas_(', 'function maxPlz_(', 'function centro(', 'function socGeo_(', 'function juntos_(', 'function asientos(', 'function ladoPiz_(', 'function frente_(', 'function filaDe(', 'function islas(', 'function rotarSitios_(', 'function girarAula_(', 'function girarPuerta_(']
      .map(function (f) { return bloque(cli, f); }).join('\n'));
  var m3 = pieza('mesa', 3, 200, 200), s3 = asientosDe(m3);
  ok(s3.length === 3 && s3[2].x + s3[2].w <= m3.x + m3.w && s3.every(function (q) { return q.w === s3[0].w && q.f === 't'; }),
    'asientosDe: una mesa de 3 tiene 3 plazas iguales dentro de la mesa');
  m3.vert = true; var w = m3.w; m3.w = m3.h; m3.h = w;
  ok(asientosDe(m3).every(function (q) { return q.x === asientosDe(m3)[0].x; }), 'asientosDe: girada, las plazas van en columna');
  var g5 = asientosDe(pieza('isla', 5, 300, 300));
  ok(g5.length === 5 && g5.every(function (q) { return q.f === 'f'; }) && g5.filter(function (q) { return q.arriba; }).length === 2,
    'asientosDe: un grupo de 5 reparte 5 sillas alrededor (2 arriba)');
  var plazas = function (g) { return g.items.reduce(function (n, it) { return n + asientosDe(it).length; }, 0); };
  var dentro = function (g) { return g.items.every(function (it) { return it.x >= 0 && it.y >= 0 && it.x + it.w <= g.w && it.y + it.h <= g.h; }); };
  var gF = generarConf({ t: 'filas', sep: 'normal', filas: { f: 3, c: 6, n: 2, pasillo: true } });
  ok(plazas(gF) === 36 && gF.w > 840 && dentro(gF), 'generarConf filas: 3 × 6 mesas de 2 con pasillo agrandan el aula y caben dentro');
  var gM = generarConf({ t: 'filas', sep: 'normal', mas: { 1: 1, 3: 9 }, filas: { f: 2, c: 2, n: 3, pasillo: false } });
  ok(plazas(gM) === 12 + 1 + 3 && gM.base === 4 && gM.items[1].n === 4 && gM.items[3].n === 6 && dentro(gM),
    'generarConf: las plazas tocadas en la vista previa van a esa mesa (sin pasar del máximo)');
  var cen = function (a, b) { return (a.x + b.x + b.w) / 2; };
  ok(Math.abs(cen(gM.items[0], gM.items[1]) - cen(gM.items[2], gM.items[3])) <= 1 && gM.items[1].x - gM.items[0].x - gM.items[0].w === gM.items[3].x - gM.items[2].x - gM.items[2].w,
    'generarConf: la fila con una mesa más sigue centrada y con el mismo hueco');
  var gR = generarConf({ t: 'filas', sep: 'normal', rot: 'der', filas: { f: 2, c: 3, n: 2, pasillo: false } }), g0 = generarConf({ t: 'filas', sep: 'normal', filas: { f: 2, c: 3, n: 2, pasillo: false } });
  ok(ladoPiz_(gR) === 'der' && ladoPiz_(g0) === 'arriba' && gR.w === g0.h && gR.h === g0.w && plazas(gR) === 12 && dentro(gR),
    'generarConf: con la pizarra a la derecha, el aula sale girada un cuarto de vuelta');
  var fil = { t: 'filas', sep: 'normal', filas: { f: 3, c: 3, n: 2, pasillo: false } }, gA = generarConf(fil);
  var gD = generarConf(Object.assign({}, fil, { dim: { w: 1000, h: 1100 } })), gP = generarConf(Object.assign({}, fil, { dim: { w: 500, h: 0 } }));
  ok(gD.ancho === 1000 && gD.fondo === 1100 && plazas(gD) === 18 && dentro(gD) && gD.items[2].x - gD.items[0].x > gA.items[2].x - gA.items[0].x && gP.ancho === gP.min.w && gP.min.w > 500,
    'generarConf: con medidas, el aula las toma y las mesas se separan; si no caben, se queda en el mínimo');
  var pisa = function (g) { var ms = g.items.filter(function (i) { return /mesa|isla|cara/.test(i.t); }); return ms.some(function (a, i) { return ms.some(function (b, j) { return j > i && Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y); }); }); };
  var cU = { t: 'u', sep: 'normal', u: { izq: 4, fondo: 6, der: 4, n: 1, fi: 2, fm: 3, fn: 2 } };
  ok([{ 13: 2 }, { 8: 2 }, { 14: 3 }].every(function (m) { var g = generarConf(Object.assign({}, cU, { mas: m })); return !pisa(g) && dentro(g); }),
    'generarConf en U: una mesa del fondo o de dentro que crece no pisa las columnas');
  var gI = generarConf({ t: 'grupos', sep: 'normal', grupos: { g: 6, n: 4, forma: 'redonda', k: 3 } }), mI = generarConf({ t: 'grupos', sep: 'normal', dim: { w: 1, h: 0 }, grupos: { g: 6, n: 4, forma: 'redonda', k: 3 } }).min.w;
  var gI2 = generarConf({ t: 'grupos', sep: 'normal', dim: { w: mI, h: 0 }, grupos: { g: 6, n: 4, forma: 'redonda', k: 3 } });
  ok(gI2.items.every(function (it) { return asientosDe(it).every(function (q) { return q.x >= 0 && q.x + q.w <= gI2.w; }); }) && gI.items.length > 0,
    'generarConf: con el ancho mínimo, las sillas de los grupos quedan dentro del aula');
  var cm = { t: 'filas', sep: 'normal', mas: { 0: 3, 9: 1 }, filas: { f: 2, c: 2, n: 5, pasillo: false } }; generarConf(cm);
  ok(cm.mas[0] === 1 && cm.mas[9] == null, 'generarConf: las plazas tocadas se recortan a las que caben (y fuera las de mesas que no existen)');
  var gU = generarConf({ t: 'u', sep: 'normal', u: { izq: 4, fondo: 6, der: 3, n: 1, fi: 2, fm: 3, fn: 2 } });
  ok(plazas(gU) === 4 + 6 + 3 + 2 * 3 * 2 && dentro(gU), 'generarConf U: lados, fondo y filas interiores con sus plazas, dentro del aula');
  var gG = generarConf({ t: 'grupos', sep: 'junta', grupos: { g: 5, n: 6, forma: 'cara', k: 3 } });
  ok(plazas(gG) === 30 && gG.items.filter(function (i) { return i.t === 'cara'; }).length === 5 && dentro(gG),
    'generarConf grupos: 5 mesas cara a cara de 6 (la última fila, incompleta y centrada)');
  var ys = gU.items.filter(function (i) { return i.t === 'mesa' && i.vert; }).map(function (i) { return i.y; });
  ok(ys.length === 7 && generarConf({ t: 'libre', sep: 'normal' }).items.every(function (i) { return !/mesa|isla|cara/.test(i.t); }),
    'generarConf: los lados de la U van girados; «Libre» no pone mesas');
  var g25 = generarConf({ t: 'filas', sep: 'normal', extra: 1, filas: { f: 4, c: 2, n: 3, pasillo: false } });
  var de4 = g25.items.filter(function (i) { return i.t === 'mesa' && i.n === 4; });
  ok(plazas(g25) === 25 && de4.length === 1 && dentro(g25) && de4[0].y === Math.max.apply(null, g25.items.filter(function (i) { return i.t === 'mesa'; }).map(function (i) { return i.y; })),
    'plazas extra: 25 en filas de 3 → una mesa de 4, en la última fila, dentro del aula');
  var mesasG = g25.items.filter(function (i) { return i.t === 'mesa'; });
  ok(mesasG.every(function (a) { return mesasG.every(function (b) { return a === b || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y; }); }),
    'plazas extra: la mesa que crece aparta a su vecina (ninguna se pisa)');
  ['junta', 'normal', 'amplia'].forEach(function (sp) {
    var gi = generarConf({ t: 'filas', sep: sp, filas: { f: 2, c: 4, n: 1, pasillo: false } }), ms = gi.items.filter(function (i) { return i.t === 'mesa'; });
    ms.sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    var geo = socGeo_(gi.items), k = function (m) { return m.id + ':0'; };
    ok(juntos_(geo, k(ms[0]), k(ms[1])) && !juntos_(geo, k(ms[0]), k(ms[2])) && !juntos_(geo, k(ms[0]), k(ms[4])),
      'sociograma (' + sp + '): con mesas individuales, juntos = al lado en la fila (no a dos mesas ni en la fila de detrás)');
  });
  // rotar sitios: 2 filas × 2 mesas de 2 (A B | C D  /  E F | G H)
  var gr = generarConf({ t: 'filas', sep: 'normal', filas: { f: 2, c: 2, n: 2, pasillo: false } }), asR = asientos(gr);
  asR.sort(function (a, b) { return filaDe(gr, a) - filaDe(gr, b) || centro(a).x - centro(b).x; });
  var pr = { items: gr.items, asig: {} }; 'ABCDEFGH'.split('').forEach(function (l, i) { pr.asig[asR[i].k] = l; });
  var letras = function (asig) { return asR.map(function (s) { return asig[s.k] || '·'; }).join(''); };
  ok(letras(rotarSitios_(pr, 'filas', {})) === 'EFGHABCD' && letras(rotarSitios_(pr, 'lado', {})) === 'DABCHEFG',
    'rotarSitios_: filas (una adelante, la primera al fondo) y un puesto a la derecha (el último, al principio)');
  ok(letras(rotarSitios_(pr, 'filas', { A: 1 })) === 'AEFGHBCD',
    'rotarSitios_: quien tiene «primera fila» no se mueve');
  var ge = generarConf({ t: 'grupos', sep: 'normal', grupos: { g: 3, n: 4, forma: 'redonda', k: 3 } }), pe = { items: ge.items, asig: {} };
  islas(ge).forEach(function (it, i) { asientosDe(it).forEach(function (s, j) { pe.asig[s.k] = 'E' + i + j; }); });
  var re = rotarSitios_(pe, 'equipos', {});
  ok(islas(ge).every(function (it, i) { return asientosDe(it).every(function (s, j) { return re[s.k] === 'E' + ((i + 2) % 3) + j; }); }) && Object.keys(re).length === 12,
    'rotarSitios_: cada equipo entero pasa a la mesa siguiente');
  // girar el aula: cada cual sigue en su sitio (girado) y todo cabe; ida y vuelta, igual que al principio
  [['filas', { t: 'filas', sep: 'normal', filas: { f: 3, c: 2, n: 3, pasillo: true } }], ['grupos', { t: 'grupos', sep: 'normal', grupos: { g: 4, n: 4, forma: 'redonda', k: 2 } }],
   ['u', { t: 'u', sep: 'normal', u: { izq: 3, fondo: 4, der: 3, n: 1, fi: 1, fm: 2, fn: 2 } }]].forEach(function (cs) {
    var g = generarConf(cs[1]), pg = { items: JSON.parse(JSON.stringify(g.items)), aula: { w: g.w, h: g.h }, asig: {} }, n0 = 0, cen = {};
    asientos(pg).forEach(function (s, i) { pg.asig[s.k] = 'a' + i; var c = centro(s); cen['a' + i] = { x: pg.aula.h - c.y, y: c.x }; n0++; });
    var canon = function (q) { var o = {}; Object.keys(q.asig).sort().forEach(function (k) { o[k] = q.asig[k]; }); return JSON.stringify([q.items, q.aula, o]); };
    var antes = canon(pg); girarAula_(pg, 90);
    var pu = pg.items.filter(function (it) { return it.t === 'puerta'; })[0];
    if (cs[0] === 'filas') ok(pu && pu.rot === 1, 'girarAula_: la puerta (cuadrada) gira su apertura un cuarto de vuelta');
    var lejos = 0, sen0 = {}; asientos(pg).forEach(function (s) { var id = pg.asig[s.k]; if (!id) return; sen0[id] = 1; var c = centro(s); if (Math.hypot(c.x - cen[id].x, c.y - cen[id].y) > 30) lejos++; });
    ok(Object.keys(sen0).length === n0 && !lejos && pg.items.every(function (it) { return it.x + it.w <= pg.aula.w + 10 && it.y + it.h <= pg.aula.h + 10; }),
      'girarAula_ (' + cs[0] + '): a 90° cada cual queda en su sitio girado y todo cabe en el aula');
    if (cs[0] === 'filas') { // con la pizarra en un lateral, las filas se siguen contando desde ella
      var fl = function (q) { var m = {}; asientos(q).forEach(function (s) { if (q.asig[s.k]) m[q.asig[s.k]] = filaDe(q, s); }); return m; };
      var g2 = { items: JSON.parse(JSON.stringify(g.items)), aula: { w: g.w, h: g.h }, asig: {} }; asientos(g2).forEach(function (s, i) { g2.asig[s.k] = 'a' + i; });
      var f0 = fl(g2), r0 = fl({ items: g2.items, aula: g2.aula, asig: rotarSitios_(g2, 'filas', {}) });
      [90, 90, 90].forEach(function (d, vuelta) {
        girarAula_(g2, d); var f1 = fl(g2), r1 = fl({ items: g2.items, aula: g2.aula, asig: rotarSitios_(g2, 'filas', {}) });
        ok(Object.keys(f0).every(function (id) { return f0[id] === f1[id] && r0[id] === r1[id]; }),
          'filaDe/rotarSitios_: con el aula girada ' + (90 * (vuelta + 1)) + '°, la primera fila sigue siendo la de la pizarra');
      });
    }
    girarAula_(pg, -90);
    ok(canon(pg) === antes, 'girarAula_ (' + cs[0] + '): girar a la derecha y a la izquierda deja el aula como estaba');
  });
  ok(tamEquipos_([4, 4, 4, 4, 4, 4], 21).join() === '4,4,4,3,3,3' && tamEquipos_([4, 4], 3).join() === '2,1' && tamEquipos_([3, 5], 9).join() === '3,5',
    'tamEquipos_: el alumnado se reparte por igual entre los equipos (sin equipos de 1) y sin pasar del aforo');
  ok(patron(3).join('') === 'AMB' && patron(5).join('') === 'AMMMB' && patron(4).join('') === 'AMMB',
    'patron: equipos heterogéneos de 3, 4 y 5 (uno alto, uno con refuerzo, el resto en progreso)');
  var a1 = pieza('mesa', 4, 200, 200), a2 = pieza('mesa', 2, 260, 200), pl = { aula: { w: 600, h: 400 }, items: [a1, a2] };
  empujar_(pl, a1, 0);
  ok(a2.x >= a1.x + a1.w, 'empujar_: la mesa vecina se aparta cuando otra crece encima');
})();

// Pasar lista sobre el plano: mismo ciclo que la tabla de asistencia.
(function () {
  eval(cli.match(/var ASIS_ORDEN = \[[^\]]*\];/)[0] + bloque(cli, 'function siguienteAsis_('));
  ok(['', 'F', 'J', 'R'].map(siguienteAsis_).join(',') === 'F,J,R,' && siguienteAsis_(undefined) === 'F',
    'siguienteAsis_: pasar lista en el plano cicla presente → falta → justificada → retraso → presente');
})();

console.log('\n25. Notas y comentarios: bloques que no caben en una celda, guardado sin cambios y revisión');
(function () {
  var D = new Function(datosSrc.slice(datosSrc.indexOf('var Datos = (function')) + '\nreturn Datos;')();
  var celdaMax = function (h) { return Math.max.apply(null, h.data.map(function (f) { return Math.max.apply(null, f.map(function (v) { return String(v).length; })); })); };
  ok(datosSrc.split('function asegurarColumnas_(').length === 2 && datosSrc.split('function asegurarAncho_(').length === 2,
    'Datos: sin funciones duplicadas (asegurarColumnas_ es la del esquema; asegurarAncho_, la de los bloques)');
  var sh = hojaFalsa([['unidadId', 'items'], ['u1', '{"a":1}']]);
  var b1 = D.leerBloque_(sh, 'u1');
  ok(b1.fila === 2 && b1.json === '{"a":1}' && b1.ancho === 1 && D.leerBloque_(sh, 'nada').fila === -1,
    'leerBloque_: un bloque normal se lee igual que siempre (una celda)');
  // Un JSON de ~120.000 caracteres con «=», «+», dígitos y un emoji justo en el corte.
  var relleno = ''; while (relleno.length < 44990) relleno += '=+12';
  var gordo = JSON.stringify({ t: relleno.slice(0, 44990) + '😀' + relleno + relleno });
  D.escribirBloque_(sh, b1, 'u1', gordo);
  var b2 = D.leerBloque_(sh, 'u1');
  ok(b2.json === gordo && b2.ancho === 3 && celdaMax(sh) <= 45001,
    'un bloque de ' + gordo.length + ' caracteres se reparte en 3 celdas (ninguna pasa de 45.001) y se relee idéntico');
  ok(sh.data[1].slice(2, 4).every(function (t) { return t.charAt(0) === '~'; }) && !/[\uD800-\uDBFF]$/.test(sh.data[1][1]),
    'los trozos de continuación llevan marca (ni fórmula ni número) y no se parte un emoji');
  D.escribirBloque_(sh, b2, 'u1', '{"a":2}');
  ok(D.leerBloque_(sh, 'u1').json === '{"a":2}' && sh.data[1][2] === '' && sh.data[1][3] === '',
    'al encoger, los trozos sobrantes se vacían (no queda basura que se pegue al JSON)');
  D.escribirBloque_(sh, D.leerBloque_(sh, 'u2'), 'u2', gordo);
  ok(D.leerBloque_(sh, 'u2').json === gordo && D.unirBloque_(sh.getDataRange().getValues()[2]) === gordo,
    'una unidad nueva y grande se añade troceada; las lecturas de hoja entera la reúnen con unirBloque_');
  var sh2 = hojaFalsa([['unidadId', 'items']]);
  D.anexarBloques_(sh2, [D.filaBloque_('x', '{}'), D.filaBloque_('y', gordo)]);
  ok(D.leerBloque_(sh2, 'x').json === '{}' && D.leerBloque_(sh2, 'y').json === gordo && sh2.escrituras === 1,
    'anexarBloques_: filas de ancho desigual (papelera, traspaso) en una sola escritura');
  var shAncha = hojaFalsa([['unidadId', 'items']]); shAncha.maxCols = 2;
  D.escribirBloque_(shAncha, D.leerBloque_(shAncha, 'z'), 'z', gordo);
  ok(shAncha.maxCols >= 4, 'si la hoja no tiene columnas bastantes, se añaden antes de escribir');

  // Notas.guardar_: fusión, sin escritura si nada cambia y revisión en la caché del usuario.
  var cache = {}, shN2 = hojaFalsa([['unidadId', 'items']]);
  // Lock reentrante real (tomarLockUsuario_) sobre un LockService que cuenta tomas y sueltas.
  var lk = { tomas: 0, sueltas: 0 };
  var tomar = new Function('LockService', bloque(datosSrc, 'var lockNivel_ = 0', true).replace(/;$/, '') + ';\n' +
    bloque(datosSrc, 'function tomarLockUsuario_(') + '\nreturn tomarLockUsuario_;')(
    { getUserLock: function () { return { waitLock: function () { lk.tomas++; }, releaseLock: function () { lk.sueltas++; } }; } });
  var fuera = tomar('x'), dentro = tomar('x');
  dentro.releaseLock(); dentro.releaseLock();
  ok(lk.tomas === 1 && lk.sueltas === 0, 'lock reentrante: soltar el interior (aunque sea dos veces) NO suelta el exterior');
  fuera.releaseLock();
  ok(lk.tomas === 1 && lk.sueltas === 1 && (tomar('x').releaseLock(), lk.tomas === 2 && lk.sueltas === 2),
    'lock reentrante: el nivel externo lo suelta y la siguiente toma vuelve a pedirlo');
  var N = new Function('HOJAS', 'Datos', 'Cripto', 'tomarLockUsuario_', 'CacheService', notasSrc + '\nreturn Notas;')(
    { NOTAS: 'n' }, D, { cifrarSobre: function (t) { return 'enc:' + t; }, descifrar: function (t) { return String(t).replace(/^enc:/, ''); } },
    tomar,
    { getUserCache: function () { return { get: function (k) { return cache[k] || null; }, put: function (k, v) { cache[k] = v; } }; } });
  var ssN = { getSheetByName: function () { return shN2; } };
  var r1 = N.guardar_(ssN, 'u1', { a: { x: 5, y: 'bien' } }, {});
  ok(r1.prev === 0 && r1.rev > 1e12 && shN2.data[1][1].indexOf('enc:bien') > 0 && N.leer_(ssN, 'u1').a.y === 'bien',
    'guardar_: primera vez → fila nueva, observación cifrada y revisión sembrada con la hora');
  var esc = shN2.escrituras, r2 = N.guardar_(ssN, 'u1', { a: { x: 5, y: 'bien' } }, {});
  ok(shN2.escrituras === esc && r2.rev === r1.rev && r2.prev === r1.rev,
    'guardar_: reenviar lo ya guardado (reintento, cola o diario) no escribe ni sube la revisión');
  var r3 = N.guardar_(ssN, 'u1', { a: { x: 6, y: 'bien' } }, { a: { x: 5, y: 'bien' } });
  ok(r3.prev === r1.rev && r3.rev === r1.rev + 1 && N.rev_('u1') === r3.rev && N.leer_(ssN, 'u1').a.x === 6,
    'guardar_: un cambio real escribe y devuelve la revisión anterior (prev) y la nueva');
  cache = {};
  var ahoraReal = Date.now; Date.now = function () { return ahoraReal() + 1000; }; // la caché tarda horas en caducar
  ok(N.rev_('u1') === 0 && N.guardar_(ssN, 'u1', { a: { x: 7 } }, { a: { x: 6 } }).rev > r3.rev,
    'revisión: si la caché caduca, la siguiente es mayor que cualquiera anterior (nunca coincide con una ya vista)');
  Date.now = ahoraReal;
  var mucho = {}; for (var i = 0; i < 400; i++) mucho['al' + i] = 'observación larga '.repeat(12) + i;
  N.guardar_(ssN, 'u1', { a: mucho }, {});
  ok(celdaMax(shN2) <= 45001 && N.leer_(ssN, 'u1').a.al399 === mucho.al399 && N.crudas_(ssN).u1.a.al0.indexOf('enc:') === 0 &&
    N.filaCruda_(ssN, 'u1').length > 2,
    'guardar_: una unidad con más de 50.000 caracteres de notas se guarda troceada y se lee entera');
})();

console.log('\n26. Escrituras de clase: una sola llamada en vuelo por casilla');
(function () {
  var llamadas = [], cola = [], pend_ = [], enVuelo_ = {};
  function sinRed_() { return false; }
  function esFalloPasajero_(e) { return /red/.test(e.message); }
  function faltaClave_() { return false; }
  function encolar_(fn, args, k) { cola.push([k, args[0]]); }
  function encolarTardio_(fn, args, k) { cola.push([k, args[0]]); }
  // servidor_ falso: apunta cada llamada y deja resolverla a mano (ok/ko).
  function servidor_() {
    var c = {};
    var px = new Proxy({}, { get: function (_, fn) {
      if (fn === 'withSuccessHandler') return function (f) { c.ok = f; return px; };
      if (fn === 'withFailureHandler') return function (f) { c.ko = f; return px; };
      return function (v) { c.v = v; llamadas.push(c); };
    } });
    return px;
  }
  // Lote falso: cada escritura sale sola al momento (el lote se prueba en 26b).
  function loteMeter_(fn, args, k, ok, ko) { servidor_().withSuccessHandler(ok).withFailureHandler(ko)[fn].apply(null, args); }
  eval(bloque(cli, 'function escribir_('));
  var oks = [], kos = [];
  var pon = function (v) { escribir_('setAsistencia', [v], 'asis|c|f|a', function () { oks.push(v); }, function (m) { kos.push(v + ':' + m); }); };
  pon('F'); pon('J'); pon('R'); // tres toques seguidos en la misma casilla
  ok(llamadas.length === 1 && llamadas[0].v === 'F', 'tres toques seguidos: solo sale la primera llamada; el resto espera');
  llamadas[0].ok();
  ok(llamadas.length === 2 && llamadas[1].v === 'R' && !oks.length, 'al volver la primera sale SOLO el último valor (R): el intermedio (J) no viaja');
  llamadas[1].ok();
  ok(oks.join() === 'R' && !Object.keys(enVuelo_).length, 'confirma el último y no queda nada en vuelo');
  pon('F'); pon('J'); llamadas[2].ko({ message: 'fallo de red' });
  ok(llamadas.length === 4 && llamadas[3].v === 'J' && !cola.length, 'si falla una ya superada, no se reencola su valor viejo: sale el nuevo');
  llamadas[3].ko({ message: 'fallo de red' });
  ok(cola.length === 1 && cola[0][1] === 'J', 'un fallo pasajero del último valor va a la cola (no se pierde)');
  // Deshacer: A (·→F) viaja y falla de verdad con C esperando → C, si también falla, deshace hasta «·».
  llamadas.length = 0; oks = []; kos = []; enVuelo_ = {};
  var con = function (v, antes) { escribir_('setAsistencia', [v], 'k', null, function () { kos.push(antes); }); };
  con('F', '·'); con('J', 'F'); con('R', 'J');
  llamadas[0].ok(); llamadas[1].ko({ message: 'La clase no existe' });
  ok(kos.join() === 'F', 'si falla lo último, se deshace hasta lo que el servidor sí guardó (F), no hasta un intermedio (J)');
  kos = []; con('F', '·'); con('J', 'F');
  llamadas[2].ko({ message: 'La clase no existe' }); llamadas[3].ko({ message: 'La clase no existe' });
  ok(kos.join() === '·', 'si falla también la primera, se deshace hasta el valor anterior a ella');
  llamadas.length = 0; cola.length = 0; enVuelo_ = {};
  con('F', '·'); pend_.push({ k: 'otra' }); con('J', 'F');
  var antesCola = cola.length; llamadas[0].ok();
  ok(llamadas.length === 1 && antesCola === 0 && cola.length === 1 && cola[0][1] === 'J',
    'con algo en vuelo, lo nuevo espera aunque haya cola (no adelanta) y entra en ella al volver lo anterior');
  pend_.length = 0; llamadas.length = 0; cola.length = 0; enVuelo_ = {};
  pon('F'); pon('R', 'otra'); escribir_('setAsistencia', ['X'], 'asis|c|f|b', null, null);
  ok(llamadas.length === 2 && llamadas[1].v === 'X', 'casillas distintas no se esperan entre sí');
})();

console.log('\n26b. Lote en curso: escrituras que coinciden, en una llamada');
(function () {
  var llamadas = [], cola = [], pend_ = [], enVuelo_ = {}, timers = [], avisos = [];
  var PEND_LOTE_ = 25, PEND_LOTE_CAR_ = 200000;
  var document = { hidden: false };
  function setTimeout(f, ms) { timers.push({ f: f, ms: ms }); return timers.length; }
  function clearTimeout(t) { if (t && timers[t - 1]) timers[t - 1].f = null; }
  function corre() { var t = timers.slice(); timers.length = 0; t.forEach(function (x) { if (x.f) x.f(); }); }
  function sinRed_() { return false; }
  function esFalloPasajero_(e) { return !(e && e.message) || /red|ocupad/.test(e.message); }
  function faltaClave_() { return false; }
  function encolar_(fn, args, k) { pend_ = pend_.filter(function (p) { return p.k !== k; }); pend_.push({ k: k, fn: fn, a: args }); cola.push([k, args[0]]); }
  function encolarTardio_(fn, args, k) { encolar_(fn, args, k); }
  function servidor_() {
    var c = {};
    var px = new Proxy({}, { get: function (_, fn) {
      if (fn === 'withSuccessHandler') return function (f) { c.ok = f; return px; };
      if (fn === 'withFailureHandler') return function (f) { c.ko = f; return px; };
      return function () { c.fn = fn; c.args = [].slice.call(arguments); llamadas.push(c); };
    } });
    return px;
  }
  var window = { addEventListener: function () {} };
  eval(bloque(cli, 'function escribir_('));
  eval(cli.slice(cli.indexOf('  var LOTE_VENTANA_MS_'), cli.indexOf('  function encolar_(fn, args, clave) {')));
  var oks = [], kos = [];
  var pon = function (al, v) {
    escribir_('setAsistencia', ['c', 'f', al, v], 'asis|c|f|' + al, function () { oks.push(al + v); },
      function (m) { kos.push(al + v + ':' + m); });
  };
  var res = function (rs) { return rs.map(function (r) { return r === undefined ? { r: true } : r; }); };
  // Pasar lista deprisa: 25 casillas → una llamada al servidor.
  for (var i = 0; i < 25; i++) pon('a' + i, 'F');
  ok(!llamadas.length && timers.length === 1 && timers[0].ms === LOTE_VENTANA_MS_, 'los toques seguidos esperan la ventana corta, sin salir aún');
  corre();
  ok(llamadas.length === 1 && llamadas[0].fn === 'guardarLote' && llamadas[0].args[0].length === 25 &&
    llamadas[0].args[0][24][1][2] === 'a24', '25 toques: UNA llamada (guardarLote) con las 25, en orden');
  // Mientras vuelve: lo nuevo espera al lote en vuelo (como mucho LOTE_ESPERA_MAX_MS_).
  pon('a0', 'J'); pon('b', 'F'); pon('c', 'F');
  ok(llamadas.length === 1 && timers[0].ms === LOTE_ESPERA_MAX_MS_, 'con un lote en vuelo lo nuevo espera a que vuelva');
  var r25 = []; for (i = 0; i < 25; i++) r25.push({ r: true }); r25[3] = { error: 'La clase no existe' };
  llamadas[0].ok(r25);
  ok(oks.length === 23 && kos.join() === 'a3F:La clase no existe' && oks.indexOf('a0F') < 0,
    'cada operación recibe su resultado: el error real a su `fallo` (mismo aviso); una superada (a0) no confirma');
  ok(llamadas.length === 2 && llamadas[1].fn === 'guardarLote' && llamadas[1].args[0].map(function (o) { return o[1][2] + o[1][3]; }).join() === 'bF,cF,a0J',
    'al volver, lo que esperaba (también el siguiente de a0) sale junto en una llamada');
  // Fallo pasajero del lote entero: cada una a la cola, en orden; nada se pierde.
  llamadas[1].ko({ message: 'sin red' });
  ok(cola.map(function (c) { return c[0]; }).join() === 'asis|c|f|b,asis|c|f|c,asis|c|f|a0' && !Object.keys(enVuelo_).length,
    'fallo pasajero del lote: cada operación sigue su camino (a la cola, en orden) y no queda nada en vuelo');
  // Error real del lote entero: de una en una, en orden, para aislar la culpable.
  pend_ = []; cola = []; llamadas = []; oks = []; kos = []; timers.length = 0;
  pon('x', 'F'); pon('y', 'F'); corre();
  llamadas[0].ko({ message: 'Argumento no válido' });
  ok(llamadas.length === 2 && llamadas[1].fn === 'setAsistencia' && llamadas[1].args[2] === 'x', 'error real del lote: se reenvía la primera sola, por su función de siempre');
  llamadas[1].ok(true);
  ok(llamadas.length === 3 && llamadas[2].args[2] === 'y', '… y después la siguiente (en orden, una a una)');
  llamadas[2].ko({ message: 'Argumento no válido' });
  ok(oks.join() === 'xF' && kos.join() === 'yF:Argumento no válido' && !cola.length, 'solo la culpable falla, con su aviso de siempre');
  // Una sola operación viaja por su función, sin lote.
  llamadas = []; oks = []; pon('z', 'R'); corre();
  ok(llamadas.length === 1 && llamadas[0].fn === 'setAsistencia', 'una sola escritura: su función de siempre (sin lote)');
  llamadas[0].ok(true);
  // Orden por clave: tres toques en la misma casilla nunca viajan a la vez y gana el último.
  llamadas = []; oks = [];
  pon('k', 'F'); pon('k', 'J'); pon('k', 'R'); corre();
  ok(llamadas.length === 1 && llamadas[0].args[3] === 'F', 'misma casilla: sale la primera; el resto espera');
  pon('m', 'F'); llamadas[0].ok(true);
  ok(llamadas.length === 2 && llamadas[1].args[0].map(function (o) { return o[1][2] + o[1][3]; }).join() === 'mF,kR',
    '… al volver sale solo el último valor (R), sin el intermedio');
  llamadas[1].ok([{ r: 1 }, { r: 1 }]);
  ok(oks.join() === 'mF,kR' && !Object.keys(enVuelo_).length, 'confirma el último y no queda nada en vuelo');
  // Notas (`ya`): salen al momento con lo que esperaba.
  llamadas = []; var notaOk = 0;
  pon('n', 'F'); loteMeter_('guardarNotasUnidad', ['u', {}, {}], 'notas|u', function () { notaOk++; }, null, null, true);
  ok(llamadas.length === 1 && llamadas[0].args[0].length === 2 && llamadas[0].args[0][1][0] === 'guardarNotasUnidad',
    'una nota sale ya y lleva consigo lo que esperaba en la ventana');
  llamadas[0].ok(res([undefined, { r: { rev: 2 } }]));
  ok(notaOk === 1, 'la nota recibe su resultado');
  // Más de 25: trozos.
  llamadas = [];
  for (i = 0; i < 30; i++) pon('t' + i, 'F');
  corre();
  ok(llamadas.length === 2 && llamadas[0].args[0].length === 25 && llamadas[1].args[0].length === 5, 'más de 25: en trozos de 25');
  llamadas[0].ok(res(new Array(25).fill())); llamadas[1].ok(res(new Array(5).fill()));
  // Salir de la página con el lote pendiente: a la cola persistente, sin quedar en vuelo.
  llamadas = []; cola = []; pend_ = [];
  pon('p', 'F'); pon('q', 'F'); corre(); pon('p', 'J'); pon('r', 'F');
  loteACola_();
  ok(cola.map(function (c) { return c[0]; }).join() === 'asis|c|f|r' && Object.keys(enVuelo_).join() === 'asis|c|f|p,asis|c|f|q',
    'al salir, lo que no salió del lote pasa a la cola (lo que viaja sigue en vuelo)');
  ok(enVuelo_['asis|c|f|p'] && enVuelo_['asis|c|f|p'][1][3] === 'J', '(lo que espera turno lo encola el pagehide de siempre)');
  pend_ = []; cola = []; pon('w', 'F');
  ok(cola.length === 1 && cola[0][0] === 'asis|c|f|w' && !('asis|c|f|w' in enVuelo_), 'tras el pagehide, lo nuevo va directo a la cola');
  loteSalida_ = 0; // pageshow (vuelve de la caché del navegador)
  pend_ = []; pon('s', 'F'); document.hidden = true; pon('u', 'F');
  ok(llamadas.length === 2 && llamadas[1].args[0].length === 2, 'en segundo plano lo nuevo sale al momento, con lo que esperaba');
  cola = []; pend_ = [];
  loteACola_();
  ok(cola.map(function (c) { return c[0]; }).join() === 'asis|c|f|s,asis|c|f|u',
    'al salir, lo lanzado con la app oculta que no ha vuelto deja copia en la cola (puede no llegar)');
  cola = []; pend_ = []; loteSalida_ = 0; pon('v', 'F'); llamadas[llamadas.length - 1].ok(true); loteACola_();
  ok(!cola.length, '… y lo que ya volvió, no');
  // beforeunload (en Chromium llega antes que el pagehide, con la página aún visible).
  loteSalida_ = 0; document.hidden = false; pend_ = []; cola = []; llamadas = [];
  pon('b1', 'F'); pon('b2', 'F');
  ok(!llamadas.length, '(esperan la ventana)');
  loteSalir_(); loteEnviar_(); // como el beforeunload: marca la salida y envía lo que espera
  ok(llamadas.length === 1 && llamadas[0].args[0].length === 2, 'al salir (beforeunload) lo que esperaba sale ya');
  loteACola_();
  ok(cola.map(function (c) { return c[0]; }).join() === 'asis|c|f|b1,asis|c|f|b2', '… y, si no ha vuelto al llegar el pagehide, deja copia en la cola');
  // beforeunload con una nota sucia: la salida se marca ANTES del flush, así que el bloque de
  // notas (`ya`) se lleva lo que esperaba y TODO deja copia (antes el comentario se perdía).
  loteSalida_ = 0; pend_ = []; cola = []; llamadas = [];
  pon('c1', 'F');
  loteSalir_();
  loteMeter_('guardarNotasUnidad', ['u', {}, {}], 'notas|u', null, null, function () {}, true);
  loteEnviar_();
  loteACola_();
  ok(llamadas.length === 1 && cola.map(function (c) { return c[0]; }).join() === 'asis|c|f|c1,notas|u',
    'beforeunload con una nota sucia: la nota se lleva lo que esperaba y, si no vuelve, los dos quedan en la cola');
  loteSalida_ = 0; timers.length = 0; loteSalir_(); corre();
  ok(loteSalida_ === 0, 'una salida cancelada (beforeunload sin pagehide) vuelve a lo normal');
})();

console.log('\n26c. guardarLote: cada operación por su función, bajo un único bloqueo');
(function () {
  var trazas = [], esperas = 0, aperturas = 0, lockNivel_ = 0, falla = false;
  var LockService = { getUserLock: function () { return { waitLock: function () { esperas++; if (falla) throw new Error('x'); }, releaseLock: function () {} }; } };
  eval(bloque(fs.readFileSync(path.join(RAIZ, 'Datos.gs'), 'utf8'), 'function tomarLockUsuario_('));
  function abrirCuaderno_() { aperturas++; return {}; }
  function op(nombre) {
    return function () {
      var l = tomarLockUsuario_('ocupado'); // como cada función de siempre
      try { trazas.push(nombre + ':' + lockNivel_ + ':' + [].join.call(arguments)); if (arguments[0] === 'mal') throw new Error('La clase no existe'); return nombre; }
      finally { l.releaseLock(); }
    };
  }
  var setAsistencia = op('as'), addFechaAsistencia = op('add'), quitarFechaAsistencia = op('qui'), guardarNotasUnidad = op('not'),
    setComentarioCelda = op('com'), setMarcasAlumno = op('mar'), guardarPlanoGrupo = op('pla'), guardarNotaInforme = op('inf');
  eval(bloque(fs.readFileSync(path.join(RAIZ, 'Code.gs'), 'utf8'), 'function guardarLote('));
  var r = guardarLote([['setAsistencia', ['c', 'f', 'a', 'F']], ['guardarNotasUnidad', ['mal']], ['eliminarUnidad', ['u']], ['setComentarioCelda', ['u', 'x', 'a', 'hola']]]);
  ok(trazas.join('|') === 'as:2:c,f,a,F|not:2:mal|com:2:u,x,a,hola', 'en orden, cada una por su función y dentro del bloqueo del lote (nivel 2: reentrante)');
  ok(esperas === 1 && lockNivel_ === 0, 'un solo waitLock para todo el lote, y se suelta al acabar');
  ok(r[0].r === 'as' && r[1].error === 'La clase no existe' && /no admitida/.test(r[2].error) && r[3].r === 'com', 'resultado por operación; un fallo no corta las demás');
  ok(aperturas >= 1 && JSON.stringify(guardarLote([])) === '[]' && esperas === 1, 'lote vacío: ni abre ni bloquea');
  falla = true; var err = '';
  try { guardarLote([['setAsistencia', ['c']]]); } catch (e) { err = e.message; }
  ok(/ocupada/.test(err) && lockNivel_ === 0, 'bloqueo ocupado: el lote entero falla con un error pasajero («ocupada»)');
})();

// ════════════════════════════════════════════════════════════════════
// 27. Diversidad: lo compartido entre profesionales se escribe bajo el bloqueo común
// ════════════════════════════════════════════════════════════════════
console.log('\n27. Diversidad: escrituras compartidas bajo el bloqueo común');
(function () {
  var div = fs.readFileSync(path.join(RAIZ, 'Diversidad.gs'), 'utf8');
  /** Tramos [ini, fin) de cada Centro.conLock_( … ) del fuente. */
  function tramosLock(src) {
    var out = [], i = -1;
    while ((i = src.indexOf('Centro.conLock_(', i + 1)) >= 0) {
      var j = i + 'Centro.conLock_('.length, d = 1;
      for (; j < src.length && d; j++) { if (src[j] === '(') d++; else if (src[j] === ')') d--; }
      out.push([i, j]);
    }
    return out;
  }
  // Las que tocan el cuaderno del centro (índice, papeles) o la ficha compartida (registro, apartados).
  ['function editarIndice_(', 'function crear_(', 'function guardarApartado_(', 'function registrar_(',
   'function borrarRegistro_(', 'function guardarPapeles_('].forEach(function (firma) {
    var b = bloque(div, firma), tramos = tramosLock(b), re = /\.(setValues?|appendRow|deleteRow|setMeta_)\(/g, m, fuera = [];
    while ((m = re.exec(b))) {
      if (!tramos.some(function (t) { return m.index > t[0] && m.index < t[1]; })) fuera.push(m[1]);
    }
    ok(tramos.length && !fuera.length, firma.replace('function ', '').replace('(', '') +
      ': sus escrituras compartidas van dentro de Centro.conLock_' + (fuera.length ? ' (fuera: ' + fuera.join(', ') + ')' : ''));
  });
  var centro = fs.readFileSync(path.join(RAIZ, 'Centro.gs'), 'utf8');
  ok(/getScriptLock\(\)/.test(bloque(centro, 'function conLockCentro_(')),
    'el bloqueo de centro es el de script (el único común a varias cuentas en una Web App sin contenedor)');
  var conf = JSON.parse(fs.readFileSync(path.join(RAIZ, 'appsscript.json'), 'utf8'));
  ok(conf.webapp && conf.webapp.executeAs === 'USER_ACCESSING',
    'la Web App se ejecuta como quien accede: el lock de usuario no ordena a profesionales distintos');
})();
// El regId sale de la hoja del alumno, que editan sus profesionales: nunca dentro del JS de un onclick.
(function () {
  var id = 'x\');payload;//"&<b>', nodos = {};
  var pintar = new Function('divFichaAbierta', 'document', 'svgUI', bloque(cli, 'function esc(s)') +
    'var DIV_APARTADOS = [], DIV_REG = [];' + bloque(cli, 'function fechaCortaDiv_(') +
    bloque(cli, 'function pintarDivFicha_(') + 'pintarDivFicha_();');
  pintar({ alumnoId: 'alu_1', profesionales: [], programaciones: [], apartados: {},
    registro: [{ regId: id, fecha: '2026-01-02', autor: 'A', papel: '', puedoEditar: true }] },
    { getElementById: function (n) { return nodos[n] || (nodos[n] = {}); } }, function () { return ''; });
  var html = nodos['div-cuerpo'].innerHTML;
  var attrs = function (n) {
    return (html.match(new RegExp(' ' + n + '="[^"]*"', 'g')) || []).map(function (a) {
      return a.slice(n.length + 3, -1).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    });
  };
  ok(!attrs('onclick').some(function (h) { return h.indexOf('payload') >= 0; }), 'registro: el regId no entra en el código del onclick');
  ok(JSON.stringify(attrs('data-reg')) === JSON.stringify([id, id]) &&
    ['App.divRegistro(this.dataset.reg)', 'App.divBorrarRegistro(this.dataset.reg)'].every(function (h) { return attrs('onclick').indexOf(h) >= 0; }),
    'registro: Editar y Borrar reciben el regId íntegro desde data-reg');
})();

// Los ids del índice los puede editar cualquier miembro del centro: van en data-id, nunca
// dentro del JS de un onclick (el navegador deshace &#39; antes de compilar el manejador).
(function () {
  var MALO = "x');robo();//\"><i>", PUB = "p');robo();//", els = {};
  var document = { getElementById: function (id) { return els[id] = els[id] || {}; } };
  function svgUI() { return ''; }
  function areaTxt_(a) { return a; }
  eval(bloque(cli, 'function esc(s)'));
  eval(bloque(cli, 'function pintarDiversidad_()'));
  eval(bloque(cli, 'function pintarDivFicha_()'));
  var DIV_APARTADOS = [], divCache = { alumnos: [{ alumnoId: MALO, iniciales: 'A.', curso: '1', profesionales: [] }] };
  var divFichaAbierta = { alumnoId: MALO, nombre: 'A', iniciales: 'A.', curso: '1', creadoPor: 'c', puedoGestionar: true,
    profesionales: [], programaciones: [{ pubId: PUB, area: 'x', autor: 'y' }], apartados: {}, registro: [] };
  function decodifica(v) {
    return v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  }
  /** Compila y ejecuta, como el navegador, el onclick que llama a App[fn]: [ids recibidos, ¿código inyectado?]. */
  function pulsa(html, fn) {
    var recibidos = [], robado = false, App = {};
    App[fn] = function (id) { recibidos.push(id); };
    (html.match(/<[a-z]+ [^>]*>/g) || []).forEach(function (tag) {
      var clic = decodifica((/ onclick="([^"]*)"/.exec(tag) || [])[1] || '');
      if (clic.indexOf('App.' + fn + '(') < 0) return;
      var dato = / data-id="([^"]*)"/.exec(tag);
      new Function('App', 'robo', clic).call({ dataset: { id: dato ? decodifica(dato[1]) : undefined } }, App, function () { robado = true; });
    });
    return JSON.stringify([recibidos, robado]);
  }
  pintarDiversidad_();
  ok(pulsa(els['div-cuerpo'].innerHTML, 'divAbrir') === JSON.stringify([[MALO], false]), 'listado: un id manipulado llega como dato, no como código');
  pintarDivFicha_();
  ['divEditar', 'divBorrar'].forEach(function (fn) {
    ok(pulsa(els['div-acciones'].innerHTML, fn) === JSON.stringify([[MALO], false]), 'ficha, ' + fn + ': un id manipulado llega como dato, no como código');
  });
  ok(pulsa(els['div-cuerpo'].innerHTML, 'centroVerPrograma') === JSON.stringify([[PUB], false]), 'ficha: un pubId manipulado llega como dato, no como código');
})();

// ════════════════════════════════════════════════════════════════════
// 28. Ediciones optimistas: reintento ante fallos pasajeros, en orden y sin deshacer tarde
// ════════════════════════════════════════════════════════════════════
console.log('\n28. Ediciones optimistas con reintento');
(function () {
  var llamadas = [], timers = [];
  function sinRed_() { return false; }
  eval(bloque(cli, 'function esFalloRed_('));
  eval(bloque(cli, 'function esFalloPasajero_('));
  function setTimeout(f, ms) { timers.push({ f: f, ms: ms }); }
  function corre() { var t = timers.shift(); if (t) t.f(); return t; }
  function servidor_() {
    var c = {};
    var px = new Proxy({}, { get: function (_, fn) {
      if (fn === 'withSuccessHandler') return function (f) { c.ok = f; return px; };
      if (fn === 'withFailureHandler') return function (f) { c.ko = f; return px; };
      return function () { c.fn = fn; c.args = [].slice.call(arguments); llamadas.push(c); };
    } });
    return px;
  }
  var EDIT_ESPERAS_, edColas_;
  eval(cli.slice(cli.indexOf('  var EDIT_ESPERAS_ = '), cli.indexOf('  function editarConReintento_(')).replace(/var /g, ''));
  eval(bloque(cli, 'function editarConReintento_('));
  eval(bloque(cli, 'function edEnviar_('));
  eval(bloque(cli, 'function edRendirse_('));
  var PAS = { message: 'Servidor ocupado, reinténtalo' }, MAL = { message: 'Actividad no encontrada.' };
  // Pantalla: un valor; cada edición lo pone ya y su `fallo` lo devuelve al de antes.
  var pantalla, oks, kos;
  function ini(v) { pantalla = v; oks = []; kos = []; llamadas.length = 0; timers.length = 0; }
  function edita(v, opts) {
    var antes = pantalla; pantalla = v;
    editarConReintento_('k', 'editarActividad', [v], function () { oks.push(v); },
      function (m) { pantalla = antes; kos.push(v + ':' + m); }, opts);
  }
  ini('A'); edita('B');
  llamadas[0].ko(PAS); ok(llamadas.length === 1 && timers.length === 1 && !kos.length, 'fallo pasajero: no deshace, espera para reintentar');
  corre(); ok(llamadas.length === 2 && llamadas[1].args[0] === 'B', 'y reintenta lo mismo');
  llamadas[1].ko(PAS); corre(); llamadas[2].ok();
  ok(oks.join() === 'B' && !kos.length && pantalla === 'B' && !Object.keys(edColas_).length, 'a la tercera se guarda: nada se deshace ni se pierde');
  ok(timers.length === 0, '(sin reintentos pendientes)');

  ini('A'); edita('B');
  llamadas[0].ko(PAS); corre(); llamadas[1].ko(PAS); corre(); llamadas[2].ko(PAS); corre(); llamadas[3].ko(PAS);
  ok(llamadas.length === 4 && kos.length === 1 && pantalla === 'A', 'tras 3 reintentos fallidos, deshace y avisa (como antes)');
  ok(EDIT_ESPERAS_[0] < EDIT_ESPERAS_[1] && EDIT_ESPERAS_[1] < EDIT_ESPERAS_[2], 'espera creciente entre reintentos');

  ini('A'); edita('B'); llamadas[0].ko(MAL);
  ok(llamadas.length === 1 && !timers.length && kos.length === 1 && pantalla === 'A', 'un fallo de verdad (no pasajero) no se reintenta: deshace al momento');

  ini('A'); edita('B'); edita('C');
  ok(llamadas.length === 1, 'dos ediciones de lo mismo: la segunda espera a la primera (una en vuelo)');
  llamadas[0].ko(PAS); corre();
  ok(llamadas.length === 2 && llamadas[1].args[0] === 'C', 'con una edición posterior esperando no se reintenta la vieja: sale la nueva');
  llamadas[1].ok();
  ok(!kos.length && pantalla === 'C' && llamadas.length === 2, 'la nueva se guarda: no se deshace nada y la vieja ya no viaja (no puede pisarla)');

  ini('A'); edita('B'); edita('C');
  llamadas[0].ko(MAL); llamadas[1].ko(MAL);
  ok(pantalla === 'A' && kos.join() === 'C:Actividad no encontrada.,B:Actividad no encontrada.',
    'si fallan las dos, se deshacen de la más nueva a la más vieja: vuelve a lo último guardado');
  ini('A'); edita('B'); edita('C');
  llamadas[0].ok(); llamadas[1].ko(MAL);
  ok(pantalla === 'B' && kos.length === 1, 'si se guardó la primera y falla la segunda, vuelve a la primera (no a la de antes)');
  ini('A'); edita('B'); llamadas[0].ko(PAS); edita('C');
  ok(timers.length === 1 && llamadas.length === 1, 'una edición durante la espera del reintento espera también (no sale en paralelo)');
  corre(); llamadas[1].ok();
  ok(llamadas[1].args[0] === 'C' && pantalla === 'C' && !kos.length, 'y sale ella en vez del reintento viejo');

  // Parciales (carpetas): la primera se reintenta aunque haya otra esperando; si se rinde, se deshacen las dos.
  ini('A'); edita('B', { parcial: true }); edita('C', { parcial: true });
  llamadas[0].ko(PAS); corre();
  ok(llamadas.length === 2 && llamadas[1].args[0] === 'B', 'parcial: se reintenta la primera aunque haya otra esperando');
  llamadas[1].ko(MAL);
  ok(llamadas.length === 2 && pantalla === 'A' && kos.length === 2, 'parcial: si la primera no se guarda, la que esperaba (que la daba por hecha) se deshace sin enviarse');
  // vigente: si otra vía ha cambiado lo mismo, no se reintenta lo viejo.
  ini('A'); var vig = true; edita('B', { vigente: function () { return vig; } });
  llamadas[0].ko(PAS); vig = false; corre();
  ok(llamadas.length === 1 && kos.length === 1, 'si lo editado ya no está vigente, no se reintenta');
  ini('A'); edita('B'); editarConReintento_('otra', 'editarClase', ['x'], null, null);
  ok(llamadas.length === 2, 'claves distintas no se esperan entre sí');

  // Las seis ediciones optimistas usan el envoltorio.
  [['function persistirActividad_(', "'editarActividad'"], ['function guardarEdicionEval_(', "'editarEvaluacion'"],
   ['function guardarGrupo_(', "'editarClase'"], ['function aplicarCarpetas_(', "'guardarCarpetasUnidad'"],
   ['function guardarColsRapidasUI_(', "'guardarColsRapidas'"], ['function guardarRubrica_(', "'editarRubrica'"]].forEach(function (x) {
    ok(bloque(cli, x[0]).indexOf("editarConReintento_(") >= 0 && bloque(cli, x[0]).indexOf("llamarConFallo_(" + x[1]) < 0,
      x[1] + ' pasa por editarConReintento_');
  });
  ok(/abrirModalRubrica_\('Editar rúbrica'/.test(bloque(cli, 'function guardarRubrica_(')),
    'editar rúbrica: si al final falla, vuelve el editor con el borrador (como al crear)');
})();

// ════════════════════════════════════════════════════════════════════
console.log('\n29. servidor_: un fallo al LANZAR la llamada no deja el planificador «en vuelo»');
(function () {
  var planMut_ = 0, planVuelo_ = 0, servidorOk_ = 0;
  var PLAN_CON_REV_ = { editarSesion: 1 }, PLAN_SIN_REV_ = { crearSesion: 1 }, SATURADO_REINTENTOS_ = 3;
  function perfNow_() { return 0; }
  function esSaturado_() { return false; }
  function anotarRevPlanner_() {}
  function anotarLectura_() {}
  // google.script.run lanza de forma SÍNCRONA ante un argumento no serializable.
  var google = { script: { run: new Proxy({}, { get: function (_, k) {
    if (k === 'withFailureHandler' || k === 'withSuccessHandler') return function () { return google.script.run; };
    return function () { throw new Error('Failed due to illegal value in property: 0'); };
  } }) } };
  eval(bloque(cli, 'function servidor_(ok, ko)'));
  var kos = [], lanzo = false;
  try { servidor_().withFailureHandler(function (e) { kos.push(e.message); }).crearSesion({ f: function () {} }); }
  catch (e) { lanzo = true; }
  try { servidor_().withFailureHandler(function (e) { kos.push(e.message); }).editarSesion('s', { f: function () {} }); }
  catch (e) { lanzo = true; }
  ok(planVuelo_ === 0 && planMut_ === 2, 'una escritura del planificador que falla al lanzarse no deja planVuelo_ > 0 (' + planVuelo_ + ')');
  ok(!lanzo && kos.length === 2 && /illegal value/.test(kos[0]), '… y el fallo llega a su manejador (no se lanza a quien llama)');
  var sin = '';
  try { servidor_().getRejilla(function () {}); } catch (e) { sin = e.message; }
  ok(/illegal value/.test(sin), 'sin manejador de fallo, el error se lanza como antes');
})();

// ════════════════════════════════════════════════════════════════════
console.log('\n30. Saberes básicos: JSON de data/ y Curriculo.saberesDe / filtrarSaberes / infoSaberes');
(function () {
  var sab = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'saberes-primaria.json'), 'utf8'));
  var primaria = mapa.filter(function (c) { return /^\dº Primaria/.test(c.curso); }).map(function (c) { return c.codigo; });
  var sinSab = primaria.filter(function (c) { return !(sab.criterios[c] || []).length; });
  ok(!sinSab.length, 'todo criterio de Primaria del mapa tiene saberes (' + sinSab.slice(0, 5).join(', ') + ')');
  var rotos = [];
  Object.keys(sab.criterios).forEach(function (c) { sab.criterios[c].forEach(function (s) { if (!sab.saberes[s]) rotos.push(s); }); });
  ok(!rotos.length, 'cada saber de un criterio existe (' + rotos.slice(0, 5).join(', ') + ')');
  ok(Object.keys(sab.saberes).every(function (s) { return /^[A-Z]{2,4}\.\d{2}\.[A-Z](\.\d+)+$/.test(s) && sab.bloques[s.split('.').slice(0, 3).join('.')]; }),
    'códigos de saber bien formados y con su bloque');
  var cont = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'contenidos-primaria.json'), 'utf8')).contenidos, ids = {}, malC = [];
  Object.keys(cont).forEach(function (a) {
    cont[a].forEach(function (x) {
      if (ids[x.id] || x.id.indexOf('c:' + a + '.') !== 0 || !/^c:[A-Z0-9]{2,4}\.[a-z0-9-]{1,70}$/.test(x.id)) malC.push(x.id);
      ids[x.id] = 1;
      // Francés (5º-6º) parte del 1er ciclo de Inglés (Orden 30/5/2023): sus saberes son del ciclo 1.
      x.cursos.forEach(function (n) {
        if (!x.saberes.some(function (s) { return sab.saberes[s] && Number(s.split('.')[1]) === (a === 'FR2' ? 1 : Math.ceil(n / 2)); })) malC.push(x.id + ' (' + n + 'º)');
      });
    });
  });
  ok(!malC.length && Object.keys(ids).length > 1000, 'contenidos: ids únicos y válidos, y en cada curso algún saber de su ciclo (' + malC.slice(0, 5).join(', ') + ')');
  // Infantil (2º ciclo): todos sus criterios con saberes; contenidos con curso = ciclo 2 y sus edades.
  var sabI = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'saberes-infantil.json'), 'utf8'));
  var contI = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'contenidos-infantil.json'), 'utf8')).contenidos, malI = [];
  mapa.filter(function (c) { return c.curso === 'Infantil'; }).forEach(function (c) {
    if (!(sabI.criterios[c.codigo] || []).every(function (s) { return sabI.saberes[s]; }) || !(sabI.criterios[c.codigo] || []).length) malI.push(c.codigo);
  });
  Object.keys(contI).forEach(function (a) {
    contI[a].forEach(function (x) {
      if (ids[x.id] || x.id.indexOf('c:' + a + '.') !== 0 || JSON.stringify(x.cursos) !== '[2]' || !x.edades.length ||
        !x.saberes.length || !x.saberes.every(function (s) { return sabI.saberes[s] && s.indexOf(a + '.02.') === 0; })) malI.push(x.id);
      ids[x.id] = 1;
    });
  });
  ok(!malI.length, 'Infantil: criterios con saberes y contenidos bien enlazados (' + malI.slice(0, 5).join(', ') + ')');
  // Secundaria: criterios con «S:» (LCL.1.1.1 es 1º de Primaria y 1º de ESO); todos con saberes que existen.
  var sabS = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'saberes-secundaria.json'), 'utf8')), malS = [];
  JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'mapa-secundaria.json'), 'utf8')).forEach(function (c) {
    var l = sabS.criterios['S:' + c.codigo] || [];
    if (!l.length || !l.every(function (s) { return sabS.saberes[s]; })) malS.push(c.codigo);
  });
  ok(!malS.length, 'Secundaria: todos sus criterios con saberes (' + malS.slice(0, 5).join(', ') + ')');
  // Un contenido solo se ve si alguno de sus saberes va con un criterio de su área y curso.
  var invisibles = [];
  [[sab, 'contenidos-primaria.json'], [sabI, 'contenidos-infantil.json'], [sabS, 'contenidos-secundaria.json']].forEach(function (par) {
    var porAC = {};
    Object.keys(par[0].criterios).forEach(function (k) {
      var s = k.indexOf('S:') === 0, p = (s ? k.slice(2) : k).split('.'), clave = (s ? 'S:' : '') + p[0] + '.' + Number(p[1]);
      par[0].criterios[k].forEach(function (x) { (porAC[clave] = porAC[clave] || {})[x] = 1; });
    });
    var cs = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', par[1]), 'utf8')).contenidos;
    Object.keys(cs).forEach(function (a) {
      cs[a].forEach(function (x) {
        if (!x.cursos.every(function (n) { return x.saberes.some(function (s) { return (porAC[a + '.' + n] || {})[s]; }); })) invisibles.push(x.id);
      });
    });
  });
  ok(!invisibles.length, 'contenidos: todos visibles en todos sus cursos (' + invisibles.slice(0, 5).join(', ') + ')');
  // Curriculo con el JSON servido por un UrlFetchApp falso y una caché que cuenta lecturas.
  var cur = fs.readFileSync(path.join(RAIZ, 'Curriculo.gs'), 'utf8'), pedidas = 0;
  var cache = { get: function () { return null; }, getAll: function () { return {}; }, putAll: function () {}, removeAll: function () {} };
  var C = new Function('Instancia', 'CacheService', 'UrlFetchApp', cur + '\nreturn Curriculo;')(
    { mapas: function () { return []; }, saberes: function () { return ['https://x/saberes-primaria.json']; } },
    { getScriptCache: function () { return cache; } },
    { fetchAll: function (rs) { pedidas++; return rs.map(function () { return { getResponseCode: function () { return 200; }, getContentText: function () { return JSON.stringify(sab); } }; }); } });
  ok(C.etapa('1º ESO') === 'secundaria' && C.etapa('2º BACHILLERATO') === 'secundaria' && C.etapa('6º Primaria') === 'primaria' &&
    C.etapa('Infantil') === 'infantil' && C.etapa('Mixto') === '' && C.otraEtapa('6º Primaria', '1º ESO') &&
    !C.otraEtapa('5º Primaria', '6º Primaria') && !C.otraEtapa('Mixto', '1º ESO'),
    'etapa/otraEtapa: Primaria ↔ ESO son etapas distintas (sus códigos no se adaptan); Mixto, sin etapa');
  var r = C.saberesDe(['LCL.3.5.1', 'LCL.3.9.2', 'NOEXISTE.1']);
  ok(r.porCrit['LCL.3.5.1'].indexOf('LC.02.B.3.5') >= 0 && r.porCrit['LCL.3.9.2'].indexOf('LC.02.B.3.5') >= 0 && !r.porCrit['NOEXISTE.1'],
    'saberesDe: saberes de cada criterio (el desconocido, sin ellos)');
  var i = r.saberes['LC.02.B.3.5'];
  ok(i && /^Producción escrita/.test(i.t) && i.b === 'B. Comunicación' && i.g === 'Procesos', 'saberesDe: texto, bloque y sub-bloque');
  ok(JSON.stringify(C.filtrarSaberes(['LC.02.B.3.5', 'MA.02.A.3.1'], ['LCL.3.5.1'])) === '["LC.02.B.3.5"]' &&
    C.filtrarSaberes(['LC.02.B.3.5'], ['LCL.5.5.1']).length === 0, 'filtrarSaberes: solo los que casan con los criterios (otro ciclo, fuera)');
  ok(Object.keys(C.infoSaberes(['LC.02.B.3.5', 'XX.01.A.1'])).join() === 'LC.02.B.3.5' && pedidas === 1,
    'infoSaberes: los conocidos; el JSON se descarga una vez por ejecución');
  var C0 = new Function('Instancia', 'CacheService', 'UrlFetchApp', cur + '\nreturn Curriculo;')(
    { mapas: function () { return []; }, saberes: function () { return []; } }, { getScriptCache: function () { return cache; } }, {});
  ok(!Object.keys(C0.saberesDe(['LCL.3.5.1']).porCrit).length && C0.filtrarSaberes(['LC.02.B.3.5'], ['LCL.3.5.1']).length === 0,
    'sin saberes en la CCAA (o con mapa propio): vacío, sin descargar nada');
  var puestas = 0, cache2 = { get: function () { return null; }, getAll: function () { return {}; }, putAll: function () { puestas++; }, removeAll: function () {} };
  var Cf = new Function('Instancia', 'CacheService', 'UrlFetchApp', cur + '\nreturn Curriculo;')(
    { mapas: function () { return []; }, saberes: function () { return ['https://x/s.json']; } }, { getScriptCache: function () { return cache2; } },
    { fetchAll: function () { throw new Error('DNS'); } });
  ok(!Object.keys(Cf.saberesDe(['LCL.3.5.1']).porCrit).length && JSON.stringify(Cf.filtrarSaberes(['LC.02.B.3.5'], ['LCL.5.5.1'])) === '["LC.02.B.3.5"]' &&
    Cf.filtrarSaberes('x', []).length === 0 && puestas === 0,
    'descarga fallida: sin saberes, sin romper, sin cachear el fallo y sin perder los de una copia');
  // Contenidos típicos (otro JSON): los del área y cursos de los criterios, con sus saberes de esa clase.
  var conts = { contenidos: { LCL: [
    { id: 'c:LCL.la-tilde', t: 'La tilde', cursos: [3, 4, 5], saberes: ['LC.02.B.3.5', 'LC.03.B.3.5'] },
    { id: 'c:LCL.solo-6', t: 'Solo 6º', cursos: [6], saberes: ['LC.03.B.3.5'] }] } };
  var Cc = new Function('Instancia', 'CacheService', 'UrlFetchApp', cur + '\nreturn Curriculo;')(
    { mapas: function () { return []; }, saberes: function () { return ['https://x/saberes.json', 'https://x/contenidos.json']; } },
    { getScriptCache: function () { return cache; } },
    { fetchAll: function (rs) { return rs.map(function (r) { return { getResponseCode: function () { return 200; },
      getContentText: function () { return JSON.stringify(/contenidos/.test(r.url) ? conts : sab); } }; }); } });
  var pedidasS = [];
  var Cs = new Function('Instancia', 'CacheService', 'UrlFetchApp', cur + '\nreturn Curriculo;')(
    { mapas: function () { return []; }, saberes: function () { return ['https://x/saberes-primaria.json', 'https://x/saberes-secundaria.json']; } },
    { getScriptCache: function () { return cache; } },
    { fetchAll: function (rs) { return rs.map(function (r) { return { getResponseCode: function () { return 200; },
      getContentText: function () { pedidasS.push(r.url); return JSON.stringify(/secundaria/.test(r.url) ? sabS : sab); } }; }); } });
  var rp = Cs.saberesDe(['LCL.1.1.1']).porCrit['LCL.1.1.1'], rs = Cs.saberesDe(['S:LCL.1.1.1']).porCrit['LCL.1.1.1'];
  ok(rp && rs && rp[0].indexOf('LC.01.') === 0 && rs[0].indexOf('LCL.1.') === 0,
    'saberesDe: el mismo código, de Primaria o (con «S:») de ESO, da los saberes de su etapa');
  ok(pedidasS.length === 2 && /primaria/.test(pedidasS[0]) && /secundaria/.test(pedidasS[1]),
    'saberes: solo se descarga el JSON de la etapa pedida (' + pedidasS.join(' ') + ')');
  var rc = Cc.saberesDe(['LCL.3.5.1', 'LCL.3.9.2']);
  ok(JSON.stringify(rc.contenidos) === '{"c:LCL.la-tilde":{"t":"La tilde","s":["LC.02.B.3.5"]}}',
    'saberesDe: contenidos del área y curso, con los saberes de la clase (' + JSON.stringify(rc.contenidos) + ')');
  ok(JSON.stringify(Cc.filtrarSaberes(['c:LCL.la-tilde', 'c:LCL.solo-6', 'c:LCL.no-existe'], ['LCL.5.5.1'])) === '["c:LCL.la-tilde"]' &&
    Cc.infoSaberes(['c:LCL.la-tilde']).hasOwnProperty('c:LCL.la-tilde'), 'contenidos: se copian a otro curso si casan y tienen texto para el informe');
})();

console.log('\n31. Filas al final de una hoja (setValues no las crea)');
(function () {
  var datosSrc = fs.readFileSync(path.join(RAIZ, 'Datos.gs'), 'utf8');
  var filaFinal_ = eval('(' + bloque(datosSrc, 'function filaFinal_(').replace(/^function filaFinal_/, 'function') + ')');
  function hoja(ultima, max) {
    var h = { insertadas: [], getLastRow: function () { return ultima; }, getMaxRows: function () { return max; },
      insertRowsAfter: function (tras, n) { h.insertadas.push([tras, n]); max += n; } };
    return h;
  }
  var llena = hoja(999, 1000);
  ok(filaFinal_(llena, 5) === 1000 && JSON.stringify(llena.insertadas) === '[[1000,4]]', 'filaFinal_: sin sitio, añade las filas que faltan');
  var holgada = hoja(10, 1000);
  ok(filaFinal_(holgada, 5) === 11 && !holgada.insertadas.length, 'filaFinal_: con sitio, no toca la hoja');
  // Con el emulador de la maqueta, que modela getMaxRows como Sheets: llena hasta el
  // máximo, setValues fuera de la hoja falla y con filaFinal_ el bloque entra.
  var dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'filas-'));
  var gas = require('../tools/maqueta/gas.js')({ repo: RAIZ, db: path.join(dir, 'db.json'), global: function () { return {}; } });
  var sh = gas.globals.SpreadsheetApp.create('t').getSheets()[0], mil = [];
  for (var i = 0; i < 1000; i++) mil.push([i]);
  sh.getRange(1, 1, 1000, 1).setValues(mil);
  sh.deleteRows(1, 10); // deleteRows también quita sitio: 990 filas, todas con datos
  var fuera = '';
  try { sh.getRange(sh.getLastRow() + 1, 1, 3, 1); } catch (e) { fuera = e.message; }
  ok(sh.getMaxRows() === 990 && /outside the dimensions/.test(fuera), 'emulador: hoja llena, setValues al final falla como en Sheets');
  sh.getRange(filaFinal_(sh, 3), 1, 3, 1).setValues([['a'], ['b'], ['c']]);
  ok(sh.getLastRow() === 993 && sh.getMaxRows() === 993 && sh.getRange(993, 1).getValue() === 'c', 'emulador: con filaFinal_ el bloque se escribe al final');
})();

// ---------------------------------------------------------------------------
// API del conector de IA (MCP): el paquete generado con los módulos reales,
// ejecutado en un proyecto aparte sobre el emulador de la maqueta.
// ---------------------------------------------------------------------------
console.log('\n32. API del conector de IA (MCP): paquete generado, acciones y aislamiento');
require('../tools/mcp/prueba.js')(ok);

// Nombres e ids ajenos en el plano de clase y en «Reintentar».
console.log('\n33. Plano de clase y unidad: nombres e ids ajenos, escapados');
(function () {
  var malo = '<img src=x onerror=1>', t = {}, A = { a: { nom: malo }, b: { nom: malo } };
  var toast = new Function('$', 'esc', 'setTimeout', 'clearTimeout', 'var toastT;' + bloque(htm, 'function toast(txt, deshacer)') + ' return toast;')(
    function () { return t; }, escH, function () {}, function () {});
  toast('Separar de ' + malo, true);
  ok(t.innerHTML.indexOf('<img') < 0 && t.innerHTML.indexOf('data-a="undo"') > 0, 'aviso del plano: escapa el nombre y conserva «Deshacer»');
  var regla = new Function('A', 'esc', 'return ' + bloque(htm.slice(htm.indexOf('<div class="pq-caja reglas">')), 'function (x, i)'))(A, escH);
  ['sep', 'del'].forEach(function (tipo) {
    ok(regla({ ok: true, r: { t: tipo, a: 'a', b: 'b' } }, 0).indexOf('<img') < 0, 'regla «' + tipo + '» del plano: escapa los nombres');
  });
  ok(!/pista\.innerHTML/.test(htm), 'pista de arrastre: se escribe como texto');
  var cont = {};
  new Function('document', 'esc', bloque(htm, 'function errorRejillaUnidad_(') + ' return errorRejillaUnidad_;')(
    { getElementById: function () { return cont; } }, escH)("x');alert(1);//", 'Error');
  ok(/onclick="App\.reintentarUnidad\(this\.dataset\.id\)"/.test(cont.innerHTML) && cont.innerHTML.indexOf("x')") < 0,
    '«Reintentar»: el id de la URL va en data-id, no en el JS');
  function escH(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
})();

console.log('\n34. Centro: cargos y fichas firmados (varias cuentas)');
require('./centro-firma.js')(ok);
require('./centro-compartir.js')(ok);

console.log('\n35. Contador de uso');
require('./contador.js')(ok);

console.log('\n36. Página (montarPagina_)');
(function () {
  var cod = fs.readFileSync(path.join(RAIZ, 'Code.gs'), 'utf8'), ui = fs.readFileSync(path.join(RAIZ, 'ui.html'), 'utf8');
  var montar = new Function(/function montarPagina_[\s\S]*?\n\}/.exec(cod)[0] + '\nreturn montarPagina_;')();
  var doGet = /function doGet[\s\S]*?\n\}/.exec(cod)[0];
  var marcas = ui.match(/\{\{#?\w+\}\}/g).map(function (m) { return m.replace(/\W/g, ''); });
  var faltan = marcas.filter(function (k) { return !new RegExp('\\bt\\.' + k + ' =|\\b' + k + ': ').test(doGet); });
  ok(!faltan.length, 'doGet da valor a todas las marcas de ui.html' + (faltan.length ? ' (faltan: ' + faltan.join(', ') + ')' : ''));
  ok(ui.indexOf('<?') < 0, 'ui.html no usa plantillas de Apps Script (<? ?>)');
  ok(montar('{{a}}|{{#s}}x{{/s}}{{#n}}y{{/n}}|{{f}}', { a: "$& {{f}}", s: true, n: false, f: function () { return 7; } }) === '$& {{f}}|x|7',
    'inserta los valores tal cual, sin mirarlos otra vez, y respeta los bloques');
  [['cliente.html', 'script'], ['estilos.html', 'style'], ['estilos-impresion.html', 'style']].forEach(function (x) {
    var t = fs.readFileSync(path.join(RAIZ, x[0]), 'utf8');
    ok(t.indexOf('<' + x[1] + '>\n') === 0 && t.split('</' + x[1]).length === 2, x[0] + ' es una sola etiqueta <' + x[1] + '> (se publica sin ella)');
  });
  var error = ''; try { montar('{{z}}', {}); } catch (e) { error = e.message; }
  ok(/z/.test(error), 'una marca sin valor da error');
})();

// ════════════════════════════════════════════════════════════════════
// 37. Planificador: variantes de una sesión (cuentan como una en su unidad)
// ════════════════════════════════════════════════════════════════════
console.log('37. Variantes de sesión (orden y número en la unidad)');
eval(bloque(htm, 'function primeraFecha_('));
eval(bloque(htm, 'function ordenarSesUnidad_('));
eval(bloque(htm, 'function famSes_('));
eval(bloque(htm, 'function numSesUnidad_('));
(function () {
  var A = 'eA', B = 'eB';
  var raiz = { sesionId: 's1', orden: 1, asignaciones: [{ evalId: A, fecha: '2027-01-12' }] };
  var otra = { sesionId: 's2', orden: 2, asignaciones: [{ evalId: A, fecha: '2027-01-13' }, { evalId: B, fecha: '2027-01-12' }] };
  var vari = { sesionId: 's3', orden: 3, variante: 's1', asignaciones: [{ evalId: B, fecha: '2027-01-14' }] };
  var evento = { sesionId: 's4', orden: 4, tipo: 'evento', variante: 's1', asignaciones: [] };
  var ses = [otra, vari, raiz, evento];
  ordenarSesUnidad_(ses);
  ok(ses.map(function (s) { return s.sesionId; }).join() === 's1,s3,s2,s4', 'la variante va junto a su raíz (' + ses.map(function (s) { return s.sesionId; }).join() + ')');
  var n = numSesUnidad_(ses);
  ok(n.s1 === 1 && n.s3 === 1 && n.s2 === 2 && n.s4 === 3, 'raíz y variante comparten número; un evento no es variante');
  var a = { sesionId: 'a', orden: 0, asignaciones: [] }, b = { sesionId: 'b', orden: 0, asignaciones: [] };
  var av = { sesionId: 'av', orden: 0, variante: 'a', asignaciones: [] };
  var l = [b, av, a]; ordenarSesUnidad_(l);
  var nl = numSesUnidad_(l);
  ok(nl.a === nl.av && nl.b !== nl.a && Math.max(nl.a, nl.b) === 2, 'empate de fecha y orden: las familias no se mezclan');
})();

if (fallos) {
  console.error('✗ ' + fallos + ' de ' + pruebas + ' comprobaciones han fallado.');
  process.exit(1);
}
console.log('✓ ' + pruebas + ' comprobaciones, todas bien.');
