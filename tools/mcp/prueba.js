// Prueba de la API del conector de IA sobre el emulador de la maqueta: genera el
// paquete (construir.js), lo personaliza como la app (Mcp.gs) y ejecuta cada
// acción por doPost en un proyecto APARTE (sus propias propiedades, como en
// Apps Script), comprobando el efecto en el cuaderno con la app real.
//
//   node tools/mcp/prueba.js        (lo lanza también tests/tests.js)
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os');
var REPO = path.resolve(__dirname, '..', '..');
var construir = require('./construir').construir;

module.exports = function probarApiMcp(ok) {
  var tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-'));
  var ctxApp, ctxApi;
  var gas = require('../maqueta/gas')({ repo: REPO, db: path.join(tmp, 'db.json'), global: function () { return ctxApp; } });
  var scripts = fs.readdirSync(REPO).filter(function (f) { return /\.gs$/.test(f); }).sort().map(function (f) {
    return new vm.Script(fs.readFileSync(path.join(REPO, f), 'utf8'), { filename: f });
  });
  var paqueteB64 = null; // lo que el despliegue deja en mcp-api.html (sin escribirlo en el repo)
  var HtmlApp = new Proxy(gas.globals.HtmlService, { get: function (t, k) {
    if (k === 'createHtmlOutputFromFile') return function (n) {
      if (n === 'mcp-api') return { getContent: function () { return paqueteB64; } };
      if (n === 'mcp-version') return { getContent: function () { return paquete.funcional + '\n'; } };
      return t[k](n);
    };
    return t[k];
  } });
  function app() { // una ejecución nueva de la app (globales reiniciadas)
    ctxApp = vm.createContext(Object.assign({}, gas.globals, { HtmlService: HtmlApp }));
    scripts.forEach(function (s) { s.runInContext(ctxApp); });
    return ctxApp;
  }
  app().crearDatosEjemplo();

  // El paquete, personalizado por la app (Mcp.gs) con su propia configuración.
  var paquete = construir({ repo: REPO }); // aligerado si hay acorn (como al desplegar)
  paqueteB64 = Buffer.from(JSON.stringify(paquete)).toString('base64');
  var desc = app().descargarApiMcp();
  ok(desc.codigo.indexOf('__MCP_CONFIG__') < 0 && desc.codigo.indexOf(gas.datos.props.user.cuadernoId) > 0,
    'MCP: la app incrusta su cuaderno en el código descargado');
  ok(JSON.parse(desc.manifiesto).oauthScopes.length === 3, 'MCP: manifiesto con los permisos justos');
  var clave = app().datosConectorIA().clave;

  // Proyecto de la API: sus propiedades son SUYAS (token y clave), no las de la app.
  var propsApi = { API_TOKEN: 'token-de-prueba-0123456789', CIF_KEY: clave };
  var userApi = {};
  function almacen(m) {
    return { getProperty: function (k) { return k in m ? m[k] : null; }, setProperty: function (k, v) { m[k] = String(v); return this; },
      getProperties: function () { return Object.assign({}, m); }, deleteProperty: function (k) { delete m[k]; return this; },
      setProperties: function (o) { Object.assign(m, o); return this; } };
  }
  var salida = null;
  var ContentService = { MimeType: { JSON: 'json' }, createTextOutput: function (s) {
    salida = s; return { setMimeType: function () { return this; } };
  } };
  var codigoApi = new vm.Script(desc.codigo, { filename: 'Api.gs' });
  function api(accion, datos, token) {
    ctxApi = vm.createContext(Object.assign({}, gas.globals, { ContentService: ContentService, Proxy: Proxy,
      PropertiesService: { getScriptProperties: function () { return almacen(propsApi); },
        getUserProperties: function () { return almacen(userApi); } } }));
    codigoApi.runInContext(ctxApi);
    ctxApi.doPost({ postData: { contents: JSON.stringify(Object.assign({ token: token || propsApi.API_TOKEN, accion: accion }, datos || {})) } });
    gas.guardar();
    return JSON.parse(salida);
  }
  function bien(accion, datos) {
    var r = api(accion, datos);
    ok(r.ok, 'MCP: ' + accion + ' responde bien' + (r.ok ? '' : ' (' + r.error + ')'));
    return r.datos;
  }

  ok(api('ping', {}, 'otro').error === 'token', 'MCP: sin el token no responde');
  ok(/Acción desconocida/.test(api('borrar_unidad').error), 'MCP: no hay acción de borrar');
  ok(bien('ping').version === paquete.funcional, 'MCP: ping da la versión');
  var estado = app().datosConectorIA();
  ok(estado.api && estado.api.version === paquete.funcional && estado.api.estado === 'ok' && estado.actual === paquete.funcional,
    'MCP: Ajustes ve la versión y el estado de la API');

  // Herramientas: las define la API; cada una es una acción y viceversa.
  var herr = bien('herramientas').herramientas, nombres = herr.map(function (x) { return x.name; });
  ok(herr.length >= 30 && herr.every(function (x) { return x.description && x.inputSchema && x.inputSchema.type === 'object'; }),
    'MCP: herramientas con descripción y esquema');
  ok(nombres.every(function (n) { return !/Acción desconocida/.test(api(n, {}).error || ''); }), 'MCP: cada herramienta tiene su acción');

  var clases = bien('listar_clases');
  ok(clases.length > 0 && clases.every(function (c) { return !('alumnos' in c) && !('numAlumnos' in c); }),
    'MCP: listar_clases sin alumnado');
  var cl = clases[0], uds = bien('listar_unidades_clase', { claseId: cl.claseId });
  var nuevaU = bien('crear_unidad', { claseId: cl.claseId, nombre: 'Ecosistemas (IA)', numero: 9 });
  ok(nuevaU.numero === 9 && bien('listar_unidades_clase', { claseId: cl.claseId }).length === uds.length + 1,
    'MCP: crear_unidad con número');
  bien('editar_unidad', { unidadId: nuevaU.unidadId, nombre: 'Ecosistemas' });
  var crits = bien('criterios_clase', { claseId: cl.claseId }).map(function (c) { return c.codigo; });
  ok(crits.length > 0, 'MCP: criterios_clase');

  var rub = bien('crear_rubrica', { rubrica: { nombre: 'Exposición oral',
    niveles: [{ etiqueta: 'En proceso', valor: 4 }, { etiqueta: 'Logrado', valor: 8 }],
    indicadores: [{ texto: 'Claridad', descriptores: ['Se entiende a ratos', 'Clara'] }, { texto: 'Contenido' }] } });
  ok(rub.rubricaId && rub.indicadores.length === 2, 'MCP: crear_rubrica');
  ok(bien('editar_rubrica', { rubricaId: rub.rubricaId, cambios: { nombre: 'Exposición' } }).indicadores.length === 2,
    'MCP: editar_rubrica funde (los indicadores siguen)');

  var acts = bien('crear_actividades', { unidadId: nuevaU.unidadId, actividades: [
    { nombre: 'Ficha 1', tipo: 'items', numItems: 5, criterios: crits.slice(0, 2) },
    { nombre: 'Exposición', tipo: 'rubrica', rubricaId: rub.rubricaId, criterioPorIndicador: [crits[0], crits[1] || crits[0]] },
    { nombre: 'Diario', tipo: 'texto' }] });
  ok(acts.length === 3 && acts[1].criterios.length > 0, 'MCP: crear_actividades (con rúbrica por indicador)');
  var ed = bien('editar_actividad', { actividadId: acts[0].actividadId, cambios: { peso: 2 } });
  ok(ed.peso === 2 && ed.numItems === 5 && ed.criterios.length === acts[0].criterios.length, 'MCP: editar_actividad funde');
  ok(/tipo/.test(api('editar_actividad', { actividadId: acts[0].actividadId, cambios: { tipo: 'nota' } }).error),
    'MCP: no cambia el tipo');
  ok(bien('editar_actividad', { actividadId: acts[0].actividadId, cambios: { notaPorCriterio: true } }).notaPorCriterio,
    'MCP: nota por criterio en una actividad sin notas');
  var notas = {}; notas[acts[0].actividadId] = { al_prueba: 4 };
  var cx = app(); cx.Notas.guardar_(cx.abrirCuaderno_(), nuevaU.unidadId, notas); gas.guardar();
  ok(/ya tiene notas/.test(api('editar_actividad', { actividadId: acts[0].actividadId, cambios: { notaPorCriterio: false } }).error),
    'MCP: con notas, la nota por criterio se cambia en la app');
  var cps = bien('crear_carpeta', { unidadId: nuevaU.unidadId, nombre: 'Trimestre 1', actividadIds: [acts[0].actividadId] });
  ok(cps.length === 1, 'MCP: crear_carpeta');
  ok(/carpeta/.test(api('editar_actividad', { actividadId: acts[0].actividadId, cambios: { carpetaId: 'cp_no' } }).error) &&
    /rúbrica/.test(api('crear_actividades', { unidadId: nuevaU.unidadId, actividades: [{ nombre: 'x', tipo: 'rubrica', rubricaId: 'rub_no' }] }).error),
    'MCP: no apunta a carpetas ni rúbricas que no existen');
  bien('editar_carpeta', { unidadId: nuevaU.unidadId, carpetaId: cps[0].carpetaId, color: '#3366cc' });
  bien('mover_a_carpeta', { unidadId: nuevaU.unidadId, carpetaId: cps[0].carpetaId, actividadIds: [acts[2].actividadId] });
  var vista = bien('ver_unidad', { unidadId: nuevaU.unidadId });
  ok(vista.actividades.filter(function (a) { return a.carpetaId === cps[0].carpetaId; }).length === 2 &&
    vista.carpetas[0].color === '#3366cc' && vista.rubricas.length === 1, 'MCP: ver_unidad (carpetas y rúbricas)');
  ok(JSON.stringify(vista).indexOf('alumn') < 0, 'MCP: ver_unidad sin alumnado');
  bien('reordenar_actividades', { unidadId: nuevaU.unidadId, actividadIds: acts.map(function (a) { return a.actividadId; }).reverse() });
  // Por lotes: o todo o nada.
  var lote = bien('editar_actividades', { cambios: [{ actividadId: acts[0].actividadId, peso: 3 }, { actividadId: acts[2].actividadId, nombre: 'Diario 2' }] });
  ok(lote.length === 2 && lote[0].peso === 3 && lote[1].nombre === 'Diario 2', 'MCP: editar_actividades en una petición');
  ok(/tipo/.test(api('editar_actividades', { cambios: [{ actividadId: acts[0].actividadId, peso: 5 }, { actividadId: acts[2].actividadId, tipo: 'nota' }] }).error) &&
    bien('ver_unidad', { unidadId: nuevaU.unidadId }).actividades.filter(function (x) { return x.actividadId === acts[0].actividadId; })[0].peso === 3,
    'MCP: editar_actividades con un cambio malo no aplica ninguno');
  ok(/nombre/.test(api('editar_actividades', { cambios: [{ actividadId: acts[0].actividadId, peso: 7 }, { actividadId: acts[2].actividadId, nombre: '   ' }] }).error) &&
    bien('ver_unidad', { unidadId: nuevaU.unidadId }).actividades.filter(function (x) { return x.actividadId === acts[0].actividadId; })[0].peso === 3,
    'MCP: editar_actividades valida como al guardar antes de escribir nada');
  bien('duplicar_actividad', { actividadId: acts[0].actividadId });
  ok(bien('cobertura_criterios', { claseId: cl.claseId }).some(function (c) { return c.actividades.length; }), 'MCP: cobertura_criterios');

  var copia = bien('clonar_unidad', { unidadId: nuevaU.unidadId });
  ok(bien('ver_unidad', { unidadId: copia.unidadId }).actividades.length === 4, 'MCP: clonar_unidad en la misma clase');
  if (clases[1]) {
    var otra = bien('clonar_unidad', { unidadId: nuevaU.unidadId, claseIds: [clases[1].claseId] });
    ok(otra.clases.length === 1, 'MCP: clonar_unidad en otra clase');
    var dest = bien('listar_unidades_clase', { claseId: clases[1].claseId });
    bien('copiar_actividad', { actividadId: acts[0].actividadId, unidadId: dest[0].unidadId });
  }

  // Sesiones y tareas, con la lógica del planificador.
  var ses = bien('crear_sesion', { sesion: { titulo: 'Repaso', descripcion: '**Juego**\n1. uno\n2. dos',
    criterios: crits.slice(0, 1), fechas: [{ claseId: cl.claseId, fecha: '2026-11-30' }] } });
  ok(ses.descripcion === '**Juego**\n\n1. uno\n2. dos' || /\*\*Juego\*\*/.test(ses.descripcion), 'MCP: crear_sesion (Markdown)');
  var ses2 = bien('editar_sesion', { sesionId: ses.sesionId, cambios: { titulo: 'Repaso final' } });
  ok(ses2.titulo === 'Repaso final' && /Juego/.test(ses2.descripcion) && ses2.criterios.length === 1, 'MCP: editar_sesion funde');
  ok(bien('listar_sesiones').some(function (s) { return s.sesionId === ses.sesionId; }), 'MCP: listar_sesiones');
  if (clases[1]) {
    bien('editar_sesion', { sesionId: ses.sesionId, cambios: { fechas: [{ claseId: clases[1].claseId, fecha: '2026-12-02' }] } });
    var f = bien('editar_sesion', { sesionId: ses.sesionId, cambios: { fechas: [{ claseId: cl.claseId, fecha: '2026-12-03' }] } }).fechas;
    ok(f.length === 2 && f.some(function (x) { return x.claseId === clases[1].claseId && x.fecha === '2026-12-02'; }),
      'MCP: editar_sesion con fechas no quita las otras clases');
  }
  // Descripción con todo el formato del editor: la IA la lee y la reescribe sin perder nada.
  var htmlRico = '<h2>Título</h2><p>Hola <s>tachado</s> y <mark>clave</mark></p><p><img data-drive="abcDEF123" data-w="300"></p>' +
    '<ul class="rt-check"><li data-done="1">hecho</li><li>pendiente</li></ul>';
  var rica = app().crearSesion({ tipo: 'clase', titulo: 'Rica', descripcion: htmlRico, asignaciones: [] });
  var lr = bien('listar_sesiones').filter(function (s) { return s.sesionId === rica.sesionId; })[0];
  ok(lr && lr.descripcionEditable && /^## Título\n/.test(lr.descripcion) && /- \[x\] hecho/.test(lr.descripcion),
    'MCP: descripción rica, en Markdown y editable');
  bien('editar_sesion', { sesionId: rica.sesionId, cambios: { titulo: 'Rica 2' } });
  var r2 = bien('editar_sesion', { sesionId: rica.sesionId, cambios: { descripcion: lr.descripcion + '\n\nAñadido' } });
  var enHoja = app().listarSesiones().filter(function (s) { return s.sesionId === rica.sesionId; })[0].descripcion;
  ok(r2.titulo === 'Rica 2' && enHoja === htmlRico + '<p>Añadido</p>', 'MCP: editar una descripción rica no pierde nada (' + enHoja + ')');
  var sucia = bien('crear_sesion', { sesion: { titulo: 'X', descripcion: '<p><img src=x onerror=alert(1)><a href="javascript:x">y</a></p>' } });
  var guardada = app().listarSesiones().filter(function (s) { return s.sesionId === sucia.sesionId; })[0].descripcion;
  ok(guardada === '<p>y</p>', 'MCP: el HTML que llega se limpia (' + guardada + ')');
  ok(/No encuentro esa clase/.test(api('crear_sesion', { titulo: 'X', fechas: [{ claseId: 'ev_inventada', fecha: '2026-12-01' }] }).error) &&
    /No encuentro esa sesión/.test(api('crear_tarea', { texto: 'X', sesionId: 'ses_inventada' }).error),
    'MCP: ids inventados por la IA dan un error claro (sin dejar huérfanos)');
  var antesS = app().listarSesiones().length;
  var varias = bien('crear_sesiones', { sesiones: [{ titulo: 'S1', descripcion: '**uno**' }, { titulo: 'S2', fechas: [{ claseId: cl.claseId, fecha: '2026-12-09' }] }] });
  ok(varias.length === 2 && varias[1].fechas[0].fecha && app().listarSesiones().length === antesS + 2, 'MCP: crear_sesiones en una petición');
  ok(/título/.test(api('crear_sesiones', { sesiones: [{ titulo: 'S3' }, { titulo: '' }] }).error) && app().listarSesiones().length === antesS + 2,
    'MCP: crear_sesiones con una sesión mala no crea ninguna');
  var t = bien('crear_tarea', { tarea: { texto: 'Corregir', vence: '2026-12-01', clases: [cl.claseId] } });
  bien('editar_tarea', { tareaId: t.tareaId, cambios: { hecha: true } });
  var tareas = app().getTareas();
  ok(tareas.some(function (x) { return x.id === t.tareaId && x.texto === 'Corregir' && x.hecha; }),
    'MCP: la tarea se cifra con la clave de la app (la app la lee)');

  // Sin la clave, nada que dependa del cifrado sigue adelante.
  delete propsApi.CIF_KEY;
  ok(/CIF_KEY/.test(api('listar_tareas').error), 'MCP: sin CIF_KEY avisa en vez de usar otra clave');
  propsApi.CIF_KEY = clave;
  ok(Object.keys(userApi).length === 0, 'MCP: la API no escribe en sus propiedades de usuario');

  // El curso activo lo sigue la API sin volver a descargar el código (lo lee del cuaderno).
  app().cambiarCurso('2019-2020');
  ok(bien('listar_clases').length === 0, 'MCP: al cambiar de curso en la app, la API ve el nuevo (sin clases)');
  app().cambiarCurso(ctxApp.Cursos.actual_());
  ok(bien('listar_clases').length === clases.length, 'MCP: y al volver, sus clases');

  // Otro esquema en el cuaderno: sirve si solo trae columnas de más; si no, avisa qué hacer.
  var ssApp = app().abrirCuaderno_(), vEsq = ctxApp.CONFIG.ESQUEMA_VERSION;
  var shU = ssApp.getSheetByName('_unidades'), cabU = shU.getRange(1, 1, 1, shU.getLastColumn()).getValues()[0];
  function esquema(v, cab) {
    var cx = app(), ss = cx.abrirCuaderno_(), sh = ss.getSheetByName('_unidades');
    cx.Datos.setMeta_(ss, 'esquemaVersion', v);
    sh.getRange(1, 1, 1, Math.max(cab.length, sh.getLastColumn())).setValues([cab.concat(new Array(Math.max(0, sh.getLastColumn() - cab.length)).fill(''))]);
    gas.guardar();
  }
  esquema(vEsq + 1, cabU.concat(['nueva']));
  ok(api('listar_clases').ok, 'MCP: un cuaderno más nuevo con columnas de más sigue sirviendo');
  esquema(vEsq + 2, ['unidadId', 'evalId', 'otraCosa'].concat(cabU.slice(3)));
  ok(/Descárgalo de nuevo/.test(api('listar_clases').error) && app().datosConectorIA().api.estado === 'roto',
    'MCP: una cabecera cambiada pide el código nuevo (y Ajustes lo avisa)');
  esquema(vEsq - 1, cabU.slice(0, cabU.length - 1));
  ok(/abre la app/.test(api('listar_clases').error), 'MCP: un cuaderno ANTERIOR sin las columnas nuevas pide abrir la app');
  esquema(vEsq + 4, cabU.slice(0, cabU.length - 1));
  ok(/Descárgalo de nuevo/.test(api('listar_clases').error), 'MCP: un cuaderno MÁS NUEVO al que le falta algo pide el código nuevo');
  esquema(vEsq, cabU);
  ok(api('listar_clases').ok && app().datosConectorIA().api.estado === 'ok', 'MCP: y con el esquema de siempre, vuelve a ir');
  var cxc = app(), ssc = cxc.abrirCuaderno_();
  cxc.Datos.setMeta_(ssc, 'mcpCompat', cxc.CONFIG.MCP_COMPAT + 1); gas.guardar();
  ok(/Descárgalo de nuevo/.test(api('listar_clases').error), 'MCP: un cambio no aditivo (MCP_COMPAT) pide el código nuevo');
  cxc = app(); cxc.Datos.setMeta_(cxc.abrirCuaderno_(), 'mcpCompat', cxc.CONFIG.MCP_COMPAT); gas.guardar();
  ok(api('listar_clases').ok, 'MCP: con el MCP_COMPAT de siempre, vuelve a ir');

  // Argumentos planos (servidor 3): mismas acciones.
  ok(bien('editar_sesion', { sesionId: ses.sesionId, titulo: 'Plano' }).titulo === 'Plano' &&
    bien('crear_rubrica', { nombre: 'Plana', niveles: [{ etiqueta: 'a', valor: 1 }, { etiqueta: 'b', valor: 9 }],
      indicadores: [{ texto: 'x' }, { texto: 'y' }, { texto: 'z' }] }).indicadores.map(function (i) { return i.peso; }).join() === '34,33,33',
    'MCP: argumentos planos y pesos de rúbrica que suman 100');

  // La app ve lo creado.
  var rj = app().getRejilla(nuevaU.unidadId);
  ok(rj && rj.actividades && rj.actividades.length === 4, 'MCP: la app ve las actividades creadas');
  fs.rmSync(tmp, { recursive: true, force: true });
};

if (require.main === module) {
  var fallos = 0, n = 0;
  module.exports(function (c, m) { n++; if (!c) { fallos++; console.error('  ✗ ' + m); } });
  console.log(fallos ? fallos + ' de ' + n + ' pruebas fallan' : 'API del conector: ' + n + ' pruebas OK');
  process.exit(fallos ? 1 : 0);
}
