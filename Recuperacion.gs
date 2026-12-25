/**
 * Recuperación de la clave de cifrado (ver Cripto.gs) y del cuaderno.
 *
 * La clave y el puntero al cuaderno viven en las propiedades de usuario de la app: si la app o
 * esas propiedades se pierden, los nombres quedarían ilegibles (las copias llevan el mismo
 * cifrado). Por eso cada profe tiene en SU Drive una hoja privada, «Evaluanda — Recuperación»,
 * con las dos cosas. La crea la app sola, aparte del cuaderno: compartir el cuaderno por error
 * no enseña la clave.
 *
 *   propiedad 'cifKey_<id>'     clave de otro cuaderno suyo que se dejó de usar (ver adoptar_)
 *   propiedad 'recuperacion'   { id, c: cuaderno, h: huella de la clave, t: última comprobación }
 *   _meta 'recuperacion'       id de esa hoja (para encontrarla desde el cuaderno)
 *   _meta 'claveHuella'        huella de la clave: dice si una clave es la suya, sin revelarla
 *
 * Regla: con datos cifrados en el cuaderno NUNCA se estrena otra clave sin que el profe lo pida.
 */
var Recuperacion = (function () {

  var CADA_MS = 30 * 86400000; // cada cuánto se comprueba que el archivo sigue ahí
  var CLAVE = 'Clave', CUADERNO = 'Id del cuaderno'; // etiquetas de la hoja: no cambiar (se leen)

  function leerProp_(props) {
    try { return JSON.parse(props.getProperty('recuperacion')) || {}; } catch (e) { return {}; }
  }
  function guardarProp_(id, cuaderno, huella, t) {
    ponerPropUsuario_('recuperacion', JSON.stringify({ id: id, c: cuaderno, h: huella, t: t }));
  }

  /** Valores cifrados del cuaderno (todas las pestañas del esquema). */
  function cifrados_(ss) {
    var out = [];
    Object.keys(ESQUEMA).forEach(function (n) {
      var sh = n !== HOJAS.META && ss.getSheetByName(n);
      if (!sh || sh.getLastRow() < 2) return;
      sh.getDataRange().getValues().slice(1).forEach(function (f) {
        out = out.concat(f.join('\n').match(/\benc2?:[0-9a-f]{16}:[\w+\/=:]*/g) || []);
      });
    });
    return out;
  }

  /** ¿Es `clave` la de este cuaderno? true / false / null (no hay con qué saberlo). */
  function esSuya_(ss, clave) {
    var huella = Datos.getMeta_(ss, 'claveHuella');
    if (huella) return huella === Cripto.huella_(clave);
    var con = cifrados_(ss).filter(function (v) { return v.indexOf('enc2:') === 0; });
    return con.length ? con.some(function (v) { return Cripto.abre_(clave, v); }) : null;
  }

  /** Lee una hoja de recuperación: { clave, cuaderno }, o null si no lo es (o quedó a medias). */
  function leer_(id) {
    var v = {};
    SpreadsheetApp.openById(id).getSheets()[0].getDataRange().getValues().forEach(function (f) {
      v[String(f[0]).trim()] = String(f[1] == null ? '' : f[1]).trim();
    });
    return v[CLAVE] && v[CUADERNO] ? { clave: v[CLAVE], cuaderno: v[CUADERNO] } : null;
  }

  /** La clave del cuaderno según sus archivos de recuperación conocidos, o '' si no aparece. */
  function buscarClave_(ss) {
    var props = PropertiesService.getUserProperties(), apartada = props.getProperty('cifKey_' + ss.getId());
    if (apartada && esSuya_(ss, apartada) !== false) return apartada;
    var ids = [leerProp_(props).id, Datos.getMeta_(ss, 'recuperacion')];
    for (var i = 0; i < ids.length; i++) {
      if (!ids[i] || ids.indexOf(ids[i]) < i) continue;
      try {
        var r = leer_(ids[i]);
        if (r && (r.cuaderno === ss.getId() ? esSuya_(ss, r.clave) !== false : esSuya_(ss, r.clave))) return r.clave;
      } catch (e) { Logger.log('Recuperacion.buscarClave_ ' + ids[i] + ': ' + e); }
    }
    return '';
  }

  /**
   * No hay clave en las propiedades (la llama Cripto). Si el cuaderno no tiene nada cifrado, se
   * estrena una; si lo tiene, se recupera de su archivo; y si no aparece, se para aquí.
   */
  function claveQueFalta_() {
    var ss = abrirCuaderno_();
    return conLockUsuario_(function () {
      // En fresco: otra llamada pudo crearla, o la lectura de antes vino incompleta.
      var k = reintentar_(function () { return PropertiesService.getUserProperties().getProperty('cifKey'); });
      if (!k && !Datos.getMeta_(ss, 'claveHuella') && !cifrados_(ss).length) k = Cripto.nuevaClave_();
      if (!k) k = buscarClave_(ss);
      // (El cliente reconoce este principio y ofrece usar el archivo: ver aviso().)
      if (!k) throw new Error('Falta la clave de tu cuaderno. No se ha cambiado nada: tus datos siguen ahí.');
      return Cripto.fijarClave_(k);
    }, 'Tu cuaderno');
  }

  /**
   * Crea el archivo de recuperación si falta (o el cuaderno o la clave son otros) y, de vez en
   * cuando, comprueba que sigue en Drive. Lo normal es que solo mire una propiedad. Nunca
   * reescribe un archivo que tenga otra clave: hace otro. Devuelve su id ('' si aún no hay clave).
   */
  function asegurar_(comprobar) {
    var clave = propUsuario_('cifKey'), cid = propUsuario_('cuadernoId');
    if (!clave || !cid) return '';
    var h = Cripto.huella_(clave), props = PropertiesService.getUserProperties();
    function vale_(r) { return r.id && r.c === cid && r.h === h; }
    var r = leerProp_(props);
    if (!comprobar && vale_(r) && Date.now() - r.t < CADA_MS) return r.id;
    var ss = abrirCuaderno_();
    return conLockUsuario_(function () {
      r = leerProp_(props);
      var suya = Datos.getMeta_(ss, 'claveHuella');
      if (suya && suya !== h) throw new Error('La clave de la app no es la de este cuaderno.');
      var id = vale_(r) && sigue_(r.id) ? r.id : '', v = id ? leer_(id) : null;
      if (v && (v.clave !== clave || v.cuaderno !== cid)) id = v = null; // lo han cambiado: no se toca
      if (!id) {
        id = Drive.Files.create({ name: CONFIG.NOMBRE_APP + ' — Recuperación (no compartir ni borrar)',
          mimeType: 'application/vnd.google-apps.spreadsheet' }).id;
        guardarProp_(id, cid, h, 0); // ya: si se corta, la próxima vez se rellena este mismo
      }
      if (!v) escribir_(SpreadsheetApp.openById(id).getSheets()[0], clave, cid, ss.getUrl());
      Datos.setMeta_(ss, 'claveHuella', h);
      Datos.setMeta_(ss, 'recuperacion', id);
      guardarProp_(id, cid, h, Date.now());
      return id;
    }, 'Tu cuaderno');
  }
  /** ¿Sigue el archivo en Drive (y no en la papelera)? Ante un fallo pasajero, lanza. */
  function sigue_(id) {
    try { return !Drive.Files.get(id, { fields: 'id,trashed' }).trashed; }
    catch (e) { if (noEncontrado_(e)) return false; throw e; }
  }
  function escribir_(hoja, clave, cid, url) {
    var filas = [
      ['Archivo de recuperación de ' + CONFIG.NOMBRE_APP, ''],
      ['No lo compartas: con él se pueden leer los nombres de tu cuaderno.', ''],
      ['No lo borres: si algún día la app no encuentra tus datos, sirve para recuperarlos.', ''],
      ['Se usa en la app: Copia de seguridad → Recuperar mis datos.', ''],
      ['', ''],
      [CLAVE, clave],
      [CUADERNO, cid],
      ['Enlace al cuaderno', url]
    ];
    hoja.getRange(1, 1, filas.length, 2).setNumberFormat('@').setValues(filas);
    SpreadsheetApp.flush();
  }

  /**
   * Pasa a usar el cuaderno `id`, comprobando antes que es del profe y que se tiene SU clave (la
   * de `archivo`, la actual o la de su propio archivo). El de ahora queda como «anterior».
   */
  function adoptar_(id, archivo) {
    var ss = SpreadsheetApp.openById(id); // lanza si no se puede abrir
    if (!ss.getSheetByName(HOJAS.META)) throw new Error('Ese archivo no parece un cuaderno de ' + CONFIG.NOMBRE_APP + '.');
    var dueno = ss.getOwner();
    if (dueno && dueno.getEmail() && dueno.getEmail().toLowerCase() !== Session.getActiveUser().getEmail().toLowerCase()) {
      throw new Error('Ese cuaderno es de otra persona. Para recibir sus grupos usa «Recibir grupos».');
    }
    return conLockUsuario_(function () {
      var props = PropertiesService.getUserProperties(), actual = props.getProperty('cifKey') || '';
      var clave = [archivo && archivo.clave, props.getProperty('cifKey_' + id), actual].filter(function (k) { return k && esSuya_(ss, k) !== false; })[0] || buscarClave_(ss);
      if (!clave && (Datos.getMeta_(ss, 'claveHuella') || cifrados_(ss).length)) {
        throw new Error('No tenemos la clave de ese cuaderno. Usa su archivo de recuperación (Copia de seguridad → Recuperar mis datos).');
      }
      var previo = leerCuadernoId_(props), o = { cuadernoId: id, cuadernoIdMirror: id };
      // La clave del archivo no es la de este cuaderno, que ya es el de ahora: no hay nada que recuperar.
      if (archivo && previo === id && clave !== archivo.clave) {
        throw new Error('Ese archivo guarda una clave anterior, y tu cuaderno ya usa otra. No se ha cambiado nada. No lo borres.');
      }
      if (previo && previo !== id) {
        o.cuadernoIdHuerfano = previo;
        if (actual && clave && clave !== actual) { // que la clave del cuaderno de ahora no se pierda
          o['cifKey_' + previo] = actual;
          try { asegurar_(true); } catch (e) { Logger.log('Recuperacion.adoptar_: ' + e); }
        }
      }
      // Clave y puntero en una sola escritura: nunca un cuaderno con la clave de otro.
      if (clave) Cripto.fijarClave_(clave, o); else ponerPropsUsuario_(o);
      Respaldo.dejarDeSerCopia_(props, id, ss); // por si lo era: la poda no debe tirarlo
      props.deleteProperty('cuadernoRecuperado'); // ya no usa la copia que adoptó la app
      props.deleteProperty('esquemaOk'); // que el próximo arranque re-verifique el esquema
      props.setProperty('unidadesNumeradas', '1'); // ya numeradas: otra instalación no debe rehacerlo
      var rec = (archivo && archivo.id) || Datos.getMeta_(ss, 'recuperacion');
      if (rec && clave) guardarProp_(rec, id, Cripto.huella_(clave), 0); // se comprueba en la próxima tarea diaria
      return { ok: true, cuadernoId: id, anterior: previo };
    }, 'Tu cuaderno');
  }

  /** Estrena clave porque la anterior no aparece. Lo cifrado con ella se conserva, ilegible. */
  function empezarDeNuevo_() {
    var ss = abrirCuaderno_();
    return conLockUsuario_(function () {
      if (PropertiesService.getUserProperties().getProperty('cifKey')) return { ok: true, recuperada: true };
      var k = buscarClave_(ss); // un último intento: quizá antes falló Google
      Cripto.fijarClave_(k || Cripto.nuevaClave_());
      if (!k) Datos.setMeta_(ss, 'claveHuella', Cripto.huella_(propUsuario_('cifKey')));
      return { ok: true, recuperada: !!k };
    }, 'Tu cuaderno');
  }

  return {
    claveQueFalta_: claveQueFalta_, asegurar_: asegurar_, adoptar_: adoptar_,
    leer_: leer_, empezarDeNuevo_: empezarDeNuevo_
  };
})();

