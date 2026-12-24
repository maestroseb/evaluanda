/**
 * Banco de rúbricas del profe (v12). Una rúbrica es reutilizable: se guarda una
 * vez en el banco y luego se puede enganchar en cualquier columna de tipo
 * "rúbrica" dentro de las unidades.
 *
 * Modelo de una rúbrica:
 *   - indicadores: [{ texto, peso, criterios:[] }]
 *       Las filas de la rúbrica. 'peso' pondera su aporte a la nota. El campo
 *       'criterios' de cada indicador queda RESERVADO para la futura asociación
 *       por indicador (hoy no se usa; se conserva para no volver a migrar).
 *   - niveles:     [{ etiqueta, valor }]
 *       La escala común (p. ej. Insuficiente=0 … Excelente=10).
 *   - criterios:   [codigo, …]
 *       Criterios de evaluación asociados a la rúbrica COMPLETA (opcional). Al
 *       enganchar la rúbrica en una columna, prerrellenan los criterios de esa
 *       columna; si el área coincide, puntúan con el motor que ya existe.
 *
 * Las rúbricas son contenido pedagógico (no datos personales del alumnado), así
 * que se guardan en claro, sin cifrar.
 *
 * Funciones públicas (sin guion bajo) = invocables desde el frontend.
 */

/** payload: {nombre, indicadores:[{texto,peso,criterios?}], niveles:[{etiqueta,valor}], criterios:[codigos]} */
function crearRubrica(payload) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Rubricas.crear_(ss, payload); }, 'La rúbrica');
}

/**
 * El banco entero, con cada rúbrica COMPLETA (indicadores con sus descripciones
 * y niveles): así verla, editar o engancharla en una columna no cuesta
 * ningún viaje más. Cada una trae además 'columnas': dónde se usa EN EL CURSO
 * ACTIVO (columna, unidad, clase y materia; sin clases archivadas ni columnas
 * huérfanas), y 'otros': cuántas columnas vivas la usan fuera de él (otros
 * cursos o clases archivadas), que también impiden borrarla. El cliente lo
 * precarga en 2º plano tras el arranque.
 */
function listarRubricas() {
  return Rubricas.listar_(abrirCuaderno_());
}

/**
 * Cuánto alumnado lleva evaluado cada columna de rúbrica: cols =
 * [{a: actividadId, u: unidadId, e: evalId}] (las que trae listarRubricas) →
 * {actividadId: [evaluados, alumnado del grupo]}, solo de las clases en uso del
 * curso activo (como listarRubricas). Aparte (y perezoso) porque mirar las
 * notas cuesta más que el banco; lo pide el banco al mostrarse.
 */
function evaluadosRubricas(cols) {
  return Rubricas.evaluados_(abrirCuaderno_(), cols);
}

/** Rúbrica completa (indicadores + niveles) para verla o evaluarla. */
function obtenerRubrica(rubricaId) {
  return Rubricas.obtener_(abrirCuaderno_(), rubricaId);
}

function editarRubrica(rubricaId, payload) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () {
    // Niveles reordenados (p. ej. invertidos): cada evaluación guarda la POSICIÓN del nivel; se
    // recoloca para que siga en su nivel y la nota no cambie. Solo si lo guardado es de verdad el
    // orden de antes (un reintento del mismo guardado no vuelve a mover nada). Todo bajo el mismo lock.
    var orden = payload && payload.orden, antes = Array.isArray(orden) ? Rubricas.obtener_(ss, rubricaId) : null;
    var r = Rubricas.editar_(ss, rubricaId, payload);
    if (antes && Rubricas.esReorden_(antes.niveles, r.niveles, orden)) Notas.recolocarNiveles_(ss, Rubricas.actividadesDe_(ss, rubricaId), orden);
    return r;
  }, 'La rúbrica');
}

function eliminarRubrica(rubricaId) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Rubricas.eliminar_(ss, rubricaId); }, 'La rúbrica');
}

