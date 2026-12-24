/**
 * Evaluanda — API del conector de IA (MCP). Versión __VERSION__.
 *
 * CÓDIGO GENERADO por la app (Ajustes › Conector de IA): no lo edites; para
 * actualizarlo, vuelve a descargarlo y pégalo encima. Contiene una copia de
 * módulos de Evaluanda sujeta a su licencia: solo para tu uso.
 *
 * Proyecto SEPARADO de la app: se despliega como «Ejecutar como: yo» y lo
 * protege un token que solo conoce tu ordenador. Lee y escribe TU cuaderno.
 * NO expone alumnado ni calificaciones: no hay ninguna acción que los devuelva.
 * No borra nada: borrar se hace desde la app.
 *
 * Propiedades del script (⚙ Configuración del proyecto › Propiedades):
 *   API_TOKEN   cadena larga y aleatoria, la misma que en el servidor MCP.
 *   CIF_KEY     la clave de cifrado de la app (Ajustes › Conector de IA ›
 *               Copiar clave de cifrado). Sin ella la API no arranca: los
 *               datos cifrados del cuaderno no se podrían leer ni escribir bien.
 * Y el manifiesto (appsscript.json) que da la app, con los permisos justos.
 */

// Lo rellena la app al descargar: tu cuaderno y la comunidad de la instalación.
// El curso académico activo no va aquí: se lee del cuaderno en cada llamada.
var MCP_CONFIG_ = { __MCP_CONFIG__: 1 };

function doPost(e) { return MCP_.doPost(e); }
/** Abrir la URL en el navegador confirma que el despliegue está vivo. */
function doGet() { return MCP_.doGet(); }

/**
 * PropertiesService para los módulos de la app. Las propiedades del USUARIO son
 * las de la app (no las de este proyecto): se sirven de la configuración, la
 * clave de cifrado de CIF_KEY y el curso activo del cuaderno (ver api.js). Lo
 * que los módulos escriban se queda en memoria
 * durante la llamada: la API no cambia nada de tus preferencias. Las del SCRIPT
 * son las de la instalación de la app (comunidad y mapa curricular propio).
 */
function propiedadesVirtuales_(real, cfg) {
  var usuario = {
    cuadernoId: cfg.cuadernoId, cuadernoIdMirror: cfg.cuadernoId,
    esquemaOk: cfg.esquemaOk,
    // Migraciones de una sola vez: ya las hizo la app con tu cuaderno.
    unidadesNumeradas: '1', nombresTexto: '1', backfillCursos: '1', backfillPlanner: '1'
  };
  var script = { CCAA: cfg.ccaa, MAPA_URLS: cfg.mapaUrls };
  var claveMemo = null; // una lectura de las propiedades reales por llamada
  function clave_() {
    if (claveMemo) return claveMemo;
    var k = String(real.getScriptProperties().getProperty('CIF_KEY') || '').trim();
    if (!k) throw new Error('Falta CIF_KEY en las propiedades del script de la API (ver Ajustes › Conector de IA).');
    return (claveMemo = k);
  }
  function almacen_(m, conClave) {
    function leer(k) {
      if (conClave && k === 'cifKey') return clave_();
      return m[k] == null || m[k] === '' ? null : String(m[k]);
    }
    var a = {
      getProperty: leer,
      getProperties: function () {
        var o = {};
        Object.keys(m).forEach(function (k) { if (leer(k) != null) o[k] = leer(k); });
        if (conClave) o.cifKey = clave_();
        return o;
      },
      getKeys: function () { return Object.keys(a.getProperties()); },
      setProperty: function (k, v) { m[k] = String(v); return a; },
      setProperties: function (o) { Object.keys(o || {}).forEach(function (k) { m[k] = String(o[k]); }); return a; },
      deleteProperty: function (k) { delete m[k]; return a; },
      deleteAllProperties: function () { Object.keys(m).forEach(function (k) { delete m[k]; }); return a; }
    };
    return a;
  }
  var u = almacen_(usuario, true), s = almacen_(script, false);
  return {
    getUserProperties: function () { return u; },
    getScriptProperties: function () { return s; },
    getDocumentProperties: function () { return s; }
  };
}

/** Módulo de la app que la API no trae: sus funciones fallan con un error claro. */
function noDisponible_(nombre, inocuas) {
  return new Proxy({}, {
    get: function (t, k) {
      if (typeof k !== 'string') return undefined;
      if (inocuas.indexOf(k) >= 0) return function () {};
      return function () {
        throw new Error('Esto no se puede hacer desde la IA (' + nombre + '.' + k + '). Hazlo desde la app.');
      };
    }
  });
}