/** Enlace al archivo de recuperación del profe (lo crea si hace falta). */
function archivoRecuperacion() {
  Cripto.cifrar('x'); // asegura que la clave existe (se crea la primera vez)
  abrirCuaderno_();
  return { url: 'https://docs.google.com/spreadsheets/d/' + Recuperacion.asegurar_(true) + '/edit' };
}

/** Vuelve al cuaderno del archivo de recuperación indicado (su enlace o su id). */
function recuperarConArchivo(enlace) {
  var t = String(enlace || '').trim(), id = (/\/d\/([\w-]+)/.exec(t) || [])[1] || t;
  if (!/^[\w-]+$/.test(id)) throw new Error('Pega el enlace de tu archivo de recuperación.');
  var r;
  try { r = Recuperacion.leer_(id); }
  catch (e) { throw new Error('No se pudo abrir ese archivo. Comprueba el enlace y que has entrado con tu cuenta.'); }
  if (!r) throw new Error('Ese archivo no es el de recuperación de ' + CONFIG.NOMBRE_APP + '.');
  return Recuperacion.adoptar_(r.cuaderno, { id: id, clave: r.clave });
}

/** Sigue sin la clave perdida: los nombres y observaciones de antes no se podrán leer. */
function empezarSinClave() { return Recuperacion.empezarDeNuevo_(); }
