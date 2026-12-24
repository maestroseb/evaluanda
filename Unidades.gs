/**
 * Unidades de una evaluación. Cada unidad agrupa varias actividades.
 */

/**
 * Crea una unidad. `numero` (opcional, 0-999) es su número (UD01…): si ya lo
 * tiene otra, esa y las consecutivas se desplazan una posición (el cliente lo
 * avisa antes). Devuelve la unidad y `desplazadas` [{unidadId, orden}].
 */
function crearUnidad(evalId, nombre, numero) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Unidades.crearNumerada_(ss, evalId, nombre, numero); }, 'La unidad');
}

/** Cambia nombre y número de una unidad (mismo desplazamiento que al crear). */
function editarUnidad(unidadId, nombre, numero) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Unidades.editar_(ss, unidadId, nombre, numero); }, 'La unidad');
}

function eliminarUnidad(unidadId) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Unidades.eliminar_(ss, unidadId); }, 'La unidad');
}

/**
 * Guarda las carpetas de columnas de una unidad ([{id, nombre, color}]) y, en la
 * misma operación, a qué carpeta va cada columna (asignar: {actividadId: id|''})
 * y el nuevo orden de las columnas (ids). Las columnas que apunten a una carpeta
 * que ya no existe quedan sueltas. Devuelve la lista normalizada.
 */
function guardarCarpetasUnidad(unidadId, carpetas, asignar, ids) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () {
    return Unidades.guardarCarpetas_(ss, unidadId, carpetas, asignar, ids);
  }, 'La unidad');
}

/** Clona una unidad con sus actividades (sin notas). Devuelve la nueva unidad. */
function clonarUnidad(unidadId) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Unidades.clonar_(ss, unidadId); }, 'La unidad');
}

/**
 * Exporta la ESTRUCTURA de una unidad (nombre + actividades, SIN notas ni datos
 * del alumnado) como un objeto JSON autocontenido, para compartirla con un
 * compañero/a —normalmente del mismo nivel (curso + área)—. Las rúbricas que
 * usen sus columnas viajan EMBEBIDAS (indicadores, niveles, criterios), porque
 * el id de rúbrica es local del cuaderno de cada profe y no vale en otro. Al
 * importar se deduplican por contenido (ver importarUnidad).
 */
function exportarUnidad(unidadId) {
  return Unidades.exportar_(abrirCuaderno_(), unidadId);
}

/**
 * Importa una unidad exportada con exportarUnidad en la clase (evaluación)
 * elegida: crea la unidad y sus actividades (sin notas). Las rúbricas embebidas
 * se REUTILIZAN si ya están en el banco propio con el mismo contenido (firma), y
 * solo se crean las que falten: así no se duplican en el banco de cada persona.
 * Devuelve un resumen {unidad, actividades, rubricasNuevas, rubricasReusadas,
 * areaDistinta}.
 */
function importarUnidad(evalIdDestino, datos, opciones) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () {
    // El mismo archivo puede ser UNA unidad o un PAQUETE de todas las de una clase.
    if (datos && datos.tipo === 'evaluanda.unidades') {
      return Unidades.importarVarias_(ss, evalIdDestino, datos, opciones || {});
    }
    return Unidades.importar_(ss, evalIdDestino, datos, opciones || {});
  }, 'La unidad');
}

/** Exporta TODAS las unidades de una clase en un único JSON (paquete). */
function exportarUnidadesClase(evalId) {
  return Unidades.exportarClase_(abrirCuaderno_(), evalId);
}

/**
 * Clona una unidad (con sus actividades, sin notas) en VARIAS clases a la vez.
 * En cada clase destino adapta los criterios a su nivel (p. ej. 4.5.1 → 6.5.1) y,
 * si no hay equivalente, deja la actividad SIN ese criterio. `destinos`
 * (opcional, {evalId: unidadId}): en esa clase, en vez de crear una unidad nueva,
 * añade las actividades al final de una que ya existe (vacía o no). Devuelve un resumen.
 */
function clonarUnidadEnClases(unidadId, evalIds, destinos) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return Unidades.clonarEnClases_(ss, unidadId, evalIds, destinos); }, 'La unidad');
}


