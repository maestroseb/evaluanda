/**
 * Actividades de una unidad, ítems conseguidos por alumno y datos de la rejilla.
 *
 * Cada actividad se asocia a uno o varios criterios y define un nº de ítems.
 * La nota de un alumno en una actividad = ítems_conseguidos / nº_ítems * 10,
 * y esa nota cuenta para cada criterio asociado. El cálculo agregado vive en
 * Resumen.gs (servidor) y, en vivo, en el cliente.
 */

/**
 * Serializa una escritura de actividades con el lock por usuario (igual que
 * Notas, Datos y el planificador). Apps Script no ordena las llamadas
 * concurrentes de google.script.run, así que sin esto dos escrituras a la vez
 * (móvil + PC, o clics seguidos, más probables ahora que la rejilla es
 * optimista) podrían leer y reescribir la misma fila y pisarse. El cuaderno se
 * abre ANTES del lock (su creación va protegida aparte) para no anidar.
 */
function conLockActividades_(fn) {
  var lock = tomarLockUsuario_('La rejilla está ocupada guardando otro cambio. Reinténtalo en un momento.');
  try { return fn(); }
  finally { lock.releaseLock(); }
}

/** payload: {nombre, criterios:[codigos], numItems} */
function crearActividad(unidadId, payload) {
  var ss = abrirCuaderno_();
  return conLockActividades_(function () { return Actividades.crear_(ss, unidadId, payload); });
}

/** Crea varias actividades de una vez. lista: [{nombre, criterios, numItems}] */
function crearActividades(unidadId, lista) {
  var ss = abrirCuaderno_();
  return conLockActividades_(function () {
    // Orden base una sola vez y todas las filas en una escritura (crearVarias_).
    return Actividades.crearVarias_(ss, unidadId, lista || [], Datos.siguienteOrden_(Actividades.listar_(ss, unidadId)));
  });
}

function editarActividad(actividadId, payload) {
  var ss = abrirCuaderno_();
  return conLockActividades_(function () { return Actividades.editar_(ss, actividadId, payload); });
}

function eliminarActividad(actividadId) {
  var ss = abrirCuaderno_();
  return conLockActividades_(function () { return Actividades.eliminar_(ss, actividadId); });
}

/** Duplica una actividad (mismos criterios y nº de ítems, sin notas). */
function duplicarActividad(actividadId, nombre) {
  var ss = abrirCuaderno_();
  return conLockActividades_(function () { return Actividades.duplicar_(ss, actividadId, nombre); });
}

/**
 * Copia una actividad (sin notas) a OTRA unidad, que puede ser de otra clase.
 * Devuelve {actividad, evalId, unidadId, unidadNombre, areaDistinta, remapeados,
 * sinMapear}. En otra clase los criterios se adaptan a su nivel, igual que al
 * clonar una unidad entre clases (sin equivalente, quedan sin asociar).
 */
function copiarActividadAUnidad(actividadId, unidadDestinoId, nombre) {
  var ss = abrirCuaderno_();
  return conLockActividades_(function () { return Actividades.copiarAUnidad_(ss, actividadId, unidadDestinoId, nombre); });
}

/**
 * Traspasa columnas (sueltas o una carpeta entera) a otra unidad, de esta u otra
 * clase. opciones: {notas, mover, carpetaId}. Con notas (solo si ambas clases
 * son del MISMO grupo) van también comentarios, fotos de evidencia y rúbricas.
 * Mover = copiar y mandar el origen a la papelera (se puede restaurar).
 */
function traspasarActividades(actIds, unidadDestinoId, opciones) {
  var ss = abrirCuaderno_();
  return conLockActividades_(function () { return Actividades.traspasar_(ss, actIds, unidadDestinoId, opciones || {}); });
}

/** Reordena las actividades de una unidad según la lista de ids dada. */
function reordenarActividades(unidadId, idsOrdenados) {
  var ss = abrirCuaderno_();
  return conLockActividades_(function () { return Actividades.reordenar_(ss, unidadId, idsOrdenados); });
}

/**
 * Escalas personalizadas: catálogo del profe (UserProperties) con sus opciones
 * (código, nombre y nota opcional). Cada columna guarda una copia; al editar
 * una del catálogo, aplicarEscalaPersonal la lleva a las columnas que la usan.
 * El catálogo llega al cliente en el arranque (escalasPersonales).
 */
/** Crea o sustituye una escala del catálogo. Devuelve {escala, usadas: nº de columnas que la usan}. */
function guardarEscalaPersonal(escala) {
  return conLockActividades_(function () { return Actividades.guardarEscala_(escala); });
}
function eliminarEscalaPersonal(id) {
  return conLockActividades_(function () { return Actividades.eliminarEscala_(String(id || '')); });
}
/** Lleva la versión del catálogo a todas las columnas que usan la escala (recoloca sus notas). */
function aplicarEscalaPersonal(id) {
  var ss = abrirCuaderno_();
  return conLockActividades_(function () { return Actividades.aplicarEscala_(ss, String(id || '')); });
}

/**
 * Columnas rápidas: plantillas del profe (UserProperties, valen en todas sus
 * clases) que «+ Nueva» crea de un toque. Llegan al cliente en el arranque
 * (colsRapidas); guardar sustituye la lista entera y devuelve la saneada.
 */
function guardarColsRapidas(lista) {
  return Actividades.guardarColsRapidas_(lista);
}

/** Fija el ancho de una columna de Observación (s/m/l o '' por defecto). */
function setAnchoActividad(actividadId, ancho) {
  var ss = abrirCuaderno_();
  return conLockActividades_(function () { return Actividades.setAncho_(ss, actividadId, ancho); });
}

/**
 * Todo lo necesario para pintar la rejilla de una unidad:
 * unidad, alumnado, actividades, textos de criterios e ítems guardados.
 */
function getRejilla(unidadId) {
  // Revisión de sus notas: el cliente la toma como referencia para la
  // vigilancia entre dispositivos sin tener que pedirla aparte. Se lee ANTES
  // que las notas: si otro dispositivo guarda entre medias, la revisión queda
  // vieja (y el cliente relee una vez), nunca nueva con notas viejas.
  // Sin abrir la hoja si la lectura rápida lo trae todo (lecturaPerezosa_).
  var rev = Notas.rev_(unidadId);
  // La revisión se pone FUERA del cálculo: el memo (lecturaPerezosa_) guarda
  // la rejilla sin ella, así nunca devuelve una revisión vieja.
  var r = lecturaPerezosa_(hojasLectura_(true), function (ss) {
    return Actividades.rejilla_(ss, unidadId);
  }, function () { return [unidadId]; }, ['getRejilla', unidadId]);
  r.rev = rev;
  return r;
}

/**
 * Todos los criterios ya "evaluados" = asignados a alguna actividad del
 * cuaderno (en cualquier clase/unidad). Lo usa el planificador para señalar,
 * de lo que programa, qué está ya recogido en la evaluación. Devuelve un array
 * de códigos (datos del propio profe, sin datos personales del alumnado).
 * `valores`: las filas ya leídas (lectura rápida), si las hay.
 */
function criteriosEvaluados_(ss, valores) {
  var datos = valores || ss.getSheetByName(HOJAS.ACTIVIDADES).getDataRange().getValues();
  var set = {};
  for (var i = 1; i < datos.length; i++) {
    var raw = datos[i][3]; // col 4 = criterios (JSON)
    if (!raw) continue;
    try {
      JSON.parse(raw).forEach(function (c) { if (c) set[c] = true; });
    } catch (e) { /* fila con criterios ilegibles: se ignora */ }
  }
  return Object.keys(set);
}


