/**
 * Ajustes › Conector de IA (docs/mcp): lo que cada profe necesita para montar
 * SU propia API del conector, ya personalizada.
 *
 * El código de la API lo genera tools/mcp/construir.js al desplegar (archivo
 * mcp-api.html: base64 de {version, codigo, manifiesto}) con los módulos reales
 * de la app. No se publica en ningún sitio: solo lo descarga quien usa la app.
 * Aquí se le incrusta la configuración de quien lo pide (su cuaderno y
 * la comunidad de la instalación), así que no hay que copiar ids a mano.
 * Solo devuelve los datos de quien la ejecuta (la app corre como el usuario que accede).
 */

/**
 * Clave de cifrado del profe (CIF_KEY de su API: sin ella no lee ni escribe lo
 * cifrado) y el estado de su API: la versión que usa y si puede trabajar con el
 * cuaderno (lo apunta la propia API en _meta, ver tools/mcp/api.js anotarApi_),
 * frente a la versión actual del código. El estado solo se mira (abrir el cuaderno
 * y leer _meta) para quien ha descargado alguna vez la API: Ajustes lo pide al
 * pasar por la sección, y la mayoría no usa el conector. Un fallo ahí no impide
 * dar la clave.
 */
function datosConectorIA() {
  Cripto.cifrar('x'); // asegura que la clave existe (se crea la primera vez)
  var out = { clave: propUsuario_('cifKey') || PropertiesService.getUserProperties().getProperty('cifKey') || '', api: null, actual: '' };
  if (propUsuario_('mcpDescargada') !== '1') return out;
  try {
    var api = Datos.getMeta_(abrirCuaderno_(), 'mcpApi').split(':');
    if (api[0]) out.api = { version: api[0], estado: api[1] || 'ok' };
    out.actual = HtmlService.createHtmlOutputFromFile('mcp-version').getContent().trim();
  } catch (e) { Logger.log('Estado de la API del conector: ' + e); }
  return out;
}

/** {nombre, codigo, manifiesto, version}: el Api.gs listo para pegar y su appsscript.json. */
function descargarApiMcp() {
  var paquete;
  try {
    paquete = JSON.parse(Utilities.newBlob(Utilities.base64Decode(
      HtmlService.createHtmlOutputFromFile('mcp-api').getContent().trim())).getDataAsString());
  } catch (e) {
    throw new Error('Esta instalación no trae el código de la API del conector (se genera al desplegar).');
  }
  // La API lee el curso activo de _meta, y Cursos.fijar_ solo lo apunta para quien ya
  // ha descargado la API: al descargar se deja al día (setMeta_ no escribe si ya lo
  // está). Sin curso elegido y sin nada apuntado, nada: los dos usan el del calendario.
  var ss = abrirCuaderno_(), curso = propUsuario_('cursoActivo') || '';
  if (curso || Datos.getMeta_(ss, 'cursoActivo')) Datos.setMeta_(ss, 'cursoActivo', curso);
  if (propUsuario_('mcpDescargada') !== '1') ponerPropUsuario_('mcpDescargada', '1'); // Ajustes ya enseña su estado
  return {
    nombre: 'Api.gs', version: paquete.funcional, manifiesto: paquete.manifiesto,
    codigo: codigoApiMcp_(paquete, {
      cuadernoId: ss.getId(), ccaa: Instancia.ccaa(),
      mapaUrls: PropertiesService.getScriptProperties().getProperty('MAPA_URLS') || '',
      esquemaOk: CONFIG.ESQUEMA_VERSION + ':' + ss.getId(), version: paquete.version, funcional: paquete.funcional
    })
  };
}

/** Incrusta la configuración en el código generado (ver tools/mcp/exterior.js). */
function codigoApiMcp_(paquete, cfg) {
  var marca = '{ __MCP_CONFIG__: 1 }';
  if (paquete.codigo.indexOf(marca) < 0) throw new Error('El código de la API generado no es válido.');
  return paquete.codigo.replace(marca, function () { return JSON.stringify(cfg); });
}
