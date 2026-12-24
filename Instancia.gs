/**
 * Instancia: comunidad autónoma de ESTA instalación de la app.
 *
 * Viven en las PROPIEDADES DEL SCRIPT (no en Config.gs) para que las
 * actualizaciones del código no las pisen:
 *   CCAA        clave de la comunidad (ver CCAA_ más abajo).
 *   MAPA_URLS   opcional: URLs propias del mapa curricular (JSON públicos, una
 *               por línea o separadas por comas). Sustituyen a las de la CCAA
 *               (y entonces no se usan los saberes básicos de la CCAA).
 *   RESPONSABLE opcional: correo de quien responde de la instalación (Config.gs).
 * CCAA la fija quien instala la app en el primer arranque
 * (paginaInstalacion_); después solo se cambian desde el editor (⚙ Configuración
 * del proyecto → Propiedades de la secuencia de comandos).
 *
 * Sin CCAA guardada, una cuenta de la Junta de Andalucía se toma como Andalucía
 * (y se guarda): la instancia original sigue igual sin configurar nada.
 */

/** Comunidades: mapa curricular publicado (si lo hay) y plataforma de gestión. */
var CCAA_ = {
  andalucia: { nombre: 'Andalucía', plataforma: 'Séneca', mapas: [
    'https://evaluanda.github.io/data/mapa-curricular.json',
    'https://evaluanda.github.io/data/mapa-secundaria.json'
  ], saberes: ['https://evaluanda.github.io/data/saberes-primaria.json',
    'https://evaluanda.github.io/data/contenidos-primaria.json',
    'https://evaluanda.github.io/data/saberes-infantil.json',
    'https://evaluanda.github.io/data/contenidos-infantil.json',
    'https://evaluanda.github.io/data/saberes-secundaria.json',
    'https://evaluanda.github.io/data/contenidos-secundaria.json'] },
  aragon: { nombre: 'Aragón' },
  asturias: { nombre: 'Principado de Asturias' },
  baleares: { nombre: 'Illes Balears' },
  canarias: { nombre: 'Canarias' },
  cantabria: { nombre: 'Cantabria' },
  castillalamancha: { nombre: 'Castilla-La Mancha' },
  castillayleon: { nombre: 'Castilla y León' },
  cataluna: { nombre: 'Cataluña' },
  ceutamelilla: { nombre: 'Ceuta y Melilla' },
  valenciana: { nombre: 'Comunitat Valenciana' },
  extremadura: { nombre: 'Extremadura' },
  galicia: { nombre: 'Galicia' },
  madrid: { nombre: 'Comunidad de Madrid' },
  murcia: { nombre: 'Región de Murcia' },
  navarra: { nombre: 'Comunidad Foral de Navarra' },
  paisvasco: { nombre: 'País Vasco' },
  rioja: { nombre: 'La Rioja' }
};

var Instancia = (function () {
  var props_ = null, ccaa_ = null;

  function props() {
    // Propiedades del SCRIPT: un almacén común a todo el profesorado, y la primera
    // lectura de cada carga (doGet → ccaa). Con reintento ante fallos pasajeros
    // de Google («…error de servidor mientras se leía del almacenamiento…»).
    if (!props_) props_ = reintentar_(function () { return PropertiesService.getScriptProperties().getProperties(); });
    return props_;
  }

  function cuentaAndaluza_() {
    try {
      return /@(g\.)?(educaand|juntadeandalucia)\.es$/i.test(Session.getActiveUser().getEmail() || '');
    } catch (e) { return false; }
  }

  /** Clave de la CCAA de la instancia, o '' si aún no se ha instalado. */
  function ccaa() {
    if (ccaa_ != null) return ccaa_;
    var c = props().CCAA;
    if (!(c && CCAA_[c])) {
      c = '';
      if (cuentaAndaluza_()) {
        c = 'andalucia';
        try { PropertiesService.getScriptProperties().setProperty('CCAA', c); } catch (e) { /* se deduce otra vez */ }
      }
    }
    return (ccaa_ = c);
  }

  function datos_() { return CCAA_[ccaa()] || {}; }

  function mapas() {
    var propias = String(props().MAPA_URLS || '').split(/[\s,]+/).filter(String);
    return propias.length ? propias : (datos_().mapas || []);
  }

  return {
    ccaa: ccaa,
    mapas: mapas,
    /** JSON de saberes básicos de la CCAA; ninguno con un mapa propio (MAPA_URLS): no casarían. */
    saberes: function () { return String(props().MAPA_URLS || '').trim() ? [] : (datos_().saberes || []); },
    responsable: function () { return String(props().RESPONSABLE || CONFIG.RESPONSABLE || '').trim(); },
    plataforma: function () { return datos_().plataforma || ''; },
    /** Primer arranque: guarda la CCAA. Solo si la instancia aún no tiene. */
    instalar_: function (c) {
      if (ccaa()) return { ok: false, error: 'Esta instalación ya está configurada.' };
      if (!CCAA_[c]) return { ok: false, error: 'Elige una comunidad.' };
      PropertiesService.getScriptProperties().setProperty('CCAA', c);
      props_ = null; ccaa_ = c;
      return { ok: true };
    }
  };
})();

/** Llamada desde la página de instalación (primer arranque). */
function instalarInstancia(c) {
  return Instancia.instalar_(c);
}

/** Página del primer arranque: quien instala elige la comunidad autónoma. */
function paginaInstalacion_() {
  var url = '';
  try { url = ScriptApp.getService().getUrl() || ''; } catch (e) { /* sin enlace directo */ }
  var opts = Object.keys(CCAA_).map(function (k) {
    return '<option value="' + k + '">' + CCAA_[k].nombre + '</option>';
  }).join('');
  var est = 'font:inherit;width:100%;padding:8px;margin:4px 0 14px;box-sizing:border-box';
  var html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<div style="font-family:system-ui,sans-serif;max-width:460px;margin:10vh auto;padding:0 20px;line-height:1.5">' +
    '<h2 style="margin:0 0 12px">Instalación de ' + CONFIG.NOMBRE_APP + '</h2>' +
    '<p>Antes de empezar, indica la comunidad autónoma de esta instalación. Se pregunta ' +
    '<b>una sola vez</b> y vale para todo el profesorado que use esta dirección.</p>' +
    '<label>Comunidad autónoma<select id="c" style="' + est + '"><option value="">— Elegir —</option>' +
    opts + '</select></label>' +
    '<p style="font-size:.9em;color:#555">Si tu comunidad aún no tiene mapa curricular publicado, ' +
    'cada profe podrá importar sus criterios desde la app (con ayuda de una IA).</p>' +
    '<button id="b" style="background:#1a73e8;color:#fff;border:0;padding:10px 18px;border-radius:8px;' +
    'font:inherit;font-weight:600;cursor:pointer">Guardar</button><p id="m"></p></div>' +
    '<script>document.getElementById("b").onclick=function(){' +
    'var c=document.getElementById("c").value,m=document.getElementById("m");' +
    'if(!c){m.textContent="Elige una comunidad.";return;}this.disabled=true;' +
    'google.script.run.withSuccessHandler(function(r){if(!r.ok){m.textContent=r.error;' +
    'document.getElementById("b").disabled=false;return;}' +
    'm.innerHTML=' + JSON.stringify('Listo. <a href="' + url + '" target="_top">Entrar en la app</a>') + ';})' +
    '.withFailureHandler(function(e){m.textContent=e.message;document.getElementById("b").disabled=false;})' +
    '.instalarInstancia(c);};</script>';
  return HtmlService.createHtmlOutput(html).setTitle(CONFIG.NOMBRE_APP)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
