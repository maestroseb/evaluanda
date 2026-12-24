/**
 * Fase 4 — Resumen global de una clase (evaluación).
 *
 * Agrega todas las unidades COMO SÉNECA:
 *   - nota de cada criterio en cada unidad = media de las actividades de ese
 *     criterio en la unidad (ítems/nºítems*10);
 *   - nota global de un criterio = media de TODAS sus actividades evaluadas en
 *     las unidades elegidas (no la media de sus notas de unidad: así cada
 *     actividad pesa igual, como en el cuaderno de Séneca);
 *   - nota de cada unidad (orientativa) = media de sus notas de criterio;
 *   - nota final = media de las competencias, cada una media de sus criterios
 *     (agregadoPonderado_; en FP, con los pesos del centro).
 */

function getResumen(evalId, unidadIds) {
  return lecturaPerezosa_(hojasLectura_(false, [HOJAS.MAPA_PROPIO, HOJAS.RUBRICAS, HOJAS.NOTAS_EVAL]), function (ss) {
    return resumenCompleto_(ss, evalId, unidadIds);
  }, function (V) { return unidadesDeClases_(V, [evalId]); }, ['getResumen', evalId, unidadIds || null]);
}

/** El Resumen y las notas de evaluación ya puestas (Séneca), como lo recibe el cliente. */
function resumenCompleto_(ss, evalId, unidadIds) {
  var r = Resumen.calcular_(ss, evalId, unidadIds);
  r.notasEval = NotasEval.leer_(ss, evalId);
  return r;
}

