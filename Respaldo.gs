/**
 * Copia de seguridad automática del cuaderno de cada profe.
 *
 * Estrategia sin triggers ni permisos extra: al abrir la app, si hace más de
 * ~20 h desde la última copia, se duplica el cuaderno (con fecha) en el Drive
 * del propio usuario y se conservan las últimas N. Si algo falla, NUNCA bloquea
 * la app (todo va envuelto en try/catch).
 *
 * Las copias se guardan en una CARPETA propia ('Evaluanda — Copias'), no en la
 * raíz de «Mi unidad», para no llenar el Drive del profe de archivos sueltos.
 *
 * IMPORTANTE — límite del scope acotado: la app usa 'drive.file' (a propósito,
 * para NO ver todo el Drive del profe, solo sus propios archivos). Con ese
 * permiso NO se puede BUSCAR/enumerar el Drive; solo acceder a archivos por su
 * id. Por eso los ids de las copias se GUARDAN nosotros mismos (propiedad
 * 'respaldos'): así el restaurador las lista sin buscar, y las abre por id (que
 * sí está permitido). Las copias heredan el cifrado de nombres (LOPD).
 *
 * Poda robusta: al pasar de MAX_COPIAS, las sobrantes se tiran a la papelera.
 * Como con 'drive.file' un borrado por id PUEDE fallar (permiso, archivo ya
 * movido…), los ids que no se pudieron tirar NO se olvidan: se guardan en
 * 'respaldosPend' y se reintentan cada día. Así una poda fallida ya no deja
 * archivos huérfanos acumulándose para siempre en el Drive.
 */
