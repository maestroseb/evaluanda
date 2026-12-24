// Agranda la unidad de ejemplo: 30 alumnos/as, ~40 columnas con notas y una rúbrica. node grande.js
'use strict';
var BASE = process.env.MAQUETA || 'http://localhost:8080/';
async function run(fn, args) {
  var r = await (await fetch(BASE + 'run', { method: 'POST', body: JSON.stringify({ fn: fn, args: args }) })).json();
  if (r.error) throw new Error(fn + ': ' + r.error);
  return r.res;
}
(async function () {
  var html = await (await fetch(BASE)).text();
  var eid = /"evaluaciones":\[\{"evalId":"([^"]+)"/.exec(html)[1];
  var ev = await run('getEvaluacionCompleta', [eid]);
  var uid = ev.unidades[0].unidadId, claseId = ev.clase.claseId;
  var cl = await run('obtenerClase', [claseId]);
  var nombres = ['Irene', 'Jorge', 'Laura', 'Mario', 'Nerea', 'Óscar', 'Paula', 'Quique', 'Rocío', 'Samuel', 'Teresa', 'Ulises',
    'Valeria', 'Xavier', 'Yolanda', 'Zoe', 'Adrián', 'Beatriz', 'César', 'Daniela', 'Esteban', 'Fátima', 'Gonzalo', 'Inés'];
  if (cl.alumnos.length < 30) {
    await run('actualizarAlumnosClase', [claseId, cl.alumnos.concat(nombres.map(function (n, i) {
      return { nombre: n + ' Apellido' + (i % 5 ? '' : ' Compuesto') };
    }))]);
  }
  var rej = await run('getRejilla', [uid]);
  var crits = Object.keys(rej.criteriosInfo);
  var tipos = ['items', 'nota', 'check', 'items', 'nota'];
  var nuevas = [];
  for (var k = rej.actividades.length; k < 40; k++) {
    var t = tipos[k % tipos.length];
    nuevas.push({ nombre: 'Actividad ' + (k + 1), tipo: t, numItems: t === 'items' ? 10 : 0,
      criterios: t === 'check' ? [] : [crits[k % crits.length]] });
  }
  if (nuevas.length) await run('crearActividades', [uid, nuevas]);
  // Una columna de rúbrica (la de ejemplo), para probar el evaluador.
  if (!rej.actividades.some(function (a) { return a.tipo === 'rubrica'; })) {
    var rub = (await run('listarRubricas', []))[0];
    if (rub) await run('crearActividad', [uid, { nombre: 'Exposición', tipo: 'rubrica', rubricaId: rub.rubricaId, criterios: [], numItems: 0 }]);
  }
  rej = await run('getRejilla', [uid]);
  var items = {};
  rej.actividades.forEach(function (a, j) {
    var m = items[a.actividadId] = {};
    rej.alumnos.forEach(function (al, i) {
      if ((i + j) % 7 === 0) return; // algún hueco
      m[al.id || al.alumnoId] = a.tipo === 'check' ? ((i + j) % 3 ? 1 : 0) : a.tipo === 'nota' ? ((i * 3 + j) % 10) + 1 : (i + j * 2) % 11;
    });
  });
  await run('guardarNotasUnidad', [uid, items, rej.items]);
  console.log('ok', rej.alumnos.length, 'alumnos ×', rej.actividades.length, 'columnas');
})().catch(function (e) { console.error(e); process.exit(1); });
