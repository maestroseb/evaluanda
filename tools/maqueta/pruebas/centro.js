// Módulo «Centro» en la interfaz (Playwright), en PC, tablet y dos móviles, con un claustro de varias cuentas: sin centro,
// compartir, Hoy (ausencias, hoja de sustitución), Programaciones, Calendario, Claustro y teclado. Necesita un servidor con
// base propia:  CUENTAS=1 FLAGS=centro,diversidad node server.js 8090   y   MAQUETA=http://localhost:8090/ node pruebas/centro.js
// Escribe en esa base. SHOTS=<carpeta> guarda capturas; SOLO=pc|tablet|movil|estrecho, una pantalla; OSCURO=1, tema oscuro.
'use strict';
var fs = require('fs'), path = require('path'), { chromium } = require('playwright');
var BASE = process.env.MAQUETA || 'http://localhost:8090/', SHOTS = process.env.SHOTS;
function ok(c, m) { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; }
async function run(fn, args, como) {
  var r = await (await fetch(BASE + 'run', { method: 'POST', body: JSON.stringify({ fn: fn, args: args || [], como: como }) })).json();
  if (r.error) throw new Error(fn + ': ' + r.error);
  return r.res;
}
function iso(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
var HOY = new Date(); HOY.setHours(10, 10, 0, 0);
var DOW = (HOY.getDay() + 6) % 7, FINDE = DOW > 4;
function dia(n) { var d = new Date(HOY); while (n) { d.setDate(d.getDate() + (n > 0 ? 1 : -1)); if (d.getDay() % 6) n -= n > 0 ? 1 : -1; } return iso(d); }
var MARTA = 'marta.gil@demo.es', LUIS = 'luis.ocaña@demo.es', EVA = 'eva.rios@demo.es', PEPA = 'pepa.sanz@demo.es', NUEVO = 'nuevo.docente@demo.es';
var H = ['09:00', '09:45', '10:30', '11:45', '12:30'];

/** Una clase de `quien` con su horario de hoy, una unidad pasada y otra en curso. */
async function clase(quien, grupo, curso, area, horas, u1, u2) {
  var g = (await run('getEstadoInicial', [], quien)).clases.filter(function (c) { return c.nombre === grupo; })[0] ||
    await run('crearClase', [{ nombre: grupo, curso: curso, alumnos: [{ nombre: 'Secreto, Alumno' }] }], quien);
  var ev = await run('crearEvaluacion', [{ claseId: g.claseId, area: area }], quien), m = {};
  m[ev.evalId] = horas.map(function (h) { return { dia: DOW, hora: H[h], fin: H[h + 1] || '13:15' }; });
  await run('guardarHorarios', [m], quien);
  var a = await run('crearPlanUnidad', [u1, area, curso], quien), b = await run('crearPlanUnidad', [u2, area, curso], quien), l = [];
  for (var i = -8; i < 6; i++) l.push({ titulo: (i < 0 ? 'Repaso ' : 'Tarea ') + (i + 9), tipo: 'clase', unidadId: i < -2 ? a.unidadId : b.unidadId, paginas: i % 2 ? '' : '4' + (i + 8),
    deberes: i === 0 ? 'ficha 3' : '', descripcion: '<p>Trabajo por <b>parejas</b>.</p>', asignaciones: [{ evalId: ev.evalId, fecha: FINDE && !i ? dia(1) : dia(i), estado: 'pendiente' }] });
  await run('crearSesiones', [l], quien);
}
async function montar() {
  var est = await run('getEstadoInicial'), x = est.cursos.lista.filter(function (c) { return c.id === est.cursos.activo; })[0];
  await run('guardarCurso', [{ id: x.id, anio: x.anio, nombre: x.nombre || '', centro: x.centro || '', config: Object.assign({}, x.config, { centro: true }) }]);
  var v = await run('centroVista');
  if (v.estado.centros.length) return;
  await clase(MARTA, '3º A', '3º Primaria', 'Lengua Castellana y Literatura', [0, 3], 'Cuentos de otoño', 'Cartas que viajan');
  await clase(MARTA, '3º A', '3º Primaria', 'Matemáticas', [1], 'Numeros hasta el 9.999', 'Fracciones con pizza');
  await clase(LUIS, '3º A', '3º Primaria', 'Primera Lengua Extranjera: Inglés', [2], 'My family', 'At the market');
  await clase(LUIS, '4º B', '4º Primaria', 'Primera Lengua Extranjera: Inglés', [1, 4], 'Around town', 'Wild animals');
  await clase(EVA, 'Los delfines', '4º Primaria', 'Educación Física', [0], 'Nos conocemos', 'Juegos <b>del mundo</b>');
}
async function claustro() {
  var id = (await run('centroCrear', [{ nombre: 'CEIP Los Almendros' }])).codigo;
  await run('centroInvitar', [id, [MARTA, LUIS, EVA, PEPA, NUEVO]]);
  for (var q of [MARTA, LUIS, EVA, PEPA]) await run('centroUnir', [id], q);
  await run('centroCambiarRol', [id, EVA, 'jefatura']);
  await run('centroPuesto', [id, MARTA, 'Tutoría de 3ºA'], MARTA);
  for (q of [MARTA, LUIS, EVA]) await run('centroCompartir', [{ poner: (await run('centroPublicarInfo', [], q)).areas }], q);
}

(async function () {
  var id, b = await chromium.launch();
  await montar();
  for (var t of [['pc', 1440, 900], ['tablet', 820, 1180], ['movil', 390, 844], ['estrecho', 320, 640]]) {
    if (process.env.SOLO && process.env.SOLO !== t[0]) continue;
    var n = t[0], movil = t[1] <= 600, tactil = n !== 'pc', errores = [], pedidas = [];
    var ctx = await b.newContext({ viewport: { width: t[1], height: t[2] }, isMobile: tactil, hasTouch: tactil, deviceScaleFactor: 1, colorScheme: process.env.OSCURO ? 'dark' : 'light' }), page = await ctx.newPage();
    await page.clock.setFixedTime(HOY);
    page.setDefaultTimeout(8000);
    page.on('pageerror', function (e) { errores.push(String(e)); });
    page.on('request', function (r) { if (/\/run$/.test(r.url())) pedidas.push(JSON.parse(r.postData()).fn); });
    var foto = async function (q) {
      await page.waitForTimeout(400);
      var des = await page.evaluate(function () {
        var s = document.querySelector('#modal-fondo:not([hidden]) #modal-cuerpo') || document.getElementById('app'), w = s.scrollWidth - s.clientWidth;
        return w <= 1 ? '' : w + ' px'; // 1 px: redondeo
      });
      ok(!des, n + ': «' + q + '» no desborda a lo ancho ' + des);
      if (tactil) {
        var chicos = await page.evaluate(function () {
          var s = document.querySelector('#modal-fondo:not([hidden]) .modal') || document.getElementById('vista-centro');
          return [].filter.call(s.querySelectorAll('[class*="ce-"], [class*="ce-"] button, .rb-item, #vista-centro .cp-pend, .cp-ra-cab, .btn'), function (e) {
            var r = e.getBoundingClientRect();
            return e.tagName === 'BUTTON' && !e.closest('.rb-acc, #modal-acc-extra, .modal-acciones, .modal-cab') && r.width && r.height < 43.5;
          }).map(function (e) { return (e.className || e.id) + ' ' + Math.round(e.getBoundingClientRect().height); }).filter(function (x, i, l) { return l.indexOf(x) === i; }).join(', ');
        });
        ok(!chicos, n + ': «' + q + '» se puede tocar todo con el dedo ' + chicos);
      }
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, n + '-' + q + '.png') }); }
    };
    var cerrado = function () { return page.waitForFunction(function () { return document.getElementById('modal-fondo').hidden; }); };
    var tab = async function (x) { await page.locator('.ce-tabs .seg-btn', { hasText: x }).click(); };
    var texto = function (sel) { return page.locator(sel).first().textContent(); };
    var foco = function (sel) { return page.locator(sel).first().evaluate(function (e) { return e === document.activeElement; }); };

    // Sin centro
    var v0 = await run('centroVista');
    if (v0.estado && v0.estado.activo) await run('centroFijar', ['']).catch(function () {});
    if (!(await run('centroVista')).nombre) {
      await page.goto(BASE + '?v=centro');
      await page.locator('#centro-cuerpo .rb-vacio').waitFor();
      ok(/Crear mi centro/.test(await texto('#centro-cuerpo')) && !await page.locator('.ce-comparte:visible').count(), n + ': sin centro, la página ofrece crear o unirse');
      await foto('sin-centro');
    }
    if (!(await run('centroVista')).estado.centros.length) await claustro();
    else await run('centroFijar', [(await run('centroVista')).estado.centros[0].id]);
    await run('centroGuardarAusencias', [[], [MARTA, PEPA]], EVA);
    id = (await run('centroVista')).estado.activo;
    var info = await run('centroPublicarInfo'), x0 = (await run('getEstadoInicial')).cursos;
    await run('centroCompartir', [{ quitar: info.areas.filter(function (a) { return a.publicado; }) }]);
    await run('centroPuesto', [id, LUIS, '']);

    // Hoy
    pedidas.length = 0;
    await page.goto(BASE + '?v=centro');
    await page.locator('.ce-tabs').waitFor();
    ok(/CEIP Los Almendros/.test(await texto('#centro-titulo')) && /docentes6/.test(await texto('#ce-stats')) && /programaciones4|programaciones5/.test(await texto('#ce-stats')), n + ': nombre y cifras del centro (' + await texto('#ce-stats') + ')');
    ok(pedidas.filter(function (f) { return /^centro/.test(f); }).sort().join() === 'centroEstado,centroVista', n + ': abrir el centro es una sola lectura (' + pedidas.filter(function (f) { return /^centro/.test(f); }) + ')');
    ok(/No falta nadie/.test(await texto('.ce-ok')), n + ': no falta nadie');
    if (!FINDE) {
      if (!movil) {
        ok(await page.locator('.ce-mt.dia tbody tr').count() === 2 && /3ºA/.test(await texto('.ce-mt.dia tbody tr')) && await page.locator('.ce-mt.dia th.ya').textContent() === '09:45', n + ': dos grupos y la hora de ahora');
        ok(/Sin compartir/.test(await texto('.ce-mt.dia tbody tr:nth-child(1) td:last-child')) && /Fracciones con pizza/.test(await texto('.ce-mt.dia')), n + ': cada hueco, su unidad o «Sin compartir»');
      } else ok(/Ahora/.test(await texto('.ce-hor [aria-pressed="true"]')) && await page.locator('.ce-mz .ce-l .ce-li').count() === 2, n + ': la hora de ahora, con sus grupos');
      ok(/Los delfines/.test(await texto('.ce-l.ver')) && !await page.locator('.ce-l.ver b b').count(), n + ': un grupo que no se reconoce va aparte');
      await foto('hoy');
    }

    // Ausencias
    await page.click('#ce-faltas');
    await page.locator('.ce-qf').first().waitFor();
    await page.locator('.ce-qf', { hasText: 'Marta Gil' }).locator('[type=checkbox]').check();
    await page.locator('.ce-qf', { hasText: 'Marta Gil' }).locator('[type=text]').fill('Médico');
    await page.fill('#modal-cuerpo .rb-buscar input', 'pepa');
    ok(await page.locator('.ce-qf:visible').count() === 1, n + ': buscar deja a quien coincide');
    await page.locator('.ce-qf:visible [type=checkbox]').check();
    await page.fill('#modal-cuerpo .rb-buscar input', '');
    await foto('faltas');
    await page.click('#modal-aceptar'); await cerrado();
    await page.locator('.ce-f').nth(1).waitFor();
    ok(/faltan 2 docentes/.test(await texto('.ce-h2')) && /Tutoría de 3ºA · Médico/.test(await texto('.ce-f')), n + ': dos ausencias guardadas de una vez');
    ok(await page.locator('.ce-f', { hasText: 'Pepa' }).locator('.btn', { hasText: 'Recordárselo' }).isVisible(), n + ': a quien no comparte se le puede recordar');
    await page.waitForFunction(function () { return document.activeElement.id === 'ce-faltas'; });
    ok(true, n + ': al guardar, el foco vuelve a su botón');
    if (!FINDE && movil) ok(await page.locator('.ce-hor .activo').evaluate(function (b) {
      var r = b.getBoundingClientRect(), c = b.parentNode.getBoundingClientRect();
      return r.left >= c.left - 1 && r.right <= c.right + 1;
    }), n + ': la hora elegida queda a la vista');
    await foto('ausencias');
    if (!FINDE) {
      await page.locator('.ce-f .btn.primario').click();
      await page.locator('.ce-hj').waitFor();
      var hoja = await texto('.ce-hj');
      ok(/Cartas que viajan\. Trabajo por parejas\./.test(hoja) && /Deberes: ficha 3/.test(hoja) && /Sin clase/.test(hoja), n + ': la hoja dice qué toca, los deberes y las horas libres');
      await page.fill('#ce-nota', 'Llaves en <conserjería>');
      await foto('sustitucion');
      var copia = await page.evaluate(function () { var t = '', d = document.execCommand, w = navigator.clipboard && navigator.clipboard.writeText;
        document.execCommand = function () { t = document.activeElement.value; return true; };
        if (w) navigator.clipboard.writeText = function (x) { t = x; return Promise.resolve(); };
        document.getElementById('ce-copiar').click(); document.execCommand = d; return t; });
      ok(/^Sustitución de Marta Gil\n/.test(copia) && /9:00  3ºA · Lengua/.test(copia) && /Nota: Llaves en <conserjería>/.test(copia), n + ': copiar');
      var impresa = await page.evaluate(function () { window.print = function () {}; window.open = function () { return null; }; document.getElementById('modal-aceptar').click(); var z = document.getElementById('rimp-zona'); return z ? z.innerHTML : ''; });
      ok(/rimp-sust/.test(impresa) && /&lt;conserjería&gt;/.test(impresa), n + ': imprimir monta la hoja, con la nota escapada');
      if (await page.locator('#modal-fondo').isVisible()) await page.click('#modal-cancelar');
      await cerrado();
      // Una clase con sesión abre su ventana
      if (movil) await page.locator('.ce-mz .ce-l button.ce-li').first().click(); else await page.locator('.ce-mt.dia button.ce-c').first().click();
      await page.locator('.ce-s-nav').waitFor();
      ok(/3ºA/.test(await texto('#modal-cuerpo')) && await page.locator('.ce-desc b').textContent() === 'parejas', n + ': la sesión de una clase de hoy, con su formato');
      await foto('sesion');
      await page.click('#ce-nav1');
      ok(await foco('#ce-nav1'), n + ': «Siguiente» conserva el foco');
      await page.click('#modal-cancelar'); await cerrado();
    }

    // Programaciones
    await tab('Programaciones');
    await page.locator('#ce-lista .rb-item:visible').first().waitFor();
    if (!movil) ok(await page.locator('#ce-det .cp-ra').count() === 2 || (await page.locator('#ce-det .cp-ra').nth(1).waitFor(), true), n + ': de entrada, una programación abierta');
    await foto('programaciones');
    await page.fill('#ce-q', 'pizza');
    ok(await page.locator('#ce-lista .rb-item').count() === 1 && /1 unidad coincide/.test(await texto('#ce-lista')), n + ': el buscador encuentra dentro de las unidades');
    await page.locator('#ce-lista .rb-item').click();
    await page.locator('#ce-det mark').waitFor();
    ok(await texto('#ce-det mark') === 'pizza' && /Matemáticas/.test(await texto('#ce-det-h')), n + ': y la resalta en su ficha');
    ok(/8 de 14/.test(await texto('#ce-det .cp-sec')) && (FINDE || /Hoy, a las 9:45/.test(await texto('.ce-ahora'))), n + ': lo dado y lo que toca hoy');
    await foto('programacion');
    await page.locator('.ce-seg').first().click();
    ok(await foco('#ce-u-0') && await page.locator('#ce-u-0').getAttribute('aria-expanded') === 'true', n + ': el tramo abre su unidad');
    await page.locator('.ce-ses').first().click(); await page.locator('.ce-s-nav').waitFor();
    ok(await page.locator('#ce-nav-1').isDisabled(), n + ': la primera sesión no tiene anterior');
    await page.click('#modal-aceptar'); await cerrado();
    if (movil) { await page.click('#ce-det .rb-atras'); ok(await page.locator('#ce-lista .rb-item:visible').first().isVisible(), n + ': «‹» vuelve a la lista'); }
    await page.fill('#ce-q', 'zzz'); ok(/Nada coincide/.test(await texto('#ce-lista')), n + ': avisa si nada coincide');
    await page.fill('#ce-q', '');
    await page.click('#ce-ceAgr-p');
    ok(await foco('#ce-ceAgr-p') && await page.locator('.ce-gt').count() === 3, n + ': por docente');
    await page.locator('.ce-gt[aria-expanded="false"]').first().click();
    ok(await page.locator('.ce-gt[aria-expanded="true"]').count() === 2, n + ': los grupos se despliegan');
    if (n === 'pc') {
      await page.locator('#ce-lista .rb-item[tabindex="0"]').first().focus();
      var antes = await texto('#ce-det-h') + await texto('#ce-det .rb-meta'); await page.keyboard.press('ArrowDown');
      if (antes === await texto('#ce-det-h') + await texto('#ce-det .rb-meta')) await page.keyboard.press('ArrowUp');
      ok(antes !== await texto('#ce-det-h') + await texto('#ce-det .rb-meta'), 'pc: ↑↓ cambian de programación');
      await page.keyboard.press('/'); ok(await foco('#ce-q'), 'pc: «/» va al buscador');
      await page.keyboard.press('Escape'); await page.evaluate(function () { document.activeElement.blur(); });
      await page.keyboard.press('n'); ok(await page.locator('#modal-fondo').isHidden(), 'pc: «N» aquí no hace nada');
      await page.keyboard.press('3'); ok(await page.locator('.ce-cal').isVisible(), 'pc: «3» va al calendario');
    }

    // Calendario
    if (n !== 'pc') await tab('Calendario');
    await page.locator(movil ? '.ce-dg, .ce-tt' : '.ce-sem, .ce-tt').first().waitFor();
    if (movil) ok(await page.locator('#ce-ceCal-dia').getAttribute('aria-pressed') === 'true', n + ': en el móvil se abre en «Día»');
    var elige = async function (cu, ar) {
      if (!movil) { await page.selectOption('#ce-fcu', cu); await page.selectOption('#ce-far', ar || ''); return; }
      await page.click('#ce-fb'); await page.selectOption('#ce-fcu-m', cu); await page.selectOption('#ce-far-m', ar || ''); await page.click('#modal-aceptar'); await cerrado();
    };
    await elige('3º Primaria');
    await page.locator('.ce-ev').first().waitFor();
    ok(await page.locator('.ce-ev').count() >= (movil ? 3 : 9), n + ': las sesiones de 3º (' + await page.locator('.ce-ev').count() + ')');
    await foto('cal-' + (movil ? 'dia' : 'semana'));
    await page.click('#ce-ceCal-mes'); await page.locator('.ce-cel').first().waitFor();
    ok(await foco('#ce-ceCal-mes') && (await page.locator('.ce-cel').count()) % 5 === 0, n + ': el mes, en semanas de cinco días');
    await foto('cal-mes');
    pedidas.length = 0;
    await page.click('#ce-sig'); await page.waitForTimeout(700);
    ok(await foco('#ce-sig') && await page.locator('#ce-hoy').isVisible(), n + ': el mes siguiente, sin perder el foco y con «Hoy»');
    await page.click('#ce-ant'); await page.waitForTimeout(700);
    ok(pedidas.filter(function (f) { return f === 'centroSesiones'; }).length <= 1, n + ': volver a un mes ya visto no lee otra vez');
    await page.click('#ce-ceCal-semana'); await elige('');
    await page.locator('.ce-tt').waitFor();
    await foto('cal-todos');
    await page.locator('.ce-tt tbody .ce-d:has(span)').first().click();
    ok(await page.locator('.ce-dg .ce-ev').count() > 0, n + ': tocar un día lleva a ese día y ese curso');
    await page.locator('.ce-dg .ce-ev').first().click(); await page.locator('.ce-s-nav').waitFor(); await page.click('#modal-cancelar'); await cerrado();

    // Claustro
    await tab('Claustro');
    ok(await page.locator('.ce-p').count() === 6 && /Falta hoy/.test(await texto('#ce-gente')) && /Sin entrar/.test(await texto('#ce-gente')), n + ': las seis personas, con lo suyo');
    await foto('claustro');
    await page.locator('.cp-pend', { hasText: 'Aún no' }).click();
    ok(await page.locator('.ce-p').count() === 2 && await foco('#ce-ch-n'), n + ': «Aún no» deja a quien no comparte');
    await page.click('#ce-ch-');
    await page.locator('.ce-p', { hasText: 'Luis' }).locator('.rb-ico').click();
    ok(await page.locator('#menu-gente [role=menuitem]').count() === 4, n + ': lo que se puede hacer con una persona');
    await foto('menu');
    await page.locator('#menu-gente [role=menuitem]', { hasText: 'cargo o su puesto' }).click();
    await page.fill('#ce-puesto', 'Inglés'); await foto('puesto'); await page.click('#modal-aceptar'); await cerrado();
    await page.locator('.ce-p small', { hasText: 'Inglés · comparte' }).waitFor();
    ok(true, n + ': el puesto se guarda y se ve');
    await page.click('#ce-inv'); await page.locator('.ce-cod').waitFor(); await foto('invitar');
    pedidas.length = 0;
    await page.fill('#cen-emails', 'Luis <' + LUIS + '>, sin-arroba'); await page.click('#modal-aceptar');
    await page.locator('body', { hasText: 'no es un correo: sin-arroba' }).waitFor();
    ok(pedidas.indexOf('centroInvitar') < 0, n + ': invitar avisa del correo mal escrito y no envía nada');
    await page.click('#modal-cancelar'); await cerrado();
    await page.click('#ce-nom'); await page.locator('#menu-centro').waitFor();
    ok(await page.locator('#menu-centro [aria-checked="true"]').count() === 1, n + ': el menú del centro marca el actual'); await page.keyboard.press('Escape');
    if (await page.locator('#menu-centro').count() && await page.locator('#menu-centro').isVisible()) await page.mouse.click(5, 5);

    // Compartir las mías, cambiarlas y dejar de compartir
    await page.locator('.ce-comparte:visible').first().click();
    await page.locator('.ce-sh-a').first().waitFor();
    await page.locator('.ce-sh-a').first().check(); await foto('compartir');
    await page.click('#modal-aceptar'); await cerrado();
    await page.locator('.ce-p', { hasText: 'tú' }).locator('small', { hasText: 'omparte' }).filter({ hasNotText: 'no' }).waitFor();
    ok((await run('centroVista')).programaciones.filter(function (p) { return p.mia; }).length === 1, n + ': se comparte solo la elegida');
    info = (await run('centroPublicarInfo')).areas.filter(function (a) { return a.publicado; })[0];
    var u = (await run('getPlannerDatos', [['unidades'], x0.activo])).unidades.filter(function (z) { return z.area === info.area && z.curso === info.curso; })[0];
    await run('editarPlanUnidad', [u.unidadId, u.nombre + ' y más', u.area, u.curso]);
    await page.evaluate(function () { App.irAEvaluaciones(); App.irACentro(); }); await tab('Programaciones'); await page.click('#ce-ceAgr-c'); // sin recargar: el cambio se nota al volver
    await page.locator('#ce-lista .cp-alerta').waitFor({ state: 'attached' });
    var mio = page.locator('.ce-g:has(.cp-alerta) .ce-gt'); // su curso puede estar plegado
    if (await mio.getAttribute('aria-expanded') === 'false') await mio.click();
    await page.locator('#ce-lista .rb-item:has(.cp-alerta)').click();
    await page.locator('#ce-act').waitFor(); await foto('cambios');
    await page.click('#ce-act'); await page.waitForFunction(function () { return !document.getElementById('ce-act'); });
    ok(!(await run('centroPublicarInfo')).areas.some(function (a) { return a.cambiada; }), n + ': «Actualizar» comparte los cambios');
    await page.locator('#ce-dejar').click();
    await page.locator('.toast-accion').waitFor();
    ok(!(await run('centroVista')).programaciones.some(function (p) { return p.mia; }), n + ': dejar de compartir');
    await page.click('.toast-accion'); await page.locator('#ce-lista .ce-tu').waitFor();
    ok((await run('centroVista')).programaciones.some(function (p) { return p.mia; }), n + ': y deshacer');

    // De un día para otro con la página abierta: lo de ayer no se enseña como de hoy.
    await tab('Hoy'); await page.locator('.ce-h2').first().waitFor(); await tab('Claustro');
    await page.clock.setFixedTime(new Date(HOY.getTime() + 86400000));
    pedidas.length = 0;
    await tab('Hoy');
    ok(await page.locator('.ce-esq').count() === 1 && pedidas.indexOf('centroVista') >= 0, n + ': al cambiar el día se pide de nuevo');
    await page.clock.setFixedTime(HOY);

    ok(!errores.length, n + ': sin errores de página ' + errores.join(' | '));
    await ctx.close();
  }
  await b.close();
})().catch(function (e) { console.error(e); process.exit(1); });