var Respaldo = (function () {

  var HORAS_MIN = 20;        // intervalo mínimo entre copias
  var MAX_COPIAS = 7;        // copias que se conservan (registradas para restaurar)
  var MAX_PEND = 50;         // tope de ids pendientes de borrar (evita inflar props)

  function prefijo_() { return CONFIG.NOMBRE_CUADERNO + ' — Copia '; }
  function carpetaNombre_() { return CONFIG.NOMBRE_APP + ' — Copias'; }

  function leerLista_(props) {
    try { var v = JSON.parse(props.getProperty('respaldos') || '[]'); return Array.isArray(v) ? v : []; }
    catch (e) { return []; }
  }
  function leerPend_(props) {
    try { var v = JSON.parse(props.getProperty('respaldosPend') || '[]'); return Array.isArray(v) ? v : []; }
    catch (e) { return []; }
  }

  /**
   * Carpeta donde viven las copias. Se crea la primera vez y su id se guarda en
   * 'carpetaRespaldos'. Si la carpeta se borró, se recrea. Devuelve su ID (string)
   * o null (si no se pudo; entonces la copia se queda en la raíz).
   *
   * IMPORTANTE (permisos): con la API de Drive (servicio avanzado), NO con
   * DriveApp. DriveApp.createFolder/getFolderById exigen el scope amplio 'drive'
   * (todo el Drive), que la app NO pide; con el 'drive.file' acotado esas
   * llamadas fallan (por eso antes las copias no se movían ni se podaban y se
   * acumulaban en la raíz). La API de Drive sí respeta 'drive.file' para lo que
   * crea la propia app, como hacen Fotos/Evidencias/Imágenes.
   */
  function carpeta_(props) {
    try { return carpetaDrive_('carpetaRespaldos', carpetaNombre_(), props); }
    catch (e) { return null; }
  }

  /**
   * Intenta tirar a la papelera cada id de 'ids'. Devuelve los que NO se pudieron
   * tirar (para reintentarlos otro día). Un id que ya no existe cuenta como
   * borrado (no se reintenta). Se recorta al tope MAX_PEND por si acaso.
   *
   * Con la API de Drive (respeta 'drive.file'), NO con DriveApp.getFileById (que
   * exigiría el scope amplio y fallaría), igual que Fotos/Evidencias/Imágenes.
   */
  function purgar_(ids) {
    var fallidos = [];
    ids.forEach(function (id) {
      if (!id) return;
      try { Drive.Files.update({ trashed: true }, id); }
      catch (e) {
        // Si el archivo ya no está, lanza: lo damos por borrado. Cualquier otro
        // fallo (permiso…) sí se reintenta.
        if (!/not\s*found|no\s*existe|no\s*encontrado|404/i.test(String(e))) fallidos.push(id);
        Logger.log('Respaldo poda: ' + id + ': ' + e);
      }
    });
    return fallidos.slice(0, MAX_PEND);
  }

  /**
   * Mueve un archivo a la carpeta quitándole sus padres REALES. Antes se quitaba
   * 'root' a ciegas: si el cuaderno no estaba en la raíz (o 'root' no casaba),
   * Drive rechazaba el cambio (un archivo solo puede tener un padre) y la copia
   * se quedaba fuera de la carpeta. Con la API de Drive (respeta 'drive.file').
   */
  function moverACarpeta_(id, folderId) {
    try {
      var padres = (Drive.Files.get(id, { fields: 'parents' }).parents || [])
        .filter(function (p) { return p !== folderId; });
      if (!padres.length) return; // ya está dentro
      Drive.Files.update({}, id, null, { addParents: folderId, removeParents: padres.join(',') });
    } catch (e) { Logger.log('Respaldo: no pude mover ' + id + ' a la carpeta: ' + e); }
  }

  // `abrir` es una función que devuelve el cuaderno: solo se abre si toca copia
  // (lo normal es que no toque, y abrirlo es lo caro).
  function siToca_(abrir) {
    try {
      var props = PropertiesService.getUserProperties();
      var ultimo = Number(props.getProperty('ultimoRespaldo') || 0);
      var ahora = Date.now();
      if (ahora - ultimo < HORAS_MIN * 3600 * 1000) return;
      hacer_(abrir(), props, ahora);
    } catch (e) { Logger.log('Respaldo.siToca_: ' + e); /* una copia fallida nunca rompe la app */ }
  }

  function hacer_(ss, props, ahora) {
    var fecha = Utilities.formatDate(new Date(), 'Europe/Madrid', 'yyyy-MM-dd HH:mm');
    var copia = ss.copy(prefijo_() + fecha);

    // La copia nace junto al cuaderno (raíz o la carpeta donde el profe lo
    // tenga): la movemos a la carpeta propia para no ensuciar su Drive. Si algo
    // falla, se queda donde nació (mejor una copia suelta que ninguna copia).
    var lista = leerLista_(props);
    var folderId = carpeta_(props);
    if (folderId) {
      moverACarpeta_(copia.getId(), folderId);
      // Una vez: las copias registradas que quedaron sueltas antes del arreglo.
      if (!props.getProperty('respaldosEnCarpeta')) {
        lista.forEach(function (c) { moverACarpeta_(c.id, folderId); });
        props.setProperty('respaldosEnCarpeta', '1');
      }
    }

    // Se registra el id (la lista es la fuente de verdad para restaurar).
    lista.unshift({ id: copia.getId(), fecha: fecha }); // la más reciente, primera
    var sobran = lista.splice(MAX_COPIAS);

    // Poda robusta: a las que ahora sobran se suman las que quedaron pendientes
    // de días anteriores; se intentan tirar todas y lo que siga fallando se
    // vuelve a guardar para el próximo intento. Ningún id se pierde por el camino.
    var pend = leerPend_(props).concat(sobran.map(function (c) { return c.id; }));
    var siguenPend = purgar_(pend);

    props.setProperty('respaldos', JSON.stringify(lista));
    props.setProperty('respaldosPend', JSON.stringify(siguenPend));
    props.setProperty('ultimoRespaldo', String(ahora));
    return { id: copia.getId(), fecha: fecha };
  }

  /** Fuerza una copia ahora (uso manual). Devuelve info de la copia. */
  function ahora_(ss) {
    return hacer_(ss, PropertiesService.getUserProperties(), Date.now());
  }

  /** Copias registradas, SIEMPRE de más reciente a más antigua. */
  function listar_() {
    return leerLista_(PropertiesService.getUserProperties())
      .map(function (c) { return { id: c.id, fecha: c.fecha }; })
      // La fecha 'YYYY-MM-DD HH:MM' ordena bien como texto; así da igual el orden
      // en que se guardaran (mezcla de registros viejos y nuevos).
      .sort(function (a, b) { return a.fecha < b.fecha ? 1 : (a.fecha > b.fecha ? -1 : 0); });
  }

  /**
   * Restaura una copia: SUSTITUYE los datos del cuaderno vivo por los de la
   * copia elegida, copiando pestaña a pestaña. Antes hace una copia de seguridad
   * del estado ACTUAL (por si el profe se equivoca de copia). Se mantiene el
   * MISMO archivo del cuaderno (id, permisos, compartidos): solo cambia su
   * contenido. No se re-cifra nada: la copia ya guarda los nombres cifrados.
   *
   * Abrir la copia por id (openById) SÍ está permitido con 'drive.file' cuando
   * es un archivo que creó la propia app —como estas copias—.
   */
  function restaurar_(ss, backupId) {
    if (!listar_().some(function (c) { return c.id === backupId; })) {
      throw new Error('Esa copia no está registrada.');
    }
    var origen;
    try { origen = SpreadsheetApp.openById(backupId); }
    catch (e) { throw new Error('No pude abrir esa copia (¿la borraste del Drive?).'); }
    ahora_(ss); // copia de seguridad del estado actual antes de sobrescribir
    Object.keys(ESQUEMA).forEach(function (nombre) {
      if (nombre === '_meta') return; // el meta (versión/dueño) se queda como está
      var src = origen.getSheetByName(nombre), dst = ss.getSheetByName(nombre);
      if (!src || !dst) return;
      if (dst.getLastRow() > 1) {
        dst.getRange(2, 1, dst.getLastRow() - 1, dst.getLastColumn()).clearContent();
      }
      var datos = src.getDataRange().getValues();
      if (datos.length > 1) {
        var cols = Math.min(datos[0].length, dst.getMaxColumns());
        dst.getRange(2, 1, datos.length - 1, cols)
          .setValues(datos.slice(1).map(function (r) { return sinFormulas_(r.slice(0, cols)); }));
      }
    });
    Cursos.invalidarBackfill_(); // por si la copia trae filas sin cursoAcademico
    return { ok: true };
  }

  /**
   * Autorrecuperación: adopta la copia REGISTRADA más reciente que abra y parezca
   * un cuaderno de Evaluanda (tiene _meta), y la convierte en el cuaderno vivo.
   * La renombra (deja de ser «— Copia …») y la saca de la lista de copias para
   * que la poda no la mande a la papelera. Devuelve { ss, id, fecha } o null si no
   * hay ninguna copia utilizable. Pensado para el arranque cuando se ha perdido el
   * puntero al cuaderno: es la red que evita que un fallo acabe en "datos
   * perdidos". No sobrescribe nada: solo reutiliza una copia que ya era del profe.
   */
  function adoptarUltimaCopia_(props) {
    var lista = listar_(); // ya viene de más reciente a más antigua
    for (var i = 0; i < lista.length; i++) {
      var c = lista[i];
      if (!c || !c.id) continue;
      var ss;
      try { ss = SpreadsheetApp.openById(c.id); }
      catch (e) { continue; } // esa copia no abre: probar la siguiente
      try { if (!ss.getSheetByName(HOJAS.META)) continue; } // no parece cuaderno
      catch (e) { continue; }
      try { ss.rename(CONFIG.NOMBRE_CUADERNO); } catch (e) { /* el nombre es cosmético */ }
      var quedan = leerLista_(props).filter(function (x) { return x && x.id !== c.id; });
      props.setProperty('respaldos', JSON.stringify(quedan));
      return { ss: ss, id: c.id, fecha: c.fecha };
    }
    return null;
  }

  return {
    siToca_: siToca_, ahora_: ahora_, listar_: listar_, restaurar_: restaurar_,
    adoptarUltimaCopia_: adoptarUltimaCopia_
  };
})();

/** Copia de seguridad manual: botón «Hacer copia ahora» (o desde el editor). */
function copiaDeSeguridadAhora() {
  var r = Respaldo.ahora_(abrirCuaderno_());
  Logger.log('Copia creada: ' + (r && r.fecha));
  return r;
}

/** Lista las copias automáticas registradas (recientes primero) para restaurar. */
function listarRespaldos() {
  return Respaldo.listar_();
}

/** Restaura la copia elegida (sustituye el cuaderno; copia de seguridad antes). */
function restaurarRespaldo(backupId) {
  return Respaldo.restaurar_(abrirCuaderno_(), backupId);
}
