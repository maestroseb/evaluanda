// Guardado en el servidor (sin servidor ni Playwright): node pruebas/guardado-servidor.js [db.json]
// Trabaja sobre COPIAS de la base (db.json de la maqueta; si no existe, la de ejemplo), cada
// «ejecución» en un contexto nuevo, como Apps Script, y con reloj e ids deterministas para
// poder comparar hojas enteras entre dos «mundos».
//  1) conRevPlanner: misma respuesta y misma hoja que la función de siempre, y {rev, prev}
//     correctos (sin revisión si el guardado recoloca otras sesiones).
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os');
var REPO = process.env.REPO || path.resolve(__dirname, '..', '..', '..');
var DB = path.resolve(process.argv[2] || path.join(__dirname, '..', 'db.json'));
var TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'guardado-'));
var crearGas = require('../gas');

function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }

var SCRIPTS = fs.readdirSync(REPO).filter(function (f) { return /\.gs$/.test(f); }).sort().map(function (f) {
  return new vm.Script(fs.readFileSync(path.join(REPO, f), 'utf8'), { filename: f });
});
var RELOJ = Date.parse('2026-11-17T10:00:00Z');
class RelojDate extends Date {
  constructor() { if (arguments.length) super(...arguments); else super(RELOJ); }
  static now() { return RELOJ; }
  static [Symbol.hasInstance](x) { return x instanceof Date; }
}
if (!fs.existsSync(DB)) {
  var g0 = crearGas({ repo: REPO, db: DB, global: function () { return c0; } });
  var c0 = vm.createContext(Object.assign({}, g0.globals));
  SCRIPTS.forEach(function (s) { s.runInContext(c0); });
  c0.crearDatosEjemplo();
  g0.guardar();
}

var nMundo = 0;
/** Un «mundo»: copia de la base con su propio emulador y sus propios ids (deterministas). */
function mundo(base, scripts, semilla) {
  var file = path.join(TMP, 'db-' + (nMundo++) + '.json');
  fs.copyFileSync(base || DB, file);
  var ctxRef = null, uuid = semilla || 0;
  var gas = crearGas({ repo: REPO, db: file, global: function () { return ctxRef; } });
  gas.globals.Utilities.getUuid = function () { return String(++uuid).padStart(8, '0') + '-0000'; };
  var M = {
    gas: gas, file: file,
    /** Una ejecución: contexto nuevo. `retocar(ctx)` antes de ejecutar (fallos inyectados…). */
    ejecutar: function (fn, retocar) {
      var ctx = vm.createContext(Object.assign({}, gas.globals, { Date: RelojDate }));
      (scripts || SCRIPTS).forEach(function (s) { s.runInContext(ctx); });
      ctxRef = ctx;
      if (retocar) retocar(ctx);
      try { return { r: fn(ctx) }; } catch (e) { return { error: String(e && e.message || e) }; }
    },
    ss: function () { return gas.datos.ss[gas.datos.props.user.cuadernoId]; },
    hoja: function (n) { return JSON.stringify((M.ss().sheets.filter(function (s) { return s.name === n; })[0] || {}).data); },
    todo: function () { return JSON.stringify(M.ss().sheets); }
  };
  return M;
}
function clon(x) { return JSON.parse(JSON.stringify(x)); }

// Base con el cuaderno ya creado (arrancar una vez) y unas sesiones de partida.
var base = mundo();
base.ejecutar(function (c) { return c.getEstadoInicial(); });
var EST = base.ejecutar(function (c) { return c.getEstadoInicial(); }).r;
var EV = EST.evaluaciones.map(function (e) { return e.evalId; });
var CURSO = (EST.cursos && EST.cursos.activo) || '2026-2027';
base.gas.guardar();
var BASE_DB = path.join(TMP, 'base.json');
fs.copyFileSync(base.file, BASE_DB);

