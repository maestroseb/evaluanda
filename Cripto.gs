/**
 * Cifrado "en reposo" de datos personales (nombres del alumnado).
 *
 * Objetivo (LOPD): que el cuaderno de Google Sheets NO contenga nombres
 * legibles. En la hoja se guarda texto cifrado (prefijo "enc:"); la app los
 * descifra solo para mostrarlos.
 *
 * La clave vive en las propiedades de usuario del proyecto (NO en la hoja), es
 * única por usuario y se genera la primera vez; cada profe tiene una copia en
 * su archivo de recuperación (ver Recuperacion.gs). Cifrado de flujo tipo CTR
 * usando HMAC-SHA256 como función pseudoaleatoria (disponible en Utilities).
 *
 * Cada valor lleva un "nonce" aleatorio propio, de modo que dos nombres iguales
 * NO producen el mismo cifrado y el flujo de clave nunca se reutiliza entre
 * valores (se evita el problema del "two-time pad"). Formato actual, con tag
 * de integridad (HMAC truncado del propio cifrado: una celda corrupta o
 * manipulada se detecta en vez de descifrar a basura silenciosa):
 *     enc2:<nonce>:<tag>:<base64>
 * Se siguen leyendo los valores del formato anterior sin tag
 * ("enc:<nonce>:<base64>"); al re-guardarse van pasando al formato nuevo.
 * Un valor sin prefijo "enc" se trata como texto plano y se devuelve igual
 * (así los datos importados en claro se muestran bien hasta re-cifrarse).
 *
 * Nota: es seudonimización razonable (protege de la lectura del archivo), no
 * cifrado de extremo a extremo. Sin la clave ni su archivo de recuperación, los
 * nombres cifrados no se pueden leer (las notas sí: usan ids opacos).
 */
var Cripto = (function () {

  var PREFIJO = 'enc:';    // formato antiguo (sin tag): solo se LEE
  var PREFIJO2 = 'enc2:';  // formato actual (con tag de integridad)
  var DANADO = '(dato dañado)'; // lo que se enseña de un valor que no se puede descifrar

  // La clave no cambia durante una ejecución: se lee UNA vez. Antes cada
  // descifrado leía PropertiesService dos veces (flujo + tag), y abrir una
  // clase de 25 alumnos/as eran ~50 lecturas: segundos solo en eso.
  var claveMemo_ = null;
  function clave_() {
    if (claveMemo_) return claveMemo_;
    // Del memo de propiedades (con reintento ante fallos pasajeros de Google).
    return (claveMemo_ = propUsuario_('cifKey') || Recuperacion.claveQueFalta_());
  }
  function nuevaClave_() { return Utilities.base64Encode(Utilities.getUuid() + ':' + Utilities.getUuid()); }
  /** Pone la clave, en la misma escritura que `otras` propiedades (o todas o ninguna). */
  function fijarClave_(k, otras) {
    ponerPropsUsuario_(Object.assign({ cifKey: k }, otras));
    return (claveMemo_ = k);
  }
  /** Huella de una clave: la identifica sin revelarla. (Con letra delante: Sheets tomaría un «+» por fórmula.) */
  function huella_(clave) { return 'h' + hmac_('huella', clave).replace(/[^A-Za-z0-9]/g, '_'); }
  function hmac_(texto, clave) {
    return Utilities.base64Encode(Utilities.computeHmacSha256Signature(texto, clave)).slice(0, 12);
  }

  function aSigned_(x) { x = x & 0xff; return x > 127 ? x - 256 : x; }

  /** Genera n bytes (0..255) de flujo de clave: HMAC(key, nonce:contador). */
  function flujo_(n, nonce) {
    var key = clave_();
    var out = [], contador = 0;
    while (out.length < n) {
      var bloque = Utilities.computeHmacSha256Signature(nonce + ':' + contador, key);
      for (var i = 0; i < bloque.length && out.length < n; i++) out.push(bloque[i] & 0xff);
      contador++;
    }
    return out;
  }

  /**
   * Tag de integridad: HMAC del nonce + cifrado, con la misma clave pero
   * dominio separado ("mac:") para que nunca coincida con el flujo. Truncado
   * a 12 caracteres base64 (~9 bytes): sobra para detectar corrupción.
   */
  function tag_(nonce, b64, clave) { return hmac_('mac:' + nonce + ':' + b64, clave || clave_()); }
  /** ¿Abre `clave` este valor «enc2:»? */
  function abre_(clave, dato) {
    var p = String(dato).slice(PREFIJO2.length).split(':');
    return p.length === 3 && tag_(p[0], p[2], clave) === p[1];
  }

  /** Cifra un texto. Devuelve "enc2:<nonce>:<tag>:<base64>" o el original si está vacío. */
  function cifrar(texto) {
    if (texto == null || texto === '') return texto;
    var nonce = Utilities.getUuid().replace(/-/g, '').slice(0, 16); // aleatorio por valor
    var bytes = Utilities.newBlob(String(texto)).getBytes(); // UTF-8 (signed)
    var ks = flujo_(bytes.length, nonce);
    var enc = [];
    for (var i = 0; i < bytes.length; i++) enc.push(aSigned_((bytes[i] & 0xff) ^ ks[i]));
    var b64 = Utilities.base64Encode(enc);
    return PREFIJO2 + nonce + ':' + tag_(nonce, b64) + ':' + b64;
  }

  /**
   * Cifra un texto que sustituye a `antes` (el valor guardado). Si lo que vuelve es el aviso de
   * dato dañado, se deja el cifrado que había: quizá se pueda leer cuando aparezca su clave.
   */
  function cifrarSobre(texto, antes) {
    return texto === DANADO && /^enc2?:/.test(String(antes)) ? antes : cifrar(texto);
  }

  /** XOR del cifrado con el flujo del nonce → texto (común a ambos formatos). */
  function abrir_(nonce, b64) {
    var enc = Utilities.base64Decode(b64); // signed
    var ks = flujo_(enc.length, nonce);
    var dec = [];
    for (var i = 0; i < enc.length; i++) dec.push(aSigned_((enc[i] & 0xff) ^ ks[i]));
    return Utilities.newBlob(dec).getDataAsString(); // UTF-8
  }

  /** Descifra ambos formatos. Sin prefijo = texto plano (se devuelve igual). */
  function descifrar(dato) {
    var s = String(dato == null ? '' : dato);
    if (dato == null) return dato;
    if (s.indexOf(PREFIJO2) === 0) { // formato actual: verifica el tag primero
      var p = s.slice(PREFIJO2.length).split(':');
      if (p.length !== 3) return dato;
      if (tag_(p[0], p[2]) !== p[1]) {
        Logger.log('Cripto: tag inválido (valor corrupto o manipulado)');
        return DANADO;
      }
      return abrir_(p[0], p[2]);
    }
    if (s.indexOf(PREFIJO) !== 0) return dato; // texto plano
    var cuerpo = s.slice(PREFIJO.length);      // formato antiguo, sin tag
    var sep = cuerpo.indexOf(':');
    if (sep < 0) return dato; // formato irreconocible: se devuelve tal cual
    var t = abrir_(cuerpo.slice(0, sep), cuerpo.slice(sep + 1));
    return t.indexOf('\uFFFD') < 0 ? t : DANADO; // con otra clave salen bytes que no son texto
  }

  return {
    cifrar: cifrar, cifrarSobre: cifrarSobre, descifrar: descifrar, DANADO: DANADO,
    nuevaClave_: nuevaClave_, fijarClave_: fijarClave_, huella_: huella_, abre_: abre_
  };
})();
