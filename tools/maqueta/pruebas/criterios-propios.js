// Módulo «Criterios propios» en la interfaz (Playwright), en PC, tablet y dos móviles: vacío, añadir (pegar y Séneca) con
// vista previa, uso y criterios trabajados por clase, buscar, teclado, editar (pesos, solo lo cambiado, descartar), copiar,
// eliminar y deshacer. MAQUETA=http://localhost:8080/ node pruebas/criterios-propios.js · Escribe en la base de ese
// servidor (deja los criterios propios vacíos). SHOTS=<carpeta> guarda capturas; SOLO=pc|tablet|movil|estrecho, una pantalla.
'use strict';
var fs = require('fs'), path = require('path'), { chromium } = require('playwright');
var BASE = process.env.MAQUETA || 'http://localhost:8080/', SHOTS = process.env.SHOTS;
function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }
async function run(fn, args) {
  var r = await (await fetch(BASE + 'run', { method: 'POST', body: JSON.stringify({ fn: fn, args: args || [] }) })).json();
  if (r.error) throw new Error(fn + ': ' + r.error);
  return r.res;
}
var CUR = '1º Cocina', A = "Preelaboración d'aliments & <b>más</b>", B = 'Técnicas culinarias';
function tabla(area) {
  return [[area, 'RA1: Recepciona materias primas', 30, 'RA1.a', 'Identifica las etiquetas', 50], [area, 'RA1: Recepciona materias primas', 30, 'RA1.b', 'Comprueba lo pedido', 50],
    [area, 'RA2: Preelabora géneros', 70, 'RA2.a', 'Realiza los cortes básicos', '33,33'], [area, 'RA2: Preelabora géneros', 70, 'RA2.b', 'Calcula el rendimiento', '33,33'],
    [area, 'RA2: Preelabora géneros', 70, 'RA2.c', 'Limpia el género', '33,33']].map(function (f) { return [CUR].concat(f).join('\t'); }).join('\n');
}
// En la página: pulsa «Copiar como tabla» y devuelve lo que iría al portapapeles.
var COPIAR = function () {
  var v = '', d = document.execCommand; document.execCommand = function () { v = document.activeElement.value; return true; };
  document.querySelector('#cp-det .rb-ico').click(); document.execCommand = d; return v;
};
async function vaciar() { for (var b of (await run('listarMapaPropio')).bloques) await run('eliminarMapaPropio', [b.curso, b.area]); }
function peso(l, area, cod) {
  var g = l.bloques.filter(function (b) { return b.area === area; })[0].ras;
  for (var r of g) { if (r.ra === cod) return r.peso; for (var c of r.criterios) if (c.codigo === cod) return c.peso; }
}

