// Más clases y unidades para revisar «Mis clases» y la lista de unidades: 2 grupos más,
// 5 clases nuevas (con nombres largos) y unidades de sobra en la de ejemplo. node variado.js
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
  if (html.indexOf('5º B') < 0) {
    var g1 = await run('crearClase', [{ nombre: '5º B', curso: '5º Primaria', color: '#16a34a', icono: '',
      alumnos: ['Alba', 'Bruno', 'Celia', 'Dani', 'Eva', 'Fran'].map(function (n) { return { nombre: n + ' Prueba' }; }) }]);
    var g2 = await run('crearClase', [{ nombre: '3º B', curso: '3º Primaria', color: '#e11d48', icono: '',
      alumnos: ['Gala', 'Héctor', 'Iris'].map(function (n) { return { nombre: n + ' Prueba' }; }) }]);
    var clases = [
      [ev.clase.claseId, 'Matemáticas', '#f59e0b'], [ev.clase.claseId, 'Conocimiento del Medio', '#0ea5e9'],
      [g1.claseId, 'Lengua Castellana y Literatura', '#8b5cf6'], [g1.claseId, 'Educación Artística', '#ec4899'],
      [g2.claseId, 'Inglés', '#14b8a6']];
    for (var c of clases) await run('crearEvaluacion', [{ claseId: c[0], area: c[1], nombre: c[1], color: c[2], icono: '' }]);
  }
  var nombres = ['Los seres vivos y su entorno natural', 'Leemos cuentos', 'La noticia', 'Poesía y rima',
    'Textos instructivos', 'El cómic', 'Repaso del trimestre con un nombre muy largo para ver cómo se recorta'];
  for (var k = ev.unidades.length; k < 9; k++) await run('crearUnidad', [eid, nombres[k - 2] || ('Unidad ' + (k + 1))]);
  console.log('ok');
})().catch(function (e) { console.error(e); process.exit(1); });