var Actividades = (function () {

  function hojaA_(ss) { return ss.getSheetByName(HOJAS.ACTIVIDADES); }

  function listar_(ss, unidadId) {
    return filasAActividades_(hojaA_(ss).getDataRange().getValues(), unidadId);
  }

  /** Una fila cruda de _actividades como objeto actividad (lectura única para todos). */
  function filaAActividad_(f) {
    return {
      // Siempre texto: Sheets convierte un nombre como «1» en el NÚMERO 1, y la
      // app lo trata como texto (trim, búsquedas…): rompía la rejilla y clonar.
      actividadId: f[0], unidadId: f[1], nombre: textoNombreCelda_(f[2]),
      criterios: parseCodigos_(f[3]), numItems: Number(f[4]) || 0, orden: f[5],
      tipo: f[6] || 'items', desglose: !!f[7], rubricaId: f[8] || '',
      rubMap: parseCodigos_(f[9]), peso: pesoNorm_(f[10]), evidencia: !!f[11],
      color: colorHex_(f[12]), anchoObs: anchoObsNorm_(f[13]), fecha: fechaNorm_(f[14]),
      carpeta: idSeguro_(carpetaNorm_(f[15])), calculo: calculoNorm_(f[16]), classroom: gcNorm_(f[17]),
      escala: f[6] === 'personal' ? escalaNorm_(f[18]) : null, saberes: parseLista_(f[19])
    };
  }
  function porOrden_(a, b) { return (a.orden || 0) - (b.orden || 0); }

  /** Convierte los valores crudos de la hoja en actividades de una unidad (ordenadas). */
  function filasAActividades_(datos, unidadId) {
    var out = [];
    for (var i = 1; i < datos.length; i++) {
      if (datos[i][0] && datos[i][1] === unidadId) out.push(filaAActividad_(datos[i]));
    }
    return out.sort(porOrden_);
  }

  /** Solo los ids de las actividades que se rellenan de cada unidad ({unidadId: [actividadId]}),
   *  leyendo id, unidad y tipo: para contar sin construir cada actividad (avanceUnidades_). */
  function idsPorUnidad_(ss) {
    var sh = hojaA_(ss), n = sh.getLastRow() - 1, out = {};
    if (n < 1) return out;
    // Sin las columnas de cálculo: no tienen valores propios (no son actividad
    // que rellenar), así que ni cuentan ni bajan el avance de la unidad.
    sh.getRange(2, 1, n, 7).getValues().forEach(function (f) {
      if (f[0] && f[6] !== 'calculo') (out[f[1]] || (out[f[1]] = [])).push(f[0]);
    });
    return out;
  }

  /**
   * Todas las actividades agrupadas por unidadId (una sola lectura de la hoja).
   * Con los MISMOS campos que listar_ (antes omitía evidencia, color, ancho y
   * fecha, y duplicar una clase perdía esas marcas de sus columnas).
   */
  function porUnidad_(ss) {
    var datos = hojaA_(ss).getDataRange().getValues();
    var out = {};
    for (var i = 1; i < datos.length; i++) {
      var f = datos[i];
      if (!f[0]) continue;
      (out[f[1]] || (out[f[1]] = [])).push(filaAActividad_(f));
    }
    Object.keys(out).forEach(function (u) { out[u].sort(porOrden_); });
    return out;
  }

  function crear_(ss, unidadId, p, ordenDado) {
    validarActividad_(p);
    // ordenDado evita releer la hoja si quien llama ya sabe el orden.
    var orden = ordenDado != null ? ordenDado : Datos.siguienteOrden_(listar_(ss, unidadId));
    var n = nueva_(unidadId, p, orden);
    hojaA_(ss).appendRow(sinFormulas_(n.fila));
    return n.act;
  }

  /**
   * Varias actividades nuevas en UNA escritura (en vez de un appendRow por cada
   * una): `ps` ya en su orden, la primera con `ordenBase`. Se validan TODAS antes
   * de escribir, así que un error no deja la lista a medias.
   */
  function crearVarias_(ss, unidadId, ps, ordenBase) {
    var nuevas = ps.map(function (p, i) { validarActividad_(p); return nueva_(unidadId, p, ordenBase + i); });
    escribirFilas_(ss, nuevas.map(function (n) { return n.fila; }));
    return nuevas.map(function (n) { return n.act; });
  }

  /**
   * Filas nuevas al final de _actividades, en una sola escritura. Una sola fila (o
   * desde la API del conector, ver Datos.filaAFila_) va con appendRow, atómico frente
   * a otra alta a la vez; varias, en un setValues con sitio asegurado (Datos.filaFinal_).
   */
  function escribirFilas_(ss, filas) {
    if (!filas.length) return;
    var sh = hojaA_(ss);
    if (filas.length === 1 || Datos.filaAFila_()) { filas.forEach(function (f) { sh.appendRow(sinFormulas_(f)); }); return; }
    sh.getRange(Datos.filaFinal_(sh, filas.length), 1, filas.length, filas[0].length).setValues(filas.map(sinFormulas_));
  }

  /** Fila de _actividades y objeto actividad de una nueva (`p` ya validado). */
  function nueva_(unidadId, p, orden) {
    var id = Datos.nuevoId_('act');
    var tipo = p.tipo || 'items';
    var fila = [
      id, unidadId, p.nombre.trim(), JSON.stringify(p.criterios || []),
      Number(p.numItems) || 0, orden, tipo, p.desglose ? 1 : '', p.rubricaId || '',
      JSON.stringify(p.rubMap || []), p.peso === '' || p.peso == null ? '' : p.peso,
      p.evidencia ? 1 : '', p.color || '', p.anchoObs || '', p.fecha || '', p.carpeta || '',
      p.calculo ? JSON.stringify(p.calculo) : '', p.classroom ? JSON.stringify(p.classroom) : '',
      p.escala ? JSON.stringify(p.escala) : '', saberesCelda_(p.saberes)
    ];
    return { fila: fila, act: { actividadId: id, unidadId: unidadId, nombre: p.nombre.trim(),
      criterios: p.criterios || [], numItems: Number(p.numItems) || 0,
      orden: orden, tipo: tipo, desglose: !!p.desglose, rubricaId: p.rubricaId || '',
      rubMap: p.rubMap || [], peso: pesoNorm_(p.peso), evidencia: !!p.evidencia,
      color: p.color || '', anchoObs: p.anchoObs || '', fecha: p.fecha || '', carpeta: p.carpeta || '',
      calculo: p.calculo || null, classroom: p.classroom || null, escala: p.escala || null,
      saberes: p.saberes || [] } };
  }

  /** Saberes de una actividad copiada: a otra clase, solo los que casan con sus criterios (otro ciclo, otros saberes). */
  function saberesCopia_(saberes, criterios, otraClase) {
    if (!(criterios || []).length) return []; // sin criterios, sin saberes (también de otra etapa)
    return otraClase ? Curriculo.filtrarSaberes(saberes, criterios) : (Array.isArray(saberes) ? saberes : []);
  }

  /** Saberes básicos marcados ([códigos]) como celda: vacía si no hay ninguno. */
  function saberesCelda_(l) { return l && l.length ? JSON.stringify(l) : ''; }

  /** Vínculo de una columna importada de Classroom ({c, t, b, u}) o null. */
  function gcNorm_(v) {
    if (!v) return null;
    try { v = JSON.parse(v); } catch (e) { return null; }
    return (v && v.c && v.t) ? { c: String(v.c), t: String(v.t), b: !!v.b, u: v.u || {} } : null;
  }
  function setClassroom_(ss, actividadId, gc) {
    var sh = hojaA_(ss);
    var fila = Datos.filaDeId_(sh, actividadId);
    if (fila < 0) throw new Error('Actividad no encontrada.');
    sh.getRange(fila, 18).setValue(JSON.stringify(gc));
  }

  function editar_(ss, actividadId, p) {
    validarActividad_(p);
    var sh = hojaA_(ss);
    var fila = Datos.filaDeId_(sh, actividadId);
    if (fila < 0) throw new Error('Actividad no encontrada.');
    var unidadId = sh.getRange(fila, 2).getValue(); // col 2 = unidadId
    sh.getRange(fila, 3, 1, 3).setValues([sinFormulas_([
      p.nombre.trim(), JSON.stringify(p.criterios || []), Number(p.numItems) || 0
    ])]);
    // cols 7-17 = tipo, desglose, rubricaId, rubMap, peso, evidencia, color,
    // anchoObs, fecha, carpeta y calculo (no tocan el orden, col 6).
    sh.getRange(fila, 7, 1, 11).setValues([sinFormulas_([
      p.tipo || 'items', p.desglose ? 1 : '', p.rubricaId || '', JSON.stringify(p.rubMap || []),
      p.peso === '' || p.peso == null ? '' : p.peso, p.evidencia ? 1 : '',
      p.color || '', p.anchoObs || '', p.fecha || '', p.carpeta || '',
      p.calculo ? JSON.stringify(p.calculo) : ''
    ])]);
    // col 19 = escala: solo se escribe en las personalizadas (en el resto, un
    // resto de antes no se lee: filaAActividad_ solo la interpreta en «personal»).
    // col 20 = saberes (solo si vienen: otras llamadas a editar no los tocan). Con
    // escala, las dos en una escritura.
    if (p.escala && p.saberes) sh.getRange(fila, 19, 1, 2).setValues([[JSON.stringify(p.escala), saberesCelda_(p.saberes)]]);
    else if (p.escala) sh.getRange(fila, 19).setValue(JSON.stringify(p.escala));
    else if (p.saberes) sh.getRange(fila, 20).setValue(saberesCelda_(p.saberes));
    if (p.desglose) repartirDesglose_(ss, unidadId, actividadId, p.criterios || []);
    return { ok: true };
  }

  /**
   * Con desglose activo, las notas ÚNICAS que hubiera en el blob (puestas antes
   * de activarlo) se reparten: la misma nota a todos los criterios de la
   * actividad, como {criterio: nota}. Así se ven y se ajustan las que difieran,
   * en vez de quedar ocultas de fondo. Los objetos (ya desglosados) y los
   * textos no se tocan.
   */
  function repartirDesglose_(ss, unidadId, actividadId, criterios) {
    if (!criterios.length) return;
    var items = Notas.leer_(ss, unidadId);
    var m = items[actividadId];
    if (!m) return;
    var cambia = false;
    Object.keys(m).forEach(function (alId) {
      if (typeof m[alId] !== 'number') return;
      var obj = {};
      criterios.forEach(function (cod) { obj[cod] = m[alId]; });
      m[alId] = obj;
      cambia = true;
    });
    if (cambia) Notas.guardar_(ss, unidadId, items);
  }

  /** Borrado suelto de una actividad: a la papelera (con sus notas) y fuera del blob. */
  function eliminar_(ss, actividadId) {
    var sh = hojaA_(ss);
    var fila = Datos.filaDeId_(sh, actividadId);
    if (fila < 0) return { ok: true };
    var unidadId = sh.getRange(fila, 2).getValue(); // col 2 = unidadId
    Papelera.papelearActividad_(ss, actividadId);
    Notas.quitarActividad_(ss, unidadId, actividadId);
    Comentarios.quitarActividad_(ss, unidadId, actividadId); // comentarios por celda de la actividad
    Evidencias.quitarActividad_(ss, actividadId); // el índice; los archivos siguen en la papelera
    sh.deleteRow(fila);
    return { ok: true };
  }

  /**
   * Borra en cascada todas las actividades de una unidad, en una sola lectura y
   * de abajo arriba (al borrar la unidad; no toca el blob de notas: la unidad
   * elimina su fila de _notas entera).
   */
  function borrarDeUnidad_(ss, unidadId) {
    var sh = hojaA_(ss);
    var datos = sh.getDataRange().getValues(), filas = [];
    for (var i = 1; i < datos.length; i++) if (datos[i][1] === unidadId) filas.push(i + 1);
    Datos.borrarFilas_(sh, filas);
  }

  /** `nombre` opcional: el cliente lo manda si la original se llamaba como su
   *  fecha (la copia toma la de hoy y, con ella, su nombre). */
  function duplicar_(ss, actividadId, nombre) {
    var sh = hojaA_(ss);
    var fila = Datos.filaDeId_(sh, actividadId);
    if (fila < 0) throw new Error('Actividad no encontrada.');
    var f = sh.getRange(fila, 1, 1, 20).getValues()[0];
    return crear_(ss, f[1], {
      nombre: nombre ? String(nombre) : f[2] + ' (copia)', criterios: parseCodigos_(f[3]),
      numItems: Number(f[4]) || 0, tipo: f[6] || 'items', desglose: !!f[7],
      rubricaId: f[8] || '', rubMap: parseCodigos_(f[9]), peso: pesoNorm_(f[10]),
      // Si la original tenía fecha, la copia arranca con la de HOY (día nuevo).
      evidencia: !!f[11], color: colorHex_(f[12]), anchoObs: anchoObsNorm_(f[13]),
      fecha: fechaNorm_(f[14]) ? hoyIso_(ss) : '', carpeta: idSeguro_(carpetaNorm_(f[15])),
      calculo: calculoNorm_(f[16]), escala: escalaNorm_(f[18]), saberes: parseLista_(f[19])
    });
  }

  /** Copia la actividad (sin notas) a otra unidad (posiblemente de otra clase). */
  function copiarAUnidad_(ss, actividadId, unidadDestinoId, nombre) {
    var sh = hojaA_(ss);
    var fila = Datos.filaDeId_(sh, actividadId);
    if (fila < 0) throw new Error('Actividad no encontrada.');
    if (!unidadDestinoId) throw new Error('Falta la unidad de destino.');
    var f = sh.getRange(fila, 1, 1, 20).getValues()[0];
    if (f[1] === unidadDestinoId) throw new Error('Elige una unidad distinta a la de origen.');
    var destUnit = Unidades.obtener_(ss, unidadDestinoId);
    if (!destUnit) throw new Error('Unidad de destino no encontrada.');
    var srcUnit = Unidades.obtener_(ss, f[1]);
    var evalOrigen = srcUnit ? Evaluaciones.obtener_(ss, srcUnit.evalId) : null, areaOrigen = evalOrigen ? evalOrigen.area : '';
    var evalDest = Evaluaciones.obtener_(ss, destUnit.evalId);
    // A OTRA clase, los criterios se adaptan a su nivel como al clonar una unidad
    // (4.5.1 → 6.5.1); sin equivalente, quedan sin asociar. El mapa de la rúbrica
    // es posicional: código a código.
    var criterios = parseCodigos_(f[3]), rubMap = parseCodigos_(f[9]), remapeados = 0, sinMapear = 0;
    var otraClase = !srcUnit || srcUnit.evalId !== destUnit.evalId;
    if (otraClase) {
      var adaptar = Evaluaciones.adaptadorCriterios_(ss, evalDest, true, evalOrigen && evalOrigen.curso), r = adaptar.lista(criterios);
      criterios = r.out; remapeados = r.remapeados; sinMapear = r.sinMapear;
      rubMap = rubMap.map(function (cod) { return adaptar.uno(cod); });
    }
    var nueva = crear_(ss, unidadDestinoId, {
      nombre: nombre ? String(nombre) : textoNombreCelda_(f[2]), criterios: criterios,
      numItems: Number(f[4]) || 0, tipo: f[6] || 'items', desglose: !!f[7],
      rubricaId: f[8] || '', rubMap: rubMap, peso: pesoNorm_(f[10]),
      // Si la original tenía fecha, la copia arranca con la de HOY (día nuevo).
      evidencia: !!f[11], color: colorHex_(f[12]), anchoObs: anchoObsNorm_(f[13]),
      fecha: fechaNorm_(f[14]) ? hoyIso_(ss) : '', carpeta: idSeguro_(carpetaNorm_(f[15])),
      escala: escalaNorm_(f[18]), saberes: saberesCopia_(parseLista_(f[19]), criterios, otraClase),
      calculo: calculoNorm_(f[16]) // en otra unidad sus columnas no están: se eligen de nuevo
    });
    return {
      actividad: nueva, evalId: destUnit.evalId, unidadId: unidadDestinoId,
      unidadNombre: destUnit.nombre, areaDistinta: (areaOrigen || '') !== (evalDest.area || ''),
      remapeados: remapeados, sinMapear: sinMapear, otraEtapa: !!(adaptar && adaptar.otraEtapa)
    };
  }

  /** Ver traspasarActividades. Devuelve {mapa, actividades, carpetas, remapeados, sinMapear, areaDistinta}. */
  function traspasar_(ss, actIds, unidadDestinoId, op) {
    if (!actIds || !actIds.length) throw new Error('No hay columnas que traspasar.');
    var destUnit = Unidades.obtener_(ss, unidadDestinoId);
    if (!destUnit) throw new Error('Unidad de destino no encontrada.');
    var pide = {};
    actIds.forEach(function (id) { pide[id] = 1; });
    var acts = [], todas = porUnidad_(ss), unidadOrigen = null;
    Object.keys(todas).forEach(function (u) {
      todas[u].forEach(function (a) { if (pide[a.actividadId]) { acts.push(a); unidadOrigen = u; } });
    });
    if (acts.length !== actIds.length) throw new Error('Alguna columna ya no existe. Recarga la unidad.');
    if (acts.some(function (a) { return a.unidadId !== unidadOrigen; })) throw new Error('Las columnas deben ser de la misma unidad.');
    if (unidadOrigen === unidadDestinoId) throw new Error('Elige una unidad distinta a la de origen.');
    var srcUnit = Unidades.obtener_(ss, unidadOrigen);
    var evalSrc = Evaluaciones.obtener_(ss, srcUnit.evalId), evalDest = Evaluaciones.obtener_(ss, destUnit.evalId);
    if (op.notas && !(evalSrc.clase.claseId && evalSrc.clase.claseId === evalDest.clase.claseId)) {
      throw new Error('Las notas solo se traspasan entre clases del mismo grupo.');
    }
    // Otra clase: criterios adaptados a su nivel (sin equivalente, sin asociar).
    var adaptar = srcUnit.evalId !== destUnit.evalId ? Evaluaciones.adaptadorCriterios_(ss, evalDest, true, evalSrc.curso) : null;
    var remapeados = 0, sinMapear = 0;
    // Carpeta: se crea en el destino con su aspecto (otro id si ya lo usa una suya).
    var cp = op.carpetaId ? srcUnit.carpetas.filter(function (c) { return c.id === op.carpetaId; })[0] : null;
    var carpetaDest = '', carpetas = destUnit.carpetas;
    if (cp) {
      var nueva = JSON.parse(JSON.stringify(cp));
      delete nueva.pos;
      if (carpetas.some(function (c) { return c.id === cp.id; })) nueva.id = 'cp_' + Utilities.getUuid().slice(0, 8);
      if (adaptar) nueva.criterios = adaptar.lista(nueva.criterios).out;
      carpetas = carpetas.concat([nueva]);
      Unidades.guardarCarpetas_(ss, unidadDestinoId, carpetas, {}, null);
      carpetaDest = nueva.id;
    }
    var base = Datos.siguienteOrden_(listar_(ss, unidadDestinoId)) - 1;
    var mapa = copiarLista_(ss, unidadDestinoId, acts, function (a) {
      var criterios = a.criterios, rubMap = a.rubMap;
      if (adaptar) {
        var r = adaptar.lista(criterios);
        criterios = r.out; remapeados += r.remapeados; sinMapear += r.sinMapear;
        rubMap = rubMap.map(function (cod) { return adaptar.uno(cod); });
      }
      return {
        nombre: a.nombre, criterios: criterios, numItems: a.numItems, tipo: a.tipo, desglose: a.desglose,
        rubricaId: a.rubricaId, rubMap: rubMap, peso: a.peso, evidencia: a.evidencia, color: a.color,
        anchoObs: a.anchoObs, fecha: a.fecha, escala: a.escala, calculo: a.calculo,
        saberes: saberesCopia_(a.saberes, criterios, !!adaptar), carpeta: cp ? (a.carpeta === cp.id ? carpetaDest : '') : ''
      };
    }, base);
    if (op.notas) copiarDatosCeldas_(ss, unidadOrigen, unidadDestinoId, acts, mapa, adaptar);
    if (op.mover) {
      acts.forEach(function (a) { eliminar_(ss, a.actividadId); });
      if (cp) Unidades.guardarCarpetas_(ss, unidadOrigen, srcUnit.carpetas.filter(function (c) { return c.id !== cp.id; }), {}, null);
    }
    return {
      mapa: mapa, actividades: listar_(ss, unidadDestinoId), carpetas: carpetas, evalId: destUnit.evalId,
      unidadNombre: destUnit.nombre, remapeados: remapeados, sinMapear: sinMapear, otraEtapa: !!(adaptar && adaptar.otraEtapa),
      areaDistinta: (evalSrc.area || '') !== (evalDest.area || '')
    };
  }

  /**
   * Notas (con las de rúbrica), comentarios y fotos de evidencia de `acts` a sus
   * copias (`mapa`). En crudo: lo cifrado sigue cifrado. La nota por criterio
   * (desglose) sigue a los criterios adaptados (`adaptar`, si es otra clase). Las fotos se
   * duplican en Drive: cada celda tiene su archivo (borrar una no toca la otra).
   */
  function copiarDatosCeldas_(ss, unidadOrigen, unidadDestino, acts, mapa, adaptar) {
    var notas = Notas.crudo_(ss, unidadOrigen), coms = Comentarios.crudo_(ss, unidadOrigen);
    var mn = {}, mc = {};
    acts.forEach(function (a) {
      var nuevo = mapa[a.actividadId], g = notas[a.actividadId];
      if (!nuevo) return;
      if (g) {
        if (a.desglose && adaptar) Object.keys(g).forEach(function (al) {
          if (!g[al] || typeof g[al] !== 'object') return;
          var o = {};
          Object.keys(g[al]).forEach(function (cod) {
            var k = adaptar.uno(cod);
            if (k) o[k] = g[al][cod]; // sin equivalente: fuera
          });
          g[al] = o;
        });
        mn[nuevo] = g;
      }
      if (coms[a.actividadId]) mc[nuevo] = coms[a.actividadId];
    });
    if (Object.keys(mn).length) Notas.reponerVarias_(ss, unidadDestino, mn);
    if (Object.keys(mc).length) Comentarios.reponerVarias_(ss, unidadDestino, mc);
    Evidencias.copiarActividades_(ss, unidadDestino, mapa);
  }

  function validarActividad_(p) {
    if (p && p.nombre != null) p.nombre = String(p.nombre); // «1» puede llegar como número
    if (!p || !p.nombre || !p.nombre.trim()) throw new Error('Falta el nombre de la actividad.');
    var tipo = p.tipo || 'items';
    // Saberes básicos (códigos oficiales, «LC.02.B.3.5») y contenidos típicos que los
    // concretan («c:MAT.raices-cuadradas»), sin repetir y acotados.
    // Sin el campo (otras llamadas a editar), se dejan como estaban.
    if (p.saberes != null) p.saberes = (Array.isArray(p.saberes) ? p.saberes : []).map(String)
      .filter(function (c, i, l) { return /^([A-Z]{2,4}\.\d{1,2}\.[A-ZÑ](\.\d+)*|c:(S\.)?[A-Z0-9]{2,4}\.[a-z0-9-]{1,70})$/.test(c) && l.indexOf(c) === i; }).slice(0, 80);
    // Los criterios pueden ir vacíos (columna informativa): la interfaz guía,
    // pero el servidor lo admite en cualquier tipo.
    if (tipo === 'items' && !(Number(p.numItems) > 0)) {
      throw new Error('El nº de ítems debe ser mayor que 0.');
    }
    if (tipo === 'contador' && Number(p.numItems) < 0) {
      throw new Error('El máximo del contador no puede ser negativo.');
    }
    if (tipo === 'rubrica' && !(p.rubricaId && String(p.rubricaId).trim())) {
      throw new Error('Elige una rúbrica para la columna.');
    }
    // Escala personalizada: lleva su copia de los niveles (la del catálogo del
    // profe al crearla); sin ninguna nota, es informativa (sin criterios).
    p.escala = tipo === 'personal' ? escalaNorm_(p.escala) : null;
    if (tipo === 'personal') {
      if (!p.escala) throw new Error('Elige una escala para la columna.');
      if (!escalaPuntua_(p.escala)) p.criterios = [];
    }
    // rubricaId y rubMap solo tienen sentido en columnas de tipo rúbrica.
    if (tipo !== 'rubrica') { p.rubricaId = ''; p.rubMap = []; }
    // Una observación (texto libre) nunca puntúa: sin criterios, pase lo que
    // pase en el cliente.
    if (tipo === 'texto') p.criterios = [];
    // Los saberes van con sus criterios: sin criterios, ninguno.
    if (!(p.criterios || []).length) p.saberes = [];
    // Nota por criterio: solo tiene sentido con 2+ criterios y en tipos cuyo
    // valor es una nota puntual (fuera contador y texto).
    p.desglose = !!p.desglose && (p.criterios || []).length > 1 &&
      tipo !== 'contador' && tipo !== 'texto';
    // Peso: vacío = 1 (sin ponderar). Número >= 0; negativos o no numéricos se
    // descartan (vuelven a vacío). Peso 0 = la actividad no cuenta para la nota.
    p.peso = pesoNorm_(p.peso);
    p.evidencia = !!p.evidencia; // opt-in de foto-prueba por celda (cualquier tipo)
    // Color de la columna en la rejilla: HEX #rrggbb o vacío (sin color).
    p.color = colorHex_(p.color);
    // Ancho de columna solo tiene sentido en Observación (texto libre); en el
    // resto se descarta (vuelve a por defecto).
    p.anchoObs = tipo === 'texto' ? anchoObsNorm_(p.anchoObs) : '';
    // Fecha opcional de la actividad: 'yyyy-MM-dd' o vacío (cualquier tipo).
    p.fecha = fechaNorm_(p.fecha);
    // Carpeta de columnas (agrupación VISUAL en la rejilla; no cambia medias).
    p.carpeta = carpetaNorm_(p.carpeta);
    // Columna de cálculo: solo informativa (sin criterios, peso 0, sin valores
    // propios); su configuración solo existe en este tipo.
    if (tipo === 'calculo') {
      p.criterios = []; p.desglose = false; p.peso = 0; p.numItems = 0; p.evidencia = false;
      p.calculo = calculoNorm_(p.calculo) || { op: 'puntos', fuentes: [] };
    } else p.calculo = null;
  }

  /**
   * Normaliza una escala personalizada (objeto o JSON): {id, nombre, niveles:
   * [{id, cod, nombre, nota, color}]} o null. `nota` 0-10 o null (nivel
   * informativo); `color`, una gama del semáforo ('' = la de su nota; 'no' = sin color).
   * Los ids de nivel son estables: al aplicar cambios del catálogo, las notas
   * puestas (Nº de nivel, como las demás escalas) se recolocan por ellos.
   */
  function escalaNorm_(v) {
    if (!v) return null;
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return null; } }
    if (!v || typeof v !== 'object') return null;
    var niveles = [], vistos = {};
    (Array.isArray(v.niveles) ? v.niveles : []).forEach(function (n) {
      if (!n || niveles.length >= MAX_NIVELES_ESCALA_) return;
      var cod = String(n.cod == null ? '' : n.cod).trim().slice(0, 6);
      var id = idSeguro_(n.id).slice(0, 20);
      if (!cod || !id || vistos[id]) return;
      vistos[id] = 1;
      var nota = (n.nota === '' || n.nota == null || isNaN(Number(n.nota))) ? null
        : Math.max(0, Math.min(10, Number(n.nota)));
      niveles.push({ id: id, cod: cod, nombre: String(n.nombre == null ? '' : n.nombre).trim().slice(0, 40) || cod, nota: nota,
        color: COLORES_NIVEL_[n.color] ? n.color : '' });
    });
    if (!niveles.length) return null;
    return { id: idSeguro_(v.id).slice(0, 30), nombre: String(v.nombre || '').trim().slice(0, 40) || 'Escala', niveles: niveles };
  }
  var MAX_NIVELES_ESCALA_ = 10;
  var COLORES_NIVEL_ = { susp: 1, baja: 1, media: 1, alta: 1, top: 1, no: 1 };
  /** ¿Algún nivel de la escala tiene nota (la columna puede contar)? */
  function escalaPuntua_(e) {
    return e.niveles.some(function (n) { return n.nota != null; });
  }

  /** Catálogo de escalas personalizadas del profe (UserProperties). */
  function catalogoEscalas_() {
    var v;
    try { v = JSON.parse(propUsuario_('escalasPersonales') || '[]'); } catch (e) { v = []; }
    return (Array.isArray(v) ? v : []).map(escalaNorm_).filter(Boolean);
  }
  var MAX_ESCALAS_ = 30;
  /** Crea o sustituye (por id) una escala del catálogo. Devuelve {escala, usadas}. */
  function guardarEscala_(escala) {
    var e = escalaNorm_(escala);
    if (!e || !e.id) throw new Error('La escala necesita al menos una opción con código.');
    var lista = catalogoEscalas_(), i = -1;
    lista.forEach(function (x, k) { if (x.id === e.id) i = k; });
    if (i >= 0) lista[i] = e;
    else if (lista.length >= MAX_ESCALAS_) throw new Error('Has llegado al máximo de ' + MAX_ESCALAS_ + ' escalas.');
    else lista.push(e);
    var json = JSON.stringify(lista);
    // Una propiedad admite ~9 KB: antes de llegar, un mensaje claro (y no el error genérico de Google).
    if (json.length > 8500) throw new Error('Tus escalas ocupan demasiado: borra alguna que no uses (o quítale opciones).');
    ponerPropUsuario_('escalasPersonales', json);
    // Solo al editar hay columnas que contar: crear una no abre el cuaderno.
    return { escala: e, usadas: i >= 0 ? filasConEscala_(hojaA_(abrirCuaderno_()).getDataRange().getValues(), e.id).length : 0 };
  }
  var MAX_COLS_RAPIDAS_ = 8, MAX_COLS_POR_RAPIDA_ = 4;
  var TIPOS_COL_RAPIDA_ = { items: 1, nota: 1, check: 1, contador: 1, escala: 1, escalaInf: 1,
    escalaBRM: 1, personal: 1, texto: 1, rubrica: 1 }; // todos menos cálculo (depende de la unidad)
  /** Texto corto de una plantilla: espacios colapsados y recortado. */
  function textoCorto_(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max); }
  /**
   * Normaliza una columna rápida: {id, nombre (en el menú), color, carpeta (por
   * NOMBRE: en cada unidad se busca o se crea), fecha (¿la de hoy al crear?),
   * cols: [{nombre ('' = la fecha), tipo, numItems, peso, criterios, desglose,
   * evidencia, rubricaId, escala, ini}]}. `ini`: valor con el que nace la columna
   * para todo el alumnado (check 1/0, nº de nivel de la escala o un número), o null. Los criterios se guardan tal cual: al crear
   * se adaptan al nivel de cada clase. null si no queda ninguna columna válida.
   */
  function colRapidaNorm_(t) {
    if (!t || typeof t !== 'object') return null;
    var cols = (Array.isArray(t.cols) ? t.cols : []).slice(0, MAX_COLS_POR_RAPIDA_).map(function (c) {
      var tipo = c && TIPOS_COL_RAPIDA_[c.tipo] ? c.tipo : '';
      var escala = tipo === 'personal' ? escalaNorm_(c.escala) : null;
      var rubricaId = tipo === 'rubrica' ? textoCorto_(c.rubricaId, 60) : '';
      if (!tipo || (tipo === 'personal' && !escala) || (tipo === 'rubrica' && !rubricaId)) return null;
      var crits = tipo === 'texto' ? [] : (Array.isArray(c.criterios) ? c.criterios : []).map(function (x) {
        return textoCorto_(x, 30);
      }).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 30);
      var n = { nombre: textoCorto_(c.nombre, 60), tipo: tipo,
        numItems: (tipo === 'items' || tipo === 'contador') ? Math.max(0, Math.min(999, Math.round(Number(c.numItems) || 0))) : 0,
        peso: pesoNorm_(c.peso), criterios: crits, desglose: !!c.desglose && crits.length > 1,
        evidencia: !!c.evidencia, rubricaId: rubricaId, escala: escala,
        // Etapa de la clase donde se eligieron sus criterios: en otra etapa no valen (mismos códigos, otros criterios).
        etapa: /^(infantil|primaria|secundaria)$/.test(c.etapa) && crits.length ? c.etapa : '' };
      n.ini = iniColRapida_(c.ini, n);
      return n;
    }).filter(function (c) { return c && (c.tipo !== 'items' || c.numItems > 0); });
    if (!cols.length) return null;
    var fecha = t.fecha !== false;
    // Sin fecha, cada columna necesita su nombre (no hay fecha que lo dé).
    if (!fecha) cols.forEach(function (c) { if (!c.nombre) c.nombre = 'Columna'; });
    return { id: textoCorto_(t.id, 30) || 'cr_' + Utilities.getUuid().slice(0, 8),
      nombre: textoCorto_(t.nombre, 30) || 'Columna rápida', color: colorHex_(t.color),
      carpeta: carpetaNorm_(t.carpeta), fecha: fecha, cols: cols };
  }
  /** Valor inicial válido para el tipo de la columna (ya normalizada), o null. */
  function iniColRapida_(v, n) {
    if (v === '' || v == null || isNaN(Number(v)) || n.desglose || n.tipo === 'texto' || n.tipo === 'rubrica') return null;
    v = Number(v);
    if (n.tipo === 'check') return v === 1 || v === 0 ? v : null;
    if (n.tipo === 'personal' || /^escala/.test(n.tipo)) {
      var max = n.tipo === 'personal' ? n.escala.niveles.length : (n.tipo === 'escalaBRM' ? 3 : 5);
      return v === Math.round(v) && v >= 1 && v <= max ? v : null;
    }
    if (v < 0) return null;
    return Math.min(n.tipo === 'nota' ? 10 : (n.numItems > 0 ? n.numItems : 999), v);
  }
  /** Columnas rápidas del profe, saneadas. */
  function catalogoColsRapidas_() {
    var v;
    try { v = JSON.parse(propUsuario_('colsRapidas') || '[]'); } catch (e) { v = []; }
    return (Array.isArray(v) ? v : []).map(colRapidaNorm_).filter(Boolean).slice(0, MAX_COLS_RAPIDAS_);
  }
  /** Sustituye la lista entera (en el orden recibido). Devuelve la saneada. */
  function guardarColsRapidas_(lista) {
    var l = (Array.isArray(lista) ? lista : []).map(colRapidaNorm_).filter(Boolean);
    if (l.length > MAX_COLS_RAPIDAS_) throw new Error('Puedes tener hasta ' + MAX_COLS_RAPIDAS_ + ' columnas rápidas.');
    var json = JSON.stringify(l);
    // Una propiedad de usuario admite ~9 KB: con escalas largas puede no caber.
    if (json.length > 8500) throw new Error('Las columnas rápidas ocupan demasiado: quita alguna (o escalas con muchas opciones).');
    ponerPropUsuario_('colsRapidas', json);
    return l;
  }

  /** Quita una escala del catálogo (las columnas que la usan conservan su copia). */
  function eliminarEscala_(id) {
    ponerPropUsuario_('escalasPersonales', JSON.stringify(
      catalogoEscalas_().filter(function (x) { return x.id !== id; })));
    return { ok: true };
  }
  /** Índices (en `datos`) de las columnas de escala personalizada con ese id. */
  function filasConEscala_(datos, id) {
    var out = [];
    for (var i = 1; i < datos.length; i++) {
      if (datos[i][0] && datos[i][6] === 'personal') {
        var e = escalaNorm_(datos[i][18]);
        if (e && e.id === id) out.push(i);
      }
    }
    return out;
  }
  /**
   * Aplica la versión del catálogo a todas las columnas que usan la escala.
   * Las notas puestas guardan el Nº de nivel: se recolocan por id de nivel (y
   * las de un nivel borrado se vacían). Una lectura de la hoja y, por unidad
   * afectada, una lectura y escritura de su bloque de notas.
   */
  function aplicarEscala_(ss, id) {
    var e = null;
    catalogoEscalas_().forEach(function (x) { if (x.id === id) e = x; });
    if (!e) throw new Error('Escala no encontrada.');
    var sh = hojaA_(ss), datos = sh.getDataRange().getValues();
    var filas = filasConEscala_(datos, id), json = JSON.stringify(e), porUnidad = {};
    var nuevoIdx = {};
    e.niveles.forEach(function (n, k) { nuevoIdx[n.id] = k + 1; });
    var puntua = escalaPuntua_(e), quitaCrit = false;
    filas.forEach(function (i) {
      var vieja = escalaNorm_(datos[i][18]), mapa = {}, igual = true;
      vieja.niveles.forEach(function (n, k) {
        mapa[k + 1] = nuevoIdx[n.id] || null;
        if (mapa[k + 1] !== k + 1) igual = false;
      });
      datos[i][18] = json;
      // Sin notas en ninguna opción, la columna pasa a informativa.
      if (!puntua && parseLista_(datos[i][3]).length) { datos[i][3] = '[]'; quitaCrit = true; }
      if (!igual) (porUnidad[datos[i][1]] || (porUnidad[datos[i][1]] = {}))[datos[i][0]] = mapa;
    });
    // Una escritura por columna tocada (escala y, si hace falta, criterios).
    var colDe = function (k) { return datos.slice(1).map(function (f) { return [f[k]]; }); };
    if (filas.length) sh.getRange(2, 19, datos.length - 1, 1).setValues(colDe(18));
    if (quitaCrit) sh.getRange(2, 4, datos.length - 1, 1).setValues(colDe(3));
    Object.keys(porUnidad).forEach(function (u) {
      var items = Notas.leer_(ss, u);
      Object.keys(porUnidad[u]).forEach(function (actId) {
        var m = items[actId], mapa = porUnidad[u][actId];
        if (!m) return;
        var nv = function (v) { return typeof v === 'number' ? (mapa[Math.round(v)] || null) : v; };
        Object.keys(m).forEach(function (al) {
          var v = m[al];
          if (v && typeof v === 'object') {
            Object.keys(v).forEach(function (c) { var x = nv(v[c]); if (x == null) delete v[c]; else v[c] = x; });
          } else {
            var x = nv(v);
            if (x == null) delete m[al]; else m[al] = x;
          }
        });
      });
      Notas.guardar_(ss, u, items);
    });
    return { columnas: filas.length, escala: e };
  }

  var OPS_CALCULO_ = { puntos: 1, media: 1, suma: 1, max: 1, min: 1 };
  /** Normaliza la config de una columna de cálculo (objeto o JSON): {op, fuentes} o null. */
  function calculoNorm_(v) {
    if (!v) return null;
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return null; } }
    if (!v || typeof v !== 'object') return null;
    var fuentes = [], vistos = {};
    (Array.isArray(v.fuentes) ? v.fuentes : []).forEach(function (id) {
      id = String(id || '').slice(0, 60);
      if (!id || vistos[id] || fuentes.length >= 200) return;
      vistos[id] = 1;
      fuentes.push(id);
    });
    return { op: OPS_CALCULO_[v.op] ? v.op : 'puntos', fuentes: fuentes };
  }

  /**
   * Crea en una unidad (vacía de lo que se copia) las actividades de una lista,
   * conservando su orden (índice + 1). Las de cálculo se crean al final y sus
   * fuentes se traducen a los ids nuevos (los de origen no existen en el
   * destino). `payloadDe(a)` arma lo demás de cada una (o null para saltarla).
   * `base` (opcional): orden a partir del que se añaden (unidad no vacía).
   * Devuelve el mapa {idOrigen: idNuevo}.
   */
  function copiarLista_(ss, unidadId, acts, payloadDe, base) {
    var mapa = {}, calc = [], filas = [];
    base = base || 0;
    // Todas las filas se arman (y validan) antes de escribir, y se escriben juntas:
    // clonar una unidad de 20 columnas es una escritura, no 20.
    function anadir(a, p, orden) {
      validarActividad_(p);
      var n = nueva_(unidadId, p, orden);
      mapa[a.actividadId || a.id] = n.act.actividadId;
      filas.push(n.fila);
    }
    acts.forEach(function (a, idx) {
      var p = payloadDe(a);
      if (!p) return;
      if (p.tipo === 'calculo') { calc.push({ a: a, p: p, orden: base + idx + 1 }); return; }
      anadir(a, p, base + idx + 1);
    });
    // Las de cálculo, detrás: sus fuentes apuntan a los ids nuevos de las demás.
    calc.forEach(function (x) {
      var c = calculoNorm_(x.a.calculo) || { op: 'puntos', fuentes: [] };
      // Una carpeta ('cp:'+id) conserva su id: las carpetas se copian con el suyo.
      x.p.calculo = { op: c.op, fuentes: c.fuentes.filter(function (id) { return id.indexOf('cp:') === 0 || !!mapa[id]; })
        .map(function (id) { return mapa[id] || id; }) };
      anadir(x.a, x.p, x.orden);
    });
    escribirFilas_(ss, filas);
    return mapa;
  }

  /** Normaliza un peso: '' (por defecto = 1) o un número >= 0. */
  function pesoNorm_(v) {
    if (v === '' || v == null) return '';
    var x = Number(v);
    return (isNaN(x) || x < 0) ? '' : x;
  }

  /** Normaliza el ancho de una columna de Observación: 's' | 'm' | 'l' o '' (por defecto). */
  function anchoObsNorm_(v) {
    var s = String(v == null ? '' : v).trim().toLowerCase();
    return (s === 's' || s === 'm' || s === 'l') ? s : '';
  }

  /** Normaliza el nombre de la carpeta de una columna: texto corto o '' (suelta). */
  function carpetaNorm_(v) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 40);
  }

  /** Normaliza una fecha de actividad: 'yyyy-MM-dd' válido o '' (sin fecha). */
  function fechaNorm_(v) {
    // Al releer, Sheets devuelve un Date (convirtió el texto al escribirlo):
    // antes eso no casaba y la fecha de la actividad «desaparecía» al recargar.
    var s = textoFechaCelda_(v);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
  }

  /** Fecha de HOY en 'yyyy-MM-dd', en la zona horaria de la hoja del profe. */
  function hoyIso_(ss) {
    return Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  }

  /** {rubricaId: true} de las columnas de una unidad y de sus hermanas (setU), en las filas ya leídas. */
  function idsRubricaDe_(datosAct, unidadId, setU) {
    var ids = {};
    for (var i = 1; i < datosAct.length; i++) {
      var f = datosAct[i];
      if (f[0] && f[8] && (f[1] === unidadId || setU[f[1]])) ids[f[8]] = true; // col 9 = rubricaId
    }
    return ids;
  }

  // ---------- rejilla ----------
  /**
   * `ctx` (opcional): memo compartido entre varias rejillas de UNA llamada
   * (getClaseSinConexion). Lo común —hojas leídas enteras, la evaluación con
   * su alumnado descifrado, criterios, rúbricas— se calcula una sola vez en
   * vez de una por unidad.
   */
  function rejilla_(ss, unidadId, ctx) {
    ctx = ctx || {};
    function memo(k, f) { return (k in ctx) ? ctx[k] : (ctx[k] = f()); }
    // Una sola lectura de _unidades da la unidad Y el conjunto de sus hermanas
    // (antes: localizar la fila + leerla + relistar la hoja entera).
    var datosU = memo('datosU', function () {
      return ss.getSheetByName(HOJAS.UNIDADES).getDataRange().getValues();
    });
    var unidad = null;
    for (var i = 1; i < datosU.length; i++) {
      if (datosU[i][0] === unidadId) {
        unidad = { unidadId: datosU[i][0], evalId: datosU[i][1],
          nombre: textoNombreCelda_(datosU[i][2]), orden: datosU[i][3], carpetas: Unidades.carpetasNorm_(datosU[i][4]) };
        break;
      }
    }
    if (!unidad) throw new Error('Unidad no encontrada.');
    // Las DEMÁS unidades de la misma evaluación (para asignadosFuera).
    var setU = {}, critsCp = []; // + criterios de sus carpetas-instrumento
    for (i = 1; i < datosU.length; i++) {
      if (datosU[i][1] === unidad.evalId && datosU[i][0] !== unidadId) {
        setU[datosU[i][0]] = true;
        if (datosU[i][4]) Unidades.carpetasNorm_(datosU[i][4]).forEach(function (c) { [].push.apply(critsCp, c.criterios); });
      }
    }
    var ev = memo('ev:' + unidad.evalId, function () { return Evaluaciones.obtener_(ss, unidad.evalId); });
    // Una sola lectura de _actividades sirve para esta unidad y para el conjunto
    // de criterios asignados en toda la evaluación.
    var datosAct = memo('datosAct', function () { return hojaA_(ss).getDataRange().getValues(); });
    var actividades = filasAActividades_(datosAct, unidadId);

    // Info de los criterios del área: código -> {texto corto, descripción larga}.
    // Evaluación por nivel de alumno: Mixto, o un grupo normal con algún alumno/a
    // con nivel propio (ACS). En ese caso los criterios ofrecidos son la unión de
    // los niveles efectivos (curso del grupo + niveles del alumnado), y a cada
    // alumno/a se le aplican solo los suyos. En un grupo normal sin excepciones,
    // porNivel es false y todo funciona como siempre (solo el curso del grupo).
    // Alumnado con la ACS de esta clase aplicada (nivel de referencia por área).
    // Es igual para todas las unidades de la clase: va al memo.
    var comun = memo('comun:' + unidad.evalId, function () {
      var alumnosRj = Evaluaciones.alumnosConAcs_(ev);
      var porNivel = Curriculo.esMixto(ev.curso) ||
        alumnosRj.some(function (a) { return a.nivel; });
      var nivelesGrupo = porNivel ? Curriculo.nivelesEfectivos(alumnosRj, ev.curso) : null;
      var criteriosInfo = {};
      Curriculo.criteriosDe(ev.curso, ev.area, MapaPropio.filas_(ss), nivelesGrupo).forEach(function (c) {
        // `curso` (nivel de origen del criterio) permite aplicar a cada alumno/a
        // solo los criterios de SU nivel.
        criteriosInfo[c.codigo] = { texto: c.texto, descripcion: c.descripcion, curso: c.curso, area: c.area };
      });
      return { alumnosRj: alumnosRj, porNivel: porNivel, criteriosInfo: criteriosInfo };
    });
    var alumnosRj = comun.alumnosRj, porNivel = comun.porNivel, criteriosInfo = comun.criteriosInfo;

    // Notas de la unidad: un único bloque { actividadId: { alumnoId: valor } }.
    // (Con memo de varias unidades ya vienen leídas todas de una vez.)
    var items = ctx.notas ? (ctx.notas[unidadId] || {}) : Notas.leer_(ss, unidadId);

    // Definiciones de las rúbricas usadas por columnas de tipo "rubrica": el
    // evaluador y el cálculo /10 las necesitan (indicadores, niveles, pesos).
    // El banco se lee UNA vez (y solo si alguna columna es rúbrica), compartido
    // por todas las rejillas de la llamada vía el memo, y solo se construyen las
    // rúbricas que usan las columnas de la clase (no el banco entero).
    var rubricas = {};
    actividades.forEach(function (a) {
      if (a.tipo === 'rubrica' && a.rubricaId && !rubricas[a.rubricaId]) {
        var def = memo('rubs:' + unidad.evalId, function () {
          return Rubricas.porIds_(ss, idsRubricaDe_(datosAct, unidadId, setU));
        })[a.rubricaId];
        if (def) rubricas[a.rubricaId] = def;
        else Logger.log('rejilla_: rúbrica ' + a.rubricaId + ' no disponible');
      }
    });

    return {
      unidad: unidad,
      area: ev.area, curso: ev.curso,
      // Área sin criterios: la rejilla oculta las columnas de criterio y la nota
      // de unidad es la media ponderada de las actividades (por su peso).
      sinCriterios: !!ev.sinCriterios,
      // porNivel: hay que evaluar por nivel de alumno (Mixto o ACS).
      porNivel: porNivel,
      alumnos: alumnosRj,
      actividades: actividades,
      criteriosInfo: criteriosInfo,
      items: items,
      rubricas: rubricas,
      // Índice LIGERO (sin bytes) de qué celdas tienen foto-prueba: la rejilla
      // señala esas celdas y la imagen se descarga al tocarlas (bajo demanda).
      evidencias: Evidencias.indiceUnidad_(ss, unidadId,
        memo('datosEvid', function () { return Evidencias.datos_(ss); })),
      // Comentarios por celda (texto en claro): { actividadId: { alumnoId: texto } }.
      // Son pequeños, así que viajan enteros con la rejilla (como las notas).
      comentarios: ctx.comentarios ? (ctx.comentarios[unidadId] || {}) : Comentarios.leer_(ss, unidadId),
      // Criterios asignados en las DEMÁS unidades de la clase. Los de ESTA
      // unidad los calcula el cliente en vivo desde sus actividades: así, al
      // quitar un criterio de la única actividad que lo usaba, recupera la
      // etiqueta «no evaluado» sin volver al servidor.
      asignadosFuera: criteriosEnUnidades_(datosAct, setU, critsCp)
    };
  }

  /** Conjunto de criterios asignados a actividades de las unidades dadas. */
  function criteriosEnUnidades_(datos, setU, extra) {
    var set = {};
    (extra || []).forEach(function (c) { set[c] = true; });
    for (var i = 1; i < datos.length; i++) {
      if (setU[datos[i][1]]) {
        parseLista_(datos[i][3]).forEach(function (c) { set[c] = true; });
      }
    }
    return Object.keys(set);
  }

  function parseLista_(json) {
    if (!json) return [];
    try { return JSON.parse(json); } catch (e) { return []; }
  }
  /** Lista de códigos de criterio, siempre textos (tal cual: las notas se guardan por código). */
  function parseCodigos_(json) {
    var l = parseLista_(json);
    return Array.isArray(l) ? l.map(String) : [];
  }

  /**
   * Fija la carpeta (col 16) de las actividades de una unidad: las de 'asignar'
   * ({actividadId: carpetaId|''}) toman la suya y las que apunten a una carpeta
   * que no está en 'lista' quedan sueltas. Una lectura y una escritura de columna.
   */
  function asignarCarpetas_(ss, unidadId, asignar, lista) {
    var sh = hojaA_(ss), datos = sh.getDataRange().getValues();
    if (datos.length < 2) return;
    var validas = {};
    (lista || []).forEach(function (c) { validas[c.id] = 1; });
    var col = [], cambia = false;
    for (var i = 1; i < datos.length; i++) {
      var f = datos[i], v = carpetaNorm_(f[15]);
      if (f[0] && f[1] === unidadId) {
        var n = (f[0] in asignar) ? carpetaNorm_(asignar[f[0]]) : v;
        if (n && !validas[n]) n = '';
        if (n !== v) cambia = true;
        v = n;
      }
      col.push([v]);
    }
    if (cambia) sh.getRange(2, 16, col.length, 1).setValues(col);
  }

  /** Reescribe la columna 'orden' (col 6) según la posición de cada id, en una escritura. */
  function reordenar_(ss, unidadId, ids) {
    return Datos.reordenarPorIds_(hojaA_(ss), 6, ids); // col 6 = orden
  }

  /** Fija el ancho de una columna de Observación (col 14 = anchoObs), en una sola escritura. */
  function setAncho_(ss, actividadId, ancho) {
    var sh = hojaA_(ss);
    var fila = Datos.filaDeId_(sh, actividadId);
    if (fila < 0) throw new Error('Actividad no encontrada.');
    sh.getRange(fila, 14).setValue(anchoObsNorm_(ancho)); // col 14 = anchoObs
    return { ok: true };
  }

  return {
    parseCodigos_: parseCodigos_, listar_: listar_, porUnidad_: porUnidad_, idsPorUnidad_: idsPorUnidad_, crear_: crear_, crearVarias_: crearVarias_,
    validar_: validarActividad_,
    editar_: editar_, copiarLista_: copiarLista_,
    eliminar_: eliminar_, borrarDeUnidad_: borrarDeUnidad_,
    duplicar_: duplicar_, copiarAUnidad_: copiarAUnidad_, traspasar_: traspasar_, saberesCopia_: saberesCopia_,
    rejilla_: rejilla_, reordenar_: reordenar_, setAncho_: setAncho_, asignarCarpetas_: asignarCarpetas_,
    setClassroom_: setClassroom_, catalogoEscalas_: catalogoEscalas_, guardarEscala_: guardarEscala_,
    catalogoColsRapidas_: catalogoColsRapidas_, guardarColsRapidas_: guardarColsRapidas_,
    eliminarEscala_: eliminarEscala_, aplicarEscala_: aplicarEscala_
  };
})();
