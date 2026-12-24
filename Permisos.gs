/**
 * Permisos de Google (consentimiento por partes).
 *
 * Google deja desmarcar casillas en la ventana de permisos, y la app no se
 * entera hasta que algo falla. Aquí se agrupan los scopes del manifiesto por
 * función y se comprueba cuáles faltan (ScriptApp.getAuthorizationInfo).
 *
 * NO se usa getAuthorizationUrl(): lleva al proyecto de Apps Script y, a quien
 * no es editor, Google le ofrece «Solicitar acceso» (llegaban peticiones de
 * acceso al código). Para conceder lo que falta se guía al profe: quitar
 * Evaluanda en los permisos de su cuenta y volver a abrirla (Google vuelve a
 * mostrar la ventana completa).
 *
 *  - Imprescindibles (cuaderno): se comprueban al abrir la app (doGet).
 *  - El resto: al usar la función (exigirPermiso_ lanza «PERMISO:id» y el
 *    cliente lo convierte en un aviso con los pasos).
 *  - Ajustes → Permisos: el estado de todos (estadoPermisos).
 */

var PERMISOS_ = [
  { id: 'cuaderno', nombre: 'Tu cuaderno (Hojas de cálculo y Drive)', imprescindible: true,
    para: 'guardar tus clases, notas y archivos en tu Drive',
    scopes: ['https://www.googleapis.com/auth/spreadsheets', 'https://www.googleapis.com/auth/drive.file',
      'https://www.googleapis.com/auth/userinfo.email'] },
  { id: 'classroom', nombre: 'Google Classroom (solo lectura)',
    para: 'traer tus cursos y el nombre del alumnado',
    scopes: ['https://www.googleapis.com/auth/classroom.courses.readonly',
      'https://www.googleapis.com/auth/classroom.rosters.readonly'] },
  // Aparte del anterior: quien no trae notas puede dejar esta casilla sin marcar.
  { id: 'classroomnotas', nombre: 'Notas de Google Classroom (solo lectura)',
    para: 'traer a la rejilla las notas de tus tareas de Classroom',
    scopes: ['https://www.googleapis.com/auth/classroom.coursework.students.readonly'] },
  { id: 'calendar', nombre: 'Google Calendar (solo calendarios creados por la app)',
    para: 'publicar el calendario de tus clases y tu agenda con avisos',
    scopes: ['https://www.googleapis.com/auth/calendar.app.created', 'https://www.googleapis.com/auth/calendar.acls'] },
  { id: 'docs', nombre: 'Google Docs', para: 'generar informes y PDF',
    scopes: ['https://www.googleapis.com/auth/documents'] },
  { id: 'externo', nombre: 'Conexión con servicios externos',
    para: 'imágenes web, fotos de perfil, el currículo y los PDF',
    scopes: ['https://www.googleapis.com/auth/script.external_request'] },
  { id: 'correo', nombre: 'Enviar correo en tu nombre', para: 'las invitaciones del centro',
    scopes: ['https://www.googleapis.com/auth/script.send_mail'] },
  { id: 'tareas', nombre: 'Tareas automáticas', para: 'actualizar solos el calendario y el centro cada noche',
    scopes: ['https://www.googleapis.com/auth/script.scriptapp'] },
  { id: 'perfil', nombre: 'Tu nombre y foto de Google', para: 'mostrar tu perfil en la app',
    scopes: ['https://www.googleapis.com/auth/userinfo.profile'] }
];

/** Estado de todos los permisos: [{id, nombre, para, imprescindible, ok}]. */
function estadoPermisos() {
  return PERMISOS_.map(function (p) {
    return { id: p.id, nombre: p.nombre, para: p.para, imprescindible: !!p.imprescindible, ok: concedido_(p.scopes) };
  });
}

/** ¿Están concedidos esos scopes? (sin forma de saberlo, sí: que lo diga la propia llamada) */
function concedido_(scopes) {
  try {
    return ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL, scopes)
      .getAuthorizationStatus() !== ScriptApp.AuthorizationStatus.REQUIRED;
  } catch (e) {
    return true;
  }
}

/** Permisos de la cuenta de Google del profe (ahí se quita Evaluanda para volver a autorizar). */
var URL_PERMISOS_CUENTA_ = 'https://myaccount.google.com/connections';

function permisoDe_(id) { return PERMISOS_.filter(function (p) { return p.id === id; })[0]; }

/** Si falta el permiso `id`, corta con «PERMISO:id» (el cliente ofrece concederlo). */
function exigirPermiso_(id) {
  if (!concedido_(permisoDe_(id).scopes)) throw new Error('PERMISO:' + id);
}

/** Página que se sirve al abrir la app sin los permisos imprescindibles. */
function paginaFaltanPermisos_() {
  var p = permisoDe_('cuaderno');
  var html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<div style="font-family:system-ui,sans-serif;max-width:460px;margin:12vh auto;padding:0 20px;line-height:1.5">' +
    '<h2 style="margin:0 0 12px">Falta un permiso para abrir ' + CONFIG.NOMBRE_APP + '</h2>' +
    '<p>La app necesita acceso a <b>' + p.nombre + '</b> para ' + p.para + '. ' +
    'Al autorizarla se quedó sin marcar.</p>' +
    '<ol style="padding-left:20px"><li>Abre los permisos de tu cuenta y, en <b>' + CONFIG.NOMBRE_APP +
    '</b>, pulsa «Eliminar todas las conexiones» (no borra nada tuyo).</li>' +
    '<li>Vuelve a abrir ' + CONFIG.NOMBRE_APP + ' y, en la ventana de Google, <b>marca todas las casillas</b>.</li></ol>' +
    '<p><a href="' + URL_PERMISOS_CUENTA_ + '" target="_blank" rel="noopener" style="display:inline-block;' +
    'background:#1a73e8;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">' +
    'Abrir los permisos de mi cuenta</a></p></div>';
  return HtmlService.createHtmlOutput(html).setTitle(CONFIG.NOMBRE_APP)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
