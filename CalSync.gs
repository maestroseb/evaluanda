/**
 * Publicación de las sesiones de una CLASE en un calendario de Google, para
 * compartir con las familias (Camino 1).
 *
 * - Un calendario secundario por clase, creado por la app (scope acotado
 *   calendar.app.created: la app SOLO toca los calendarios que ella crea, nunca
 *   los personales del profe).
 * - Sincronización UNIDIRECCIONAL: Evaluanda manda; el calendario es un reflejo.
 * - Cada sesión con fecha → un evento con id determinista (idempotente: al
 *   resincronizar se actualiza, no se duplica; lo que ya no existe se borra).
 * - El calendario se hace público; se comparte por su enlace / .ics.
 *
 * Todo tras FLAGS.planner. Se usa el SERVICIO AVANZADO de Calendar (no UrlFetch
 * a la API REST): con el proyecto GCP por defecto de Apps Script la API no se
 * puede habilitar a mano (403 «API has not been used in project»), mientras que
 * el servicio avanzado la habilita solo. Los scopes del manifiesto mandan, así
 * que se mantiene el acotado calendar.app.created.
 */

/** Sincroniza (crea/actualiza) el calendario de la clase y devuelve sus enlaces. */
function sincronizarClaseCalendar(evalId) {
  exigirPermiso_('calendar');
  return CalSync.sincronizar_(abrirCuaderno_(), evalId);
}
/** Estado de publicación de todas las clases del curso activo (para la UI). */
function estadoCalendariosClases() {
  return CalSync.estado_(abrirCuaderno_());
}
/** Activa/desactiva la actualización automática (a las 14:00 y a las 02:00). */
function activarAutoCalSync(activar) {
  if (activar) { exigirPermiso_('calendar'); exigirPermiso_('tareas'); }
  return CalSync.activarAuto_(!!activar);
}
/** ¿Está activada la actualización automática para este profe? */
function estadoAutoCalSync() {
  return CalSync.autoActivo_();
}
/** Tarea programada: resincroniza todos los calendarios publicados del profe. */
function autoCalSyncTick() {
  try { CalSync.sincronizarTodas_(abrirCuaderno_()); } catch (e) {}
}

/**
 * AGENDA PERSONAL: vuelca las reuniones y los eventos del profe en un
 * calendario SUYO (creado por la app), con recordatorios. Al ser un calendario
 * de su propia cuenta, le aparece en Google Calendar y los avisos le llegan al
 * móvil como los de cualquier otro evento. No se comparte con nadie.
 */
function sincronizarAgenda() {
  exigirPermiso_('calendar');
  return CalSync.sincronizarAgenda_(abrirCuaderno_());
}

/** Estado de la agenda: si está activa, su enlace y los recordatorios. */
function estadoAgenda() {
  return CalSync.estadoAgenda_(abrirCuaderno_());
}

/** Minutos de antelación de los avisos (lista de números) y si incluye el horario de clases. */
function guardarRecordatoriosAgenda(minutos, conClases) {
  return CalSync.guardarRecordatorios_(minutos, conClases);
}

/** Deja de sincronizar (el calendario y sus eventos siguen en Google Calendar). */
function desactivarAgenda() {
  return CalSync.desactivarAgenda_(abrirCuaderno_());
}