var Resumen = (function () {

  function calcular_(ss, evalId, unidadIds) {
    var ev = Evaluaciones.obtener_(ss, evalId);
    // Alumnado con la ACS de esta clase aplicada (nivel de referencia por área).
    var alumnos = Evaluaciones.alumnosConAcs_(ev);
    // Todas las unidades (para el selector) y las que entran en las medias: si
    // se recibe una selección, se filtra a esas; si queda vacía o no llega, van
    // todas. TODO el cálculo posterior usa `unidades` (las seleccionadas).
    var unidadesTodas = Unidades.listar_(ss, evalId);
    var unidades = unidadesTodas;
    if (unidadIds && unidadIds.length) {
      var sel = {};
      unidadIds.forEach(function (id) { sel[id] = true; });
      var filtradas = unidadesTodas.filter(function (u) { return sel[u.unidadId]; });
      if (filtradas.length) unidades = filtradas;
    }

    // Área SIN criterios (Religión, ATEDU, adultos…): la nota de unidad es la
    // media PONDERADA de las actividades (por su peso) y la final la media de
    // las unidades. No hay criterios ni RA; el cálculo va por su rama propia.
    if (ev.sinCriterios) {
      return calcularSinCriterios_(ss, ev, unidadesTodas, unidades, alumnos);
    }

    var propias = MapaPropio.filas_(ss);
    // Evaluación por nivel de alumno: Mixto, o grupo normal con alumnado con nivel
    // propio (ACS). Los criterios abarcan los niveles efectivos y a cada alumno/a
    // se le aplican SOLO los de su nivel efectivo (al.nivel o, si no, el del grupo).
    var esMixto = Curriculo.esMixto(ev.curso);
    var porNivel = esMixto || (alumnos || []).some(function (a) { return a.nivel; });
    var nivelesGrupo = porNivel ? Curriculo.nivelesEfectivos(alumnos, ev.curso) : null;
    var criteriosInfo = {}, cursoDeCod = {};
    var lista = Curriculo.criteriosDe(ev.curso, ev.area, propias, nivelesGrupo);
    var areaDeCod = {}; // clase globalizada: código -> área (para la nota por área)
    lista.forEach(function (c) {
      if (c.area) areaDeCod[c.codigo] = c.area;
      criteriosInfo[c.codigo] = { texto: c.texto, descripcion: c.descripcion, curso: c.curso, area: c.area };
      cursoDeCod[c.codigo] = c.curso || '';
    });
    var raTextos = {}; // RA -> su texto, el de «Criterios propios»
    var pesos = pesosCriterios_(lista, propias, ev, raTextos);

    var du = datosUnidades_(ss, unidades);
    var actsPorUnidad = du.actsPorUnidad, rubricas = du.rubricas;
    var items = du.items; // map[actividadId][alumnoId] = conseguidos

    // Estructuras de salida.
    var critGlobal = {};   // alId -> {cod -> nota}
    var unidadNota = {};    // alId -> {unidadId -> nota}
    var finalNota = {};     // alId -> nota
    var critsUsados = {};   // set de criterios evaluados en alguna unidad

    // ¿El criterio es del nivel efectivo del alumno/a? (null = no hay niveles).
    var aplica = porNivel ? function (cod, al) {
      return critAplicaAlumno_(cod, al, cursoDeCod, ev.curso, esMixto);
    } : null;

    // Acumulador: alId -> cod -> [notas de TODAS sus actividades (y carpetas)]
    var acumCrit = {};
    alumnos.forEach(function (al) {
      acumCrit[al.id] = {}; unidadNota[al.id] = {};
    });

    unidades.forEach(function (u) {
      var acts = actsPorUnidad[u.unidadId] || [];
      // Carpetas-instrumento (con criterios): sus columnas no cuentan sueltas;
      // el valor de la carpeta (según su forma de cálculo) entra como UNA
      // evidencia en sus criterios.
      var cps = carpetasInstr_(u);
      alumnos.forEach(function (al) {
        var porCrit = {}; // cod -> [notas de actividad en esta unidad]
        // A un alumno/a solo le cuentan los criterios de su nivel efectivo.
        var suma = function (cod, n) {
          if (n == null || (aplica && !aplica(cod, al))) return;
          // Evaluación por criterios: todas las actividades pesan igual (lo
          // fija la normativa). El peso solo aplica a las áreas sin criterios.
          (porCrit[cod] || (porCrit[cod] = [])).push(n);
        };
        var enCarpeta = {}; // carpeta -> [{n, tope, w}] de sus columnas
        acts.forEach(function (a) {
          if (a.carpeta && cps[a.carpeta]) {
            var nc = notaActAlumno_(items, rubricas, a, al, aplica);
            if (nc != null) (enCarpeta[a.carpeta] || (enCarpeta[a.carpeta] = [])).push(regCarpeta_(a, nc));
            return;
          }
          // Por criterio: con desglose cada criterio recibe SU valor; sin él,
          // todos comparten la misma nota de la actividad.
          a.criterios.forEach(function (cod) { suma(cod, notaActividad_(items, rubricas, a, al.id, cod)); });
        });
        Object.keys(enCarpeta).forEach(function (k) {
          var m = agregarNotas_(cps[k].calc || 'media', enCarpeta[k], true);
          cps[k].criterios.forEach(function (cod) { suma(cod, m); });
        });
        var notasCritUnidad = [];
        Object.keys(porCrit).forEach(function (cod) {
          critsUsados[cod] = true;
          notasCritUnidad.push(media_(porCrit[cod]));
          var acum = acumCrit[al.id][cod] || (acumCrit[al.id][cod] = []);
          acum.push.apply(acum, porCrit[cod]);
        });
        if (notasCritUnidad.length) unidadNota[al.id][u.unidadId] = media_(notasCritUnidad);
      });
    });

    // Global por criterio, nota por RA (si hay criterios propios con RA) y
    // nota final (ponderada; sin pesos equivale exactamente a la media simple).
    var raNota = {}, finalAcum = {}, areaNota = {};
    var areasEv = Curriculo.areas(ev.area);
    if (areasEv.length < 2) areasEv = [];
    var todosCods = Object.keys(criteriosInfo);
    alumnos.forEach(function (al) {
      critGlobal[al.id] = {};
      Object.keys(acumCrit[al.id]).forEach(function (cod) {
        critGlobal[al.id][cod] = media_(acumCrit[al.id][cod]);
      });
      var agg = agregadoPonderado_(critGlobal[al.id], pesos);
      finalNota[al.id] = agg.final;
      // Clase globalizada: además de la final, una nota por área (con sus criterios).
      if (areasEv.length) {
        var porArea = {}; // un solo recorrido de sus criterios, repartidos por área
        Object.keys(critGlobal[al.id]).forEach(function (cod) {
          var a = areaDeCod[cod];
          if (a) (porArea[a] || (porArea[a] = {}))[cod] = critGlobal[al.id][cod];
        });
        areaNota[al.id] = {};
        Object.keys(porArea).forEach(function (a) {
          var n = agregadoPonderado_(porArea[a], pesos).final;
          if (n != null) areaNota[al.id][a] = n;
        });
      }
      if (Object.keys(agg.ras).length) raNota[al.id] = agg.ras;
      // «Nota acumulada»: los criterios del área AÚN no evaluados cuentan 0
      // (la otra verdad: lo asegurado hoy si el resto siguiera en blanco).
      // Por nivel: solo los criterios del nivel efectivo del propio alumno/a.
      var codsAl = porNivel
        ? todosCods.filter(function (cod) { return critAplicaAlumno_(cod, al, cursoDeCod, ev.curso, esMixto); })
        : todosCods;
      finalAcum[al.id] = agregadoPonderado_(
        notasAcumuladas_(critGlobal[al.id], codsAl), pesos).final;
    });

    // RA presentes entre los criterios evaluados (para las columnas del resumen).
    var rasUsados = {};
    Object.keys(critsUsados).forEach(function (cod) {
      if (pesos[cod] && pesos[cod].ra) rasUsados[pesos[cod].ra] = true;
    });
    // TODOS los RA del área (para el toggle «mostrar no evaluados» y el informe).
    var rasTodosObj = {};
    Object.keys(pesos).forEach(function (cod) {
      if (pesos[cod] && pesos[cod].ra) rasTodosObj[pesos[cod].ra] = true;
    });

    // Detalle actividad-por-actividad (para la tabla y las estadísticas del informe).
    var det = detalleActividades_(actsPorUnidad, items, rubricas, unidades, alumnos, true, aplica);

    return {
      ras: Object.keys(rasUsados).sort(cmpCodigo_),
      rasTodos: Object.keys(rasTodosObj).sort(cmpCodigo_),
      raNota: raNota, raTextos: raTextos,
      area: ev.area, curso: ev.curso, color: ev.color || '',
      areas: areasEv, areaNota: areaNota, // clase globalizada ([] en una normal)
      porNivel: porNivel, // evaluación por nivel de alumno (Mixto o ACS)
      claseNombre: ev.clase.nombre,
      alumnos: alumnos,
      unidades: unidades.map(function (u) { return { unidadId: u.unidadId, nombre: u.nombre, orden: u.orden }; }),
      unidadesTodas: unidadesTodas.map(function (u) { return { unidadId: u.unidadId, nombre: u.nombre, orden: u.orden }; }),
      criterios: Object.keys(critsUsados).sort(cmpCodigo_),
      criteriosTodos: todosCods.slice().sort(cmpCodigo_),
      criteriosInfo: criteriosInfo,
      pesos: pesos,
      unidadNota: unidadNota,
      critGlobal: critGlobal,
      final: finalNota,
      finalAcum: finalAcum,
      actividades: det.actividades,
      notasAct: det.notasAct, saberesInfo: det.saberesInfo,
      seguimiento: seguimiento_(actsPorUnidad, items, unidades, alumnos, false),
      sinCriterios: false
    };
  }

  /**
   * Resumen de una clase SIN criterios: la nota de cada unidad es la media
   * ponderada (por peso de actividad) de las notas de sus actividades, y la nota
   * final es la media de las notas de unidad. No hay criterios, RA ni acumulada.
   * Devuelve la MISMA forma que calcular_ (con criterios/ras vacíos) para que la
   * interfaz del resumen la pinte sin ramas especiales.
   */
  function calcularSinCriterios_(ss, ev, unidadesTodas, unidades, alumnos) {
    var du = datosUnidades_(ss, unidades);
    var actsPorUnidad = du.actsPorUnidad, rubricas = du.rubricas;
    var items = du.items; // map[actividadId][alumnoId] = valor

    var unidadNota = {}, finalNota = {};
    alumnos.forEach(function (al) { unidadNota[al.id] = {}; });

    unidades.forEach(function (u) {
      var acts = actsPorUnidad[u.unidadId] || [];
      alumnos.forEach(function (al) {
        var pares = [];
        acts.forEach(function (a) {
          var n = notaActividadSin_(items, rubricas, a, al.id);
          if (n == null) return;
          pares.push({ n: n, w: pesoAct_(a) });
        });
        var nu = mediaPon_(pares);
        if (nu != null) unidadNota[al.id][u.unidadId] = nu;
      });
    });

    alumnos.forEach(function (al) {
      var arr = [];
      unidades.forEach(function (u) {
        var nu = unidadNota[al.id][u.unidadId];
        if (nu != null) arr.push(nu);
      });
      finalNota[al.id] = media_(arr);
    });

    var det = detalleActividades_(actsPorUnidad, items, rubricas, unidades, alumnos);

    return {
      ras: [], rasTodos: [], raNota: {},
      area: ev.area, curso: ev.curso, color: ev.color || '',
      claseNombre: ev.clase.nombre,
      alumnos: alumnos,
      unidades: unidades.map(function (u) { return { unidadId: u.unidadId, nombre: u.nombre, orden: u.orden }; }),
      unidadesTodas: unidadesTodas.map(function (u) { return { unidadId: u.unidadId, nombre: u.nombre, orden: u.orden }; }),
      criterios: [], criteriosTodos: [], criteriosInfo: {}, pesos: {},
      unidadNota: unidadNota,
      critGlobal: {},
      final: finalNota,
      finalAcum: null,
      actividades: det.actividades,
      notasAct: det.notasAct, saberesInfo: det.saberesInfo,
      seguimiento: seguimiento_(actsPorUnidad, items, unidades, alumnos, true),
      sinCriterios: true
    };
  }

  // --- helpers ---
  /**
   * Lo que leen ambos cálculos, acotado a las unidades SELECCIONADAS: sus
   * actividades (una lectura de _actividades), sus notas —descifrando solo esas
   * unidades; antes se descifraban las observaciones de TODO el cuaderno— y las
   * rúbricas que usan sus columnas, en una sola lectura del banco (antes, dos
   * lecturas por rúbrica, y de las rúbricas de cualquier clase).
   */
  function datosUnidades_(ss, unidades) {
    var sel = {};
    unidades.forEach(function (u) { sel[u.unidadId] = true; });
    var actsPorUnidad = Actividades.porUnidad_(ss);
    var notasPorUnidad = Notas.todas_(ss, sel);
    var idsRub = {};
    unidades.forEach(function (u) {
      (actsPorUnidad[u.unidadId] || []).forEach(function (a) {
        if (a.tipo === 'rubrica' && a.rubricaId) idsRub[a.rubricaId] = true;
      });
    });
    var rubricas = {};
    try { rubricas = Rubricas.porIds_(ss, idsRub); }
    catch (e) { Logger.log('Resumen: rúbricas no disponibles: ' + e); }
    // Notas de las unidades seleccionadas: map[actividadId][alumnoId] = valor.
    var items = {};
    unidades.forEach(function (u) {
      var blob = notasPorUnidad[u.unidadId] || {};
      Object.keys(blob).forEach(function (actId) { items[actId] = blob[actId]; });
    });
    return { actsPorUnidad: actsPorUnidad, items: items, rubricas: rubricas };
  }

  /** Peso de una actividad para las medias (vacío o no numérico = 1; >= 0). */
  function pesoAct_(a) {
    var p = a && a.peso;
    if (p === '' || p == null) return 1;
    p = Number(p);
    return (isNaN(p) || p < 0) ? 1 : p;
  }

  /** Media ponderada de una lista [{n, w}]; ignora pesos 0. null si no hay peso. */
  function mediaPon_(pares) {
    var sum = 0, sumW = 0;
    (pares || []).forEach(function (p) { sum += p.n * p.w; sumW += p.w; });
    return sumW > 0 ? sum / sumW : null;
  }

  /**
   * Nota global 0-10 de una actividad (sin criterios): igual que notaActividad_
   * pero para la rúbrica usa SIEMPRE la nota global (ignora el mapa por
   * indicador, que no aplica sin criterios).
   */
  function notaActividadSin_(items, rubricas, act, alId) {
    if ((act.tipo || 'items') === 'rubrica') {
      var def = rubricas && rubricas[act.rubricaId];
      var fila = items[act.actividadId];
      var v = fila && fila[alId] != null ? fila[alId] : null;
      if (!def || v == null || typeof v !== 'object') return null;
      return notaRub_(def, v, null);
    }
    return notaActividad_(items, rubricas, act, alId, null);
  }

  /**
   * Nota global 0-10 de una actividad para un alumno/a (espejo de notaActividad
   * del cliente). Con desglose por criterio, media de las notas de sus criterios
   * —con niveles (aplica), solo los del nivel del alumno/a—; si no (y siempre en
   * rúbricas), la nota única de la actividad.
   */
  function notaActAlumno_(items, rubricas, act, al, aplica) {
    if (act.desglose && (act.tipo || 'items') !== 'rubrica' && (act.criterios || []).length) {
      var arr = [];
      act.criterios.forEach(function (cod) {
        if (aplica && !aplica(cod, al)) return;
        var n = notaActividad_(items, rubricas, act, al.id, cod);
        if (n != null) arr.push(n);
      });
      return media_(arr);
    }
    return notaActividadSin_(items, rubricas, act, al.id);
  }

  /** Sin repetidos, en su orden. */
  function unicos_(l) { return l.filter(function (x, i) { return l.indexOf(x) === i; }); }

  /**
   * Detalle actividad-por-actividad para el informe individual: metadatos de las
   * actividades de las unidades SELECCIONADAS (agrupadas por unidad, en orden) y
   * la matriz de notas por alumno/a (solo las no nulas). Reutiliza las lecturas
   * ya hechas por el resumen, así que su coste es marginal. Las observaciones
   * (tipo «texto») no son evaluables y se omiten.
   */
  function detalleActividades_(actsPorUnidad, items, rubricas, unidades, alumnos, conCarpetas, aplica) {
    var actividades = {}, notasAct = {};
    unidades.forEach(function (u) {
      var acts = (actsPorUnidad[u.unidadId] || []).slice().sort(function (a, b) {
        return (Number(a.orden) || 0) - (Number(b.orden) || 0);
      });
      var lista = [], cps = conCarpetas ? carpetasInstr_(u) : {}, vistas = {};
      acts.forEach(function (a) {
        // Carpeta-instrumento (solo con criterios): UNA fila, en el sitio de su
        // primera columna, con sus criterios y el valor de la carpeta, cuyas columnas no
        // salen sueltas (no cuentan por separado).
        var cp = a.carpeta && cps[a.carpeta];
        if (cp) {
          if (vistas[cp.id]) return;
          vistas[cp.id] = 1;
          var id = 'cp:' + u.unidadId + ':' + cp.id;
          var miembros = acts.filter(function (x) { return x.carpeta === cp.id; });
          lista.push({ actId: id, nombre: cp.nombre, tipo: 'carpeta', criterios: cp.criterios,
            saberes: unicos_([].concat.apply([], miembros.map(function (x) { return x.saberes || []; }))) });
          alumnos.forEach(function (al) {
            var regs = [];
            miembros.forEach(function (x) {
              var n = notaActAlumno_(items, rubricas, x, al, aplica);
              if (n != null) regs.push(regCarpeta_(x, n));
            });
            var m = agregarNotas_(cp.calc || 'media', regs, true);
            if (m != null) (notasAct[al.id] || (notasAct[al.id] = {}))[id] = m;
          });
          return;
        }
        if (a.tipo === 'texto' || a.tipo === 'calculo') return; // no evaluables
        lista.push({ actId: a.actividadId, nombre: a.nombre, tipo: a.tipo || 'items',
          criterios: a.criterios || [], saberes: a.saberes || [] });
        alumnos.forEach(function (al) {
          var n = notaActAlumno_(items, rubricas, a, al, aplica);
          if (n == null) return;
          (notasAct[al.id] || (notasAct[al.id] = {}))[a.actividadId] = n;
        });
      });
      if (lista.length) actividades[u.unidadId] = lista;
    });
    // Textos de los saberes básicos marcados (el JSON de saberes solo se lee si hay alguno).
    var sabs = unicos_([].concat.apply([], Object.keys(actividades).map(function (u) {
      return [].concat.apply([], actividades[u].map(function (x) { return x.saberes || []; }));
    })));
    return { actividades: actividades, notasAct: notasAct, saberesInfo: sabs.length ? Curriculo.infoSaberes(sabs) : {} };
  }
  /** Una columna de carpeta para agregarNotas_: nota, puntos máx. y peso
   *  (topePuntos_ y pesoDe_ en cliente.html). */
  function regCarpeta_(a, n) {
    var t = a.tipo || 'items';
    var tope = t === 'check' ? 1 : ((t === 'items' || t === 'contador') && a.numItems > 0 ? a.numItems : 10);
    return { n: n, tope: tope, w: pesoAct_(a) };
  }
  /**
   * Agrega notas (0-10) según una operación (espejo EXACTO de cliente.html). `regs`:
   * [{ n: nota, tope: puntos máx. (topePuntos_), w: peso }]. «suma» da los puntos
   * sin pasar a nota, salvo con `conNota` (entonces, como «puntos»: nota /10).
   */
  function agregarNotas_(op, regs, conNota) {
    if (!regs.length) return null;
    var pts = 0, max = 0, sw = 0, swn = 0, ns = regs.map(function (r) { return r.n; });
    regs.forEach(function (r) { pts += r.n / 10 * r.tope; max += r.tope; sw += r.w; swn += r.n * r.w; });
    switch (op) {
      case 'media': return ns.reduce(function (a, b) { return a + b; }, 0) / ns.length;
      case 'max': return Math.max.apply(null, ns);
      case 'min': return Math.min.apply(null, ns);
      case 'ponderada': return sw > 0 ? swn / sw : null;
      case 'suma': if (!conNota) return pts; // y si no, como «puntos»
      default: return max > 0 ? pts / max * 10 : null;
    }
  }
  /** Carpetas-instrumento (con criterios) de una unidad: id → carpeta. */
  /**
   * «Seguimiento» del informe (tareas, faltas, material…): columnas INFORMATIVAS
   * (no cuentan para la nota) con FECHA que se marcan con opciones (check o una
   * escala). Las agrupa y pinta el cliente (por carpeta o por escala); aquí solo
   * se eligen y se leen sus valores. Sin columnas así, null (nada que mostrar).
   * {cols: [{id, u, f, n, t, cp, esc}], vals: {alumnoId: {actividadId: valor}}}.
   */
  var TIPOS_SEGUIMIENTO_ = { check: 1, escala: 1, escalaInf: 1, escalaBRM: 1, personal: 1 };
  function seguimiento_(actsPorUnidad, items, unidades, alumnos, sinCriterios) {
    var cols = [], vals = {};
    unidades.forEach(function (u) {
      var cps = carpetasInstr_(u), nomCp = {};
      (u.carpetas || []).forEach(function (c) { nomCp[c.id] = c.nombre; });
      (actsPorUnidad[u.unidadId] || []).forEach(function (a) {
        if (!TIPOS_SEGUIMIENTO_[a.tipo] || !a.fecha) return;
        var informativa = sinCriterios ? pesoAct_(a) === 0 : !(a.criterios || []).length && !(a.carpeta && cps[a.carpeta]);
        if (!informativa) return;
        cols.push({ id: a.actividadId, u: u.unidadId, f: a.fecha, n: a.nombre, t: a.tipo,
          cp: (a.carpeta && nomCp[a.carpeta]) || '', esc: a.tipo === 'personal' ? a.escala : null });
        var m = items[a.actividadId] || {};
        alumnos.forEach(function (al) {
          var v = m[al.id];
          if (typeof v === 'number') (vals[al.id] || (vals[al.id] = {}))[a.actividadId] = v;
        });
      });
    });
    return cols.length ? { cols: cols, vals: vals } : null;
  }

  function carpetasInstr_(u) {
    var cps = {};
    (u.carpetas || []).forEach(function (c) { if (c.criterios && c.criterios.length) cps[c.id] = c; });
    return cps;
  }
  /** Nivel efectivo de un alumno/a: su nivel propio o, si no, el del grupo (salvo
   * Mixto, donde el "curso" del grupo no es un nivel real). */
  function nivelEfectivo_(al, curso, esMixto) {
    return String((al && al.nivel) || (esMixto ? '' : curso) || '').trim();
  }
  /**
   * ¿Este criterio aplica a este alumno/a? Sí cuando el nivel del criterio (su
   * curso de origen) coincide con el nivel EFECTIVO del alumno/a. Si el criterio
   * no tiene curso conocido (p. ej. propios sin nivel), no se oculta nunca
   * (fallback seguro: mejor mostrar de más que perder una nota).
   */
  function critAplicaAlumno_(cod, al, cursoDeCod, curso, esMixto) {
    var c = cursoDeCod[cod];
    if (!c) return true;
    return nivelEfectivo_(al, curso, esMixto) === c;
  }

  // Equivalencias 0-10 de las escalas (espejo del catálogo TIPOS_ACT del
  // cliente; el blob guarda el Nº DE NIVEL, desde 1).
  var NOTAS_ESCALA = {
    escala:    [2.5, 5, 6, 7.5, 9.5],  // IN, SU, BI, NT, SB
    escalaInf: [2, 4, 6, 8, 10],       // POC, REG, ADE, BUE, EXC (rúbrica /5)
    escalaBRM: [0, 5, 10]              // M, R, B
  };

  /**
   * Nota 0-10 de una actividad según su tipo (espejo del cliente). Con
   * desglose por criterio, `cod` selecciona el valor de ESE criterio dentro
   * del objeto {codigo: valor}.
   */
  function notaActividad_(items, rubricas, act, alId, cod) {
    var fila = items[act.actividadId];
    var v = fila && fila[alId] != null ? fila[alId] : null;
    // Rúbrica: el valor es la selección {indice: nivel}; se calcula /10 con la
    // definición de la rúbrica (global o por indicador según rubMap).
    if ((act.tipo || 'items') === 'rubrica') {
      var def = rubricas && rubricas[act.rubricaId];
      if (!def || v == null || typeof v !== 'object') return null;
      return notaRubricaCrit_(def, act, v, cod);
    }
    // Desglose: el valor es un objeto {codigo: valor}; sin desglose, un objeto
    // sería un resto de un cambio de configuración y no puntúa.
    if (v != null && typeof v === 'object') {
      v = (act.desglose && cod != null && v[cod] != null) ? v[cod] : null;
    }
    if (v == null) return null;
    // Cadenas = observaciones (o restos de un cambio de tipo): nunca puntúan.
    if (typeof v === 'string') return null;
    switch (act.tipo || 'items') {
      case 'nota':  return Math.max(0, Math.min(10, v));
      case 'check': return v ? 10 : 0;
      case 'texto': return null; // observación: nunca puntúa
      case 'escala': case 'escalaInf': case 'escalaBRM':
        var eq = NOTAS_ESCALA[act.tipo][Math.round(v) - 1];
        return eq == null ? null : eq;
      case 'personal': // escala del profe: nota del nivel (null = nivel informativo)
        var niv = act.escala && act.escala.niveles[Math.round(v) - 1];
        return niv && niv.nota != null ? niv.nota : null;
      default: // items y contador con máximo: proporción sobre numItems
        if (!(act.numItems > 0)) return null;
        return Math.max(0, Math.min(10, v / act.numItems * 10));
    }
  }
  // --- rúbrica: trasvase de la selección {indice: nivel} a nota /10 (espejo del cliente) ---
  function rubMax_(def) {
    var m = 0;
    (def.niveles || []).forEach(function (n) { var v = Number(n.valor) || 0; if (v > m) m = v; });
    return m;
  }
  function notaRub_(def, picks, filtro) {
    var maxP = rubMax_(def);
    if (!(maxP > 0)) return null;
    var niveles = def.niveles || [], sumW = 0, sum = 0;
    (def.indicadores || []).forEach(function (ind, i) {
      if (filtro && !filtro(i)) return;
      var lvl = picks[i];
      if (lvl == null) return;
      var niv = niveles[Math.round(lvl) - 1];
      if (!niv) return;
      var w = Number(ind.peso) || 0;
      sum += (Number(niv.valor) || 0) / maxP * w;
      sumW += w;
    });
    return sumW > 0 ? (sum / sumW) * 10 : null;
  }
  function notaRubricaCrit_(def, act, picks, cod) {
    var mapa = act.rubMap || [];
    if (mapa.length) return notaRub_(def, picks, function (i) { return (mapa[i] || '') === cod; });
    return notaRub_(def, picks, null);
  }

  /**
   * Pesos de agregación de cada criterio: su competencia (RA en FP; Competencia
   * Específica en Primaria, ESO, Infantil…) y, en FP, los pesos del centro
   * (pesoRA / pesoCriterio del mapa propio). La nota de cada competencia es la
   * media de sus criterios y la final, la media de las competencias —igual que
   * calcula Séneca—. Un criterio sin competencia queda suelto. De paso, apunta en
   * `raTextos` (opcional) el texto de cada RA.
   */
  function pesosCriterios_(lista, propias, ev, raTextos) {
    var esMixto = Curriculo.esMixto(ev.curso), pesos = {};
    lista.forEach(function (c) { pesos[c.codigo] = { ra: c.competencia || '', pRA: '', pCr: '' }; });
    propias.forEach(function (f) {
      var enArea = Curriculo.areas(ev.area).indexOf(f.area) >= 0;
      var coincide = esMixto ? enArea : (f.curso === ev.curso && enArea);
      if (coincide && f.codigo && pesos[f.codigo]) {
        pesos[f.codigo].pRA = f.pesoRA;
        pesos[f.codigo].pCr = f.pesoCriterio;
        if (raTextos && f.raTexto && !raTextos[f.competencia]) raTextos[f.competencia] = f.raTexto;
      }
    });
    return pesos;
  }

  /**
   * Agrega las notas globales de criterio a nota final (y por RA), con pesos
   * opcionales. `notas` = {cod: nota}; `pesos` = {cod: {ra, pRA, pCr}} (solo
   * criterios propios; puede estar vacío).
   *
   * - Cada criterio pertenece al RA de su fila propia; sin RA, es su propio
   *   grupo con peso 1 → con `pesos` vacío el resultado es EXACTAMENTE la
   *   media simple de siempre (mismo número, mismo redondeo).
   * - Nota de RA = media de sus criterios ponderada por pesoCriterio (defecto 1).
   * - Nota final = media de los grupos ponderada por pesoRA (defecto 1). Los RA
   *   sin nota aún no cuentan (se renormaliza sobre lo evaluado).
   */
  function agregadoPonderado_(notas, pesos) {
    var grupos = {}; // clave -> {ra, pRA, sum, sumW}
    Object.keys(notas).forEach(function (cod) {
      var n = notas[cod];
      if (n == null) return;
      var p = pesos[cod] || {};
      var clave = p.ra ? 'ra:' + p.ra : 'cod:' + cod;
      var g = grupos[clave] || (grupos[clave] = { ra: p.ra || '', pRA: null, sum: 0, sumW: 0 });
      var w = (p.pCr === '' || p.pCr == null) ? 1 : Number(p.pCr);
      if (!(w > 0)) w = 1;
      g.sum += n * w; g.sumW += w;
      // Peso del RA: el primero definido entre sus criterios (todas las filas
      // del RA deberían llevar el mismo).
      if (g.pRA == null && p.pRA !== '' && p.pRA != null) g.pRA = Number(p.pRA);
    });
    var ras = {}, sum = 0, sumW = 0;
    Object.keys(grupos).forEach(function (clave) {
      var g = grupos[clave];
      if (!g.sumW) return;
      var nota = g.sum / g.sumW;
      if (g.ra) ras[g.ra] = nota;
      var w = (g.pRA == null || !(g.pRA > 0)) ? 1 : g.pRA;
      sum += nota * w; sumW += w;
    });
    return { final: sumW ? sum / sumW : null, ras: ras };
  }

  /**
   * Notas para la «acumulada»: las evaluadas tal cual y el resto de criterios
   * del área a 0. Sin criterios evaluados no hay acumulada (todo null).
   */
  function notasAcumuladas_(notas, todosCods) {
    var alguna = Object.keys(notas).some(function (c) { return notas[c] != null; });
    if (!alguna) return {};
    var out = {};
    todosCods.forEach(function (cod) { out[cod] = notas[cod] != null ? notas[cod] : 0; });
    // Criterios evaluados que ya no estén en el mapa (borrados): cuentan igual.
    Object.keys(notas).forEach(function (cod) {
      if (notas[cod] != null && out[cod] == null) out[cod] = notas[cod];
    });
    return out;
  }

  function media_(arr) {
    if (!arr || !arr.length) return null;
    var s = arr.reduce(function (a, b) { return a + b; }, 0);
    return s / arr.length;
  }
  function cmpCodigo_(a, b) {
    var pa = a.split('.'), pb = b.split('.');
    for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
      var na = parseInt(pa[i], 10), nb = parseInt(pb[i], 10);
      if (isNaN(na) || isNaN(nb)) {
        if ((pa[i] || '') !== (pb[i] || '')) return (pa[i] || '') < (pb[i] || '') ? -1 : 1;
      } else if (na !== nb) return na - nb;
    }
    return 0;
  }

  return { calcular_: calcular_ };
})();
