/**
 * Traspaso de grupos entre docentes (p. ej. titular → sustituto/a).
 *
 * La persona titular ELIGE qué grupos pasar y descarga un archivo con esos
 * grupos completos: alumnado, clases (evaluaciones), unidades, actividades y
 * notas. La receptora lo importa desde su propia app y los grupos se AÑADEN a
 * su cuaderno sin tocar los que ya tenga.
 *
 * Claves del diseño:
 *  - Aditivo: la importación solo añade filas; nunca borra ni sobrescribe.
 *  - Ids regenerados: al recibir se crean ids nuevos para todo (grupos,
 *    clases, unidades, actividades, alumnado) y se reescriben las referencias,
 *    incluidas las notas. Imposible chocar con los ids del receptor.
 *  - Cifrado por usuario: los nombres viajan en claro en el archivo (como en
 *    la copia personal) y se re-cifran con la clave de quien recibe.
 */

/** Descarga un traspaso con los grupos elegidos. claseIds: ['c_...', ...] */
function exportarGrupos(claseIds) {
  return Traspaso.exportar_(abrirCuaderno_(), claseIds || []);
}

/**
 * Recibe un traspaso: añade sus grupos al cuaderno propio (aditivo).
 * archivarClaseIds (opcional): grupos PROPIOS a archivar en la misma operación
 * (los coincidentes con el archivo, para no verlos duplicados).
 */
function importarGrupos(datos, archivarClaseIds) {
  return Traspaso.importar_(abrirCuaderno_(), datos, archivarClaseIds);
}

/**
 * Fusiona grupos de un traspaso DENTRO de grupos que el receptor ya tiene, en
 * vez de añadirlos aparte. Pensado para la codocencia / desdoble: cada docente
 * evalúa a su parte del alumnado en su propio grupo y, para volcar en Séneca,
 * quien es tutor/a recoge la parte del otro en un único grupo.
 *
 * `mapa` = { claseIdOrigen: claseIdDestino, ... }: a qué grupo propio va cada
 * grupo del archivo. La fusión es ADITIVA y no destructiva:
 *  - Alumnado: se AÑADE el que falte (emparejando por nombre; el que ya está no
 *    se duplica). Nunca se borra ni se pisa a nadie.
 *  - Clases (área), unidades y actividades: se reutiliza lo que ya exista
 *    (mismo área / mismo nombre de unidad / misma «firma» de actividad) y solo
 *    se crea lo que falte, así no se duplican columnas.
 *  - Notas: por defecto solo se rellenan las celdas VACÍAS (las del alumnado
 *    nuevo); con `opciones.sobrescribir` las entrantes pisan las que difieran
 *    (recoger el trabajo del interino del periodo ausente).
 *
 * Fase 2: cada entidad se empareja por su id CANÓNICO (procedencia) antes que
 * por nombre/firma, así ida y vuelta (titular↔interino) no duplican nada.
 */
function fusionarGrupoTraspaso(datos, mapa, opciones) {
  return Traspaso.fusionar_(abrirCuaderno_(), datos, mapa || {}, opciones || {});
}

/**
 * Sugerencias de destino para la fusión (Fase 2): a qué grupo propio vuelve cada
 * grupo del archivo, según la procedencia. `origenClases` = el mapa d.origen.c
 * del archivo. Devuelve {claseIdOrigen: claseIdPropio} (solo los que casan).
 */
function fusionSugerencias(origenClases) {
  return Traspaso.sugerencias_(abrirCuaderno_(), origenClases || {});
}