var Unidades = (function () {

  function hoja_(ss) { return ss.getSheetByName(HOJAS.UNIDADES); }

  // El NÚMERO de una unidad (UD01, SdA 3…) es su `orden` (col 4): ordena las
  // tarjetas y lo elige el profe al crear/editar (0 = evaluación inicial). El
  // prefijo (UD, SdA…) es una preferencia de usuario y solo se pinta.
  function listar_(ss, evalId) {
    return listarVarias_(ss, [evalId])[evalId];
  }
  /** Unidades de varias clases con UNA lectura de la hoja: {evalId: [unidades]}. */
  function listarVarias_(ss, evalIds) {
    numerarUnaVez_(ss);
    var datos = hoja_(ss).getDataRange().getValues();
    var out = {};
    evalIds.forEach(function (id) { out[id] = []; });
    for (var i = 1; i < datos.length; i++) {
      var f = datos[i];
      if (f[0] && out[f[1]]) {
        out[f[1]].push({ unidadId: f[0], evalId: f[1], nombre: textoNombreCelda_(f[2]), orden: f[3], carpetas: carpetasNorm_(f[4]) });
      }
    }
    evalIds.forEach(function (id) { out[id].sort(function (a, b) { return (a.orden || 0) - (b.orden || 0); }); });
    return out;
  }

  function crear_(ss, evalId, nombre, ordenDado, carpetas) {
    if (!evalId) throw new Error('Falta la evaluación.');
    nombre = String(nombre == null ? '' : nombre); // un nombre como «1» llega como número
    if (!nombre.trim()) throw new Error('Falta el nombre de la unidad.');
    var unidadId = Datos.nuevoId_('u');
    // ordenDado evita releer la hoja en bucles (clonar / promocionar): O(n) en vez de O(n²).
    var orden = ordenDado != null ? ordenDado : Datos.siguienteOrden_(listar_(ss, evalId));
    var cps = carpetasNorm_(carpetas);
    hoja_(ss).appendRow(sinFormulas_([unidadId, evalId, nombre.trim(), orden, cps.length ? JSON.stringify(cps) : '']));
    sincronizarPlanner_(ss, evalId, nombre.trim());
    return { unidadId: unidadId, evalId: evalId, nombre: nombre.trim(), orden: orden, carpetas: cps };
  }

  /** Número de unidad válido (entero 0-999) o null si no se da. */
  function numeroNorm_(v) {
    if (v === '' || v == null) return null;
    var n = Math.floor(Number(v));
    if (isNaN(n) || n < 0 || n > 999) throw new Error('El número de la unidad va de 0 a 999.');
    return n;
  }

  /**
   * Deja libre el número `n` en la clase: si otra unidad (salvo `excluirId`) lo
   * tiene, ella y las de números CONSECUTIVOS suben uno (2,3,4 → 3,4,5; un 7
   * suelto no se toca). Devuelve [{unidadId, orden}] de las que se movieron.
   */
  function hacerHueco_(ss, evalId, n, excluirId) {
    numerarUnaVez_(ss);
    var sh = hoja_(ss), datos = sh.getDataRange().getValues(), porNum = {};
    for (var i = 1; i < datos.length; i++) {
      var f = datos[i];
      if (!f[0] || f[1] !== evalId || f[0] === excluirId) continue;
      var o = Number(f[3]) || 0;
      (porNum[o] = porNum[o] || []).push(i + 1);
    }
    var movidas = [];
    // De la última a la primera de la racha, para no pisar números al escribir.
    var fin = n;
    while (porNum[fin]) fin++;
    for (var k = fin - 1; k >= n; k--) {
      porNum[k].forEach(function (fila) {
        sh.getRange(fila, 4).setValue(k + 1);
        movidas.push({ unidadId: datos[fila - 1][0], orden: k + 1 });
      });
    }
    return movidas;
  }

  function crearNumerada_(ss, evalId, nombre, numero) {
    var n = numeroNorm_(numero);
    var movidas = n == null ? [] : hacerHueco_(ss, evalId, n, '');
    var u = crear_(ss, evalId, nombre, n);
    u.desplazadas = movidas;
    return u;
  }

  function editar_(ss, unidadId, nombre, numero) {
    nombre = String(nombre == null ? '' : nombre).trim();
    if (!nombre) throw new Error('Falta el nombre de la unidad.');
    var n = numeroNorm_(numero);
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, unidadId);
    if (fila < 0) throw new Error('Unidad no encontrada.');
    var f = sh.getRange(fila, 1, 1, 4).getValues()[0]; // [unidadId, evalId, nombre, orden]
    var movidas = [];
    if (n != null) {
      // También con el mismo número: si otra lo comparte (datos antiguos), se
      // desplaza igual que avisa el cliente.
      movidas = hacerHueco_(ss, f[1], n, unidadId);
      if (n !== Number(f[3])) sh.getRange(fila, 4).setValue(n);
    }
    if (nombre !== String(f[2])) {
      sh.getRange(fila, 3).setValue(sinFormula_(nombre));
      sincronizarPlanner_(ss, f[1], nombre, f[2]);
    }
    return { ok: true, orden: n == null ? f[3] : n, desplazadas: movidas };
  }

  /**
   * Una sola vez por profe: numera las unidades de cada clase 1, 2, 3… en su
   * orden actual. Antes la tarjeta enseñaba la POSICIÓN y el `orden` podía
   * tener huecos (unidades borradas); así el número de cada unidad sigue
   * siendo el que se veía. Una sola escritura de la columna.
   */
  var numeradas_ = false;
  function numerarUnaVez_(ss) {
    if (numeradas_) return;
    numeradas_ = true;
    if (propUsuario_('unidadesNumeradas') === '1') return;
    var sh = hoja_(ss), n = Math.max(0, sh.getLastRow() - 1);
    if (n) {
      var datos = sh.getRange(2, 1, n, 4).getValues(), porEval = {};
      datos.forEach(function (f, i) {
        if (f[0]) (porEval[f[1]] = porEval[f[1]] || []).push(i);
      });
      var col = datos.map(function (f) { return [f[3]]; });
      Object.keys(porEval).forEach(function (ev) {
        porEval[ev].sort(function (a, b) { return ((Number(datos[a][3]) || 0) - (Number(datos[b][3]) || 0)) || (a - b); })
          .forEach(function (i, k) { col[i][0] = k + 1; });
      });
      sh.getRange(2, 4, n, 1).setValues(col);
    }
    ponerPropUsuario_('unidadesNumeradas', '1');
  }
  /** Lleva la unidad al planificador (ver Planner.sincronizarUClase_). Un fallo
   *  ahí no tumba la operación de la clase. */
  function sincronizarPlanner_(ss, evalId, nombre, anterior) {
    try { Planner.sincronizarUClase_(ss, evalId, nombre, anterior); }
    catch (e) { Logger.log('Unidad → planificador: ' + e); }
  }

  function eliminar_(ss, unidadId) {
    Papelera.papelearUnidad_(ss, unidadId); // foto: unidad + actividades + notas
    // Borra en cascada las actividades (una sola pasada; sin tocar el blob: la
    // unidad elimina su fila de _notas entera más abajo).
    Actividades.borrarDeUnidad_(ss, unidadId);
    Notas.borrar_(ss, unidadId); // elimina la fila de _notas de la unidad
    Comentarios.borrar_(ss, unidadId); // elimina la fila de _comentarios de la unidad
    Evidencias.quitarUnidad_(ss, unidadId); // el índice; los archivos siguen en la papelera
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, unidadId);
    if (fila < 0) throw new Error('Unidad no encontrada.');
    sh.deleteRow(fila);
    return { ok: true };
  }

  function clonar_(ss, unidadId) {
    var orig = obtener_(ss, unidadId);
    if (!orig) throw new Error('Unidad no encontrada.');
    var nueva = crear_(ss, orig.evalId, orig.nombre + ' (copia)', null, orig.carpetas);
    copiarActividades_(ss, unidadId, nueva.unidadId);
    return nueva;
  }

  /**
   * Copia las actividades de una unidad a otra (sin notas), conservando su orden.
   * La unidad destino está vacía, así que el orden es el índice de cada actividad
   * (evita releer la hoja en cada crear_). Se copian también tipo, desglose, los
   * datos de rúbrica (rubricaId y su mapa posicional) y el aspecto de la columna
   * (color y ancho de Observación).
   */
  function copiarActividades_(ss, unidadOrigen, unidadDestino) {
    Actividades.copiarLista_(ss, unidadDestino, Actividades.listar_(ss, unidadOrigen), function (a) {
      return {
        nombre: a.nombre, criterios: a.criterios, numItems: a.numItems,
        tipo: a.tipo, desglose: a.desglose, rubricaId: a.rubricaId, rubMap: a.rubMap,
        peso: a.peso, evidencia: a.evidencia, color: a.color, anchoObs: a.anchoObs,
        carpeta: a.carpeta || '', escala: a.escala, saberes: a.saberes
      };
    });
  }

  /**
   * Normaliza la lista de carpetas: [{id, nombre, color, criterios}] con id y nombre no
   * vacíos (máx. 40), color HEX o '' y sin ids repetidos. Acepta el JSON crudo.
   */
  function carpetasNorm_(v) {
    var l = v;
    if (typeof v === 'string') { try { l = v ? JSON.parse(v) : []; } catch (e) { l = []; } }
    var vistos = {}, out = [];
    (Array.isArray(l) ? l : []).forEach(function (c) {
      var id = idSeguro_(c && c.id).slice(0, 40);
      var nombre = String((c && c.nombre) || '').replace(/\s+/g, ' ').trim().slice(0, 40);
      if (!id || !nombre || vistos[id] || out.length >= 40) return;
      vistos[id] = 1;
      // Criterios (carpeta-instrumento): códigos cortos, sin repetir; vacío = solo agrupa.
      var crits = [];
      (Array.isArray(c && c.criterios) ? c.criterios : []).forEach(function (k) {
        k = String(k || '').trim().slice(0, 40);
        if (k && crits.indexOf(k) < 0 && crits.length < 60) crits.push(k);
      });
      var o = { id: id, nombre: nombre, color: colorHex_(c.color), criterios: crits };
      // Sitio de la carpeta mientras está vacía: id de la columna tras la que va ('^' = al principio).
      var pos = String((c && c.pos) || '').trim().slice(0, 60);
      if (pos) o.pos = pos;
      // Forma de cálculo (OPS_CARPETA_ en cliente.html); sin ella, media.
      if (/^(puntos|suma|max|min|ponderada)$/.test(c && c.calc)) o.calc = c.calc === 'puntos' ? 'suma' : c.calc;
      out.push(o);
    });
    return out;
  }

  function guardarCarpetas_(ss, unidadId, carpetas, asignar, ids) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, unidadId);
    if (fila < 0) throw new Error('Unidad no encontrada.');
    var lista = carpetasNorm_(carpetas);
    sh.getRange(fila, 5).setValue(lista.length ? JSON.stringify(lista) : '');
    Actividades.asignarCarpetas_(ss, unidadId, asignar || {}, lista);
    if (ids && ids.length) Actividades.reordenar_(ss, unidadId, ids);
    return lista;
  }

  /** Reescribe la columna 'orden' (col 4) según la posición de cada id, en una escritura. */
  // ---------- exportar / importar la estructura de una unidad (JSON) ----------

  /**
   * Arma el JSON autocontenido de una unidad: su nombre, sus actividades (con el
   * orden) y las definiciones COMPLETAS de las rúbricas que usan (embebidas, para
   * que valgan en otro cuaderno). No incluye notas ni nada del alumnado.
   */
  /**
   * `pre` (opcional, lo pasa exportarClase_): la unidad, su evaluación y las
   * actividades por unidad ya leídas, para no repetir por cada unidad la
   * búsqueda de su fila, el descifrado del alumnado ni la lectura de _actividades.
   */
  function exportar_(ss, unidadId, pre) {
    pre = pre || {};
    var u = pre.u || obtener_(ss, unidadId);
    if (!u) throw new Error('Unidad no encontrada.');
    var ev = pre.ev || Evaluaciones.obtener_(ss, u.evalId); // valida la clase y da área+curso de origen
    var acts = pre.acts ? (pre.acts[unidadId] || []) : Actividades.listar_(ss, unidadId);
    // Rúbricas usadas por columnas de tipo "rúbrica": se embeben una sola vez.
    var rubricas = [], vistas = {};
    acts.forEach(function (a) {
      if (a.tipo === 'rubrica' && a.rubricaId && !vistas[a.rubricaId]) {
        vistas[a.rubricaId] = true;
        try {
          var r = Rubricas.obtener_(ss, a.rubricaId);
          rubricas.push({ rubricaId: r.rubricaId, nombre: r.nombre,
            indicadores: r.indicadores, niveles: r.niveles, criterios: r.criterios });
        } catch (e) { Logger.log('exportar_: rúbrica ' + a.rubricaId + ' no disponible: ' + e); }
      }
    });
    return {
      tipo: 'evaluanda.unidad',
      version: 1,
      esquema: CONFIG.ESQUEMA_VERSION,
      fecha: new Date().toISOString(),
      de: Session.getActiveUser().getEmail(),
      // Informativo: permite avisar si el destino no coincide en área/curso.
      origen: { area: ev.area || '', curso: ev.curso || '' },
      unidad: { nombre: u.nombre, carpetas: u.carpetas || [] },
      actividades: acts.map(function (a) {
        return { nombre: a.nombre, criterios: a.criterios || [], numItems: a.numItems || 0,
          tipo: a.tipo || 'items', desglose: !!a.desglose,
          rubricaId: a.rubricaId || '', rubMap: a.rubMap || [],
          peso: (a.peso === '' || a.peso == null) ? '' : a.peso, evidencia: !!a.evidencia,
          color: a.color || '', anchoObs: a.anchoObs || '', carpeta: a.carpeta || '',
          id: a.actividadId, calculo: a.calculo || null, escala: a.escala || null, saberes: a.saberes || [] };
      }),
      rubricas: rubricas
    };
  }

  /**
   * Crea la unidad exportada en la clase destino, reutilizando rúbricas del banco
   * por firma (no duplica) y creando solo las que falten. Aditivo: no toca nada
   * de lo que ya haya. Devuelve un resumen para el aviso al usuario.
   */
  function importar_(ss, evalIdDestino, datos, opciones) {
    if (!datos || datos.tipo !== 'evaluanda.unidad' || !datos.unidad) {
      throw new Error('El archivo no es una unidad exportada de Evaluanda.');
    }
    if (!evalIdDestino) throw new Error('Falta la clase de destino.');
    var destino = Evaluaciones.obtener_(ss, evalIdDestino); // valida que la clase existe
    var nombre = String((datos.unidad && datos.unidad.nombre) || '').trim() || 'Unidad importada';

    // Adaptación de criterios al nivel de la clase destino (opt-in, por defecto
    // sí): p. ej. importar una unidad de 5º en 6º convierte 5.9.1 → 6.9.1. Se
    // construye con los niveles EFECTIVOS de la clase (curso + niveles del
    // alumnado), de modo que respeta Mixto y ACS. Reutiliza Curriculo.adaptador.
    var adaptar = null, cursoOrigen = datos.origen && datos.origen.curso;
    if (opciones && opciones.adaptarCriterios === false && !Curriculo.otraEtapa(cursoOrigen, destino.curso)) {
      adaptar = null; // de otra etapa, siempre se adapta (= sin criterios): sus códigos son otros criterios
    } else {
      // soltarSinMapear: al clonar a otras clases, un criterio sin equivalente se
      // deja sin asociar; al importar (por defecto) se conserva «no evaluado».
      adaptar = Evaluaciones.adaptadorCriterios_(ss, destino, opciones && opciones.soltarSinMapear, cursoOrigen);
    }
    var remapeados = 0, sinMapear = 0;

    // Deduplicación de rúbricas por CONTENIDO (firma): mapa rubricaId de origen →
    // rubricaId válido en ESTE banco. Si ya existe una idéntica, se reutiliza; si
    // no, se crea una sola vez. Así el banco de cada persona no acumula copias.
    var firmas = Rubricas.firmasBanco_(ss);
    var mapaRub = {}, rubricasNuevas = 0, rubricasReusadas = 0;
    (datos.rubricas || []).forEach(function (r) {
      if (!r || !r.rubricaId) return;
      var firma = Rubricas.firma_(r.nombre, r.indicadores, r.niveles, r.criterios);
      var existe = firmas[firma];
      if (existe) { mapaRub[r.rubricaId] = existe; rubricasReusadas++; return; }
      var creada = Rubricas.crear_(ss, { nombre: r.nombre, indicadores: r.indicadores,
        niveles: r.niveles, criterios: r.criterios });
      mapaRub[r.rubricaId] = creada.rubricaId;
      firmas[firma] = creada.rubricaId; // por si el archivo trae la misma repetida
      rubricasNuevas++;
    });

    // Sobre una unidad que ya existe (opciones.unidadDestinoId): sus actividades
    // van detrás de las que tenga y suma las carpetas que le falten.
    var base = 0, nueva = opciones && opciones.unidadDestinoId
      ? sobreUnidad_(ss, opciones.unidadDestinoId, evalIdDestino, datos.unidad && datos.unidad.carpetas) : null;
    if (nueva) { base = nueva.base; delete nueva.base; }
    else nueva = crear_(ss, evalIdDestino, nombre, null, datos.unidad && datos.unidad.carpetas);
    // Actividades en su orden. La rúbrica se reapunta al id válido en este banco;
    // si por lo que sea no vino embebida (referencia rota en origen, mapaRub sin
    // entrada), la columna se degrada a "texto" (informativa, no puntúa): no deja
    // una rúbrica huérfana sin definición y NO rompe la validación —una columna
    // "items" exigiría numItems > 0, que una columna de rúbrica no tiene, y
    // abortaría la importación a medias.
    Actividades.copiarLista_(ss, nueva.unidadId, datos.actividades || [], function (a) {
      var tipo = a.tipo || 'items';
      var rubricaId = '';
      if (tipo === 'rubrica') {
        rubricaId = mapaRub[a.rubricaId] || '';
        if (!rubricaId) tipo = 'texto';
      }
      var criterios = a.criterios || [];
      var rubMap = a.rubMap || [];
      if (adaptar) {
        var r = adaptar.lista(criterios);
        criterios = r.out; remapeados += r.remapeados; sinMapear += r.sinMapear;
        // El mapa criterio↔indicador de la rúbrica es POSICIONAL: se adapta código
        // a código conservando cada posición.
        if (rubMap.length) rubMap = rubMap.map(function (cod) { return adaptar.uno(cod); });
      }
      return {
        nombre: a.nombre, criterios: criterios, numItems: a.numItems || 0,
        tipo: tipo, desglose: !!a.desglose, rubricaId: rubricaId,
        rubMap: rubMap, peso: a.peso, evidencia: !!a.evidencia,
        color: a.color, anchoObs: a.anchoObs, carpeta: a.carpeta || '', escala: a.escala,
        saberes: Actividades.saberesCopia_(a.saberes, criterios, !!adaptar)
      };
    }, base);

    return {
      unidad: nueva,
      actividades: (datos.actividades || []).length,
      rubricasNuevas: rubricasNuevas,
      rubricasReusadas: rubricasReusadas,
      criteriosRemapeados: remapeados,
      criteriosSinMapear: sinMapear, otraEtapa: !!(adaptar && adaptar.otraEtapa),
      areaDistinta: String((datos.origen && datos.origen.area) || '') !== String(destino.area || '')
    };
  }

  /**
   * Unidad de destino que ya existe (de la clase `evalId`): le añade las carpetas
   * de origen que no tenga (por id) y devuelve la unidad con `base`, el mayor
   * orden de sus actividades (las copiadas van detrás).
   */
  function sobreUnidad_(ss, unidadId, evalId, carpetas) {
    var u = obtener_(ss, unidadId);
    if (!u || u.evalId !== evalId) throw new Error('La unidad de destino ya no está en esa clase.');
    var ids = {}, suma = u.carpetas.slice();
    suma.forEach(function (c) { ids[c.id] = 1; });
    carpetasNorm_(carpetas).forEach(function (c) { if (!ids[c.id]) suma.push(c); });
    suma = carpetasNorm_(suma);
    if (suma.length !== u.carpetas.length) {
      hoja_(ss).getRange(Datos.filaDeId_(hoja_(ss), unidadId), 5).setValue(JSON.stringify(suma));
    }
    var base = Datos.siguienteOrden_(Actividades.listar_(ss, unidadId)) - 1;
    return { unidadId: u.unidadId, evalId: u.evalId, nombre: u.nombre, orden: u.orden, carpetas: suma, base: base };
  }

  /**
   * Exporta TODAS las unidades de una clase (evaluación) como un único paquete
   * JSON, reutilizando la exportación individual de cada una (cada unidad lleva
   * embebidas sus rúbricas). Para pasar de golpe la programación de una materia.
   */
  function exportarClase_(ss, evalId) {
    var ev = Evaluaciones.obtener_(ss, evalId); // valida y da área+curso
    var unidades = listar_(ss, evalId);
    if (!unidades.length) throw new Error('Esta clase no tiene unidades que exportar.');
    var acts = Actividades.porUnidad_(ss); // una lectura de _actividades para todas
    return {
      tipo: 'evaluanda.unidades',
      version: 1,
      esquema: CONFIG.ESQUEMA_VERSION,
      fecha: new Date().toISOString(),
      de: Session.getActiveUser().getEmail(),
      origen: { area: ev.area || '', curso: ev.curso || '' },
      unidades: unidades.map(function (u) { return exportar_(ss, u.unidadId, { u: u, ev: ev, acts: acts }); })
    };
  }

  /**
   * Importa un paquete de varias unidades (exportarClase_) en la clase destino,
   * unidad a unidad. Cada llamada a importar_ ve las rúbricas creadas por las
   * anteriores, así que no se duplican entre unidades. Devuelve el total.
   */
  function importarVarias_(ss, evalIdDestino, datos, opciones) {
    if (!datos || datos.tipo !== 'evaluanda.unidades' || !Array.isArray(datos.unidades)) {
      throw new Error('El archivo no es un paquete de unidades de Evaluanda.');
    }
    if (!evalIdDestino) throw new Error('Falta la clase de destino.');
    var res = { unidades: 0, actividades: 0, rubricasNuevas: 0, rubricasReusadas: 0,
      criteriosRemapeados: 0, criteriosSinMapear: 0, areaDistinta: false, creadas: [] };
    datos.unidades.forEach(function (u) {
      var r = importar_(ss, evalIdDestino, u, opciones);
      res.unidades++;
      res.actividades += r.actividades;
      res.rubricasNuevas += r.rubricasNuevas;
      res.rubricasReusadas += r.rubricasReusadas;
      res.criteriosRemapeados += r.criteriosRemapeados;
      res.criteriosSinMapear += r.criteriosSinMapear;
      if (r.areaDistinta) res.areaDistinta = true;
      if (r.unidad) res.creadas.push(r.unidad);
    });
    return res;
  }

  /**
   * Clona una unidad en varias clases (evaluaciones) reutilizando exportar_ +
   * importar_: así hereda la adaptación de criterios al nivel de cada destino y la
   * deduplicación de rúbricas. Con soltarSinMapear: los criterios sin equivalente
   * en una clase se dejan sin asociar (la actividad queda informativa allí).
   */
  function clonarEnClases_(ss, unidadId, evalIds, destinos) {
    var orig = obtener_(ss, unidadId);
    if (!orig) throw new Error('Unidad no encontrada.');
    var ids = [];
    (evalIds || []).forEach(function (id) { if (id && ids.indexOf(id) < 0) ids.push(id); });
    if (!ids.length) throw new Error('Elige al menos una clase de destino.');
    var datos = exportar_(ss, unidadId); // JSON autocontenido (rúbricas embebidas)
    var res = { destinos: 0, remapeados: 0, sinMapear: 0, areaDistinta: false, otraEtapa: false, clases: [] };
    ids.forEach(function (evalId) {
      if (destinos && destinos[evalId] === unidadId) throw new Error('No se puede clonar una unidad sobre sí misma.');
      var r = importar_(ss, evalId, datos, { adaptarCriterios: true, soltarSinMapear: true,
        unidadDestinoId: (destinos && destinos[evalId]) || '' });
      res.destinos++;
      res.remapeados += r.criteriosRemapeados;
      res.sinMapear += r.criteriosSinMapear;
      if (r.areaDistinta) res.areaDistinta = true;
      if (r.otraEtapa) res.otraEtapa = true;
      res.clases.push({ evalId: evalId, unidad: r.unidad });
    });
    return res;
  }

  /** Devuelve {unidadId, evalId, nombre} o null. */
  function obtener_(ss, unidadId) {
    var sh = hoja_(ss);
    var fila = Datos.filaDeId_(sh, unidadId);
    if (fila < 0) return null;
    var f = sh.getRange(fila, 1, 1, 5).getValues()[0];
    return { unidadId: f[0], evalId: f[1], nombre: textoNombreCelda_(f[2]), orden: f[3], carpetas: carpetasNorm_(f[4]) };
  }

  return {
    listar_: listar_, listarVarias_: listarVarias_, crear_: crear_, crearNumerada_: crearNumerada_, editar_: editar_,
    eliminar_: eliminar_, obtener_: obtener_, clonar_: clonar_,
    carpetasNorm_: carpetasNorm_, guardarCarpetas_: guardarCarpetas_,
    exportar_: exportar_, importar_: importar_, clonarEnClases_: clonarEnClases_,
    exportarClase_: exportarClase_, importarVarias_: importarVarias_
  };
})();