/** Lunes 2026-11-23 y siguientes días lectivos. */
function lectivos(n, desde) {
  var d = new Date(Date.UTC(2026, 10, desde || 23)), out = [];
  while (out.length < n) { var w = d.getUTCDay(); if (w > 0 && w < 6) out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}

// ═════════════════ 1) conRevPlanner ═════════════════
(function () {
  var A = mundo(BASE_DB), B = mundo(BASE_DB);
  var dias = lectivos(4);
  var pay = dias.map(function (f, i) {
    return { titulo: 'S' + i, tipo: 'clase', criterios: [], asignaciones: [{ evalId: EV[0], fecha: f, estado: 'pendiente' }] };
  });
  [A, B].forEach(function (M) { M.ejecutar(function (c) { return c.crearSesiones(pay, CURSO); }); });
  var ses = A.ejecutar(function (c) { return c.listarSesiones(); }).r;
  var casos = [
    ['editarSesion', [ses[0].sesionId, Object.assign(clon(ses[0]), { titulo: 'Cambiada' }), clon(ses[0])]],
    ['moverSesion', [ses[1].sesionId, EV[0], EV[0], dias[2], CURSO]],
    ['desplazarSesion', [ses[3].sesionId, 1, CURSO, null]],
    ['intercambiarSesiones', [ses[0].sesionId, ses[3].sesionId, EV[0]]],
    ['duplicarSesion', [ses[2].sesionId, '']],
    ['eliminarSesion', [ses[1].sesionId]]
  ];
  var bien = true, revBien = true;
  casos.forEach(function (k) {
    var rev0 = A.ejecutar(function (c) { return c.revPlanner(); }).r;
    var a = A.ejecutar(function (c) { return c[k[0]].apply(null, clon(k[1])); });
    var b = B.ejecutar(function (c) { return c.conRevPlanner(k[0], clon(k[1])); });
    if (JSON.stringify(a.r) !== JSON.stringify(b.r && b.r.r) || A.hoja('_planner') !== B.hoja('_planner')) {
      bien = false; console.log('   distinto: ' + k[0]);
    }
    if (!(b.r.prev === rev0 && b.r.rev === rev0 + 1)) { revBien = false; console.log('   rev: ' + k[0] + ' ' + JSON.stringify([rev0, b.r.prev, b.r.rev])); }
  });
  ok(bien, 'conRevPlanner: misma respuesta (r) y misma hoja que la función de siempre (' + casos.length + ' escrituras)');
  ok(revBien, 'conRevPlanner: prev = la revisión de antes y rev = la nueva');
  ok(/no admitida/.test(B.ejecutar(function (c) { return c.conRevPlanner('getPlannerDatos', [['sesiones']]); }).error || ''),
    'conRevPlanner rechaza funciones fuera de su lista');
  // Un evento que bloquea el día empuja la sesión de ese día: sin revisión.
  var ev = B.ejecutar(function (c) {
    return c.crearSesion({ titulo: 'Salida', tipo: 'evento', criterios: [], asignaciones: [{ evalId: '', fecha: dias[0], estado: 'pendiente' }] }, CURSO);
  }).r;
  var r = B.ejecutar(function (c) {
    return c.conRevPlanner('editarSesion', [ev.sesionId, Object.assign(clon(ev), { asignaciones: [{ evalId: '', fecha: dias[0], estado: 'pendiente', bloquea: true }] }), clon(ev)]);
  }).r;
  ok(r.r.sesionId === ev.sesionId && r.rev == null && r.prev == null, 'un guardado que recoloca otras sesiones no devuelve revisión');
})();

// ═════════════════ 2) crear sesiones: una lectura y una escritura, mismo resultado ═════════════════
// Referencia: el Planner.gs de antes de este cambio (REF, por defecto el commit 4be92b2), que
// releía la hoja por cada asignación de cada sesión creada.
var REF = process.env.REF || '4be92b2';
// Campos que la sesión devuelve desde después de REF (v54: fechasPerdidas). La
// versión de referencia no los conoce: se comparan las respuestas sin ellos.
function igualSinNuevos_(a, b) {
  var sin = function (k, v) { return k === 'fechasPerdidas' ? undefined : v; };
  return JSON.stringify(a, sin) === JSON.stringify(b, sin);
}
var SCRIPTS_REF = null;
try {
  var plannerRef = process.env.PLANNER_REF_FILE ? fs.readFileSync(process.env.PLANNER_REF_FILE, 'utf8') : require('child_process').execSync('git show ' + REF + ':Planner.gs', { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  SCRIPTS_REF = fs.readdirSync(REPO).filter(function (f) { return /\.gs$/.test(f); }).sort().map(function (f) {
    return new vm.Script(f === 'Planner.gs' ? plannerRef : fs.readFileSync(path.join(REPO, f), 'utf8'), { filename: f });
  });
} catch (e) { console.log('  (sin ' + REF + ' en git: no se compara con la versión anterior)'); }

/** Envuelve el cuaderno para contar lecturas y escrituras de celdas. */
function contador(ctx) {
  var n = { leer: 0, escribir: 0 }, orig = ctx.abrirCuaderno_;
  function rango(r) {
    return new Proxy(r, { get: function (t, k) {
      if (k === 'getValues' || k === 'getValue' || k === 'getDisplayValues') n.leer++;
      if (k === 'setValues' || k === 'setValue') n.escribir++;
      return t[k];
    } });
  }
  function hoja(h) {
    return h && new Proxy(h, { get: function (t, k) {
      if (k === 'getRange' || k === 'getDataRange') return function () { return rango(t[k].apply(t, arguments)); };
      if (k === 'appendRow') n.escribir++;
      return t[k];
    } });
  }
  ctx.abrirCuaderno_ = function () {
    var ss = orig.apply(null, arguments);
    return new Proxy(ss, { get: function (t, k) {
      if (k === 'getSheetByName') return function (x) { return hoja(t.getSheetByName(x)); };
      return t[k];
    } });
  };
  return n;
}

(function () {
  if (!SCRIPTS_REF) return;
  // Escenario: festivos, una clase partida (dos tramos el lunes), sesiones ya puestas que
  // hay que empujar, un evento que bloquea un día y otra clase sin horario.
  var P = mundo(BASE_DB);
  var dias = lectivos(40);
  if (EV.length < 2) {
    P.ejecutar(function (c) {
      var g = c.crearClase({ nombre: 'Grupo B', curso: '1º ESO', alumnos: [] });
      return c.crearEvaluacion({ claseId: g.claseId, area: 'Matemáticas', cursoAcademico: CURSO });
    });
    EV = P.ejecutar(function (c) { return c.getEstadoInicial(); }).r.evaluaciones.map(function (e) { return e.evalId; });
  }
  ok(EV.length >= 2, '(escenario con ' + EV.length + ' clases)');
  P.ejecutar(function (c) {
    c.guardarCalendario({ inicio: '2026-09-01', fin: '2027-06-30', festivos: [{ desde: dias[3], hasta: dias[4], nombre: 'Puente' }, { desde: '2026-12-08', nombre: 'Inmaculada' }] });
    var h = {}; h[EV[0]] = [{ dia: 0, hora: '09:00' }, { dia: 0, hora: '10:00' }, { dia: 2, hora: '09:00' }, { dia: 3, hora: '12:00' }];
    c.guardarHorarios(h);
    c.crearSesiones(dias.slice(0, 12).map(function (f, i) {
      return { titulo: 'Previa ' + i, tipo: 'clase', criterios: [], asignaciones: [{ evalId: EV[i % 2], fecha: f, estado: 'pendiente', observaciones: 'obs ' + i }] };
    }), CURSO);
    c.crearSesion({ titulo: 'Salida', tipo: 'evento', criterios: [], asignaciones: [{ evalId: '', fecha: dias[9], estado: 'pendiente', bloquea: true, hora: '09:00' }] }, CURSO);
  });
  P.gas.guardar();
  var BASE2 = path.join(TMP, 'base-planner.json');
  fs.copyFileSync(P.file, BASE2);

  // 40 sesiones: muchas en días ya ocupados, en festivos, a dos clases, sin clase, eventos…
  var lote = [];
  for (var i = 0; i < 40; i++) {
    var asig = [];
    if (i % 5 !== 4) asig.push({ evalId: EV[0], fecha: dias[i % 7], estado: 'pendiente' });
    if (i % 3 === 0 && EV[1]) asig.push({ evalId: EV[1], fecha: dias[(i + 2) % 9], estado: 'pendiente', observaciones: 'x' });
    lote.push(i % 13 === 12
      ? { titulo: 'Evento ' + i, tipo: 'evento', criterios: [], asignaciones: [{ evalId: '', fecha: dias[i % 10], estado: 'pendiente', hora: '11:00' }] }
      : { titulo: 'Nueva ' + i, tipo: 'clase', descripcion: '<p>d' + i + '</p>', criterios: [], asignaciones: asig });
  }
  var una = { titulo: 'Suelta', tipo: 'clase', criterios: [], asignaciones: [{ evalId: EV[0], fecha: dias[2], estado: 'pendiente' }].concat(EV[1] ? [{ evalId: EV[1], fecha: dias[9], estado: 'pendiente' }] : []) };
  [[0, ' (ids que chocan con los de la base)'], [5000, '']].forEach(function (caso) { probar(caso[0], caso[1]); });
  function probar(semilla, nota) {
  var VIEJO = mundo(BASE2, SCRIPTS_REF, semilla), NUEVO = mundo(BASE2, null, semilla);
  var cv = {}, cn = {};
  if (semilla === 0) ok(VIEJO.ejecutar(function (c) { return c.crearSesiones(clon(lote.slice(0, 3)), CURSO); }) && (function () {
    var ids = JSON.parse(VIEJO.hoja('_planner')).slice(1).map(function (f) { return f[0]; });
    VIEJO = mundo(BASE2, SCRIPTS_REF, semilla);
    return ids.length !== new Set(ids).size;
  })(), '(con semilla 0 los ids nuevos repiten los de la base: caso extremo de ids duplicados)');
  var rv = VIEJO.ejecutar(function (c) { cv = contador(c); return c.crearSesiones(clon(lote), CURSO); });
  var rn = NUEVO.ejecutar(function (c) { cn = contador(c); return c.crearSesiones(clon(lote), CURSO); });
  ok(!rv.error && !rn.error && JSON.stringify(rv.r) === JSON.stringify(rn.r), 'crearSesiones (40, con festivos y empujes): misma respuesta' + nota);
  ok(VIEJO.hoja('_planner') === NUEVO.hoja('_planner'), 'crearSesiones: la hoja _planner queda idéntica a la de antes' + nota);
  ok(VIEJO.todo() === NUEVO.todo(), 'crearSesiones: el cuaderno entero queda idéntico' + nota);
  var movidas = JSON.parse(NUEVO.hoja('_planner')).filter(function (f) { return /^Previa/.test(f[1]); })
    .filter(function (f, i) { return f[4].indexOf(dias[i]) < 0; }).length;
  ok(movidas > 0, '(el escenario empuja sesiones que ya estaban: ' + movidas + ')');
  console.log('  lecturas/escrituras de celdas al crear 40 sesiones: antes ' + cv.leer + '/' + cv.escribir + ', ahora ' + cn.leer + '/' + cn.escribir);
  ok(cn.leer < cv.leer / 10 && cn.escribir <= cv.escribir, 'crearSesiones lee la hoja muchas menos veces (' + cv.leer + ' → ' + cn.leer + ')');

  rv = VIEJO.ejecutar(function (c) { cv = contador(c); return c.crearSesion(clon(una), CURSO); });
  rn = NUEVO.ejecutar(function (c) { cn = contador(c); return c.crearSesion(clon(una), CURSO); });
  ok(!rv.error && igualSinNuevos_(rv.r, rn.r) && VIEJO.todo() === NUEVO.todo(),
    'crearSesion (dos clases, día lleno): misma respuesta y mismo cuaderno (lecturas ' + cv.leer + ' → ' + cn.leer + ')');
  // Y lo que sigue (mover, duplicar) también igual sobre lo creado.
  var ids = JSON.parse(NUEVO.hoja('_planner')).slice(1).map(function (f) { return f[0]; });
  rv = VIEJO.ejecutar(function (c) { return [c.moverSesion(ids[3], EV[0], EV[0], dias[5], CURSO).length, c.duplicarSesion(ids[20], dias[1])]; });
  rn = NUEVO.ejecutar(function (c) { return [c.moverSesion(ids[3], EV[0], EV[0], dias[5], CURSO).length, c.duplicarSesion(ids[20], dias[1])]; });
  ok(igualSinNuevos_(rv.r, rn.r) && VIEJO.todo() === NUEVO.todo(), 'mover y duplicar después: mismo resultado' + nota);
  }
})();

// ═════════════════ 3) Papelera: restaurar es idempotente ═════════════════
function scriptsRef(ficheros) {
  try {
    var ref = {};
    ficheros.forEach(function (f) {
      ref[f] = require('child_process').execSync('git show ' + REF + ':' + f, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    });
    return fs.readdirSync(REPO).filter(function (f) { return /\.gs$/.test(f); }).sort().map(function (f) {
      return new vm.Script(ref[f] != null ? ref[f] : fs.readFileSync(path.join(REPO, f), 'utf8'), { filename: f });
    });
  } catch (e) { return null; }
}

(function () {
  var P = mundo(BASE_DB, null, 3000);
  var datos = P.ejecutar(function (c) {
    var est = c.getEstadoInicial(), ev0 = est.evaluaciones[0].evalId;
    var g = c.crearClase({ nombre: 'Grupo P', curso: '2º ESO', alumnos: [] });
    var ev1 = c.crearEvaluacion({ claseId: g.claseId, area: 'Música', cursoAcademico: CURSO }).evalId;
    var uid = c.getEvaluacionCompleta(ev0).unidades[0].unidadId, rej = c.getRejilla(uid);
    var a1 = rej.actividades[0].actividadId, al = rej.alumnos[0].alumnoId || rej.alumnos[0].id;
    c.setComentarioCelda(uid, a1, al, 'Comentario de prueba');
    var u2 = c.clonarUnidad(uid).unidadId, a2 = c.getRejilla(u2).actividades[0].actividadId;
    var n = {}; n[a2] = {}; n[a2][al] = 7;
    c.guardarNotasUnidad(u2, n, {});
    c.setComentarioCelda(u2, a2, al, 'Otro comentario');
    var d = lectivos(3);
    var s1 = c.crearSesion({ titulo: 'Con dos clases', tipo: 'clase', criterios: [], asignaciones: [{ evalId: ev0, fecha: d[0], estado: 'pendiente' }, { evalId: ev1, fecha: d[1], estado: 'pendiente' }] }, CURSO);
    var s2 = c.crearSesion({ titulo: 'Para borrar', tipo: 'clase', criterios: [], asignaciones: [{ evalId: ev0, fecha: d[2], estado: 'pendiente' }] }, CURSO);
    c.eliminarActividad(a1);
    c.eliminarUnidad(u2);
    c.eliminarSesion(s2.sesionId);
    c.eliminarEvaluacion(ev1);
    return { notas: Object.keys(c.getRejilla(uid).items || {}).length, s1: s1.sesionId };
  });
  ok(!datos.error, '(escenario de papelera: actividad con notas y comentario, unidad, sesión y clase con asignaciones)' + (datos.error ? ' ' + datos.error : ''));
  P.gas.guardar();
  var BASE3 = path.join(TMP, 'base-papelera.json');
  fs.copyFileSync(P.file, BASE3);
  var entradas = mundo(BASE3).ejecutar(function (c) { return c.listarPapelera(); }).r || [];
  var tipos = entradas.map(function (e) { return e.tipo; }).sort().join(',');
  ok(/actividad/.test(tipos) && /unidad/.test(tipos) && /sesion/.test(tipos) && /clase/.test(tipos), '(entradas: ' + tipos + ')');

  var REFP = scriptsRef(['Papelera.gs', 'Notas.gs', 'Comentarios.gs']);
  var restaurar = function (pid) { return function (c) { return c.restaurarPapelera(pid); }; };
  // Puntos de fallo: antes o después de cada escritura de la restauración (y a mitad del borrado de entradas).
  var PUNTOS = [['Datos', 'anexarBloques_'], ['Notas', 'reponerVarias_'], ['Comentarios', 'reponerVarias_'], ['Planner', 'reponerAsigs_'], ['Datos', 'borrarFilas_']];
  function inyectar(punto, k, cuando) {
    return function (ctx) {
      var obj = ctx[punto[0]], orig = obj[punto[1]], n = 0;
      obj[punto[1]] = function () {
        if (++n !== k) return orig.apply(obj, arguments);
        if (cuando === 'antes') throw new Error('fallo inyectado');
        if (punto[1] === 'borrarFilas_' && arguments[1].length > 1) orig.call(obj, arguments[0], arguments[1].slice(0, 1)); // borra solo una
        else orig.apply(obj, arguments);
        throw new Error('fallo inyectado');
      };
    };
  }
  var casos = 0, malos = [], iguales = true, viejoDuplica = false;
  entradas.forEach(function (e) {
    var A = mundo(BASE3), ra = A.ejecutar(restaurar(e.papeleraId));
    if (ra.error) { malos.push(e.tipo + ': ' + ra.error); return; }
    if (REFP) { // sin fallos, lo mismo que la versión de antes
      var V = mundo(BASE3, REFP);
      V.ejecutar(restaurar(e.papeleraId));
      if (V.todo() !== A.todo()) { iguales = false; console.log('   distinto sin fallo: ' + e.tipo); }
    }
    var hechos = 0;
    PUNTOS.forEach(function (p) {
      for (var k = 1; k <= 6; k++) ['antes', 'despues'].forEach(function (cuando) {
        var B = mundo(BASE3), r1 = B.ejecutar(restaurar(e.papeleraId), inyectar(p, k, cuando));
        if (!r1.error) return; // ese punto no se alcanza (o no hay k-ésima llamada)
        hechos++; casos++;
        B.ejecutar(restaurar(e.papeleraId)); // el reintento (puede decir «no encontrado» si ya se borró la entrada)
        B.ejecutar(restaurar(e.papeleraId)); // y otro más, por si acaso
        if (B.todo() !== A.todo()) malos.push(e.tipo + ' fallo en ' + p.join('.') + ' #' + k + ' ' + cuando);
        if (REFP && !viejoDuplica && p[1] === 'anexarBloques_' && cuando === 'despues') {
          var W = mundo(BASE3, REFP);
          W.ejecutar(restaurar(e.papeleraId), inyectar(p, k, cuando));
          W.ejecutar(restaurar(e.papeleraId));
          if (W.todo() !== A.todo()) viejoDuplica = true;
        }
      });
    });
    if (!hechos) malos.push(e.tipo + ': ningún punto de fallo alcanzado');
  });
  ok(iguales, 'restaurar sin fallos deja el cuaderno igual que la versión de antes (' + entradas.length + ' entradas)');
  ok(!malos.length, 'fallo inyectado a mitad + reintento: cuaderno idéntico al de una restauración sin fallo, sin duplicados (' + casos + ' casos)' +
    (malos.length ? '\n   ' + malos.join('\n   ') : ''));
  if (REFP) ok(viejoDuplica, '(con la versión de antes, el mismo reintento sí dejaba el cuaderno distinto: la prueba lo detecta)');

  // Restaurar una sesión (o una clase con asignaciones del planificador) sube la
  // revisión del planificador, como borrarla: los otros dispositivos la traen.
  var revOk = entradas.every(function (e) {
    var R = mundo(BASE3), rev = function (c) { return c.revPlanner(); };
    var r0 = R.ejecutar(rev).r;
    R.ejecutar(restaurar(e.papeleraId));
    var sube = R.ejecutar(rev).r > r0, debe = e.tipo === 'sesion' || e.tipo === 'clase';
    if (sube !== debe) console.log('   revisión del planificador mal al restaurar: ' + e.tipo);
    return sube === debe;
  });
  ok(revOk, 'restaurar una sesión o una clase con asignaciones sube la revisión del planificador (y lo demás no)');

  // Reintento tras haber tocado lo ya repuesto: lo nuevo no se pisa.
  var act = entradas.filter(function (e) { return e.tipo === 'actividad'; })[0];
  var C = mundo(BASE3);
  C.ejecutar(restaurar(act.papeleraId), inyectar(['Comentarios', 'reponerVarias_'], 1, 'antes')); // fila y notas repuestas; comentarios no
  var info = C.ejecutar(function (c) {
    var uid = c.getEvaluacionCompleta(c.getEstadoInicial().evaluaciones[0].evalId).unidades[0].unidadId, rej = c.getRejilla(uid);
    var aid = act.m.e, al = Object.keys((rej.items || {})[aid] || {})[0] || (rej.alumnos[0].alumnoId || rej.alumnos[0].id);
    var n = {}; n[aid] = {}; n[aid][al] = 9.5;
    c.guardarNotasUnidad(uid, n, {});
    return { uid: uid, aid: aid, al: al };
  }).r;
  C.ejecutar(restaurar(act.papeleraId));
  var rej = C.ejecutar(function (c) { return c.getRejilla(info.uid); }).r;
  var nAct = rej.actividades.filter(function (a) { return a.actividadId === info.aid; }).length;
  ok(nAct === 1 && rej.items[info.aid][info.al] === 9.5,
    'reintento tras poner una nota en la actividad ya repuesta: una sola columna y la nota nueva se conserva');

  // Reintento tras EDITAR lo ya repuesto (la fila deja de ser idéntica a la de la
  // foto): ni actividad ni bloque de notas con el id repetido, y la edición se queda.
  var renombrar = function (c, uid, aid, nombre) {
    var a = c.getRejilla(uid).actividades.filter(function (x) { return x.actividadId === aid; })[0];
    c.editarActividad(aid, Object.assign({}, a, { nombre: nombre }));
  };
  var idsRepetidos = function (M, hoja) {
    var data = JSON.parse(M.hoja(hoja) || '[]').slice(1), visto = {}, rep = [];
    data.forEach(function (f) { if (f[0] && visto[f[0]]) rep.push(f[0]); visto[f[0]] = 1; });
    return rep;
  };
  // a) Actividad: se repone su fila y falla antes de las notas; se renombra; reintento.
  var D = mundo(BASE3), uidA = info.uid;
  D.ejecutar(restaurar(act.papeleraId), inyectar(['Notas', 'reponerVarias_'], 1, 'antes'));
  D.ejecutar(function (c) { renombrar(c, uidA, act.m.e, 'Renombrada tras fallo'); });
  D.ejecutar(restaurar(act.papeleraId));
  var actsD = D.ejecutar(function (c) { return c.getRejilla(uidA).actividades; }).r.filter(function (a) { return a.actividadId === act.m.e; });
  var okA = actsD.length === 1 && actsD[0].nombre === 'Renombrada tras fallo' && !idsRepetidos(D, '_actividades').length;
  // b) Unidad: todo repuesto y falla al sacar la entrada de la papelera; se pone una
  //    nota y se renombra una actividad de la unidad; reintento.
  var uni = entradas.filter(function (e) { return e.tipo === 'unidad'; })[0];
  var E = mundo(BASE3);
  E.ejecutar(restaurar(uni.papeleraId), inyectar(['Datos', 'borrarFilas_'], 1, 'antes'));
  var infoU = E.ejecutar(function (c) {
    var rej = c.getRejilla(uni.m.e), aid = rej.actividades[0].actividadId, al = rej.alumnos[0].alumnoId || rej.alumnos[0].id;
    var n = {}; n[aid] = {}; n[aid][al] = 3.25;
    c.guardarNotasUnidad(uni.m.e, n, {});
    renombrar(c, uni.m.e, aid, 'Editada tras fallo');
    return { aid: aid, al: al };
  }).r;
  E.ejecutar(restaurar(uni.papeleraId));
  var rejE = E.ejecutar(function (c) { return c.getRejilla(uni.m.e); }).r;
  var aE = rejE.actividades.filter(function (a) { return a.actividadId === infoU.aid; });
  var repE = ['_unidades', '_actividades', '_notas', '_comentarios'].map(function (h) { return idsRepetidos(E, h); })
    .reduce(function (x, y) { return x.concat(y); }, []);
  var okU = aE.length === 1 && aE[0].nombre === 'Editada tras fallo' && rejE.items[infoU.aid][infoU.al] === 3.25 && !repE.length;
  ok(okA && okU, 'reintento tras editar lo ya repuesto (actividad renombrada; nota y actividad de la unidad): sin ids repetidos y la edición se conserva' +
    (okA ? '' : ' [actividad: ' + JSON.stringify(actsD.map(function (a) { return a.nombre; })) + ']') +
    (okU ? '' : ' [unidad: repetidos ' + repE.join(',') + ', ' + JSON.stringify(aE.map(function (a) { return a.nombre; })) + ', nota ' + (rejE.items[infoU.aid] || {})[infoU.al] + ']'));
})();

// ═════════════════ 4) Papelera: escritura tardía en una unidad borrada ═════════════════
// Se borra una unidad y llega tarde (cola, diario, otro dispositivo) una escritura de sus
// notas y de un comentario: crea en _notas/_comentarios una fila HUÉRFANA con el id de la
// unidad. Al restaurar, el bloque de la foto (troceado y con observaciones cifradas) se
// funde con esa fila: todas las notas de la foto y, encima, lo tardío.
(function () {
  var H = mundo(BASE_DB, null, 5000);
  var hoja = function (n) { return JSON.parse(H.hoja(n) || '[]'); };
  var r = H.ejecutar(function (c) {
    var uid = c.getEvaluacionCompleta(EV[0]).unidades[0].unidadId, rej = c.getRejilla(uid);
    var al = rej.alumnos.map(function (a) { return a.alumnoId || a.id; });
    var obs = c.crearActividad(uid, { nombre: 'Observaciones', tipo: 'observacion', criterios: [] });
    var obsId = obs.actividadId || (obs.actividad && obs.actividad.actividadId);
    var items = clon(rej.items || {}), m = items[obsId] = {};
    al.forEach(function (a, i) { m[a] = 'Observación de ' + i + ': ' + 'trabaja bien, '.repeat(30); });
    for (var i = 0; i < 120; i++) m['al_extra' + i] = 'Texto largo ' + i + ' ' + 'ñáé€ '.repeat(90); // bloque troceado
    c.guardarNotasUnidad(uid, items, rej.items || {});
    var a1 = rej.actividades[0].actividadId;
    c.setComentarioCelda(uid, a1, al[0], 'Comentario de antes');
    var foto = c.getRejilla(uid);
    c.eliminarUnidad(uid);
    // Escritura tardía con la base de antes: cambia una celda y pone otra nueva.
    var tarde = clon(foto.items); tarde[a1][al[1]] = 9.5; delete tarde[a1][al[2]];
    var base = clon(foto.items); delete base[a1][al[2]];
    tarde[a1][al[2]] = 1.25;
    c.guardarNotasUnidad(uid, tarde, base);
    c.setComentarioCelda(uid, a1, al[1], 'Comentario tardío');
    return { uid: uid, a1: a1, al: al, foto: foto.items, com: foto.comentarios || null };
  });
  if (r.error) { ok(false, 'escritura tardía en una unidad borrada: ' + r.error); return; }
  var x = r.r, filaN = function () { return hoja('_notas').filter(function (f) { return f && f[0] === x.uid; }); };
  var huerfana = filaN().length === 1 && String(filaN()[0][2] || '').charAt(0) !== '~';
  var pid = (H.ejecutar(function (c) { return c.listarPapelera(); }).r || []).filter(function (e) { return e.tipo === 'unidad' && e.m.e === x.uid; })[0].papeleraId;
  H.ejecutar(function (c) { return c.restaurarPapelera(pid); });
  var rej = H.ejecutar(function (c) { return c.getRejilla(x.uid); }).r;
  var esperado = clon(x.foto); esperado[x.a1][x.al[1]] = 9.5; esperado[x.a1][x.al[2]] = 1.25;
  var n = function (it) { return Object.keys(it || {}).reduce(function (s, a) { return s + Object.keys(it[a]).length; }, 0); };
  var ordenar = function (it) { var o = {}; Object.keys(it || {}).sort().forEach(function (a) { o[a] = {}; Object.keys(it[a]).sort().forEach(function (k) { o[a][k] = it[a][k]; }); }); return JSON.stringify(o); };
  var filas = filaN(), crudo = JSON.stringify(filas);
  var notasOk = ordenar(rej.items) === ordenar(esperado);
  var com = rej.comentarios || {}, comOk = (com[x.a1] || {})[x.al[0]] === 'Comentario de antes' && (com[x.a1] || {})[x.al[1]] === 'Comentario tardío';
  var crudoOk = filas.length === 1 && String(filas[0][2] || '').charAt(0) === '~' && crudo.indexOf('Observación de') < 0 &&
    hoja('_comentarios').filter(function (f) { return f && f[0] === x.uid; }).length === 1 && JSON.stringify(hoja('_comentarios')).indexOf('Comentario') < 0;
  ok(huerfana && notasOk && comOk && crudoOk,
    'escritura tardía en una unidad borrada (fila huérfana): al restaurar están las ' + n(x.foto) + ' notas de la foto con las dos celdas tardías encima (' +
    n(rej.items) + ' de ' + n(esperado) + '), los dos comentarios, una sola fila troceada y todo cifrado' +
    (huerfana ? '' : ' [no se creó la fila huérfana: la prueba no reproduce el caso]') + (comOk ? '' : ' [comentarios ' + JSON.stringify(com[x.a1] || {}) + ']'));
})();