/** Duplica una rúbrica (mismo contenido, nuevo id). */
function duplicarRubrica(rubricaId) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Rubricas.duplicar_(ss, rubricaId); }, 'La rúbrica');
}

/**
 * Importa un archivo de rúbricas de Evaluanda (el que descarga «Exportar» en el
 * banco: {tipo:'evaluanda.rubricas', version, rubricas:[…]}), p. ej. el que pasa
 * un compañero/a de otro centro. Cada rúbrica se valida como al crearla y entra
 * con id nuevo al final del banco. Las idénticas (mismo contenido y nombre) a
 * una que ya está se saltan, salvo las marcadas con `repetir`; si el nombre ya
 * existe, entra como «<nombre> (importada)». Una lectura del banco y una
 * escritura. Devuelve {creadas:[rúbrica completa], repetidas, invalidas}.
 */
function importarRubricas(payload) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Rubricas.importar_(ss, payload); }, 'La rúbrica');
}

/** Reordena el banco según el nuevo orden de ids. */
function reordenarRubricas(ids) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Rubricas.reordenar_(ss, ids); }, 'La rúbrica');
}


var Rubricas = (function () {

  function hoja_(ss) { return ss.getSheetByName(HOJAS.RUBRICAS); }

  /**
   * El banco en su orden, cada rúbrica con lo que usa el cliente (pintar la
   * índice y la rúbrica, editar y evaluar) y las columnas que la usan: sin
   * 'criterios' ni 'creado', que el cliente no usa (los criterios se eligen en
   * la columna).
   */
  function listar_(ss) {
    var datos = hoja_(ss).getDataRange().getValues();
    var filas = [], usos = columnasPorRubrica_(ss);
    for (var i = 1; i < datos.length; i++) if (datos[i][0]) filas.push(datos[i]);
    filas.sort(function (a, b) { return (Number(a[6]) || 0) - (Number(b[6]) || 0); });
    return filas.map(function (f) {
      return { rubricaId: f[0], nombre: f[1], indicadores: parse_(f[2]), niveles: parse_(f[3]),
        columnas: usos.cols[f[0]] || [], otros: usos.otros[f[0]] || 0 };
    });
  }

  /** Filas de datos (sin cabecera) de las `nc` primeras columnas de una hoja, en UNA lectura. */
  function primeras_(ss, nombre, nc) {
    var sh = ss.getSheetByName(nombre), n = sh.getLastRow() - 1;
    return n > 0 ? sh.getRange(2, 1, n, nc).getValues() : [];
  }

  /**
   * Clases (evaluaciones) vivas, cada una con `vigente` = está en uso en el
   * curso activo: la MISMA regla que el resto de la app (Cursos.filtrar_ y sin
   * archivar ella ni su grupo, como la agenda o el horario). Una clase cuyo
   * grupo ya no existe no cuenta (huérfana). `clases`: Clases.listar_ ya hecho.
   * {evalId: ev}
   */
  function clasesVivas_(ss, clases) {
    var hay = {}, out = {};
    clases.forEach(function (c) { hay[c.claseId] = true; });
    var evs = Evaluaciones.listar_(ss, clases).filter(function (ev) { return !ev.claseId || hay[ev.claseId]; });
    evs.forEach(function (ev) { out[ev.evalId] = ev; });
    Cursos.filtrar_(evs, Cursos.activo_()).forEach(function (ev) {
      if (!ev.archivado && !ev.grupoArchivado) ev.vigente = true;
    });
    return out;
  }

  /**
   * {cols: {rubricaId: [{actId, nombre, unidadId, unidad, evalId, clase, curso, materia}]},
   *  otros: {rubricaId: n}}: las columnas que usan cada rúbrica en el curso
   * activo y dónde están, y cuántas más la usan fuera de él (otro curso o clase
   * archivada). Las huérfanas (su unidad o su clase ya no existen) no cuentan.
   * Una lectura de cada hoja (de _actividades hasta rubricaId, la 9; de
   * _unidades sus 3 primeras; _evaluaciones y _clases, solo si alguna se usa).
   */
  function columnasPorRubrica_(ss) {
    var out = { cols: {}, otros: {} }, cols = [];
    primeras_(ss, HOJAS.ACTIVIDADES, 9).forEach(function (f) {
      if (f[0] && f[8]) cols.push({ rub: f[8], actId: f[0], nombre: textoNombreCelda_(f[2]), unidadId: f[1] });
    });
    if (!cols.length) return out;
    var uds = {};
    primeras_(ss, HOJAS.UNIDADES, 3).forEach(function (f) { uds[f[0]] = { evalId: f[1], nombre: textoNombreCelda_(f[2]) }; });
    var evs = clasesVivas_(ss, Clases.listar_(ss));
    cols.forEach(function (c) {
      var u = uds[c.unidadId], e = u && evs[u.evalId];
      if (!e) return; // huérfana
      if (!e.vigente) { out.otros[c.rub] = (out.otros[c.rub] || 0) + 1; return; }
      (out.cols[c.rub] || (out.cols[c.rub] = [])).push({ actId: c.actId, nombre: c.nombre, unidadId: c.unidadId,
        unidad: u.nombre || '', evalId: u.evalId, clase: e.claseNombre, curso: e.curso, materia: e.nombre });
    });
    return out;
  }

  /** ¿`nuevos` son `antes` reordenados según `orden` (nuevos[j] = antes[orden[j]-1]) y no el mismo orden? */
  function esReorden_(antes, nuevos, orden) {
    var n = (antes || []).length, visto = {}, igual = function (a, b) { return a && b && a.etiqueta === b.etiqueta && Number(a.valor) === Number(b.valor); };
    if (!n || nuevos.length !== n || orden.length !== n) return false;
    return orden.every(function (o, j) { o = Number(o); if (visto[o] || !igual(nuevos[j], antes[o - 1])) return false; return (visto[o] = true); }) &&
      orden.some(function (o, j) { return Number(o) !== j + 1; });
  }
  /** {unidadId: [actividadId…]} de todas las columnas que usan la rúbrica (cualquier curso). */
  function actividadesDe_(ss, rubricaId) {
    var out = {};
    primeras_(ss, HOJAS.ACTIVIDADES, 9).forEach(function (f) {
      if (f[0] && f[1] && String(f[8]) === String(rubricaId)) (out[f[1]] || (out[f[1]] = [])).push(String(f[0]));
    });
    return out;
  }

  /**
   * {actividadId: [evaluados, alumnado]} de las columnas dadas ({a, u, e}). De
   * _notas lee la columna de ids y, en UNA lectura, las celdas del tramo que
   * abarcan las unidades implicadas (sin descifrar: basta saber qué casillas
   * tienen algo); el alumnado sale de los
   * ids de su grupo, que van en claro (sin descifrar nombres).
   */
  function evaluados_(ss, cols) {
    cols = Array.isArray(cols) ? cols : [];
    var out = {};
    if (!cols.length) return out;
    var shN = ss.getSheetByName(HOJAS.NOTAS), n = shN.getLastRow() - 1, fila = {}, notas = {};
    if (n > 0) shN.getRange(2, 1, n, 1).getValues().forEach(function (f, i) { if (f[0] && !fila[f[0]]) fila[f[0]] = i + 2; });
    // _clases, una lectura: sirve para la regla de «en uso» y para el alumnado
    // de cada grupo (sus ids van en claro: sin descifrar nombres).
    var datosC = ss.getSheetByName(HOJAS.CLASES).getDataRange().getValues(), alumnos = {};
    var evs = clasesVivas_(ss, Clases.listar_(ss, datosC));
    datosC.slice(1).forEach(function (f) {
      alumnos[f[0]] = parse_(f[4]).map(function (a) { return a && a.id; }).filter(Boolean);
    });
    var vivas = cols.filter(function (c) { return c && c.a && evs[c.e] && evs[c.e].vigente; });
    // Las celdas de todas las unidades implicadas, en UNA lectura (del tramo que abarcan).
    var filas = vivas.map(function (c) { return fila[c.u]; }).filter(Boolean);
    if (filas.length) {
      // Filas enteras (ini:fin): un bloque que no cabe en una celda sigue en las de al lado.
      var ini = Math.min.apply(null, filas), celdas = shN.getRange(ini + ':' + Math.max.apply(null, filas)).getValues();
      vivas.forEach(function (c) { if (fila[c.u] && !(c.u in notas)) notas[c.u] = parseObj_(Datos.unirBloque_(celdas[fila[c.u] - ini])); });
    }
    vivas.forEach(function (c) {
      if (!(c.u in notas)) notas[c.u] = {};
      var m = notas[c.u][c.a] || {}, ids = alumnos[evs[c.e].claseId] || [];
      out[c.a] = [ids.filter(function (id) { return lleno_(m[id]); }).length, ids.length];
    });
    return out;
  }
  /** ¿Casilla con algo? (una rúbrica guarda {indicador: nivel}; vacía = sin evaluar). */
  function lleno_(v) {
    return v != null && v !== '' && !(typeof v === 'object' && !Object.keys(v).length);
  }
  function parseObj_(json) {
    try { var v = JSON.parse(json || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
  }

  /** Orden para una rúbrica nueva (al final del banco), leyendo SOLO la columna 'orden'. */
  function ordenSiguiente_(ss) {
    var sh = hoja_(ss), n = sh.getLastRow() - 1, m = 0;
    if (n > 0) sh.getRange(2, 7, n, 1).getValues().forEach(function (f) {
      var o = Number(f[0]) || 0; if (o > m) m = o;
    });
    return m + 1;
  }

  function obtener_(ss, rubricaId) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, rubricaId);
    if (fila < 0) throw new Error('Rúbrica no encontrada.');
    return completa_(sh.getRange(fila, 1, 1, 7).getValues()[0]);
  }

  /** Rúbrica completa a partir de su fila cruda (cols 1-7). */
  function completa_(f) {
    return {
      rubricaId: f[0], nombre: f[1],
      indicadores: parse_(f[2]), niveles: parse_(f[3]),
      criterios: parse_(f[4]), creado: f[5], orden: Number(f[6]) || 0
    };
  }

  /**
   * Varias rúbricas completas ({rubricaId: true}) en UNA
   * lectura de la hoja (obtener_ por cada una son dos lecturas). Devuelve
   * {rubricaId: rúbrica}; las que no existan no aparecen (quien la usa ya trata
   * la ausencia).
   */
  function porIds_(ss, ids) {
    var out = {};
    if (!Object.keys(ids || {}).length) return out;
    var datos = hoja_(ss).getDataRange().getValues();
    for (var i = 1; i < datos.length; i++) {
      var id = datos[i][0];
      if (id && ids[id] && !out[id]) out[id] = completa_(datos[i]);
    }
    return out;
  }

  function crear_(ss, payload) {
    return insertar_(hoja_(ss), validarYNormalizar_(payload), ordenSiguiente_(ss));
  }

  /** Añade la rúbrica ya validada y la devuelve tal cual quedó (sin releer la hoja). */
  function insertar_(sh, limpio, orden) {
    var fila = filaNueva_(limpio, orden, new Date().toISOString());
    sh.appendRow(sinFormulas_(fila));
    return completa_(fila);
  }
  /** Fila (cols 1-7) de una rúbrica nueva ya validada, con id propio. */
  function filaNueva_(limpio, orden, creado) {
    return [
      Datos.nuevoId_('rub'), limpio.nombre, JSON.stringify(limpio.indicadores),
      JSON.stringify(limpio.niveles), JSON.stringify(limpio.criterios), creado, orden
    ];
  }

  /** Devuelve lo guardado a partir de lo validado (sin releer; 'creado' y 'orden' no cambian). */
  function editar_(ss, rubricaId, payload) {
    var limpio = validarYNormalizar_(payload);
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, rubricaId);
    if (fila < 0) throw new Error('Rúbrica no encontrada.');
    // cols 2-5 = nombre, indicadores, niveles, criterios (no toca creado ni orden)
    sh.getRange(fila, 2, 1, 4).setValues([sinFormulas_([
      limpio.nombre, JSON.stringify(limpio.indicadores),
      JSON.stringify(limpio.niveles), JSON.stringify(limpio.criterios)
    ])]);
    return { rubricaId: rubricaId, nombre: limpio.nombre, indicadores: limpio.indicadores,
      niveles: limpio.niveles, criterios: limpio.criterios };
  }

  /** La manda a la papelera y la borra. Devuelve el papeleraId (para «Deshacer»). */
  function eliminar_(ss, rubricaId) {
    // Una rúbrica enganchada a columnas vivas (de CUALQUIER curso, también las
    // archivadas) no se borra: esas columnas quedarían sin definición (sin
    // niveles ni cálculo) y sus notas, huérfanas. Misma cuenta que el banco.
    var usos = columnasPorRubrica_(ss), n = (usos.cols[rubricaId] || []).length + (usos.otros[rubricaId] || 0);
    if (n > 0) {
      throw new Error('Esta rúbrica la usan ' + n + ' columna(s) del cuaderno (de este u otros cursos). ' +
        'Cambia o elimina antes esas columnas.');
    }
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, rubricaId);
    if (fila < 0) return { ok: true };
    // La fila se localiza UNA vez y sirve para la papelera y para borrarla.
    var papeleraId = Papelera.papelearRubrica_(ss, sh.getRange(fila, 1, 1, 7).getValues()[0]);
    sh.deleteRow(fila);
    return { ok: true, papeleraId: papeleraId };
  }

  /** Una lectura del banco (fila de origen + orden siguiente) y una escritura. */
  function duplicar_(ss, rubricaId) {
    var sh = hoja_(ss), datos = sh.getDataRange().getValues(), orig = null, m = 0;
    for (var i = 1; i < datos.length; i++) {
      if (!datos[i][0]) continue;
      if (datos[i][0] === rubricaId) orig = completa_(datos[i]);
      var o = Number(datos[i][6]) || 0; if (o > m) m = o;
    }
    if (!orig) throw new Error('Rúbrica no encontrada.');
    return insertar_(sh, validarYNormalizar_({
      nombre: orig.nombre + ' (copia)', indicadores: orig.indicadores,
      niveles: orig.niveles, criterios: orig.criterios
    }), m + 1);
  }

  // ---------- archivo de rúbricas (compartir con otros docentes) ----------
  // Lo genera el cliente (sobreRubricas_) con el contenido de cada rúbrica:
  // nombre, indicadores (texto, peso y descriptores) y niveles. Sin ids, sin
  // dónde se usa ni nada del alumnado.
  var ARCHIVO_TIPO = 'evaluanda.rubricas', ARCHIVO_VERSION = 1, ARCHIVO_MAX = 300;

  /** Las rúbricas de un archivo, o un error claro si no lo es (o es de una versión más nueva). */
  function rubricasDelArchivo_(d) {
    if (!d || typeof d !== 'object' || d.tipo !== ARCHIVO_TIPO) {
      throw new Error('Ese archivo no es un archivo de rúbricas de Evaluanda.');
    }
    if (Number(d.version) > ARCHIVO_VERSION) {
      throw new Error('Ese archivo de rúbricas es de una versión más nueva de Evaluanda: recarga la app y vuelve a probar.');
    }
    if (!Array.isArray(d.rubricas) || !d.rubricas.length) throw new Error('El archivo no trae ninguna rúbrica.');
    if (d.rubricas.length > ARCHIVO_MAX) throw new Error('El archivo trae demasiadas rúbricas (máximo ' + ARCHIVO_MAX + ').');
    return d.rubricas;
  }

  /**
   * Firma de lo que viaja en el archivo (nombre, indicadores sin sus criterios
   * reservados y niveles) de una rúbrica ya validada: así una rúbrica del banco
   * y su copia exportada coinciden aunque la del banco guarde criterios.
   */
  function firmaArchivo_(limpio) {
    return firma_(limpio.nombre, limpio.indicadores.map(function (i) {
      return { texto: i.texto, peso: i.peso, celdas: i.celdas };
    }), limpio.niveles, []);
  }
  function claveNombre_(n) { return String(n || '').trim().toLowerCase(); }
  /** «Nombre», o «Nombre (importada)», «Nombre (importada 2)»… si ya está; lo apunta como usado. */
  function nombreLibre_(nombre, usados) {
    var n = nombre;
    for (var k = 1; usados[claveNombre_(n)]; k++) n = nombre + (k === 1 ? ' (importada)' : ' (importada ' + k + ')');
    usados[claveNombre_(n)] = true;
    return n;
  }

  function importar_(ss, d) {
    var lista = rubricasDelArchivo_(d);
    // UNA lectura del banco: firmas (para no duplicar), nombres y el orden más alto.
    var sh = hoja_(ss), datos = sh.getDataRange().getValues(), firmas = {}, nombres = {}, m = 0;
    for (var i = 1; i < datos.length; i++) {
      var f = datos[i];
      if (!f[0]) continue;
      m = Math.max(m, Number(f[6]) || 0);
      nombres[claveNombre_(f[1])] = true;
      try { firmas[firmaArchivo_(validarYNormalizar_({ nombre: f[1], indicadores: parse_(f[2]), niveles: parse_(f[3]) }))] = true; }
      catch (e) {} // una fila rota del banco no impide importar
    }
    var filas = [], repetidas = 0, invalidas = 0, ahora = new Date().toISOString();
    lista.forEach(function (r) {
      var limpio;
      try { limpio = validarYNormalizar_(r); } catch (e) { invalidas++; return; }
      var fi = firmaArchivo_(limpio);
      if (firmas[fi] && !(r && r.repetir === true)) { repetidas++; return; }
      firmas[fi] = true; // el mismo archivo tampoco la mete dos veces
      limpio.nombre = nombreLibre_(limpio.nombre, nombres);
      filas.push(filaNueva_(limpio, m + 1 + filas.length, ahora));
    });
    if (!filas.length && !repetidas) {
      throw new Error('Ninguna rúbrica del archivo es válida: cada una necesita nombre, un indicador y dos niveles.');
    }
    if (filas.length) sh.getRange(datos.length + 1, 1, filas.length, 7).setValues(filas.map(sinFormulas_)); // UNA escritura
    return { creadas: filas.map(completa_), repetidas: repetidas, invalidas: invalidas };
  }

  /** Reescribe la columna 'orden' (col 7) según la posición de cada id, en una escritura. */
  function reordenar_(ss, ids) {
    return Datos.reordenarPorIds_(hoja_(ss), 7, ids); // col 7 = orden
  }

  // ---------- validación / normalización ----------

  /**
   * Deja el payload en forma canónica y valida lo imprescindible: nombre, al
   * menos un indicador y una escala de niveles válida. Blinda tipos (pesos y
   * valores numéricos, listas de criterios como strings) para que la hoja no
   * guarde basura venida del cliente.
   */
  function validarYNormalizar_(payload) {
    var nombre = String((payload && payload.nombre) || '').trim();
    if (!nombre) throw new Error('Falta el nombre de la rúbrica.');

    var indicadores = (Array.isArray(payload.indicadores) ? payload.indicadores : [])
      .map(function (ind) {
        return {
          texto: String((ind && ind.texto) || '').trim(),
          peso: pesoValido_(ind && ind.peso),
          celdas: celdas_(ind && ind.celdas),       // descripción de cada nivel
          criterios: codigos_(ind && ind.criterios) // reservado (asociación por indicador)
        };
      })
      .filter(function (ind) { return ind.texto; });
    if (!indicadores.length) throw new Error('La rúbrica necesita al menos un indicador.');

    var niveles = (Array.isArray(payload.niveles) ? payload.niveles : [])
      .map(function (n) {
        return { etiqueta: String((n && n.etiqueta) || '').trim(), valor: Number(n && n.valor) || 0 };
      })
      .filter(function (n) { return n.etiqueta; });
    if (niveles.length < 2) throw new Error('La escala de niveles necesita al menos dos niveles.');

    return {
      nombre: nombre, indicadores: indicadores, niveles: niveles,
      criterios: codigos_(payload.criterios) // asociación a la rúbrica completa
    };
  }

  /** Descripciones de cada nivel de un indicador: cadenas acotadas (una por nivel). */
  function celdas_(lista) {
    return (Array.isArray(lista) ? lista : []).map(function (c) {
      return String(c == null ? '' : c).slice(0, 2000);
    });
  }

  /** Peso del indicador (porcentaje 0–100). Se admite 0; los negativos → 0. */
  function pesoValido_(v) {
    var p = Number(v);
    return (isFinite(p) && p >= 0) ? p : 0;
  }

  /** Lista de códigos de criterio: strings recortados, sin vacíos ni duplicados. */
  function codigos_(lista) {
    var out = [], vistos = {};
    (Array.isArray(lista) ? lista : []).forEach(function (c) {
      var cod = String(c || '').trim();
      if (cod && !vistos[cod]) { vistos[cod] = true; out.push(cod); }
    });
    return out;
  }

  function parse_(json) {
    if (!json) return [];
    try { var v = JSON.parse(json); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }

  // ---------- firma por contenido ----------

  /**
   * Firma de una rúbrica por su CONTENIDO (nombre + indicadores + niveles +
   * criterios), no por su id. Dos rúbricas con el mismo contenido dan la misma
   * firma aunque sus ids difieran. La usa el traspaso para no volver a importar
   * una rúbrica que el receptor ya tiene (así no se duplican). Los JSON se
   * canonizan (claves ordenadas) para no depender del orden de serialización.
   * Cada campo puede venir como texto JSON (celda de la hoja) o ya parseado.
   */
  function firma_(nombre, indicadores, niveles, criterios) {
    return String(nombre || '').trim() + '' +
      canon_(indicadores) + '' + canon_(niveles) + '' + canon_(criterios);
  }
  function canon_(v) {
    if (typeof v === 'string') { try { v = JSON.parse(v || 'null'); } catch (e) { return v; } }
    try { return JSON.stringify(ordenarClaves_(v)); } catch (e) { return ''; }
  }

  /**
   * Índice {firma: rubricaId} de las rúbricas ya presentes en el banco propio.
   * Sirve para NO duplicar al importar una rúbrica idéntica (por contenido): si
   * la firma ya existe, se reutiliza su id en vez de crear una nueva. Lo usan el
   * traspaso de grupos y la importación de unidades.
   */
  function firmasBanco_(ss) {
    var datos = hoja_(ss).getDataRange().getValues();
    var idx = {};
    for (var i = 1; i < datos.length; i++) {
      var f = datos[i];
      if (!f[0]) continue;
      // cols: 0 id, 1 nombre, 2 indicadores(JSON), 3 niveles(JSON), 4 criterios(JSON)
      idx[firma_(f[1], f[2], f[3], f[4])] = f[0];
    }
    return idx;
  }
  function ordenarClaves_(v) {
    if (Array.isArray(v)) return v.map(ordenarClaves_);
    if (v && typeof v === 'object') {
      return Object.keys(v).sort().reduce(function (o, k) { o[k] = ordenarClaves_(v[k]); return o; }, {});
    }
    return v;
  }

  return {
    listar_: listar_, evaluados_: evaluados_, ordenSiguiente_: ordenSiguiente_, obtener_: obtener_, porIds_: porIds_,
    crear_: crear_, editar_: editar_, actividadesDe_: actividadesDe_, esReorden_: esReorden_,
    eliminar_: eliminar_, duplicar_: duplicar_, reordenar_: reordenar_, importar_: importar_,
    firma_: firma_, firmasBanco_: firmasBanco_
  };
})();
