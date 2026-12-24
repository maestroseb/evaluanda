/**
 * Papelera: los borrados (grupo, clase, unidad, actividad…) no desaparecen al
 * instante. Antes de borrar, se guarda una "foto" de las filas afectadas en la
 * pestaña _papelera; desde ahí se pueden RESTAURAR durante 30 días.
 *
 * La restauración simplemente vuelve a insertar las filas guardadas (con sus
 * ids originales), así que recupera el estado exacto. Es aditiva y de bajo
 * riesgo: nunca sobrescribe datos existentes.
 *
 * Cada entrada lleva en la col. 6 (v50) un JSON `meta` ligero para pintarla sin
 * leer la foto: {n: nombre, c: color, x: contexto, e: id del elemento, p: id de
 * su contenedor (grupo de la clase, clase de la unidad, unidad de la actividad),
 * v: clase (evalId) donde verlo, l: lote}. El lote une lo que se borró en una
 * misma acción (un grupo con sus clases): se restaura junto.
 */

// (Listar también escribe: purga lo caducado y completa metas; por eso va con lock.)
function listarPapelera() {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Papelera.listar_(ss); }, 'La papelera');
}
/** Restaura una entrada (y lo que la contiene, si también está en la papelera).
 *  Sin `soloEste`, también lo que se borró con ella (las clases de un grupo). */
function restaurarPapelera(papeleraId, soloEste) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Papelera.restaurar_(ss, papeleraId, soloEste); }, 'La papelera');
}
/** «Deshacer» de una restauración: vuelve a borrar (a la papelera) lo restaurado. */
function devolverAPapelera(items) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Papelera.devolver_(ss, items); }, 'La papelera');
}
/** Borra para siempre una entrada (con lo que se borró con ella). */
function eliminarDePapelera(papeleraId) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Papelera.eliminarDef_(ss, papeleraId); }, 'La papelera');
}
function vaciarPapelera() {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Papelera.vaciar_(ss); }, 'La papelera');
}

