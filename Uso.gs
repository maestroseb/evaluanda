/**
 * Ping de uso: avisa al contador central de que este profe ha entrado.
 *
 * Va de SERVIDOR a servidor (UrlFetchApp), nunca desde el navegador: así el
 * token secreto no viaja al cliente ni aparece en el código que ve el usuario.
 * Se manda como MUCHO una vez al día por usuario (marca en sus propiedades).
 *
 * Nunca rompe ni retrasa la app: lo llama el cliente en segundo plano tras
 * pintar, y todo va dentro de try/catch. Si CONFIG.USO.URL está vacío, no hace
 * nada (contador desactivado).
 *
 * Función pública (sin guion bajo) = invocable desde el frontend.
 */
/**
 * URL y token del contador. Se buscan PRIMERO en las propiedades del script
 * (Configuración del proyecto → Propiedades de la secuencia de comandos), y
 * solo si no están se usa lo que haya en Config.gs.
 *
 * Por qué: el despliegue automático hace `clasp push -f`, que SOBRESCRIBE los
 * archivos del proyecto con los del repositorio. Un secreto escrito a mano en
 * Config.gs se pierde en el siguiente merge (y, de paso, acabaría publicado en
 * GitHub si se subiera). Las propiedades del script no son código: sobreviven a
 * los despliegues y no salen del proyecto.
 */
function usoConfig_() {
  var cfg = CONFIG.USO || {};
  var url = String(cfg.URL || ''), token = String(cfg.TOKEN || '');
  try {
    var sp = PropertiesService.getScriptProperties();
    url = sp.getProperty('USO_URL') || url;
    token = sp.getProperty('USO_TOKEN') || token;
  } catch (e) { /* sin propiedades: nos quedamos con Config.gs */ }
  return { URL: url, TOKEN: token };
}

function registrarUso() {
  try {
    var cfg = usoConfig_();
    if (!cfg.URL) return false;                 // contador desactivado
    var props = PropertiesService.getUserProperties();
    var hoy = Utilities.formatDate(new Date(), 'Europe/Madrid', 'yyyy-MM-dd');
    if (props.getProperty('usoPing') === hoy) return false; // ya se avisó hoy
    props.setProperty('usoPing', hoy);          // se marca ANTES: si falla, no reintenta hoy
    UrlFetchApp.fetch(cfg.URL, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({
        token: cfg.TOKEN,
        correo: Session.getActiveUser().getEmail(),
        nombre: nombreDe_(),
        version: CONFIG.ESQUEMA_VERSION
      }),
      muteHttpExceptions: true
    });
    return true;
  } catch (e) {
    Logger.log('registrarUso: ' + e);           // sin ruido para el profe
    return false;
  }
}