(async function () {
  var est = await run('getEstadoInicial'), x = est.cursos.lista.filter(function (c) { return c.id === est.cursos.activo; })[0];
  await run('guardarCurso', [{ id: x.id, anio: x.anio, nombre: x.nombre || '', centro: x.centro || '', config: Object.assign({}, x.config, { fp: true }) }]);
  await vaciar();
  // Una clase que usa A, con RA1.a en una actividad. B tiene los mismos códigos y no debe contar como trabajado.
  await run('importarMapaPropio', [{ texto: tabla(A) }]);
  var g = (await run('getEstadoInicial')).clases.filter(function (c) { return c.nombre === 'COC A'; })[0] ||
    await run('crearClase', [{ nombre: 'COC A', curso: CUR, alumnos: [{ nombre: 'Ana Uno' }, { nombre: 'Bea Dos' }] }]);
  if (!(await run('getEstadoInicial')).evaluaciones.some(function (e) { return e.area === A; })) {
    var ev = await run('crearEvaluacion', [{ claseId: g.claseId, area: A }]), u = await run('crearUnidad', [ev.evalId, 'U1']);
    await run('crearActividad', [u.unidadId, { nombre: 'Tarea', criterios: ['RA1.a'], numItems: 10 }]);
  }
  var b = await chromium.launch();
  for (var t of [['pc', 1440, 900], ['tablet', 820, 1180], ['movil', 390, 844], ['estrecho', 320, 640]]) {
    if (process.env.SOLO && process.env.SOLO !== t[0]) continue;
    await vaciar();
    var n = t[0], movil = t[1] <= 600, tactil = n !== 'pc', errores = [];
    var ctx = await b.newContext({ viewport: { width: t[1], height: t[2] }, isMobile: tactil, hasTouch: tactil, deviceScaleFactor: 1 }), page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', function (e) { errores.push(String(e)); });
    var foto = async function (q) {
      await page.waitForTimeout(350);
      var des = await page.evaluate(function () {
        var s = document.querySelector('#modal-fondo:not([hidden]) #modal-cuerpo') || document.getElementById('app');
        var w = s.scrollWidth - s.clientWidth;
        return w <= 0 ? '' : w + ' px: ' + [].filter.call(s.querySelectorAll('*'), function (e) {
          return e.getBoundingClientRect().right > s.getBoundingClientRect().left + s.clientWidth; }).map(function (e) { return e.tagName + '.' + e.className; }).slice(0, 4).join(', ');
      });
      ok(!des, n + ': «' + q + '» no desborda a lo ancho' + (des ? ' (' + des + ')' : ''));
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, n + '-' + q + '.png') }); }
    };
    var fila = function (a) { return page.locator('#cp-lista .rb-item', { hasText: a }); };
    var cerrado = function () { return page.waitForFunction(function () { return document.getElementById('modal-fondo').hidden; }); };
    var volver = async function () { if (movil && await page.locator('#cp-det .rb-atras').isVisible()) await page.click('#cp-det .rb-atras'); };
    await page.goto(BASE + '?v=criterios');
    await page.locator('#lista-criterios .rb-vacio').waitFor();
    await foto('vacio');

    // Pegar una tabla
    await page.locator('.rb-crear-op', { hasText: 'Pegar una tabla' }).click();
    ok(await page.locator('#modal-aceptar').isDisabled(), n + ': sin nada pegado no se puede añadir');
    await page.fill('#cp-texto', tabla(A) + '\n' + tabla(B) + '\n' + CUR + '\t' + B + '\tRA3\t10');
    await page.locator('.cp-prev-f').nth(1).waitFor();
    ok(await page.locator('#modal-aceptar').textContent() === 'Añadir 2 módulos' && /Línea 11: .*falta el código y el texto/.test(await page.locator('.cp-prev').textContent()),
      n + ': la vista previa cuenta los módulos y la línea a medias');
    await foto('previa');
    await page.click('#modal-aceptar'); await fila(B).waitFor(); await cerrado();
    ok(await page.locator('#cp-lista .rb-item').count() === 2 && (await page.locator('#cp-stats').textContent()).replace(/\s/g, '') === 'módulos2RA4criterios10', n + ': dos módulos en el índice y sus cifras');
    ok(!await page.locator('#cp-lista .cp-alerta').count(), n + ': 3 × 33,33 no da aviso de pesos');
    await foto('lista');

    // Ficha: uso y trabajados por clase
    await fila('Preelaboración').click();
    await page.locator('#cp-det .rb-uso:not(.off)').waitFor();
    ok(await page.locator('#cp-det-h').textContent() === A && !await page.locator('#cp-det-h b').count(), n + ': el nombre con comillas y HTML sale tal cual');
    ok(/1 de 5/.test(await page.locator('#cp-det .cp-sec').first().textContent()) && await page.locator('#cp-ra-0 .cp-ok.si').count() === 1, n + ': 1 de 5 criterios trabajados');
    await foto('ficha');
    await page.click('#cp-pend');
    ok(await page.locator('.cp-cri').count() === 4 && await page.locator('#cp-pend').evaluate(function (e) { return e === document.activeElement; }), n + ': «Sin trabajar» deja los 4 pendientes y no pierde el foco');
    await page.click('#cp-pend');
    await page.locator('.cp-seg').nth(1).click();
    ok(await page.locator('#cp-ra-1 .cp-cri').first().isVisible(), n + ': el tramo del reparto despliega su RA');
    await volver();
    await fila(B).click();
    ok(await page.locator('#cp-det .rb-uso.off').isVisible() && !await page.locator('#cp-pend').count(), n + ': el otro módulo, con los mismos códigos, sigue sin usar');
    await volver();

    // Buscar
    await page.fill('#cp-q', 'rendimiento');
    ok(/1 coincidencia/.test(await fila(B).textContent()), n + ': el buscador encuentra dentro de los criterios');
    await fila(B).click();
    ok(await page.locator('#cp-det mark').textContent() === 'rendimiento' && await page.locator('#cp-det mark').isVisible(), n + ': y despliega y resalta el criterio');
    await volver();
    await page.fill('#cp-q', 'zzz'); ok(await page.locator('#cp-nada').isVisible(), n + ': avisa si nada coincide'); await page.fill('#cp-q', '');

    // Teclado (PC)
    if (n === 'pc') {
      await fila('Preelaboración').focus(); await page.keyboard.press('ArrowDown');
      ok(await page.locator('#cp-det-h').textContent() === B, 'pc: ↓ elige el siguiente');
      await page.keyboard.press('/'); ok(await page.locator('#cp-q').evaluate(function (e) { return e === document.activeElement; }), 'pc: «/» va al buscador');
      await page.keyboard.press('Escape'); await page.keyboard.press('n');
      ok(await page.locator('#modal-titulo').textContent() === 'Añadir módulos', 'pc: «N» añade');
      await page.keyboard.press('Escape'); await cerrado();
      await fila(B).focus(); await page.keyboard.press('e');
    } else { await fila(B).click(); await page.click('#cp-det .rb-ed'); }

    // Editar
    var pr = page.locator('#cp-ed input[data-g="ra"]');
    await page.locator('#cp-ed').waitFor();
    await foto('editor');
    await pr.nth(0).fill('40');
    ok(await pr.nth(1).inputValue() === '60', n + ': al cambiar un peso, el otro RA se ajusta');
    await pr.nth(1).fill('50');
    ok(/90 %/.test(await page.locator('#modal-pie-extra .cp-tot.mal').textContent()), n + ': el total avisa si no suma 100');
    await page.click('#modal-aceptar'); ok(await page.locator('#cp-ed').isVisible(), n + ': y no deja guardar');
    await page.click('#modal-cancelar');
    ok(/Descartar/.test(await page.locator('#modal-titulo').textContent()), n + ': cerrar con cambios pregunta');
    await page.click('#modal-cancelar');
    ok(await pr.nth(1).inputValue() === '50', n + ': «Seguir editando» conserva lo escrito');
    await pr.nth(1).fill('60');
    await page.locator('#cp-ed .cp-ed-cri textarea').first().fill('Texto nuevo');
    await run('guardarBloqueMapaPropio', [CUR, B, { criterios: { 'RA2.a': { texto: 'Desde otro dispositivo' } } }]);
    await page.click('#modal-aceptar'); await cerrado();
    var l = await run('listarMapaPropio'), ras = l.bloques.filter(function (z) { return z.area === B; })[0].ras;
    ok(peso(l, B, 'RA1: Recepciona materias primas') === 40 && ras[0].criterios[0].texto === 'Texto nuevo' && peso(l, B, 'RA2.a') === 33.33, n + ': se guarda el cambio y los decimales no se redondean');
    ok(ras[1].criterios[0].texto === 'Desde otro dispositivo', n + ': lo que no se ha tocado no se pisa');
    await page.click('#cp-det .rb-ed'); await page.locator('#cp-ed').waitFor(); await page.click('#modal-cancelar'); await cerrado();
    ok(true, n + ': sin cambios, cierra sin preguntar');

    // Copiar y volver a añadir: lo mismo
    var tsv = await page.evaluate(COPIAR);
    ok(JSON.stringify((await run('revisarMapaPropio', [{ texto: tsv }])).bloques[0].ras) === JSON.stringify(ras), n + ': la tabla copiada, al añadirla, da el mismo módulo');

    // Eliminar y deshacer
    await page.locator('#cp-det [aria-label="Eliminar"]').click(); await page.click('#modal-aceptar');
    await page.locator('#toast .toast-accion').waitFor();
    ok(await page.locator('#cp-lista .rb-item').count() === 1 && (await run('listarMapaPropio')).bloques.length === 1, n + ': eliminar quita solo ese módulo');
    await page.waitForTimeout(400);
    if (!movil) ok(await page.evaluate(function () { return !!document.activeElement.closest('#lista-criterios'); }), n + ': tras eliminar, el foco sigue en la pantalla');
    if (movil) ok(await fila('Preelaboración').isVisible(), n + ': y vuelve a la lista');
    await page.click('#toast .toast-accion'); await fila(B).waitFor({ state: 'attached' });
    ok(JSON.stringify((await run('listarMapaPropio')).bloques.filter(function (z) { return z.area === B; })[0].ras) === JSON.stringify(ras), n + ': «Deshacer» lo devuelve entero');

    await run('importarMapaPropio', [{ texto: CUR + '\t' + B + '\tRA1\t\tRA1.a\tUno\t' }]);
    await page.evaluate(function () { App.irACriterios(); });
    await page.waitForFunction(function () { return /^módulos2RA3/.test(document.getElementById('cp-stats').textContent.replace(/\s/g, '')); });
    await fila(B).click();
    tsv = await page.evaluate(COPIAR);
    ok((await run('revisarMapaPropio', [{ texto: tsv }])).bloques[0].ras[0].peso === '', n + ': al copiar, un peso vacío sigue vacío');
    // Fallo al guardar con «¿Descartar?» delante: el botón sigue siendo el de descartar
    await page.route('**/run', async function (ru) {
      if (!/guardarBloqueMapaPropio/.test(ru.request().postData())) return ru.continue();
      await new Promise(function (z) { setTimeout(z, 700); }); ru.fulfill({ body: '{"error":"fallo de prueba"}' });
    });
    await page.click('#cp-det .rb-ed'); await page.locator('#cp-ed textarea').last().fill('Otro'); await page.click('#modal-aceptar');
    await page.keyboard.press('Escape'); await page.waitForTimeout(1200);
    ok(await page.locator('#modal-aceptar').textContent() === 'Descartar cambios', n + ': un fallo al guardar no cambia el botón de «¿Descartar?»');
    await page.click('#modal-cancelar');
    ok(await page.locator('#cp-ed textarea').last().inputValue() === 'Otro' && await page.locator('#modal-aceptar').isEnabled(), n + ': y el editor vuelve con lo escrito');
    await page.click('#modal-cancelar'); await page.click('#modal-aceptar'); await cerrado(); await page.unroute('**/run');

    // Sustituir quitando un criterio en uso; Séneca (si la instancia lo tiene)
    await volver();
    await page.evaluate(function () { App.abrirImportarCriterios(); });
    await page.fill('#cp-texto', tabla(A).split('\n').slice(1).join('\n'));
    await page.locator('.cp-prev-n').waitFor();
    ok(/Sustituye al actual/.test(await page.locator('.cp-prev').textContent()) && /1 criterio que ya usas.*RA1\.a/.test(await page.locator('.cp-prev-n').textContent()), n + ': al sustituir avisa de lo que ya usas y se quitaría');
    if (await page.locator('.cp-modos', { hasText: 'Séneca' }).count()) {
      await page.locator('.cp-modos .seg-btn', { hasText: 'Séneca' }).click();
      await page.locator('.cp-file input').first().setInputFiles({ name: 'crit.csv', mimeType: 'text/csv',
        buffer: Buffer.from('"Curso","Módulo","RA","CE"\n"2º EVE","Módulo Ñ","1. Uno.","a) Cañón."\n', 'latin1') });
      await page.locator('.cp-prev-f').waitFor();
      ok(/Módulo Ñ/.test(await page.locator('.cp-prev').textContent()), n + ': el CSV de Séneca se previsualiza con sus tildes');
      await foto('seneca');
    }
    await page.locator('.cp-modos .seg-btn', { hasText: 'IA' }).click(); await foto('ia');
    await page.click('#modal-cancelar'); await cerrado();

    // «Nueva clase» con grupo y módulo ya elegidos
    await fila(B).click(); await page.locator('#cp-det .rb-uso.off .rb-link').click();
    ok(await page.locator('#f-clase').inputValue() === g.claseId && await page.locator('#f-area').inputValue() === B, n + ': «Nueva clase» trae el grupo y el módulo elegidos');
    await page.click('#modal-cancelar'); await cerrado();
    if (!tactil) { await page.emulateMedia({ colorScheme: 'dark' }); await page.reload(); await page.locator('#cp-det-h').waitFor(); await foto('oscuro');
      await page.click('#cp-bt-ed'); await foto('editor-oscuro'); }
    ok(!errores.length, n + ': sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''));
    await ctx.close();
  }
  await vaciar();
  await b.close();
})().catch(function (e) { console.error(e); process.exit(1); });