var Papelera = (function () {

  var DIAS = 30;
  var lote_ = '';   // lote en curso (borrados de una misma acción)
  var memo_ = null; // filas ya leídas dentro de un lote (contexto de la cascada)

  function hoja_(ss) { return ss.getSheetByName(HOJAS.PAPELERA); }
  function json_(v) { try { return JSON.parse(v || '{}') || {}; } catch (e) { return {}; } }

  /** Añade la foto a la papelera y devuelve su papeleraId. */
  function guardar_(ss, tipo, etiqueta, contenido, meta) {
    var id = Datos.nuevoId_('p');
    meta = meta || {};
    if (lote_) meta.l = lote_;
    // La foto de una unidad con muchas notas no cabe en una celda (50.000
    // caracteres): sigue, troceada, a partir de la col. 7 (ver Datos.trocear_).
    var t = Datos.trocear_(JSON.stringify(contenido));
    Datos.anexarBloques_(hoja_(ss), [[id, tipo, etiqueta, new Date().toISOString(), t[0], JSON.stringify(meta)].concat(t.slice(1))]);
    return id;
  }
  /** Foto (JSON) completa de una fila ENTERA de la papelera: col. 5 + trozos desde la 7. */
  function fotoDe_(v) {
    var s = String(v[4] == null ? '' : v[4]);
    for (var j = 6; j < v.length && v[j] !== '' && v[j] != null; j++) s += String(v[j]).slice(1);
    return s;
  }
  function fotoFila_(sh, fila) { return fotoDe_(sh.getRange(fila + ':' + fila).getValues()[0]); }

  /** Ejecuta `fn` con sus borrados en un mismo lote (se anidan en el de fuera). */
  function enLote_(fn) {
    if (lote_) return fn();
    lote_ = Datos.nuevoId_('l'); memo_ = {};
    try { return fn(); } finally { lote_ = ''; memo_ = null; }
  }

  /** id, tipo y meta de cada entrada (sin la foto, que puede pesar MB). */
  function entradas_(sh) {
    var n = sh.getLastRow() - 1;
    if (n < 1) return [];
    var base = sh.getRange(2, 1, n, 2).getValues();
    var metas = sh.getLastColumn() >= 6 ? sh.getRange(2, 6, n, 1).getValues() : [];
    var out = [];
    base.forEach(function (r, i) {
      if (r[0]) out.push({ id: r[0], tipo: r[1], fila: i + 2, m: json_(metas[i] && metas[i][0]) });
    });
    return out;
  }
  /** Lo que se borró con `yo` (mismo lote, colgando de él), en profundidad. */
  function hijos_(ents, yo) {
    var out = [], cola = [yo];
    if (!yo.m.l) return out;
    while (cola.length) {
      var x = cola.shift();
      ents.forEach(function (h) {
        if (h.m.l === yo.m.l && x.m.e && h.m.p === x.m.e && h !== yo && out.indexOf(h) < 0) { out.push(h); cola.push(h); }
      });
    }
    return out;
  }
  function buscar_(ents, papeleraId) {
    for (var i = 0; i < ents.length; i++) if (ents[i].id === papeleraId) return ents[i];
    throw new Error('Elemento no encontrado en la papelera.');
  }

  function listar_(ss) {
    var datos = purgarViejas_(ss), sh = hoja_(ss);
    // purgarViejas_ deja las filas en el orden de la hoja: la fila i es la i+1.
    var metas = datos.length > 1 && sh.getLastColumn() >= 6 ? sh.getRange(1, 6, datos.length, 1).getValues() : [];
    if (metas.length) rellenarMetas_(ss, sh, datos, metas);
    var out = [];
    for (var i = 1; i < datos.length; i++) {
      if (datos[i][0]) out.push({
        papeleraId: datos[i][0], tipo: datos[i][1], etiqueta: datos[i][2], fecha: datos[i][3],
        m: json_(metas[i] && metas[i][0])
      });
    }
    return out.reverse(); // más recientes primero
  }

  /**
   * Entradas anteriores a v50 (sin meta): se calcula desde su foto y se guarda,
   * una sola vez (una lectura de las fotos que faltan y una escritura). Un grupo
   * y las clases suyas borradas a la vez (±2 min) se unen en un lote, como hoy.
   */
  function rellenarMetas_(ss, sh, datos, metas) {
    var faltan = [];
    for (var i = 1; i < datos.length; i++) if (datos[i][0] && !metas[i][0]) faltan.push(i);
    if (!faltan.length) return;
    var ini = faltan[0], fotos = sh.getRange(ini + 1, 5, faltan[faltan.length - 1] - ini + 1, 1).getValues();
    var cs = faltan.map(function (i) { return json_(fotos[i - ini][0]); });
    // El contexto (grupo de una clase, clase de una unidad…) puede estar también
    // en la papelera: sus filas salen de esas fotos, no de la hoja.
    memo_ = {};
    cs.forEach(function (c) {
      [['_clases', HOJAS.CLASES], ['_evaluaciones', HOJAS.EVALUACIONES], ['_unidades', HOJAS.UNIDADES]].forEach(function (k) {
        var r = c[k[0]] && c[k[0]][0];
        if (r && r[0]) memo_[k[1] + '|' + r[0]] = r;
      });
    });
    try {
      var nuevas = faltan.map(function (i, j) {
        return { i: i, m: metaDeFoto_(ss, datos[i][1], datos[i][2], cs[j]), t: Date.parse(datos[i][3]), tipo: datos[i][1] };
      });
    } finally { memo_ = null; }
    nuevas.forEach(function (g) {
      if (g.tipo !== 'grupo' || !g.m.e) return;
      nuevas.forEach(function (h) {
        if (h.tipo === 'clase' && h.m.p === g.m.e && Math.abs(h.t - g.t) <= 120000) h.m.l = g.m.l = g.m.l || 'l_' + g.m.e;
      });
    });
    nuevas.forEach(function (x) { metas[x.i][0] = JSON.stringify(x.m); });
    sh.getRange(1, 6, metas.length, 1).setValues(metas);
  }

  /**
   * Restaura una entrada. Antes, lo que la contiene y siga en la papelera (la
   * clase de una unidad, el grupo de una clase): si no, volvería huérfana e
   * invisible. Sin `soloEste`, después lo que se borró con ella (sus clases).
   */
  function restaurar_(ss, papeleraId, soloEste) {
    var sh = hoja_(ss), ents = entradas_(sh), yo = buscar_(ents, papeleraId);
    var porE = {};
    ents.forEach(function (x) { if (x.m.e) porE[x.m.e] = x; });
    var orden = [yo];
    for (var p = yo.m.p; p && porE[p] && orden.indexOf(porE[p]) < 0; p = porE[p].m.p) orden.unshift(porE[p]);
    if (!soloEste) orden = orden.concat(hijos_(ents, yo));
    var fotos = {};
    orden.forEach(function (x) { fotos[x.fila] = fotoFila_(sh, x.fila); });
    var plan = false;
    orden.forEach(function (x) {
      var c = json_(fotos[x.fila]);
      reponer_(ss, c);
      if (c._planner) plan = true;
    });
    // Una sesión repuesta sube la revisión del planificador, como al borrarla
    // (devolver_), para que los otros dispositivos la vean. (Las asignaciones
    // de una clase ya la suben en Planner.reponerAsigs_.)
    if (plan) Planner.tocar_();
    Datos.borrarFilas_(sh, orden.map(function (x) { return x.fila; }));
    // Las filas guardadas antes de v7 pueden venir sin cursoAcademico: el
    // siguiente arranque debe volver a estamparlas.
    Cursos.invalidarBackfill_();
    return { ok: true, restaurados: orden.map(function (x) {
      return { papeleraId: x.id, tipo: x.tipo, e: x.m.e || '', v: x.m.v || '', n: x.m.n || '' };
    }) };
  }

  /**
   * Vuelve a insertar las filas de una foto en sus pestañas. Es IDEMPOTENTE: si
   * una restauración anterior falló a medias (las filas repuestas, la entrada
   * aún en la papelera) y se reintenta, no duplica nada. Si alguna fila de la
   * foto ya está en su pestaña (la entrada se repuso, al menos en parte: modo
   * reintento), una fila cuyo id ya esté NO se vuelve a añadir, sea idéntica o
   * no: lo que hay es más reciente (quizá editado después) y otra copia con el
   * mismo id duplicaría la columna o el bloque de notas. Y las notas y
   * comentarios de la actividad se funden sin pisar lo que haya en el blob (lo
   * puesto después gana); en una restauración normal se funden como siempre.
   * Excepción: el bloque de notas o comentarios de una unidad que NO estaba
   * (se repone ahora) y que ya tiene fila es huérfano: una escritura tardía
   * (cola, diario, otro dispositivo) llegó con la unidad borrada y creó solo
   * sus celdas. Se funde: la foto de base y, encima, lo de esa fila.
   */
  function reponer_(ss, contenido) {
    var ya = false, quedan = {};
    Object.keys(contenido).forEach(function (clave) {
      if (clave === '_notasAct' || clave === '_comentariosAct' || clave === '_plannerAsig') return;
      var dest = ss.getSheetByName(clave);
      if (!dest) return;
      var r = sinRepetir_(dest, contenido[clave] || []);
      quedan[clave] = r.filas;
      if (r.ya) ya = true;
    });
    var nuevas = {}; // unidades que no estaban (sus bloques con fila son huérfanos)
    (quedan[HOJAS.UNIDADES] || []).forEach(function (f) { nuevas[f[0]] = 1; });
    var huerfanos = function (clave) {
      return (contenido[clave] || []).filter(function (f) { return nuevas[f[0]] && quedan[clave].indexOf(f) < 0; });
    };
    Object.keys(contenido).forEach(function (clave) {
      // Caso especial: notas de UNA actividad → se funden en el blob de su
      // unidad EN CRUDO (las observaciones vuelven cifradas tal como estaban).
      if (clave === '_notasAct') {
        var na = contenido[clave] || {};
        if (na.unidadId && na.actividadId) {
          var mn = {}; mn[na.actividadId] = na.grades;
          Notas.reponerVarias_(ss, na.unidadId, mn, ya);
        }
        return;
      }
      // Ídem para los comentarios por celda de UNA actividad restaurada.
      if (clave === '_comentariosAct') {
        var ca = contenido[clave] || {};
        if (ca.unidadId && ca.actividadId) {
          var mc = {}; mc[ca.actividadId] = ca.com;
          Comentarios.reponerVarias_(ss, ca.unidadId, mc, ya);
        }
        return;
      }
      // Asignaciones del planificador de una clase: vuelven a sus sesiones
      // (ya es idempotente: no duplica una asignación que esté).
      if (clave === '_plannerAsig') { Planner.reponerAsigs_(ss, contenido[clave]); return; }
      // Resto: reinsertar las filas guardadas en su pestaña (incluye _notas).
      var dest = ss.getSheetByName(clave);
      // (anexarBloques_ iguala el ancho: las filas de _notas/_comentarios pueden
      // traer trozos de más si su JSON no cabía en una celda.)
      if (dest && quedan[clave].length) Datos.anexarBloques_(dest, quedan[clave]);
      // Bloques huérfanos: se funden EN CRUDO (cifrado), respetando los troceados.
      var reponer = clave === HOJAS.NOTAS ? Notas.reponerVarias_ : clave === HOJAS.COMENTARIOS ? Comentarios.reponerVarias_ : null;
      if (dest && reponer) huerfanos(clave).forEach(function (f) { reponer(ss, f[0], json_(Datos.unirBloque_(f)), true); });
    });
  }

  /**
   * Filas de la foto cuyo id NO está ya en `sh` ({filas, ya}; `ya`: alguno
   * estaba, o sea, la entrada ya se repuso al menos en parte). Solo lee la
   * columna (o columnas) del id. Si ninguno está, son todas; si alguno está,
   * es un reintento y esas no se vuelven a añadir (ver reponer_).
   */
  function sinRepetir_(sh, filas) {
    var n = sh.getLastRow() - 1, ids = {}, ya = false;
    if (!filas.length || n < 1) return { filas: filas, ya: false };
    // El id es la 1ª columna; el de una evidencia, (unidad, actividad, alumno).
    var ncol = sh.getName() === HOJAS.EVIDENCIAS ? 3 : 1;
    sh.getRange(2, 1, n, ncol).getValues().forEach(function (r) { if (r[0] !== '' && r[0] != null) ids[clave_(r, ncol)] = 1; });
    var out = filas.filter(function (f) {
      if (!ids[clave_(f, ncol)]) return true;
      ya = true;
      return false;
    });
    return { filas: out, ya: ya };
  }
  function clave_(fila, ncol) {
    return JSON.stringify(fila.slice(0, ncol).map(function (v) { return v == null ? '' : String(v); }));
  }

  /**
   * «Deshacer» una restauración: borra de nuevo, en orden inverso (lo de dentro
   * antes que su contenedor), lo que devolvió `restaurar_`, por los caminos de
   * siempre (pasan por la papelera) y en un mismo lote.
   */
  function devolver_(ss, items) {
    var BORRAR = {
      grupo: function (id) { Clases.eliminar_(ss, id); },
      clase: function (id) { var a = Planner.purgarClases_(ss, [id], true); Evaluaciones.eliminar_(ss, id, a[id]); },
      unidad: function (id) { Unidades.eliminar_(ss, id); },
      actividad: function (id) { Actividades.eliminar_(ss, id); },
      rubrica: function (id) { Rubricas.eliminar_(ss, id); },
      sesion: function (id) { Planner.eliminar_(ss, id); Planner.tocar_(); },
      apunte: function (id) { Apuntes.borrar_(ss, id); }
    };
    enLote_(function () {
      (items || []).slice().reverse().forEach(function (it) {
        if (it && it.e && BORRAR[it.tipo]) BORRAR[it.tipo](it.e);
      });
    });
    return { ok: true };
  }

  /** Borra para siempre una entrada y lo que se borró con ella. */
  function eliminarDef_(ss, papeleraId) {
    var sh = hoja_(ss), ents = entradas_(sh), yo = buscar_(ents, papeleraId);
    var filas = [yo].concat(hijos_(ents, yo)).map(function (x) { return x.fila; });
    filas.forEach(function (f) { purgarArchivosDe_(fotoFila_(sh, f)); });
    Datos.borrarFilas_(sh, filas);
    return { ok: true };
  }

  /**
   * Manda a la papelera de Drive los archivos (evidencias e imágenes de sesión)
   * que cuelguen de un elemento que se DESCARTA de la papelera (purga o vaciado):
   * ese borrado ya no es restaurable, así que no deben quedar huérfanos en Drive.
   */
  function purgarArchivosDe_(json) {
    var contenido = {};
    try { contenido = JSON.parse(json || '{}') || {}; } catch (e) { return; }
    if (contenido._evidencias) Evidencias.papelearArchivosDe_(contenido._evidencias);
    // Imágenes de Drive incrustadas en la descripción de una sesión descartada:
    // sus fileIds viven en la col. 3 (índice 2) de cada fila '_planner'. Se
    // mandan a la papelera de Drive solo aquí (al descartar), no al borrar la
    // sesión, para que una restauración recupere también sus imágenes.
    if (contenido._planner) {
      Imagenes.papelearDeDescripciones_(contenido._planner.map(function (r) { return (r && r[2]) || ''; }));
    }
  }

  function vaciar_(ss) {
    var sh = hoja_(ss);
    var datos = sh.getDataRange().getValues();
    for (var i = 1; i < datos.length; i++) purgarArchivosDe_(fotoDe_(datos[i]));
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).clearContent();
    return { ok: true };
  }

  /**
   * Descarta lo que lleva más de DIAS en la papelera y devuelve las filas que
   * quedan (cabecera incluida) con solo las columnas 1-4: la 5 guarda la foto
   * completa de lo borrado (puede pesar MB) y solo se lee la de lo descartado.
   */
  function purgarViejas_(ss) {
    var sh = hoja_(ss), n = sh.getLastRow();
    if (n < 2) return [];
    var datos = sh.getRange(1, 1, n, 4).getValues();
    var limite = Date.now() - DIAS * 24 * 3600 * 1000, viejas = [];
    for (var i = 1; i < datos.length; i++) {
      var t = Date.parse(datos[i][3]);
      if (t && t < limite) viejas.push(i + 1);
    }
    if (!viejas.length) return datos;
    // Se añaden por orden de fecha: las viejas van seguidas (una sola lectura).
    var ini = viejas[0], fotos = sh.getRange(ini + ':' + viejas[viejas.length - 1]).getValues();
    viejas.forEach(function (f) { purgarArchivosDe_(fotoDe_(fotos[f - ini])); });
    Datos.borrarFilas_(sh, viejas);
    return datos.filter(function (_, i) { return viejas.indexOf(i + 1) < 0; });
  }

  /**
   * Foto de los ids que hay AHORA en la papelera. Sirve para un borrado
   * permanente: se toma antes de una cascada (que pasa por la papelera) y luego
   * `purgarNuevas_` elimina solo lo que esa cascada añadió. Devuelve un set.
   */
  function idsActuales_(ss) {
    var datos = hoja_(ss).getDataRange().getValues(), set = {};
    for (var i = 1; i < datos.length; i++) if (datos[i][0]) set[datos[i][0]] = true;
    return set;
  }

  /**
   * Borra de la papelera —de verdad, sin retorno— las filas cuyo id NO estaba en
   * `previos` (el set devuelto por `idsActuales_`): es decir, lo añadido después
   * de esa foto. Manda a la papelera de Drive las evidencias asociadas, como el
   * vaciado. Es la pieza que hace PERMANENTE un borrado en cascada reutilizando
   * los caminos de confianza (que primero mandan todo a la papelera).
   */
  function purgarNuevas_(ss, previos) {
    previos = previos || {};
    var sh = hoja_(ss);
    var datos = sh.getDataRange().getValues(), filas = [];
    for (var i = 1; i < datos.length; i++) {
      var pid = datos[i][0];
      if (pid && !previos[pid]) { purgarArchivosDe_(fotoDe_(datos[i])); filas.push(i + 1); }
    }
    Datos.borrarFilas_(sh, filas);
  }

  /**
   * Pasa por `fn` (JSON → JSON) las fotos de las unidades y actividades borradas de las
   * clases `evals` ({evalId: 1}): al unir grupos, sus ids de alumnado cambian (ver Unir.gs).
   * Los bloques troceados se unen antes, por si un id quedó partido entre dos celdas.
   */
  function remapearDe_(ss, evals, fn) {
    if (!listar_(ss).length) return; // (de paso, completa la meta de las entradas antiguas)
    var sh = hoja_(ss);
    entradas_(sh).forEach(function (x) {
      if ((x.tipo !== 'unidad' && x.tipo !== 'actividad') || !evals[x.m.v]) return;
      var antes = fotoFila_(sh, x.fila), c = json_(antes);
      [HOJAS.NOTAS, HOJAS.COMENTARIOS].forEach(function (k) {
        if (c[k]) c[k] = c[k].map(function (f) { return Datos.filaBloque_(f[0], fn(Datos.unirBloque_(f))); });
      });
      var nuevo = fn(JSON.stringify(c));
      if (nuevo === antes) return;
      // Los ids miden todos lo mismo: la foto ocupa los mismos trozos (col. 5 y desde la 7).
      var t = Datos.trocear_(nuevo);
      sh.getRange(x.fila, 5).setValue(t[0]);
      if (t.length > 1) sh.getRange(x.fila, 7, 1, t.length - 1).setValues([t.slice(1)]);
    });
  }

  // ---------- captura de filas antes de borrar ----------
  function filaPorId_(sh, id) {
    var idx = Datos.filaDeId_(sh, id);
    return idx < 0 ? null : sh.getRange(idx, 1, 1, sh.getLastColumn()).getValues()[0];
  }
  /** Fila por id de una pestaña; dentro de un lote, una sola lectura por fila. */
  function fila_(ss, hoja, id) {
    if (!id) return null;
    var k = hoja + '|' + id;
    if (memo_ && k in memo_) return memo_[k];
    var r = filaPorId_(ss.getSheetByName(hoja), id);
    if (memo_) memo_[k] = r;
    return r;
  }
  function filasPorCol_(sh, col0, valor) {
    var datos = sh.getDataRange().getValues(), out = [];
    for (var i = 1; i < datos.length; i++) if (datos[i][col0] === valor) out.push(datos[i]);
    return out;
  }
  function plural_(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }
  /** Nombre, color y grupo de una clase (evaluación), para el contexto. */
  function ctxClase_(ss, evalId) {
    var ev = fila_(ss, HOJAS.EVALUACIONES, evalId);
    if (!ev) return { nombre: '', color: '', grupo: '' };
    var gr = fila_(ss, HOJAS.CLASES, ev[1]);
    return { nombre: ev[6] || ev[2], color: ev[4] || '', grupo: gr ? gr[1] : '' };
  }
  function une_(partes) { return partes.filter(Boolean).join(' · '); }
  /**
   * Nombre de unidad o actividad: Sheets pudo guardar «14/11» como FECHA; en la
   * foto (JSON) esa fecha llega como texto ISO. Se devuelve como lo pinta la app.
   */
  function nombre_(v) {
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(v)) v = new Date(v);
    return textoNombreCelda_(v);
  }
  function lista_(v) { try { return JSON.parse(v || '[]') || []; } catch (e) { return []; } }

  // ---------- meta de cada tipo (al borrar y, para lo anterior a v50, desde la foto) ----------
  function metaGrupo_(row) {
    return { n: row[1], c: row[5] || '', x: une_([row[2], plural_(lista_(row[4]).length, 'alumno/a', 'alumnos/as')]), e: row[0] };
  }
  function metaClase_(ss, row) {
    var gr = fila_(ss, HOJAS.CLASES, row[1]);
    return { n: row[6] || row[2], c: row[4] || '', x: gr ? une_([gr[1], gr[2]]) : '', e: row[0], p: row[1], v: row[0] };
  }
  function metaUnidad_(ss, uRow, nActs) {
    var c = ctxClase_(ss, uRow[1]);
    return { n: nombre_(uRow[2]), c: c.color,
      x: une_([c.nombre, c.grupo, nActs ? plural_(nActs, 'actividad', 'actividades') : 'sin actividades']),
      e: uRow[0], p: uRow[1], v: uRow[1] };
  }
  function metaActividad_(ss, aRow, grades) {
    var uRow = fila_(ss, HOJAS.UNIDADES, aRow[1]), c = ctxClase_(ss, uRow && uRow[1]);
    var nNotas = Object.keys(grades || {}).length;
    return { n: nombre_(aRow[2]), c: c.color,
      x: une_([uRow && nombre_(uRow[2]), c.nombre, nNotas ? plural_(nNotas, 'nota', 'notas') : 'sin notas']),
      e: aRow[0], p: aRow[1], v: uRow ? uRow[1] : '' };
  }
  function metaRubrica_(row) {
    return { n: row[1], e: row[0],
      x: une_([plural_(lista_(row[2]).length, 'indicador', 'indicadores'), plural_(lista_(row[3]).length, 'nivel', 'niveles')]) };
  }
  function metaSesion_(row) {
    var fechas = lista_(row[4]).map(function (a) { return a && a.fecha; }).filter(Boolean).sort();
    return { n: row[1], x: une_(['Planificador', fechas[0] ? fechaCorta_(fechas[0]) : '']), e: row[0] };
  }
  /** Meta de una entrada anterior a v50, a partir de su foto. */
  function metaDeFoto_(ss, tipo, etiqueta, c) {
    var r = function (k) { return (c[k] && c[k][0]) || null; };
    var m = tipo === 'grupo' && r('_clases') ? metaGrupo_(r('_clases'))
      : tipo === 'clase' && r('_evaluaciones') ? metaClase_(ss, r('_evaluaciones'))
      : tipo === 'unidad' && r('_unidades') ? metaUnidad_(ss, r('_unidades'), (c._actividades || []).length)
      : tipo === 'actividad' && r('_actividades') ? metaActividad_(ss, r('_actividades'), (c._notasAct || {}).grades)
      : tipo === 'rubrica' && r('_rubricas') ? metaRubrica_(r('_rubricas'))
      : tipo === 'sesion' && r('_planner') ? metaSesion_(r('_planner'))
      : { x: tipo === 'apunte' ? 'Nota personal' : '', e: tipo === 'apunte' && r('_apuntes') ? r('_apuntes')[0] : '' };
    // El título de una nota va cifrado en la foto: sale de la etiqueta.
    if (!m.n) m.n = String(etiqueta || '').replace(/^[^:]+:\s*/, '');
    return m;
  }

  /** Guarda en la papelera un grupo (clase de alumnado) antes de borrarlo. */
  function papelearGrupo_(ss, claseId) {
    var row = fila_(ss, HOJAS.CLASES, claseId);
    if (!row) return;
    var contenido = { _clases: [row] }, plano = Planos.filaCruda_(ss, claseId);
    if (plano) contenido._planos = [plano]; // el plano de clase vuelve con el grupo
    guardar_(ss, 'grupo', 'Grupo: ' + row[1], contenido, metaGrupo_(row));
  }

  /**
   * Guarda una clase (evaluación) antes de borrarla (con su asistencia y, si se
   * pasan, las asignaciones del planificador que se le quitan: {sesionId: [asig]}).
   */
  function papelearClase_(ss, evalId, asigs) {
    var row = filaPorId_(ss.getSheetByName(HOJAS.EVALUACIONES), evalId);
    if (!row) return;
    var contenido = { _evaluaciones: [row] };
    var asisRow = Asistencia.filaCruda_(ss, evalId); // [evalId, json] o null
    if (asisRow) contenido._asistencia = [asisRow];
    if (asigs && Object.keys(asigs).length) contenido._plannerAsig = asigs;
    guardar_(ss, 'clase', 'Clase: ' + row[2], contenido, metaClase_(ss, row));
  }

  /** Guarda una unidad con sus actividades y su bloque de notas antes de borrarla. */
  function papelearUnidad_(ss, unidadId) {
    var shU = ss.getSheetByName(HOJAS.UNIDADES);
    var uRow = filaPorId_(shU, unidadId);
    if (!uRow) return;
    var shA = ss.getSheetByName(HOJAS.ACTIVIDADES);
    var actsRows = filasPorCol_(shA, 1, unidadId);
    var contenido = { _unidades: [uRow], _actividades: actsRows };
    var notasRow = Notas.filaCruda_(ss, unidadId); // [unidadId, json, ~trozo…] o null
    if (notasRow) contenido._notas = [notasRow];
    var comRow = Comentarios.filaCruda_(ss, unidadId); // comentarios por celda de la unidad
    if (comRow) contenido._comentarios = [comRow];
    // Evidencias (fotos-prueba) de las celdas de la unidad: se guardan sus filas
    // (con el fileId) para poder restaurarlas; el archivo de Drive sigue vivo.
    var evidRows = Evidencias.filasDeUnidad_(ss, unidadId);
    if (evidRows.length) contenido._evidencias = evidRows;
    guardar_(ss, 'unidad', 'Unidad: ' + nombre_(uRow[2]), contenido, metaUnidad_(ss, uRow, actsRows.length));
  }

  /**
   * Guarda una actividad con sus notas (subconjunto del blob) antes de
   * borrarla. El blob se toma CRUDO (sin descifrar): las observaciones quedan
   * cifradas también dentro de la papelera.
   */
  function papelearActividad_(ss, actividadId) {
    var shA = ss.getSheetByName(HOJAS.ACTIVIDADES);
    var aRow = filaPorId_(shA, actividadId);
    if (!aRow) return;
    var unidadId = aRow[1]; // col unidadId
    var grades = Notas.crudo_(ss, unidadId)[actividadId] || {};
    var contenido = { _actividades: [aRow],
      _notasAct: { unidadId: unidadId, actividadId: actividadId, grades: grades } };
    // Comentarios por celda de la actividad (blob CRUDO, cifrado): para restaurarlos.
    var comBlob = Comentarios.crudo_(ss, unidadId);
    if (comBlob[actividadId]) {
      contenido._comentariosAct = { unidadId: unidadId, actividadId: actividadId, com: comBlob[actividadId] };
    }
    // Evidencias (fotos-prueba) de las celdas de la actividad: sus filas viajan a
    // la papelera para poder restaurarlas; el archivo de Drive sigue vivo.
    var evidRows = Evidencias.filasDeActividad_(ss, actividadId);
    if (evidRows.length) contenido._evidencias = evidRows;
    guardar_(ss, 'actividad', 'Actividad: ' + nombre_(aRow[2]), contenido, metaActividad_(ss, aRow, grades));
  }

  /**
   * Guarda una rúbrica del banco antes de borrarla (restaurable como el resto).
   * Recibe su fila en crudo (quien borra ya la ha localizado) y devuelve el
   * papeleraId, con el que el «Deshacer» del aviso la restaura.
   */
  function papelearRubrica_(ss, row) {
    return guardar_(ss, 'rubrica', 'Rúbrica: ' + row[1], { _rubricas: [row] }, metaRubrica_(row));
  }

  /** Guarda una nota personal antes de borrarla (fila en crudo: vuelve cifrada). */
  function papelearApunte_(ss, fila, titulo) {
    guardar_(ss, 'apunte', 'Nota: ' + titulo, { _apuntes: [fila] }, { n: titulo, x: 'Nota personal', e: fila[0] });
  }

  /** Guarda una sesión del planificador antes de borrarla (restaurable como el resto). */
  function papelearSesion_(ss, sesionId) {
    var sh = ss.getSheetByName(HOJAS.PLANNER);
    var row = filaPorId_(sh, sesionId);
    if (!row) return;
    guardar_(ss, 'sesion', 'Sesión: ' + row[1], { _planner: [row] }, metaSesion_(row));
  }
  /** 'yyyy-MM-dd' → '12 nov'. */
  function fechaCorta_(iso) {
    var M = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
    return m ? Number(m[3]) + ' ' + M[Number(m[2]) - 1] : '';
  }

  return {
    listar_: listar_, restaurar_: restaurar_, devolver_: devolver_, eliminarDef_: eliminarDef_,
    vaciar_: vaciar_, enLote_: enLote_, remapearDe_: remapearDe_,
    idsActuales_: idsActuales_, purgarNuevas_: purgarNuevas_,
    papelearGrupo_: papelearGrupo_, papelearClase_: papelearClase_,
    papelearUnidad_: papelearUnidad_, papelearActividad_: papelearActividad_,
    papelearRubrica_: papelearRubrica_, papelearSesion_: papelearSesion_,
    papelearApunte_: papelearApunte_
  };
})();