var Traspaso = (function () {

  function filas_(ss, nombre) {
    var d = ss.getSheetByName(nombre).getDataRange().getValues();
    return d.slice(1).filter(function (r) { return r[0] !== '' && r[0] != null; });
  }

  function alumnosEnClaro_(json) {
    try {
      return JSON.parse(json || '[]').map(function (a) {
        return { id: a.id, nombre: Cripto.descifrar(a.nombre) };
      });
    } catch (e) { return []; }
  }

  /** Solo los ids del alumnado (sin descifrar nombres), para la procedencia. */
  function idsAlumnos_(json) {
    try { return JSON.parse(json || '[]').map(function (a) { return a.id; }).filter(Boolean); }
    catch (e) { return []; }
  }

  // ---------------------------------------------------------------------------
  // Procedencia (Fase 2): id CANÓNICO ↔ id local, en la pestaña _traspasoSync.
  //
  // Cada entidad (grupo, clase, unidad, actividad, alumno/a) arrastra el id que
  // le puso quien la creó PRIMERO (su id canónico). Cada cuaderno guarda, por
  // cada entidad que RECIBIÓ, ese id canónico. Así un grupo que va y vuelve
  // (titular↔interino, desdoble recuperable) se REENCUENTRA en su sitio en vez
  // de duplicarse, y las notas del periodo ausente entran sin chocar.
  //
  // La pestaña se crea de forma PEREZOSA (no está en el esquema global, para no
  // tocar el cuaderno de quien nunca usa esto). Solo guarda ids (del propio
  // profe): nada personal ni descifrable.
  // ---------------------------------------------------------------------------
  var HOJA_SYNC = '_traspasoSync';
  var COLS_SYNC = ['localId', 'origenId', 'tipo', 'actualizado'];

  function hojaSync_(ss) {
    var sh = ss.getSheetByName(HOJA_SYNC);
    if (sh) return sh;
    try {
      sh = ss.insertSheet(HOJA_SYNC);
      sh.getRange(1, 1, 1, COLS_SYNC.length).setValues([COLS_SYNC]);
      sh.setFrozenRows(1);
      return sh;
    } catch (e) {
      var o = ss.getSheetByName(HOJA_SYNC);
      if (o) return o;
      throw e;
    }
  }

  // Una clase, unidad o actividad puede venir de VARIOS cuadernos de Séneca (optativa con parte de
  // 3ºA y de 3ºB): una fila por origen «sx:…». El primero es su canónico (porLocal).
  function esSx_(origenId) { return /^sx:/.test(origenId || ''); }
  function variosSx_(tipo, a, b) { return (tipo === 'e' || tipo === 'u' || tipo === 'act') && esSx_(a) && esSx_(b); }

  /** Lee los vínculos: porOrigen[tipo][origenId]=localId y porLocal[tipo][localId]=origenId. */
  function leerSync_(ss) {
    var out = { porOrigen: {}, porLocal: {} };
    var sh = ss.getSheetByName(HOJA_SYNC);
    if (!sh) return out;
    var d = sh.getDataRange().getValues();
    for (var i = 1; i < d.length; i++) {
      var loc = String(d[i][0] || ''), ori = String(d[i][1] || ''), t = String(d[i][2] || '');
      if (!loc || !ori || !t) continue;
      (out.porOrigen[t] || (out.porOrigen[t] = {}))[ori] = loc;
      var pl = out.porLocal[t] || (out.porLocal[t] = {});
      if (!pl[loc] || !esSx_(ori)) pl[loc] = ori;
    }
    return out;
  }

  /**
   * Registra/actualiza vínculos en bloque (upsert por localId; otro cuaderno de
   * Séneca para la misma clase, unidad o actividad se suma). Ignora los de
   * identidad (localId === origenId): esas entidades son propias y su id local
   * ya ES el canónico, no hace falta fila.
   */
  function guardarSync_(ss, ups) {
    if (!ups || !ups.length) return;
    // Nada que guardar si todo era identidad (evita crear la pestaña en balde).
    var utiles = ups.filter(function (u) {
      return u && u.localId && u.origenId && u.tipo && u.localId !== u.origenId;
    });
    if (!utiles.length) return;
    var sh = hojaSync_(ss);
    var vals = sh.getDataRange().getValues();
    var idxByLocal = {}, pares = {};
    for (var i = 1; i < vals.length; i++) {
      var l = String(vals[i][0] || ''); if (!l) continue;
      pares[l + '|' + vals[i][1]] = i;
      if (idxByLocal[l] == null || !esSx_(vals[i][1])) idxByLocal[l] = i; // el canónico (como leerSync_)
    }
    var ahora = new Date().toISOString(), nuevas = [], huboUpd = false, vistos = {};
    // Un cuaderno de Séneca va a UNA clase (o unidad, o actividad): la última elegida. Su fila
    // en otra se vacía (las filas sin id se ignoran al leer).
    var ahoraEn = {};
    utiles.forEach(function (u) { if (variosSx_(u.tipo, u.origenId, u.origenId)) ahoraEn[u.origenId] = String(u.localId); });
    vals.forEach(function (f, i) {
      if (!i || !ahoraEn[f[1]] || ahoraEn[f[1]] === String(f[0])) return;
      if (idxByLocal[String(f[0])] === i) delete idxByLocal[String(f[0])];
      delete pares[f[0] + '|' + f[1]];
      vals[i] = ['', '', '', '']; huboUpd = true;
    });
    utiles.forEach(function (u) {
      var clave = u.tipo + '|' + u.localId, par = u.localId + '|' + u.origenId;
      if (vistos[par] || (vistos[clave] && !variosSx_(u.tipo, vistos[clave], u.origenId))) return;
      vistos[clave] = vistos[clave] || u.origenId; vistos[par] = true;
      var fila = [u.localId, u.origenId, u.tipo, ahora];
      var idx = pares[par] != null ? pares[par] : idxByLocal[String(u.localId)];
      if (idx != null && vals[idx][1] !== u.origenId && variosSx_(u.tipo, vals[idx][1], u.origenId)) idx = null;
      if (idx != null) { vals[idx] = fila; huboUpd = true; } else nuevas.push(fila);
    });
    if (huboUpd) sh.getRange(1, 1, vals.length, vals[0].length).setValues(vals);
    if (nuevas.length) sh.getRange(Datos.filaFinal_(sh, nuevas.length), 1, nuevas.length, COLS_SYNC.length).setValues(nuevas);
  }

  /** Id canónico de una entidad local (el guardado, o su propio id si es su origen). */
  function canonizar_(porLocal, tipo, localId) {
    return (porLocal[tipo] && porLocal[tipo][localId]) || localId;
  }

  function exportar_(ss, claseIds) {
    if (!claseIds.length) throw new Error('Elige al menos un grupo para traspasar.');
    var setC = {};
    claseIds.forEach(function (id) { setC[id] = true; });
    // Un curso con título usa un id opaco que nada significa en el cuaderno del
    // receptor: en el traspaso viaja su AÑO (el receptor lo ve como curso normal).
    var cursosMat = Cursos.materializados_(ss);
    function cursoPortable_(id) {
      id = String(id || '').trim();
      return (cursosMat[id] && cursosMat[id].anio) || id;
    }

    var clases = filas_(ss, HOJAS.CLASES).filter(function (r) { return setC[r[0]]; });
    if (!clases.length) throw new Error('No se encontraron los grupos elegidos.');
    var evals = filas_(ss, HOJAS.EVALUACIONES).filter(function (r) { return setC[r[1]]; });
    var setE = {};
    evals.forEach(function (r) { setE[r[0]] = true; });
    var unidades = filas_(ss, HOJAS.UNIDADES).filter(function (r) { return setE[r[1]]; });
    var setU = {};
    unidades.forEach(function (r) { setU[r[0]] = true; });
    var actividades = filas_(ss, HOJAS.ACTIVIDADES).filter(function (r) { return setU[r[1]]; });
    // Rúbricas del banco usadas por columnas de tipo "rubrica": viajan con el
    // traspaso (sin ellas esas columnas llegarían sin definición al receptor).
    var rubUsadas = {};
    actividades.forEach(function (r) { if (r[8]) rubUsadas[r[8]] = true; });
    var rubricas = filas_(ss, HOJAS.RUBRICAS).filter(function (r) { return rubUsadas[r[0]]; });
    // Criterios propios (FP) de las áreas traspasadas: sin ellos el receptor
    // vería códigos sin texto ni pesos. Se filtra por curso+área (cols 3-4 de
    // _evaluaciones = área; el curso escolar es la col 3 de la clase).
    var areasEv = {};
    evals.forEach(function (r) { areasEv[r[2]] = true; }); // r[2] = area
    var mapaPropio = filas_(ss, HOJAS.MAPA_PROPIO).filter(function (r) {
      return areasEv[String(r[1]).trim()];
    });
    // NOTA: las evidencias (fotos-prueba de celdas) NO viajan en el traspaso. Las
    // imágenes viven en la carpeta PRIVADA del Drive de quien las subió (scope
    // drive.file), así que su fileId no sería accesible para quien recibe; se
    // quedan con el docente original. Solo se traspasan las calificaciones.
    // Observaciones en claro en el archivo (como los nombres): quien recibe
    // las re-cifra con su propia clave.
    var notas = filas_(ss, HOJAS.NOTAS).filter(function (r) { return setU[r[0]]; })
      .map(function (r) { return [r[0], Notas.jsonEnClaro_(Datos.unirBloque_(r))]; });

    // Procedencia (Fase 2): id canónico de cada entidad, para que al recibir
    // —sobre todo de vuelta— se reencuentre en su sitio y no se duplique. Es un
    // mapa aparte (idLocalDelEmisor → idCanónico); las filas del archivo siguen
    // llevando los ids locales del emisor, así importar_ (añadir aparte) lo
    // ignora sin enterarse.
    var pl = leerSync_(ss).porLocal;
    var origen = { c: {}, e: {}, u: {}, act: {}, a: {} };
    clases.forEach(function (r) {
      origen.c[r[0]] = canonizar_(pl, 'c', r[0]);
      idsAlumnos_(r[4]).concat(idsAlumnos_(r[9])).forEach(function (id) {
        origen.a[id] = canonizar_(pl, 'a', id);
      });
    });
    evals.forEach(function (r) { origen.e[r[0]] = canonizar_(pl, 'e', r[0]); });
    unidades.forEach(function (r) { origen.u[r[0]] = canonizar_(pl, 'u', r[0]); });
    actividades.forEach(function (r) { origen.act[r[0]] = canonizar_(pl, 'act', r[0]); });

    return {
      tipo: 'traspaso',
      version: CONFIG.ESQUEMA_VERSION,
      fecha: new Date().toISOString(),
      de: Session.getActiveUser().getEmail(),
      // Grupos estructurados (nombres en claro; se re-cifran al recibir).
      clases: clases.map(function (r) {
        return { claseId: r[0], nombre: r[1], curso: r[2], creado: r[3],
          alumnos: alumnosEnClaro_(r[4]), color: r[5] || '', icono: r[6] || '',
          cursoAcademico: cursoPortable_(r[8]), bajas: alumnosEnClaro_(r[9]) };
      }),
      // El resto, filas crudas de sus pestañas (los ids se remapean al recibir).
      evaluaciones: evals.map(function (r) {
        r = r.slice(); r[8] = cursoPortable_(r[8]); return r;
      }),
      unidades: unidades,
      actividades: actividades,
      rubricas: rubricas,
      mapaPropio: mapaPropio,
      notas: notas,
      origen: origen
    };
  }

  /** `fijos` (opcional): id del archivo → id que ya tiene aquí (la misma persona en otro grupo). */
  function importar_(ss, d, archivarClaseIds, fijos) {
    if (!d || d.tipo !== 'traspaso' || !d.clases || !d.clases.length) {
      throw new Error('El archivo no es un traspaso válido.');
    }
    var lock = tomarLockUsuario_('No se pudo recibir el traspaso (ocupado). Reintenta.', 25000);
    try {
      // Ids nuevos para todo, con mapa viejo→nuevo para reescribir referencias.
      var mapa = Object.assign({}, fijos || {});
      function nuevo(prefijo, viejo) {
        if (!viejo) return viejo;
        if (!mapa[viejo]) mapa[viejo] = Datos.nuevoId_(prefijo);
        return mapa[viejo];
      }
      function recifrar(lista) {
        return JSON.stringify((lista || []).map(function (a) {
          return { id: nuevo('a', a.id), nombre: Cripto.cifrar(a.nombre) };
        }));
      }

      var ordenC = Datos.siguienteOrden_(Clases.listar_(ss));
      var ordenE = Datos.siguienteOrden_(Evaluaciones.listar_(ss));
      var activo = Cursos.activo_();

      var filasC = d.clases.map(function (c, i) {
        return [nuevo('c', c.claseId), c.nombre, c.curso,
          c.creado || new Date().toISOString(), recifrar(c.alumnos),
          c.color || '', c.icono || '', ordenC + i,
          c.cursoAcademico || activo, recifrar(c.bajas)];
      });
      var filasE = (d.evaluaciones || []).filter(function (r) { return mapa[r[1]]; })
        .map(function (r, i) {
          // Cols 10-11 (archivado, horario) vacías; 12 sinCriterios; 13 ACS y 14 alumnado propio, con los ids nuevos.
          return [nuevo('e', r[0]), mapa[r[1]], r[2], r[3], r[4] || '', r[5] || '',
            r[6] || '', ordenE + i, r[8] || activo, '', '', r[11] ? 1 : '', idsNuevos_(r[12], mapa, true), idsNuevos_(r[13], mapa)];
        });
      var filasU = (d.unidades || []).filter(function (r) { return mapa[r[1]]; })
        .map(function (r) { return [nuevo('u', r[0]), mapa[r[1]], r[2], r[3]]; });
      // Rúbricas que acompañan al traspaso: ids nuevos y orden al final del banco
      // propio (los archivos antiguos no traen 'rubricas': lista vacía). Si la
      // rúbrica YA está en el banco (mismo contenido), no se duplica: se reutiliza
      // su id. Así, al recuperar clases (titular↔sustituto/a, ida y vuelta) las
      // rúbricas no se acumulan repetidas; las columnas apuntan a la existente.
      var ordenR = Rubricas.ordenSiguiente_(ss);
      var idxRub = Rubricas.firmasBanco_(ss); // firma → rubricaId ya en el banco
      var filasR = [];
      (d.rubricas || []).forEach(function (r) {
        var firma = firmaRubrica_(r[1], r[2], r[3], r[4]);
        var existe = idxRub[firma];
        if (existe) { mapa[r[0]] = existe; return; } // reutiliza (no duplica)
        var idNuevo = nuevo('rub', r[0]);
        idxRub[firma] = idNuevo; // por si el propio archivo trae la misma repetida
        filasR.push([idNuevo, r[1], r[2], r[3], r[4],
          r[5] || new Date().toISOString(), ordenR + filasR.length]);
      });
      // Fila de cada actividad (tipo, desglose, rúbrica y su mapa, peso, evidencia,
      // aspecto, escala y saberes); la rúbrica se reapunta a la copia recién importada.
      // Fuera lo que apunta a ids del origen o no viaja (fecha, carpeta, cálculo, Classroom).
      var filasA = (d.actividades || []).filter(function (r) { return mapa[r[1]]; })
        .map(function (r) { return [nuevo('act', r[0]), mapa[r[1]], r[2], r[3], r[4], r[5],
          r[6] || 'items', r[7] || '', r[8] ? nuevo('rub', r[8]) : '', r[9] || '',
          r[10] == null ? '' : r[10], r[11] || '', r[12] || '', r[13] || '', '', '', '', '', r[18] || '', r[19] || '']; });
      var filasN = (d.notas || []).filter(function (r) { return mapa[r[0]]; })
        .map(function (r) {
          var items = {};
          try { items = JSON.parse(r[1] || '{}') || {}; } catch (e) {}
          var out = {};
          Object.keys(items).forEach(function (actId) {
            if (!mapa[actId]) return; // actividad no incluida: se descarta
            var m = items[actId] || {}, mm = {};
            Object.keys(m).forEach(function (alId) {
              if (mapa[alId]) mm[mapa[alId]] = m[alId];
            });
            out[mapa[actId]] = mm;
          });
          // Re-cifra las observaciones con la clave de quien recibe.
          return Datos.filaBloque_(mapa[r[0]], JSON.stringify(Notas.cifrarTextos_(out)));
        });

      anexar_(ss, HOJAS.CLASES, filasC);
      anexar_(ss, HOJAS.EVALUACIONES, filasE);
      anexar_(ss, HOJAS.UNIDADES, filasU);
      anexar_(ss, HOJAS.RUBRICAS, filasR);
      anexar_(ss, HOJAS.ACTIVIDADES, filasA);
      Datos.anexarBloques_(ss.getSheetByName(HOJAS.NOTAS), filasN);
      // Criterios propios (FP) que acompañan al traspaso: solo los que falten.
      anexarMapaPropioNuevo_(ss, d.mapaPropio);

      // Procedencia (Fase 2): apunta, por cada entidad recibida, su id canónico
      // (el del archivo, o el del emisor si no traía procedencia). Así, si estas
      // clases vuelven más tarde a su dueño (interino → titular), se reencuentran
      // por id en vez de duplicarse. El id canónico de un alumno/eval/unidad/act
      // es d.origen[tipo][idViejo] cuando viene, o el propio id viejo si no.
      var og = d.origen || {};
      function canonOld_(tipo, viejo) { return (og[tipo] && og[tipo][viejo]) || viejo; }
      var syncUps = [];
      d.clases.forEach(function (c) {
        if (mapa[c.claseId]) syncUps.push({ localId: mapa[c.claseId], origenId: canonOld_('c', c.claseId), tipo: 'c' });
        (c.alumnos || []).concat(c.bajas || []).forEach(function (a) {
          if (a.id && mapa[a.id]) syncUps.push({ localId: mapa[a.id], origenId: canonOld_('a', a.id), tipo: 'a' });
        });
      });
      (d.evaluaciones || []).forEach(function (r) {
        if (mapa[r[0]]) syncUps.push({ localId: mapa[r[0]], origenId: canonOld_('e', r[0]), tipo: 'e' });
      });
      (d.unidades || []).forEach(function (r) {
        if (mapa[r[0]]) syncUps.push({ localId: mapa[r[0]], origenId: canonOld_('u', r[0]), tipo: 'u' });
      });
      (d.actividades || []).forEach(function (r) {
        if (mapa[r[0]]) syncUps.push({ localId: mapa[r[0]], origenId: canonOld_('act', r[0]), tipo: 'act' });
      });
      guardarSync_(ss, syncUps);

      // Grupos propios coincidentes: se archivan (nunca se borran) para que el
      // traspaso recién recibido no conviva duplicado con la versión antigua.
      (archivarClaseIds || []).forEach(function (id) {
        try { Clases.archivar_(ss, id, true); }
        catch (e) { Logger.log('importar_: no se pudo archivar ' + id + ': ' + e); }
      });

      // Por si el traspaso trae filas sin curso académico: re-estampar al abrir.
      Cursos.invalidarBackfill_();

      return { grupos: filasC.length, clases: filasE.length,
        unidades: filasU.length, actividades: filasA.length,
        cursos: filasC.map(function (f) { return f[8]; }) };
    } finally {
      lock.releaseLock();
    }
  }

  // ---------------------------------------------------------------------------
  // Fusión de un traspaso en grupos existentes (codocencia / desdoble).
  // ---------------------------------------------------------------------------

  /** Normaliza un texto para emparejar por nombre (sin mayúsculas ni espacios). */
  function norm_(s) { return String(s || '').trim().toLowerCase(); }

  function parseJson_(json, porDefecto) {
    if (!json) return porDefecto;
    try { var v = JSON.parse(json); return v == null ? porDefecto : v; } catch (e) { return porDefecto; }
  }

  /**
   * «Firma» de una actividad por su contenido, para no duplicar columnas al
   * fusionar en una unidad que ya existe: dos actividades con el mismo nombre,
   * tipo, nº de ítems, desglose, criterios y rúbrica se consideran la misma.
   */
  function firmaActividad_(a) {
    var crit = (a.criterios || []).slice().sort().join(',');
    return [norm_(a.nombre), a.tipo || 'items', Number(a.numItems) || 0,
      a.desglose ? 1 : 0, crit, a.rubricaId || ''].join('|');
  }

  /**
   * Fusiona los grupos elegidos del traspaso en grupos del propio cuaderno.
   * Ver la cabecera de fusionarGrupoTraspaso para el contrato de `mapa`.
   *
   * `opciones.sobrescribir` (Fase 2): si true, una nota entrante PISA la que ya
   * hubiera cuando difieren (para «recoger» el trabajo del interino sobre el
   * periodo que faltó). Por defecto (false) solo se rellenan las celdas vacías.
   *
   * `opciones.ids` ({idCanónico: id}): id con el que entra quien se añada (ya está en otro grupo).
   *
   * Fase 2 — procedencia: cada entidad se empareja primero por su id CANÓNICO
   * (vía d.origen + los vínculos _traspasoSync); si no hay vínculo aún (primer
   * traspaso), se cae al emparejado por nombre/área/firma de la Fase 1. En todos
   * los casos se APUNTA el vínculo, para que la próxima ida/vuelta sea exacta y
   * nunca duplique.
   */
  function fusionar_(ss, d, mapa, opciones) {
    if (!d || d.tipo !== 'traspaso' || !d.clases || !d.clases.length) {
      throw new Error('El archivo no es un traspaso válido.');
    }
    var pares = Object.keys(mapa || {})
      .map(function (o) { return { origen: o, destino: mapa[o] }; })
      .filter(function (p) { return p.destino; });
    if (!pares.length) throw new Error('Elige a qué grupo tuyo fusionar.');
    var sobrescribir = !!(opciones && opciones.sobrescribir);

    var lock = tomarLockUsuario_('No se pudo fusionar el traspaso (ocupado). Reintenta.', 25000);
    try {
      // Procedencia: id canónico de un id del emisor, y vínculos ya guardados.
      var og = d.origen || {};
      function canonOld_(tipo, viejo) { return (og[tipo] && og[tipo][viejo]) || viejo; }
      var sync = leerSync_(ss), syncUps = [];
      // Índices del archivo: grupo, evaluaciones por grupo, unidades por eval,
      // actividades por unidad, notas por unidad y rúbricas por id.
      var claseOrigenPorId = {};
      d.clases.forEach(function (c) { claseOrigenPorId[c.claseId] = c; });
      var evalsPorClase = {}, unidadesPorEval = {}, actsPorUnidad = {}, notasPorUnidad = {}, rubPorId = {};
      (d.evaluaciones || []).forEach(function (r) { (evalsPorClase[r[1]] || (evalsPorClase[r[1]] = [])).push(r); });
      (d.unidades || []).forEach(function (r) { (unidadesPorEval[r[1]] || (unidadesPorEval[r[1]] = [])).push(r); });
      (d.actividades || []).forEach(function (r) { (actsPorUnidad[r[1]] || (actsPorUnidad[r[1]] = [])).push(r); });
      (d.notas || []).forEach(function (r) { notasPorUnidad[r[0]] = r[1]; }); // [unidadId, jsonEnClaro]
      (d.rubricas || []).forEach(function (r) { rubPorId[r[0]] = r; });

      // Rúbricas: dedupe por contenido contra el banco propio (como importar_).
      var firmasRub = Rubricas.firmasBanco_(ss);
      var ordenRub = Rubricas.ordenSiguiente_(ss);
      var mapaRub = {}, filasRubNuevas = [];
      function resolverRubrica_(oldRubId) {
        if (!oldRubId) return '';
        if (mapaRub[oldRubId] !== undefined) return mapaRub[oldRubId];
        var r = rubPorId[oldRubId];
        if (!r) { mapaRub[oldRubId] = ''; return ''; } // no vino embebida: la columna se degrada
        var firma = firmaRubrica_(r[1], r[2], r[3], r[4]);
        if (firmasRub[firma]) { mapaRub[oldRubId] = firmasRub[firma]; return firmasRub[firma]; }
        var idNuevo = Datos.nuevoId_('rub');
        filasRubNuevas.push([idNuevo, r[1], r[2], r[3], r[4], r[5] || new Date().toISOString(), ordenRub++]);
        firmasRub[firma] = idNuevo; mapaRub[oldRubId] = idNuevo;
        return idNuevo;
      }

      var res = { grupos: 0, alumnosAnadidos: 0, alumnosExistentes: 0,
        clasesCreadas: 0, clasesFusionadas: 0, unidadesCreadas: 0, unidadesFusionadas: 0,
        actividadesCreadas: 0, notasAnadidas: 0, notasActualizadas: 0 };

      // Alumno/a de origen → id que ya tiene en destino: quien está en dos grupos del
      // archivo (optativas) sigue siendo la misma persona en los dos grupos de destino.
      var idPorCanon = Object.assign({}, opciones && opciones.ids);
      pares.forEach(function (par) {
        var c = claseOrigenPorId[par.origen];
        if (!c) return; // el grupo del mapa no está en el archivo
        var destino = Clases.obtener_(ss, par.destino); // valida que existe (nombres en claro)
        res.grupos++;
        syncUps.push({ localId: destino.claseId, origenId: canonOld_('c', par.origen), tipo: 'c' });

        // --- Alumnado: emparejar por id canónico → vínculo → nombre; si no, añadir ---
        var mapaAl = {}, idxNombre = {}, rosterIds = {};
        destino.alumnos.forEach(function (a) { idxNombre[norm_(a.nombre)] = a.id; rosterIds[a.id] = true; });
        var porOrA = sync.porOrigen.a || {};
        var nuevos = [];
        (c.alumnos || []).forEach(function (a) {
          var canon = canonOld_('a', a.id), destAl = null, porNombre = false;
          if (rosterIds[canon]) destAl = canon;                                  // es mi propio alumno/a (vuelve)
          else if (porOrA[canon] && rosterIds[porOrA[canon]]) destAl = porOrA[canon]; // vinculado a uno de mi grupo
          else { var key = norm_(a.nombre); if (key && idxNombre[key]) { destAl = idxNombre[key]; porNombre = true; } } // por nombre
          if (destAl) { mapaAl[a.id] = destAl; res.alumnosExistentes++; }
          else {
            var nid = idPorCanon[canon] && !rosterIds[idPorCanon[canon]] ? idPorCanon[canon] : Datos.nuevoId_('a');
            var obj = { id: nid, nombre: a.nombre };
            if (a.nivel) obj.nivel = a.nivel;
            nuevos.push(obj); mapaAl[a.id] = nid; rosterIds[nid] = true;
            if (a.nombre) idxNombre[norm_(a.nombre)] = nid;
            res.alumnosAnadidos++;
          }
          idPorCanon[canon] = mapaAl[a.id];
          // De Séneca, hallado por nombre y ya vinculado a otro grupo de Séneca (la misma persona en
          // dos grupos): no se le cambia el vínculo (uno por id), o el otro dejaría de reconocerla.
          // (Séneca la reencuentra por nombre; en un traspaso entre profes el vínculo sí se actualiza.)
          var previo = (sync.porLocal.a || {})[destAl];
          if (!(porNombre && /^sx:a:/.test(previo || '') && /^sx:a:/.test(canon))) syncUps.push({ localId: mapaAl[a.id], origenId: canon, tipo: 'a' });
        });
        if (nuevos.length) {
          // Superconjunto (los de destino + los nuevos): no se retira a nadie, así
          // actualizarAlumnos_ no genera bajas y reutiliza el cifrado existente.
          Clases.actualizarAlumnos_(ss, destino.claseId, destino.alumnos.concat(nuevos));
        }

        // --- Evaluaciones (clase = grupo + área): id canónico → vínculo → área ---
        var evalsDestino = Evaluaciones.listar_(ss).filter(function (e) {
          return e.claseId === destino.claseId;
        });
        var evalIdsDest = {};
        evalsDestino.forEach(function (e) { evalIdsDest[e.evalId] = true; });
        var porOrE = sync.porOrigen.e || {};
        (evalsPorClase[par.origen] || []).forEach(function (er) {
          var oldEvalId = er[0], area = String(er[2] || '').trim();
          var canonE = canonOld_('e', oldEvalId), destEvalId = null;
          if (evalIdsDest[canonE]) destEvalId = canonE;                          // mi propia clase (vuelve)
          else if (porOrE[canonE] && evalIdsDest[porOrE[canonE]]) destEvalId = porOrE[canonE]; // vinculada
          else {
            var destEv = evalsDestino.filter(function (e) { return norm_(e.area) === norm_(area); })[0];
            if (destEv) destEvalId = destEv.evalId;                              // por área
          }
          if (destEvalId) res.clasesFusionadas++;
          else {
            var alProp = idsNuevos_(er[13], mapaAl);
            var creada = Evaluaciones.crear_(ss, { claseId: destino.claseId, area: area,
              nombre: er[6] || area, color: er[4] || '', icono: er[5] || '',
              sinCriterios: !!er[11], alumnado: alProp ? JSON.parse(alProp) : null });
            destEvalId = creada.evalId; res.clasesCreadas++;
            evalsDestino.push({ evalId: destEvalId, claseId: destino.claseId, area: area });
            evalIdsDest[destEvalId] = true;
          }
          syncUps.push({ localId: destEvalId, origenId: canonE, tipo: 'e' });

          // --- Unidades: id canónico → vínculo → nombre ---
          var unidadesDest = Unidades.listar_(ss, destEvalId);
          var uIdsDest = {};
          unidadesDest.forEach(function (u) { uIdsDest[u.unidadId] = true; });
          var porOrU = sync.porOrigen.u || {};
          (unidadesPorEval[oldEvalId] || []).forEach(function (ur) {
            var oldUnidadId = ur[0], nombreU = String(ur[2] || '').trim();
            var canonU = canonOld_('u', oldUnidadId), destUnidadId = null, unidadNueva = false;
            if (uIdsDest[canonU]) destUnidadId = canonU;                          // mi propia unidad (vuelve)
            else if (porOrU[canonU] && uIdsDest[porOrU[canonU]]) destUnidadId = porOrU[canonU]; // vinculada
            else {
              var du = unidadesDest.filter(function (u) { return norm_(u.nombre) === norm_(nombreU); })[0];
              if (du) destUnidadId = du.unidadId;                                 // por nombre
            }
            if (destUnidadId) res.unidadesFusionadas++;
            else {
              var nu = Unidades.crear_(ss, destEvalId, nombreU || 'Unidad');
              destUnidadId = nu.unidadId; unidadesDest.push(nu); uIdsDest[destUnidadId] = true;
              unidadNueva = true; res.unidadesCreadas++;
            }
            syncUps.push({ localId: destUnidadId, origenId: canonU, tipo: 'u' });

            // --- Actividades: id canónico → vínculo → firma (una sola lectura) ---
            var actsDest = unidadNueva ? [] : Actividades.listar_(ss, destUnidadId);
            var firmaActIdx = {}, actIdsDest = {};
            actsDest.forEach(function (a) {
              firmaActIdx[firmaActividad_(a)] = a.actividadId; actIdsDest[a.actividadId] = true;
            });
            var porOrAct = sync.porOrigen.act || {};
            var ordenBaseAct = Datos.siguienteOrden_(actsDest);
            var mapaAct = {};
            (actsPorUnidad[oldUnidadId] || []).forEach(function (ar) {
              // ar (fila cruda de _actividades): 0 id,1 unidadId,2 nombre,3 criterios(JSON),
              //   4 numItems,5 orden,6 tipo,7 desglose,8 rubricaId,9 rubMap(JSON),10 peso,11 evidencia
              var act = { nombre: ar[2], criterios: parseJson_(ar[3], []), numItems: Number(ar[4]) || 0,
                tipo: ar[6] || 'items', desglose: !!ar[7], rubricaId: resolverRubrica_(ar[8]),
                rubMap: parseJson_(ar[9], []), peso: ar[10], evidencia: !!ar[11],
                escala: parseJson_(ar[18], null), saberes: parseJson_(ar[19], []) }; // 18 escala, 19 saberes (JSON)
              var canonA = canonOld_('act', ar[0]), destAct = null, firmaA = firmaActividad_(act);
              if (actIdsDest[canonA]) destAct = canonA;                           // mi propia actividad (vuelve)
              else if (porOrAct[canonA] && actIdsDest[porOrAct[canonA]]) destAct = porOrAct[canonA]; // vinculada
              else if (firmaActIdx[firmaA]) destAct = firmaActIdx[firmaA];         // por firma
              if (!destAct) {
                var tipo = act.tipo;
                if (tipo === 'rubrica' && !act.rubricaId) tipo = 'texto'; // rúbrica no disponible: se degrada
                // Apps Script no es transaccional: si una actividad del archivo viene
                // corrupta (p. ej. ítems no válidos), se salta en vez de abortar toda
                // la fusión a medias. Sus notas no se mapean y quedan fuera.
                try {
                  var creadaA = Actividades.crear_(ss, destUnidadId, {
                    nombre: act.nombre, criterios: act.criterios, numItems: act.numItems, tipo: tipo,
                    desglose: act.desglose, rubricaId: act.rubricaId, rubMap: act.rubMap,
                    peso: act.peso, evidencia: act.evidencia, escala: act.escala, saberes: act.saberes
                  }, ordenBaseAct++);
                  destAct = creadaA.actividadId;
                  firmaActIdx[firmaA] = destAct; actIdsDest[destAct] = true;
                  res.actividadesCreadas++;
                } catch (e) { Logger.log('fusionar_: actividad omitida (' + act.nombre + '): ' + e); return; }
              }
              mapaAct[ar[0]] = destAct;
              syncUps.push({ localId: destAct, origenId: canonA, tipo: 'act' });
            });

            // --- Notas: rellenar SOLO celdas vacías (alumnado nuevo) ---
            var jsonClaro = notasPorUnidad[oldUnidadId];
            if (jsonClaro) {
              var blobOrigen = parseJson_(jsonClaro, {});
              var blobDest = Notas.leer_(ss, destUnidadId); // descifrado
              var cambia = false;
              Object.keys(blobOrigen).forEach(function (oldActId) {
                var destActId = mapaAct[oldActId];
                if (!destActId) return;
                var celdas = blobOrigen[oldActId] || {};
                var destCeldas = blobDest[destActId] || (blobDest[destActId] = {});
                Object.keys(celdas).forEach(function (oldAlId) {
                  var destAlId = mapaAl[oldAlId];
                  if (!destAlId) return;               // alumno/a que no se fusionó
                  var ocupada = destCeldas[destAlId] != null;
                  if (ocupada && !sobrescribir) return; // aditivo: no pisa una nota existente
                  if (ocupada) {
                    // Sobrescribir solo si de verdad difiere (misma nota = sin cambio).
                    if (JSON.stringify(destCeldas[destAlId]) === JSON.stringify(celdas[oldAlId])) return;
                    destCeldas[destAlId] = celdas[oldAlId]; cambia = true; res.notasActualizadas++;
                  } else {
                    destCeldas[destAlId] = celdas[oldAlId]; cambia = true; res.notasAnadidas++;
                  }
                });
              });
              if (cambia) Notas.guardar_(ss, destUnidadId, blobDest);
            }
          });
        });
      });

      // Rúbricas nuevas usadas por las columnas creadas (una sola escritura).
      anexar_(ss, HOJAS.RUBRICAS, filasRubNuevas);

      // Criterios propios (FP) del archivo que el receptor aún no tenga.
      anexarMapaPropioNuevo_(ss, d.mapaPropio);

      // Apunta todos los vínculos de procedencia de esta fusión (una escritura),
      // para que la próxima ida/vuelta se reencuentre por id sin duplicar.
      guardarSync_(ss, syncUps);

      Cursos.invalidarBackfill_();
      return res;
    } finally {
      lock.releaseLock();
    }
  }

  /**
   * Sugerencias de destino para la fusión: {claseIdOrigen: claseIdPropio} para
   * los grupos del archivo que YA están vinculados (por procedencia) a un grupo
   * mío —o que SON un grupo mío que vuelve—. Permite preseleccionar el destino
   * al «recibir de vuelta». `origenClases` = mapa {claseIdEmisor: idCanónico}
   * (el d.origen.c del archivo); sin él (archivos antiguos) no hay sugerencias.
   */
  function sugerencias_(ss, origenClases) {
    var sync = leerSync_(ss), porOrC = sync.porOrigen.c || {};
    var mias = {};
    Clases.listar_(ss).forEach(function (c) { if (!c.archivado) mias[c.claseId] = true; });
    var out = {};
    Object.keys(origenClases || {}).forEach(function (oldClaseId) {
      var canon = String(origenClases[oldClaseId] || oldClaseId);
      if (mias[canon]) { out[oldClaseId] = canon; return; }       // es mi propio grupo (vuelve)
      if (porOrC[canon] && mias[porOrC[canon]]) out[oldClaseId] = porOrC[canon]; // vinculado a uno mío
    });
    return out;
  }

  /** La firma por contenido la calcula Rubricas (único dueño de esa lógica). */
  function firmaRubrica_(nombre, indicadores, niveles, criterios) {
    return Rubricas.firma_(nombre, indicadores, niveles, criterios);
  }

  /** Añade filas al final de una pestaña en una sola escritura. */
  /**
   * Celda de ids de alumnado de una clase (col 14: [id]; col 13 ACS, `claves`: {id: nivel})
   * con los ids del destino (`mapa` viejo→nuevo); quien no viene se queda fuera. '' si nada.
   */
  function idsNuevos_(json, mapa, claves) {
    var v; try { v = json ? JSON.parse(json) : null; } catch (e) { v = null; }
    if (!v || typeof v !== 'object') return '';
    if (claves) {
      var o = {};
      Object.keys(v).forEach(function (id) { if (mapa[id] && v[id]) o[mapa[id]] = v[id]; });
      return Object.keys(o).length ? JSON.stringify(o) : '';
    }
    var l = (Array.isArray(v) ? v : []).map(function (id) { return mapa[id]; }).filter(Boolean);
    return l.length ? JSON.stringify(l) : '';
  }
  function anexar_(ss, nombre, filas) {
    if (!filas.length) return;
    var sh = ss.getSheetByName(nombre);
    sh.getRange(Datos.filaFinal_(sh, filas.length), 1, filas.length, filas[0].length).setValues(filas.map(sinFormulas_));
  }

  /** Clave de un criterio propio (FP): curso||area||codigo. */
  function claveMapaPropio_(r) {
    return String(r[0]).trim() + '||' + String(r[1]).trim() + '||' + String(r[4]).trim();
  }

  /**
   * Añade los criterios propios (FP) del archivo que el receptor AÚN no tenga
   * (aditivo; sus definiciones propias mandan). Lo comparten importar_ y
   * fusionar_.
   */
  function anexarMapaPropioNuevo_(ss, dMapaPropio) {
    var codMios = {};
    filas_(ss, HOJAS.MAPA_PROPIO).forEach(function (r) { codMios[claveMapaPropio_(r)] = 1; });
    var filasMP = (dMapaPropio || []).filter(function (r) {
      return r[0] && r[4] && !codMios[claveMapaPropio_(r)];
    });
    if (filasMP.length) anexar_(ss, HOJAS.MAPA_PROPIO, filasMP);
  }

  return { exportar_: exportar_, importar_: importar_, fusionar_: fusionar_,
    sugerencias_: sugerencias_,
    // Procedencia, también para Traer de Séneca (SenecaTraer.gs).
    leerSync_: leerSync_, vincular_: guardarSync_ };
})();