var CalSync = (function () {

  var TZ = 'Europe/Madrid';

  function hoja_(ss) { return ss.getSheetByName(HOJAS.CALSYNC); }

  /** Traduce los errores del servicio avanzado a mensajes accionables. */
  function motivo_(e) { return String((e && e.message) || e || ''); }
  function esPermisos_(e) { return /insufficient|scope|PERMISSION_DENIED/i.test(motivo_(e)); }

  // --- vínculo clase → calendarId (pestaña _calsync) ---
  function calIdDe_(ss, evalId, valores) {
    var datos = valores || hoja_(ss).getDataRange().getValues();
    for (var i = 1; i < datos.length; i++) if (datos[i][0] === evalId) return datos[i][1] || '';
    return '';
  }
  function guardarCalId_(ss, evalId, calId) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, evalId);
    var vals = [evalId, calId, new Date().toISOString()];
    if (fila < 0) sh.appendRow(vals); else sh.getRange(fila, 1, 1, 3).setValues([vals]);
  }

  // --- datos de la clase (nombre visible + horario) ---
  function claseInfo_(ss, evalId) {
    var sh = ss.getSheetByName(HOJAS.EVALUACIONES);
    var fila = Datos.filaDeId_(sh, evalId);
    if (fila < 0) return null;
    var f = sh.getRange(fila, 1, 1, sh.getLastColumn()).getValues()[0];
    var nombre = f[6] || f[2] || 'Clase'; // nombre || area
    var grupo = '';
    if (f[1]) {
      var shC = ss.getSheetByName(HOJAS.CLASES);
      var fc = Datos.filaDeId_(shC, f[1]);
      if (fc > 0) grupo = shC.getRange(fc, 2).getValue() || '';
    }
    var horario = [];
    try { horario = JSON.parse(f[10] || '[]') || []; } catch (e) {}
    return { nombre: nombre, grupo: grupo, horario: horario,
      etiqueta: nombre + (grupo ? ' · ' + grupo : '') };
  }

  // --- crear (o reutilizar) el calendario público de la clase ---
  function asegurarCalendario_(ss, evalId, info) {
    var calId = calIdDe_(ss, evalId);
    if (calId) {
      // ¿Sigue existiendo? (el profe pudo borrarlo a mano).
      try { Calendar.Calendars.get(calId); } catch (e) { calId = ''; }
    }
    if (calId) {
      // Asegura que es público: un intento anterior pudo crearlo sin llegar
      // a compartirlo (p. ej. cuando faltaba el permiso de ACL).
      asegurarPublico_(calId);
      return calId;
    }
    var creado;
    try {
      creado = Calendar.Calendars.insert({
        summary: 'Evaluanda · ' + info.etiqueta, timeZone: TZ,
        description: 'Sesiones de «' + info.etiqueta + '» publicadas desde Evaluanda.'
      });
    } catch (e) {
      // Caso típico: la sesión se autorizó ANTES de que la app pidiera el
      // permiso de Calendario → re-autorizar.
      if (esPermisos_(e)) {
        throw new Error('Falta el permiso de Calendario: recarga la app y acepta ' +
          'la pantalla de permisos nueva (si no aparece, cierra sesión y vuelve a entrar).');
      }
      throw new Error('No se pudo crear el calendario: ' + motivo_(e));
    }
    calId = creado.id;
    guardarCalId_(ss, evalId, calId);
    asegurarPublico_(calId);
    return calId;
  }

  /**
   * Hace público el calendario (idempotente: reinsertar la misma regla no
   * duplica). En dominios educativos el administrador puede prohibirlo: se
   * avisa en vez de callar (el enlace no serviría fuera del dominio).
   */
  function asegurarPublico_(calId) {
    try {
      Calendar.Acl.insert({ role: 'reader', scope: { type: 'default' } }, calId);
    } catch (e) {
      throw new Error('Calendario creado, pero no se pudo hacer público ' +
        '(las familias fuera del dominio no lo verían). Motivo: ' + motivo_(e));
    }
  }

  // --- id determinista del evento (idempotencia sin guardar eventIds) ---
  function eventId_(sesionId, evalId) {
    // Calendar exige [a-v0-9], 5-1024 chars: los ids del cuaderno ya son hex+_.
    return ('s' + sesionId + evalId).replace(/[^a-v0-9]/gi, '').toLowerCase().slice(0, 900);
  }

  function textoPlano_(html) {
    return String(html || '')
      .replace(/<li[^>]*>/gi, '\n• ').replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
  }
  function isoMasUno_(iso) {
    var p = iso.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    d.setUTCDate(d.getUTCDate() + 1);
    return Utilities.formatDate(d, 'UTC', 'yyyy-MM-dd');
  }
  function diaSem_(iso) { var p = iso.split('-'); return (new Date(+p[0], +p[1] - 1, +p[2]).getDay() + 6) % 7; }
  function horaEnDia_(horario, iso) {
    var dia = diaSem_(iso), h = '';
    (horario || []).forEach(function (x) { if (x.dia === dia && x.hora) h = x.hora; });
    return /^\d{2}:\d{2}$/.test(h) ? h : '';
  }
  function masUnaHora_(hhmm) {
    var p = hhmm.split(':'), hh = (+p[0] + 1) % 24;
    return ('0' + hh).slice(-2) + ':' + p[1];
  }

  function cuerpoEvento_(s, a, info) {
    var iso = a.fecha, hora = horaEnDia_(info.horario, iso);
    var desc = textoPlano_(s.descripcion);
    if ((s.criterios || []).length) desc += (desc ? '\n\n' : '') + 'Criterios: ' + s.criterios.join(', ');
    if (a.observaciones) desc += (desc ? '\n\n' : '') + 'Obs.: ' + a.observaciones;
    var ev = { id: eventId_(s.sesionId, a.evalId), summary: s.titulo || 'Sesión',
      description: desc, source: { title: 'Evaluanda', url: 'https://evaluanda' } };
    if (hora) {
      ev.start = { dateTime: iso + 'T' + hora + ':00', timeZone: TZ };
      ev.end = { dateTime: iso + 'T' + masUnaHora_(hora) + ':00', timeZone: TZ };
    } else {
      ev.start = { date: iso };
      ev.end = { date: isoMasUno_(iso) };
    }
    return ev;
  }

  function volcar_(calId, ev) {
    try { Calendar.Events.insert(ev, calId); }
    catch (e) { // ya existía (u otro conflicto): actualizar
      try { Calendar.Events.update(ev, calId, ev.id); } catch (e2) {}
    }
  }

  function sincronizar_(ss, evalId) {
    var info = claseInfo_(ss, evalId);
    if (!info) throw new Error('Clase no encontrada.');
    var calId = asegurarCalendario_(ss, evalId, info);

    // Eventos que DEBEN existir: sesiones de tipo clase con asignación a esta
    // clase y fecha.
    var esperados = {};
    Planner.listar_(ss).forEach(function (s) {
      if ((s.tipo || 'clase') !== 'clase') return;
      (s.asignaciones || []).forEach(function (a) {
        if (a.evalId !== evalId || !a.fecha) return;
        var ev = cuerpoEvento_(s, a, info);
        esperados[ev.id] = true;
        volcar_(calId, ev);
      });
    });

    // Borra los eventos que ya no correspondan a ninguna sesión (huérfanos).
    try {
      var lst = Calendar.Events.list(calId, { maxResults: 2500, showDeleted: false });
      (lst.items || []).forEach(function (it) {
        if (it.id && !esperados[it.id]) {
          try { Calendar.Events.remove(calId, it.id); } catch (e) {}
        }
      });
    } catch (e) { /* la limpieza nunca rompe la publicación */ }

    return enlaces_(calId, Object.keys(esperados).length);
  }

  function enlaces_(calId, n) {
    var cid = Utilities.base64EncodeWebSafe(calId).replace(/=+$/, '');
    return {
      calendarId: calId, n: n,
      // Vista web del calendario (se abre sin cuenta; ideal para familias):
      verUrl: 'https://calendar.google.com/calendar/embed?src=' + encodeURIComponent(calId) + '&ctz=' + encodeURIComponent(TZ),
      // «Añadir a mi Google Calendar» (familias con cuenta Google):
      addUrl: 'https://calendar.google.com/calendar/r?cid=' + cid,
      // Suscripción por .ics (cualquier app de calendario):
      icalUrl: 'https://calendar.google.com/calendar/ical/' + encodeURIComponent(calId) + '/public/basic.ics'
    };
  }

  function estado_(ss) {
    var sh = hoja_(ss);
    var mapa = {};
    var datos = sh.getDataRange().getValues();
    for (var i = 1; i < datos.length; i++) if (datos[i][0]) mapa[datos[i][0]] = datos[i][1] || '';
    return mapa; // { evalId: calendarId }
  }

  // ---------- agenda personal (reuniones y eventos, con recordatorios) ----------
  // Se guarda en la misma pestaña _calsync con una clave reservada, así viaja en
  // la copia de seguridad del cuaderno como el resto de vínculos.
  var AGENDA_KEY = '__agenda__';
  // Por defecto: la víspera y media hora antes.
  var RECORD_DEF = [1440, 30];
  // Google admite como mucho 5 recordatorios por evento.
  var RECORD_MAX = 5;
  // En un evento de día completo, «la víspera» se pone a las 9:00 y no a
  // medianoche (1440 min): un aviso a las 00:00 no lo lee nadie.
  var VISPERA_9H = 15 * 60;

  function recordatorios_() {
    var raw = PropertiesService.getUserProperties().getProperty('agendaRecordatorios');
    if (!raw) return RECORD_DEF.slice();
    try {
      var v = JSON.parse(raw);
      return Array.isArray(v) ? v : RECORD_DEF.slice();
    } catch (e) { return RECORD_DEF.slice(); }
  }

  /** ¿La agenda incluye el horario de clases? (preferencia del profe). */
  function conClases_() {
    return PropertiesService.getUserProperties().getProperty('agendaClases') === '1';
  }

  function guardarRecordatorios_(minutos, conClases) {
    if (conClases != null) PropertiesService.getUserProperties().setProperty('agendaClases', conClases ? '1' : '');
    var lista = (Array.isArray(minutos) ? minutos : [])
      .map(function (m) { return Math.max(0, Math.min(40320, Math.round(Number(m) || 0))); })
      .filter(function (m, i, arr) { return arr.indexOf(m) === i; })  // sin repetidos
      .sort(function (a, b) { return b - a; })                        // del más lejano al más cercano
      .slice(0, RECORD_MAX);
    PropertiesService.getUserProperties().setProperty('agendaRecordatorios', JSON.stringify(lista));
    return { recordatorios: lista };
  }

  /**
   * Calendario propio del profe. A diferencia de los de clase, este NO se hace
   * público: es su agenda, no se comparte con nadie.
   */
  function asegurarAgenda_(ss) {
    var calId = calIdDe_(ss, AGENDA_KEY);
    if (calId) {
      try { Calendar.Calendars.get(calId); return calId; } catch (e) { calId = ''; }
    }
    var creado;
    try {
      creado = Calendar.Calendars.insert({
        summary: 'Evaluanda — Mi agenda', timeZone: TZ,
        description: 'Tus reuniones y eventos de Evaluanda. Privado: no se comparte con nadie.'
      });
    } catch (e) {
      if (esPermisos_(e)) {
        throw new Error('Falta el permiso de Calendario: recarga la app y acepta ' +
          'la pantalla de permisos nueva (si no aparece, cierra sesión y vuelve a entrar).');
      }
      throw new Error('No se pudo crear el calendario: ' + motivo_(e));
    }
    guardarCalId_(ss, AGENDA_KEY, creado.id);
    return creado.id;
  }

  /** Recordatorios de un evento, adaptados a si tiene hora o es de día completo. */
  function avisos_(mins, conHora) {
    var lista = conHora
      ? mins
      // Sin hora el evento empieza a medianoche: los avisos de minutos u horas
      // caerían de madrugada. Se deja uno solo, la víspera a las 9:00.
      : (mins.length ? [VISPERA_9H] : []);
    return {
      useDefault: false,
      overrides: lista.slice(0, RECORD_MAX).map(function (m) {
        return { method: 'popup', minutes: m };
      })
    };
  }

  function cuerpoAgenda_(s, a, mins) {
    var iso = a.fecha, hora = Planner.horaValida_(a.hora);
    var cat = Planner.etiquetaCategoria_(s.categoria);
    var desc = textoPlano_(s.descripcion);
    if (s.enlace) desc += (desc ? '\n\n' : '') + 'Enlace: ' + s.enlace;
    if (s.actaUrl) desc += (desc ? '\n\n' : '') + 'Acta: ' + s.actaUrl;
    var ev = {
      id: eventId_(s.sesionId, 'agenda'),
      summary: (cat ? cat + ': ' : '') + (s.titulo || 'Reunión'),
      description: desc,
      reminders: avisos_(mins, !!hora)
    };
    // El enlace también como "ubicación": Google Calendar lo enseña como botón de
    // acceso en el aviso del móvil (justo lo útil de una reunión telemática).
    if (s.enlace) ev.location = s.enlace;
    if (hora) {
      ev.start = { dateTime: iso + 'T' + hora + ':00', timeZone: TZ };
      ev.end = { dateTime: iso + 'T' + masUnaHora_(hora) + ':00', timeZone: TZ };
    } else {
      ev.start = { date: iso };
      ev.end = { date: isoMasUno_(iso) };
    }
    return ev;
  }

  // --- horario de clases: un evento SEMANAL por tramo (del inicio al fin del
  // curso, sin los festivos). Pocos eventos (uno por tramo), así la
  // sincronización es rápida. Sin avisos: serían varios cada día.
  function yyyymmdd_(iso) { return iso.replace(/-/g, ''); }
  function sumarDias_(iso, n) {
    var p = iso.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
    return Utilities.formatDate(d, 'UTC', 'yyyy-MM-dd');
  }
  /** Eventos semanales del horario de las clases del curso activo (sin calendario del curso: ninguno). */
  function eventosHorario_(ss) {
    var curso = Cursos.activo_(), cal = Calendario.obtener_(ss, curso);
    if (!cal.inicio || !cal.fin) return null;
    var festivos = {}; // día sin clase → true
    cal.festivos.forEach(function (f) {
      for (var d = f.desde; d && d <= (f.hasta || f.desde); d = sumarDias_(d, 1)) festivos[d] = true;
    });
    var out = [];
    Evaluaciones.listar_(ss).forEach(function (ev) {
      if (ev.archivado || ev.grupoArchivado || (ev.cursoAcademico && ev.cursoAcademico !== curso)) return;
      var titulo = ev.nombre + (ev.claseNombre ? ' · ' + ev.claseNombre : '');
      ev.horario.forEach(function (h) {
        if (!h.hora) return;
        var ini = cal.inicio;                                   // primer día con ese tramo
        while (diaSem_(ini) !== h.dia) ini = sumarDias_(ini, 1);
        if (ini > cal.fin) return;
        var t = h.hora.replace(':', '') + '00', exc = [];
        for (var d = ini; d <= cal.fin; d = sumarDias_(d, 7)) if (festivos[d]) exc.push(yyyymmdd_(d) + 'T' + t);
        var rec = ['RRULE:FREQ=WEEKLY;UNTIL=' + yyyymmdd_(cal.fin) + 'T235959Z'];
        if (exc.length) rec.push('EXDATE;TZID=' + TZ + ':' + exc.join(','));
        out.push({
          id: eventId_('h' + h.dia + t, ev.evalId), summary: titulo,
          start: { dateTime: ini + 'T' + h.hora + ':00', timeZone: TZ },
          end: { dateTime: ini + 'T' + (h.fin || masUnaHora_(h.hora)) + ':00', timeZone: TZ },
          recurrence: rec, reminders: { useDefault: false, overrides: [] }
        });
      });
    });
    return out;
  }

  function sincronizarAgenda_(ss) {
    var calId = asegurarAgenda_(ss);
    var mins = recordatorios_();
    var esperados = {}, sinCalendario = false;
    if (conClases_()) {
      var hor = eventosHorario_(ss);
      sinCalendario = !hor;
      (hor || []).forEach(function (ev) { esperados[ev.id] = true; volcar_(calId, ev); });
    }
    Planner.listar_(ss).forEach(function (s) {
      var tipo = s.tipo || 'clase';
      if (tipo !== 'evento' && tipo !== 'reunion') return;
      (s.asignaciones || []).forEach(function (a) {
        if (!a.fecha) return;
        var ev = cuerpoAgenda_(s, a, mins);
        esperados[ev.id] = true;
        volcar_(calId, ev);
      });
    });
    // Lo que ya no existe en el planificador se retira del calendario.
    try {
      var lst = Calendar.Events.list(calId, { maxResults: 2500, showDeleted: false });
      (lst.items || []).forEach(function (it) {
        if (it.id && !esperados[it.id]) {
          try { Calendar.Events.remove(calId, it.id); } catch (e) {}
        }
      });
    } catch (e) { /* la limpieza nunca rompe la sincronización */ }
    var r = estadoAgenda_(ss, Object.keys(esperados).length);
    r.sinCalendario = sinCalendario;
    return r;
  }

  /**
   * Estado de la agenda SIN llamar a la API. Antes se comprobaba con
   * Calendar.Calendars.get() que el calendario siguiera existiendo, y esa
   * llamada dejaba el modal en blanco un par de segundos al abrirlo. No hace
   * falta aquí: asegurarAgenda_ lo comprueba (y lo recrea) al sincronizar, que
   * es cuando de verdad importa.
   */
  function estadoAgenda_(ss, n) {
    var calId = calIdDe_(ss, AGENDA_KEY);
    return {
      activa: !!calId, calendarId: calId, n: n || 0,
      recordatorios: recordatorios_(), clases: conClases_(),
      auto: autoActivo_(),
      verUrl: calId
        ? 'https://calendar.google.com/calendar/r?cid=' +
          Utilities.base64EncodeWebSafe(calId).replace(/=+$/, '')
        : ''
    };
  }

  /**
   * ¿Hay agenda vinculada? Solo mira la hoja, sin llamar a Calendar: lo usa el
   * estado inicial, que se pide en CADA arranque y no puede pagar una llamada
   * a la API por algo que la mayoría no tiene activado.
   */
  function agendaVinculada_(ss, valores) { return !!calIdDe_(ss, AGENDA_KEY, valores); }

  /** Deja de sincronizar. El calendario NO se borra: es del profe. */
  function desactivarAgenda_(ss) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, AGENDA_KEY);
    if (fila > 0) sh.deleteRow(fila);
    return { activa: false };
  }

  // --- actualización automática (triggers programados del propio profe) ---
  var TICK = 'autoCalSyncTick';

  function triggersTick_() {
    return ScriptApp.getProjectTriggers().filter(function (t) {
      return t.getHandlerFunction() === TICK;
    });
  }
  function autoActivo_() { return triggersTick_().length > 0; }

  function activarAuto_(activar) {
    // Limpia los existentes (evita duplicados) y, si procede, crea 14:00 y 02:00.
    triggersTick_().forEach(function (t) { ScriptApp.deleteTrigger(t); });
    if (activar) {
      ScriptApp.newTrigger(TICK).timeBased().atHour(14).everyDays(1).create();
      ScriptApp.newTrigger(TICK).timeBased().atHour(2).everyDays(1).create();
    }
    return { activo: activar };
  }

  /** Resincroniza todas las clases ya publicadas (una a una, sin cortar por un fallo). */
  function sincronizarTodas_(ss) {
    var datos = hoja_(ss).getDataRange().getValues(), n = 0;
    for (var i = 1; i < datos.length; i++) {
      if (!datos[i][0] || datos[i][0] === AGENDA_KEY) continue; // la agenda va aparte
      try { sincronizar_(ss, datos[i][0]); n++; } catch (e) {}
    }
    // La agenda personal solo si el profe la tiene activada.
    try { if (calIdDe_(ss, AGENDA_KEY)) sincronizarAgenda_(ss); } catch (e) {}
    return { clases: n };
  }

  return { sincronizar_: sincronizar_, estado_: estado_,
    activarAuto_: activarAuto_, autoActivo_: autoActivo_, sincronizarTodas_: sincronizarTodas_,
    sincronizarAgenda_: sincronizarAgenda_, estadoAgenda_: estadoAgenda_,
    agendaVinculada_: agendaVinculada_,
    guardarRecordatorios_: guardarRecordatorios_, desactivarAgenda_: desactivarAgenda_ };
})();
