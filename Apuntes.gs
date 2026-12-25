/**
 * Notas personales del profe («Notas» de la barra lateral): pestañas de texto
 * enriquecido que no dependen de fechas ni de clases. Pestaña _apuntes, una fila
 * por nota: [id, titulo, color, orden, html, actualizado].
 *
 * El título y el html van CIFRADOS (pueden nombrar alumnado). El cliente las
 * pide al abrir el panel (no en el arranque, que no se alarga) y guarda cada
 * nota por separado al dejar de escribir: una escritura de una fila.
 */

/** Todas las notas del profe, en su orden. */
function getApuntes() { return Apuntes.listar_(abrirCuaderno_()); }
/** Crea o actualiza una nota ({id, titulo, color, orden, html}). */
function guardarApunte(a) { return Apuntes.guardar_(abrirCuaderno_(), a); }
/** Borra una nota (va a la papelera, restaurable 30 días). */
function borrarApunte(id) { return Apuntes.borrar_(abrirCuaderno_(), id); }

var Apuntes = (function () {

  // Una celda admite 50.000 caracteres y el cifrado ocupa ~4/3 del texto.
  var MAX_HTML = 36000, MAX_TIT = 60;
  var COLORES = { amarillo: 1, azul: 1, rosa: 1, verde: 1, lila: 1 };

  function hoja_(ss) { return ss.getSheetByName(HOJAS.APUNTES); }

  function conLock_(fn) {
    var lock = tomarLockUsuario_('No se pudo guardar la nota (ocupado). Reintenta.');
    try { return fn(); } finally { lock.releaseLock(); }
  }

  function listar_(ss) {
    var sh = hoja_(ss);
    if (!sh || sh.getLastRow() < 2) return [];
    var datos = sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues();
    var out = [];
    datos.forEach(function (r) {
      if (!r[0]) return;
      out.push({
        id: String(r[0]), titulo: String(Cripto.descifrar(r[1]) || ''),
        color: COLORES[r[2]] ? String(r[2]) : 'amarillo', orden: Number(r[3]) || 0,
        html: String(Cripto.descifrar(r[4]) || ''), t: String(r[5] || '')
      });
    });
    return out.sort(function (a, b) { return a.orden - b.orden; });
  }

  function guardar_(ss, a) {
    a = a || {};
    var id = String(a.id || '');
    if (!/^[\w-]{4,40}$/.test(id)) throw new Error('Nota no válida.');
    var html = String(a.html || '');
    if (html.length > MAX_HTML) throw new Error('La nota es demasiado larga para guardarse.');
    var t = new Date().toISOString(), cifrado = Cripto.cifrar(html);
    // El tope real es el de la celda (50.000) y lo que se guarda es el cifrado,
    // que con tildes o emojis crece bastante más que el texto.
    if (cifrado.length > 49000) throw new Error('La nota es demasiado larga para guardarse.');
    var fila = [id, Cripto.cifrar(String(a.titulo || 'Nota').trim().slice(0, MAX_TIT) || 'Nota'),
      COLORES[a.color] ? a.color : 'amarillo', Number(a.orden) || 0, cifrado, t];
    return conLock_(function () {
      var sh = hoja_(ss);
      var n = Datos.filaDeId_(sh, id);
      if (n < 0) sh.appendRow(fila);
      else {
        if (a.titulo === Cripto.DANADO || html === Cripto.DANADO) {
          var antes = sh.getRange(n, 1, 1, 6).getValues()[0];
          if (a.titulo === Cripto.DANADO) fila[1] = Cripto.cifrarSobre(a.titulo, antes[1]);
          fila[4] = html === Cripto.DANADO ? Cripto.cifrarSobre(html, antes[4]) : cifrado;
        }
        sh.getRange(n, 1, 1, 6).setValues([fila]);
      }
      return { id: id, t: t };
    });
  }

  function borrar_(ss, id) {
    return conLock_(function () {
      var sh = hoja_(ss);
      var n = Datos.filaDeId_(sh, String(id || ''));
      if (n < 0) return { ok: true }; // ya no estaba (p. ej. nunca llegó a guardarse)
      var fila = sh.getRange(n, 1, 1, 6).getValues()[0];
      Papelera.papelearApunte_(ss, fila, String(Cripto.descifrar(fila[1]) || 'Nota'));
      sh.deleteRow(n);
      return { ok: true };
    });
  }

  return { listar_: listar_, guardar_: guardar_, borrar_: borrar_ };
})();
