/**
 * Traer de Séneca (FLAGS.senecaTraer): importa en Evaluanda lo que la extensión
 * lee del cuaderno de Séneca (una «lectura»). La extensión manda los datos en
 * bruto; aquí se convierten a un TRASPASO y se reutiliza Traspaso:
 *  - aditivo: nunca borra ni pisa (las notas solo rellenan celdas vacías);
 *  - sin duplicados al repetir: cada entidad guarda su id canónico «sx:…» en
 *    _traspasoSync (procedencia), así la segunda vez se reencuentra.
 *
 * Lectura (v1), un JSON por envío de la extensión:
 *   { tipo: 'evaluanda-seneca', v: 1, leido: ISO,
 *     cuadernos: [{ grupo: '1º ESO A', materia: 'Lengua Castellana y Literatura',
 *       alumnos: ['Apellidos, Nombre', …],
 *       evaluaciones: [{ nombre: '1ª Evaluación', notaEval: { iAlumno: 1-10 },
 *         actividades: [{ id, nombre, categoria: 'UD.01', fecha: 'aaaa-mm-dd',
 *           criterios: ['LCL.1.1'], notas: { iAlumno: { código: nota } } }] }] }] }
 * El servidor recibe UN cuaderno por llamada (el cliente guarda la lectura).
 * Una lectura de solo GRUPOS (sin notas) trae, en vez de cuadernos:
 *   grupos: [{ curso: '4º de Educ.Prima.', grupo: '4ºB', materias: ['LCL', 'MAT'], alumnos: [...] }]
 */

/**
 * Cómo encaja un cuaderno en una clase: `destino` evalId, '' (clase nueva) o null
 * (la sugerida). `cursoArea` ({curso, area}, opcional): el de la clase nueva.
 */
function senecaCotejar(cuaderno, destino, cursoArea) {
  exigirSenecaTraer_();
  return SenecaTraer.cotejar_(abrirCuaderno_(), cuaderno, destino, cursoArea);
}

/**
 * Importa un cuaderno. `opciones` = { destino: evalId|'', curso, area (clase nueva),
 * alumnos: { iAlumno: alumnoId | '+' (añadir) | '-' (no traer) }, soloGrupo: el grupo
 * con su alumnado, sin clase (destino '' y sin área) }.
 */
function senecaImportarCuaderno(cuaderno, opciones) {
  exigirSenecaTraer_();
  SenecaTraer.nuevoLote_();
  return SenecaTraer.importar_(abrirCuaderno_(), cuaderno, opciones || {});
}

/**
 * Traer grupos de Séneca (sin notas): cómo encaja cada grupo. `grupos` =
 * [{ curso, grupo, materias: ['LCL', …], alumnos: ['Apellidos, Nombre', …] }].
 * Se crean después con senecaImportarCuaderno (un cuaderno sin evaluaciones por
 * materia, o con `soloGrupo` si no se quiere ninguna clase).
 */
function senecaGruposCotejar(grupos) {
  exigirSenecaTraer_();
  return SenecaTraer.gruposCotejar_(abrirCuaderno_(), grupos);
}

/**
 * Varias importaciones seguidas en una sola llamada (crear grupos de Séneca: una por
 * clase, o el grupo solo). `lista` = [{ cu, op }] → [{ res } | { error }]: un fallo
 * no para a las demás.
 */
function senecaImportarVarios(lista) {
  exigirSenecaTraer_();
  var ss = abrirCuaderno_();
  var sinGrupo = {}; // grupos cuyo «grupo entero» falló: sus clases de una parte no van solas
  SenecaTraer.nuevoLote_();
  return (lista || []).slice(0, 120).map(function (x) {
    var op = (x && x.op) || {}, g = String((x && x.cu && x.cu.grupo) || '');
    if (sinGrupo[g] && !op.soloGrupo) return { error: 'No se pudo crear el grupo ' + g + '.' };
    try { return { res: SenecaTraer.importar_(ss, x && x.cu, op) }; }
    catch (e) { if (op.soloGrupo) sinGrupo[g] = 1; return { error: e.message }; }
  });
}

/**
 * Clave del profe para la extensión (se crea la primera vez). Va en cada pedido y en cada envío; la
 * extensión solo entrega lo leído a la página que la tenga: otra web que imite a Evaluanda no la sabe.
 */
function senecaClave_() {
  var k = propUsuario_('senecaClave');
  if (k) return k;
  try {
    return conLockUsuario_(function () { // dos pestañas a la vez la primera vez: la misma clave para las dos
      k = PropertiesService.getUserProperties().getProperty('senecaClave') || Utilities.getUuid();
      ponerPropUsuario_('senecaClave', k);
      return k;
    });
  } catch (e) { return ''; } // se creará en la siguiente carga
}

function exigirSenecaTraer_() {
  if (!flagsDe_(Session.getActiveUser().getEmail()).senecaTraer) throw new Error('Traer de Séneca aún no está disponible.');
}

var SenecaTraer = (function () {

  var MAX_ALUMNOS = 300, MAX_ACTS = 600;

  function txt_(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 200); }
  /** Comparar textos: sin tildes, signos ni mayúsculas. */
  function norm_(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }
  /** Nombre comparable con las palabras ordenadas («Pérez López, Ana» = «Ana Perez Lopez»). */
  function claveNombre_(s) { return norm_(s).split(' ').sort().join(' '); }
  /** Nota numérica de Séneca («7,5») o null. */
  function num_(v) {
    if (v === '' || v == null) return null;
    var n = Number(String(v).replace(',', '.'));
    return isFinite(n) ? n : null;
  }
  /** Periodo de NotasEval de una evaluación de Séneca ('1', '2', 'O') o ''. */
  function periodo_(nombre) {
    var s = norm_(nombre);
    return /^1/.test(s) ? '1' : /^2/.test(s) ? '2' : /^3|ordinaria|final/.test(s) ? 'O' : '';
  }

  /** Cuaderno validado y acotado (lo que llega del cliente no se da por bueno). */
  function limpiar_(cu) {
    if (!cu || typeof cu !== 'object') throw new Error('Faltan los datos de Séneca.');
    var grupo = txt_(cu.grupo, 80), materia = txt_(cu.materia, 120);
    if (!grupo) throw new Error('El cuaderno de Séneca no dice su grupo.');
    var alumnos = (cu.alumnos || []).slice(0, MAX_ALUMNOS).map(function (n) { return txt_(n, 120); });
    var nActs = 0;
    var evals = (cu.evaluaciones || []).map(function (ev) {
      return {
        nombre: txt_(ev && ev.nombre, 40), notaEval: (ev && ev.notaEval) || {},
        actividades: ((ev && ev.actividades) || []).filter(function (a) {
          return a && txt_(a.nombre) && nActs++ < MAX_ACTS;
        }).map(function (a) {
          return { id: txt_(a.id, 60) || txt_(a.nombre), nombre: txt_(a.nombre, 100),
            categoria: txt_(a.categoria, 80) || 'Séneca', fecha: txt_(a.fecha, 10),
            criterios: (a.criterios || []).map(function (c) { return txt_(c, 40); }).filter(Boolean),
            notas: a.notas || {} };
        })
      };
    });
    return { grupo: grupo, materia: materia, curso: txt_(cu.curso, 80), alumnos: alumnos, evaluaciones: evals,
      kG: norm_(grupo), kV: norm_(grupo), kM: norm_(materia) };
  }

  /**
   * Clave de los vínculos del cuaderno (`kV`): su grupo y, si con ese nombre ya hay vínculos de otro
   * curso académico (el 3ºA del año pasado), también el curso activo: cada curso conserva los suyos.
   */
  function conCurso_(ss, sync, cu) {
    var c = sync.porOrigen.c || {}, e = sync.porOrigen.e || {}, deE = function (k) {
      return Object.keys(e).filter(function (o) { return o.indexOf('sx:e:' + k + '|') === 0; });
    };
    var propio = cu.kG + '@' + Cursos.activo_(), suyo = c['sx:c:' + cu.kG], otras = deE(cu.kG);
    if (c['sx:c:' + propio] || deE(propio).length) cu.kV = propio;
    else if (suyo || otras.length) {
      if (!sync.deOtroCurso) {
        sync.deOtroCurso = {};
        Clases.listar_(ss).forEach(function (x) { if (!deEsteCurso_(x)) sync.deOtroCurso[x.claseId] = 1; });
        Evaluaciones.listar_(ss).forEach(function (x) { if (!deEsteCurso_(x)) sync.deOtroCurso[x.evalId] = 1; });
      }
      if (suyo ? sync.deOtroCurso[suyo] : otras.some(function (o) { return sync.deOtroCurso[e[o]]; })) cu.kV = propio;
    }
    return cu;
  }

  // Ids canónicos (procedencia) de lo que viene de Séneca. El alumnado y el grupo
  // van por GRUPO (Lengua y Matemáticas del mismo grupo comparten alumnado).
  function canonC_(cu) { return 'sx:c:' + cu.kV; }
  function canonE_(cu) { return 'sx:e:' + cu.kV + '|' + cu.kM; }
  function canonU_(cu, cat) { return 'sx:u:' + cu.kV + '|' + cu.kM + '|' + norm_(cat); }
  function canonAct_(cu, a) { return 'sx:act:' + cu.kV + '|' + cu.kM + '|' + a.id; }
  function canonA_(cu, nombre) { return 'sx:a:' + cu.kV + '|' + claveNombre_(nombre); }

  /** Todos los códigos de criterio que usa el cuaderno. */
  function codigos_(cu) {
    var s = {};
    cu.evaluaciones.forEach(function (ev) {
      ev.actividades.forEach(function (a) { a.criterios.forEach(function (c) { s[c] = 1; }); });
    });
    return Object.keys(s);
  }

  /** Criterios de la actividad que están en el currículo de destino (sin currículo, todos). */
  function critsValidos_(a, valido, hayCurr) {
    return a.criterios.filter(function (c) { return !hayCurr || valido[c]; });
  }

  /** Códigos del currículo de curso + área ({} si el área no tiene: entonces no se filtra). */
  function codigosCurriculo_(curso, area, propias) {
    var s = {};
    if (curso && area) Curriculo.criteriosDe(curso, area, propias).forEach(function (c) { s[c.codigo] = 1; });
    return s;
  }

  /**
   * Curso y área del currículo que mejor encajan con el cuaderno: los que
   * contienen más de sus códigos; a igualdad, el curso del nombre del grupo
   * («1º ESO A» → 1º ESO) y el área que se llama como la materia.
   */
  /** ¿`mat` es la sigla de Séneca del área `area` (ya normalizadas)? «lcl» = Lengua Castellana y Literatura, «mat» = Matemáticas. */
  function siglaDe_(area, mat) {
    var ws = area.split(' ').filter(function (w) { return w.length > 2; });
    if (!ws.length || !/^[a-z]{2,6}$/.test(mat)) return false;
    var ini = ws.map(function (w) { return w[0]; }).join('');
    return ini.indexOf(mat) === 0 || mat.indexOf(ini) === 0 && ini.length > 1 || mat === ws[0].slice(0, mat.length);
  }
  function detectarArea_(cu, propias) {
    var cods = codigos_(cu), dig = (/\d/.exec(cu.grupo) || [''])[0], mat = norm_(cu.materia), etapa = etapa_(cu);
    var mejor = null;
    Curriculo.listarAreasCursos(propias).forEach(function (p) {
      var set = cods.length ? codigosCurriculo_(p.curso, p.area, propias) : {};
      var aciertos = cods.filter(function (c) { return set[c]; }).length;
      var c = norm_(p.curso), a = norm_(p.area);
      var bonus = (dig && c.indexOf(dig) === 0 ? 2 : 0) + (etapa && c.indexOf(etapa) >= 0 ? 1 : 0) +
        (a === mat || siglaDe_(a, mat) ? 3 : mat && (mat.indexOf(a) >= 0 || a.indexOf(mat) >= 0) ? 1 : 0);
      var punt = aciertos * 10 + bonus;
      if ((aciertos || bonus >= 4) && (!mejor || punt > mejor.punt)) mejor = { curso: p.curso, area: p.area, punt: punt };
    });
    return mejor ? { curso: mejor.curso, area: mejor.area } : { curso: '', area: '' };
  }

  /** La etapa, del grupo o del curso de Séneca («4º de Educ.Prima.», «1º de E.S.O.»). */
  function etapa_(cu) {
    var e = norm_(cu.grupo) + ' ' + norm_(cu.curso).replace(/\be s o\b/, 'eso');
    return /eso|secundaria/.test(e) ? 'eso' : /primaria|prim/.test(e) ? 'primaria' : /infantil/.test(e) ? 'infantil' : /bach/.test(e) ? 'bachillerato' : '';
  }

  /**
   * Curso de Evaluanda de un grupo sin materia reconocible: por su número y etapa
   * («1º de E.S.O.» → «1º ESO»); si Séneca da varios cursos («1º de E.S.O. 2º de E.S.O.»), Mixto.
   */
  function cursoGrupo_(cu, propias) {
    var digs = {}, etapa = etapa_(cu);
    ((cu.curso || cu.grupo).match(/\d+/g) || []).forEach(function (d) { digs[d] = 1; });
    var ds = Object.keys(digs);
    if (ds.length > 1) return 'Mixto';
    if (!ds.length || !etapa) return '';
    var c = Curriculo.listarAreasCursos(propias).map(function (p) { return p.curso; }).filter(function (x) {
      var n = norm_(x);
      return (/\d+/.exec(n) || [''])[0] === ds[0] && n.indexOf(etapa) >= 0;
    })[0];
    return c || '';
  }

  /** ¿Es del curso académico activo? (grupos y clases de `listar_`) */
  function deEsteCurso_(x) { return !x.cursoAcademico || x.cursoAcademico === Cursos.activo_(); }
  /** ¿Cuenta para traer? Ni archivado ni de otro curso: el 3ºA del año pasado no es el de este, aunque siga sin archivar. */
  function vivo_(x) { return !x.archivado && !x.grupoArchivado && deEsteCurso_(x); }

  /**
   * De las clases `vivas`, la del área `area` cuyo alumnado incluye al de la lista (`nombres`; se
   * admite alguna diferencia): una optativa con alumnado de varios grupos, cuyo grupo no se llama
   * como el de Séneca. `rosters`: memoria de grupos ya leídos ({claseId: {clave de nombre: 1}}).
   */
  function claseConAlumnado_(ss, vivas, det, nombres, rosters) {
    if (!det.area || !nombres.length) return null;
    var mejor = null;
    vivas.forEach(function (e) {
      if (norm_(e.area) !== norm_(det.area) || (e.curso !== det.curso && e.curso !== 'Mixto')) return;
      var r = rosters[e.claseId];
      if (!r) {
        r = rosters[e.claseId] = {};
        Clases.obtener_(ss, e.claseId).alumnos.forEach(function (a) { (r[claveNombre_(a.nombre)] || (r[claveNombre_(a.nombre)] = [])).push(a.id); });
      }
      var n = nombres.filter(function (x) {
        return (r[claveNombre_(x)] || []).some(function (id) { return !e.alumnado || e.alumnado.indexOf(id) >= 0; });
      }).length / nombres.length;
      if (n >= 0.8 && (!mejor || n > mejor.n)) mejor = { e: e, n: n };
    });
    return mejor && mejor.e;
  }

  /** Clase propia (evaluación) que corresponde al cuaderno: la vinculada, la del mismo grupo y área o la que tiene a su alumnado. */
  function sugerirDestino_(ss, evals, sync, cu, det) {
    var area = det.area, vivas = evals.filter(function (e) { return e.claseId && vivo_(e); });
    var vinc = (sync.porOrigen.e || {})[canonE_(cu)];
    var porVinc = vivas.filter(function (e) { return e.evalId === vinc; })[0];
    if (porVinc) return porVinc;
    return vivas.filter(function (e) {
      return norm_(e.claseNombre) === cu.kG && area && norm_(e.area) === norm_(area);
    })[0] || claseConAlumnado_(ss, vivas, det, cu.alumnos, {});
  }

  /** Parecido entre dos nombres (palabras en común), de 0 a 1. */
  function parecido_(a, b) {
    var x = claveNombre_(a).split(' '), y = claveNombre_(b).split(' '), sy = {}, comunes = 0;
    y.forEach(function (w) { sy[w] = 1; });
    x.forEach(function (w) { if (w && sy[w]) comunes++; });
    return comunes / Math.max(x.length, y.length, 1);
  }

  /**
   * Empareja el alumnado de Séneca con el de la clase: por vínculo guardado,
   * por nombre (única coincidencia) y, si no, propone el más parecido.
   * Devuelve [{ i, nombre, alumnoId|null, sug|null }].
   */
  function emparejar_(cu, roster, sync) {
    var porOr = sync.porOrigen.a || {}, ids = {}, porClave = {}, usados = {};
    roster.forEach(function (a) {
      ids[a.id] = 1;
      var k = claveNombre_(a.nombre);
      (porClave[k] || (porClave[k] = [])).push(a.id);
    });
    var out = cu.alumnos.map(function (nombre, i) {
      var v = porOr[canonA_(cu, nombre)], c = porClave[claveNombre_(nombre)] || [];
      var id = v && ids[v] ? v : c.length === 1 ? c[0] : null;
      if (id && usados[id]) id = null;
      if (id) usados[id] = 1;
      return { i: i, nombre: nombre, alumnoId: id, sug: null };
    });
    out.forEach(function (x) {
      if (x.alumnoId) return;
      var mejor = null;
      roster.forEach(function (a) {
        if (usados[a.id]) return;
        var p = parecido_(x.nombre, a.nombre);
        if (p >= 0.5 && (!mejor || p > mejor.p)) mejor = { id: a.id, p: p };
      });
      if (mejor) x.sug = mejor.id;
    });
    return out;
  }

  /** Actividades del cuaderno que ya se trajeron a la clase destino. */
  function yaTraidas_(ss, cu, evalId, sync) {
    if (!evalId) return {};
    var porOr = sync.porOrigen.act || {}, ids = {}, out = {};
    var porU = Actividades.idsPorUnidad_(ss);
    Unidades.listar_(ss, evalId).forEach(function (u) {
      (porU[u.unidadId] || []).forEach(function (id) { ids[id] = 1; });
    });
    cu.evaluaciones.forEach(function (ev) {
      ev.actividades.forEach(function (a) { if (ids[porOr[canonAct_(cu, a)]]) out[a.id] = 1; });
    });
    return out;
  }

  /** Recuentos de lo que entraría y lo que se queda fuera (criterios que no están en el currículo). */
  function recuento_(cu, valido, ya) {
    var hayCurr = Object.keys(valido).length > 0, fuera = {};
    var r = { actividades: 0, ya: 0, notas: 0, notasEval: 0, sinCriterio: 0, noNum: 0 };
    cu.evaluaciones.forEach(function (ev) {
      Object.keys(ev.notaEval).forEach(function (i) { if (num_(ev.notaEval[i]) != null) r.notasEval++; });
      ev.actividades.forEach(function (a) {
        if (ya[a.id]) { r.ya++; return; }
        var crits = critsValidos_(a, valido, hayCurr);
        a.criterios.forEach(function (c) { if (crits.indexOf(c) < 0) fuera[c] = 1; });
        if (!crits.length) { r.sinCriterio++; return; }
        r.actividades++;
        Object.keys(a.notas).forEach(function (i) {
          var n = a.notas[i] || {};
          crits.forEach(function (c) {
            if (n[c] == null || n[c] === '') return;
            if (num_(n[c]) == null) r.noNum++; else r.notas++;
          });
        });
      });
    });
    r.fuera = Object.keys(fuera).sort();
    return r;
  }

  function cotejar_(ss, cuaderno, destino, cursoArea) {
    var sync = Traspaso.leerSync_(ss), cu = conCurso_(ss, sync, limpiar_(cuaderno)), propias = MapaPropio.filas_(ss);
    var evals = Evaluaciones.listar_(ss);
    var ev = null, det = null;
    if (destino) ev = evals.filter(function (e) { return e.evalId === destino; })[0] || null;
    else if (destino == null) { det = detectarArea_(cu, propias); ev = sugerirDestino_(ss, evals, sync, cu, det); }
    if (!det) det = cursoArea && cursoArea.curso ? { curso: txt_(cursoArea.curso, 60), area: txt_(cursoArea.area, 200) }
      : ev ? { curso: '', area: '' } : detectarArea_(cu, propias);
    var out = { destino: ev ? ev.evalId : '', curso: det.curso, area: det.area, alumnos: null, roster: [] };
    if (ev) {
      var clase = Clases.obtener_(ss, ev.claseId);
      out.curso = clase.curso; out.area = ev.area;
      out.roster = clase.alumnos.map(function (a) { return { id: a.id, nombre: a.nombre }; });
      out.alumnos = emparejar_(cu, out.roster, sync);
    } else {
      out.alumnos = cu.alumnos.map(function (n, i) { return { i: i, nombre: n, alumnoId: null, sug: null }; });
    }
    out.recuento = recuento_(cu, codigosCurriculo_(out.curso, out.area, propias),
      yaTraidas_(ss, cu, out.destino, sync));
    out.unidades = unidadesDe_(cu);
    return out;
  }

  /** Categorías del cuaderno con su nº de actividades (para la revisión). */
  function unidadesDe_(cu) {
    var orden = [], n = {};
    cu.evaluaciones.forEach(function (ev) {
      ev.actividades.forEach(function (a) {
        if (!n[a.categoria]) { n[a.categoria] = 0; orden.push(a.categoria); }
        n[a.categoria]++;
      });
    });
    return orden.map(function (c) { return { nombre: c, actividades: n[c] }; });
  }

  /**
   * Traspaso sintético con el cuaderno: un grupo, una clase, una unidad por
   * categoría, sus actividades (solo con criterios del currículo de destino) y
   * las notas. `alumnosIn` = índices del alumnado que entra; `canonA` = id
   * canónico de cada uno (el de su pareja en la clase, si la tiene).
   */
  function traspaso_(cu, p) {
    var d = { tipo: 'traspaso', clases: [], evaluaciones: [], unidades: [], actividades: [], notas: [],
      rubricas: [], mapaPropio: [], nNotas: 0, origen: { c: { sxc: p.canonC }, e: { sxe: p.canonE }, u: {}, act: {}, a: {} } };
    var hayCurr = Object.keys(p.valido).length > 0;
    d.clases.push({ claseId: 'sxc', nombre: cu.grupo, curso: p.curso, creado: '',
      alumnos: p.alumnosIn.map(function (i) {
        d.origen.a['sxa' + i] = p.canonA[i];
        return { id: 'sxa' + i, nombre: cu.alumnos[i] };
      }), bajas: [], color: '', icono: '', cursoAcademico: '' });
    if (p.area) d.evaluaciones.push(['sxe', 'sxc', p.area, '', '', '', p.area, 0, '']); // sin área: solo el grupo
    var dentro = {}, uPorCat = {}, notasU = {}, nAct = 0;
    p.alumnosIn.forEach(function (i) { dentro[i] = 1; });
    cu.evaluaciones.forEach(function (ev) {
      ev.actividades.forEach(function (a) {
        var crits = critsValidos_(a, p.valido, hayCurr);
        if (!crits.length) return;
        var uid = uPorCat[a.categoria];
        if (!uid) {
          uid = uPorCat[a.categoria] = 'sxu' + d.unidades.length;
          d.unidades.push([uid, 'sxe', a.categoria, d.unidades.length]);
          d.origen.u[uid] = canonU_(cu, a.categoria);
          notasU[uid] = {};
        }
        var aid = 'sxact' + (nAct++), desglose = crits.length > 1, celdas = {};
        // Notas de 0 a 10, como el «Numérico abierto» de Séneca: actividad de 10 ítems.
        d.actividades.push([aid, uid, a.nombre, JSON.stringify(crits), 10, nAct, 'items', desglose ? 1 : '',
          '', '[]', '', '', '', '', '', '', '', '', '', '']);
        d.origen.act[aid] = canonAct_(cu, a);
        Object.keys(a.notas).forEach(function (i) {
          if (!dentro[i]) return;
          var n = a.notas[i] || {}, v = {}, hay = false;
          crits.forEach(function (c) { var x = num_(n[c]); if (x != null) { v[c] = x; hay = true; } });
          if (hay) { celdas['sxa' + i] = desglose ? v : v[crits[0]]; d.nNotas++; }
        });
        notasU[uid][aid] = celdas;
      });
    });
    Object.keys(notasU).forEach(function (uid) { d.notas.push([uid, JSON.stringify(notasU[uid])]); });
    return d;
  }

  /**
   * Canónico de una entidad PROPIA para casarla con Séneca: si aún no tiene
   * procedencia, se apunta la de Séneca (así la próxima vez se reencuentra);
   * si ya la tiene (vino de un traspaso), se usa esa y no se toca.
   */
  /**
   * Grupo nuevo: quien ya está en otro grupo (activo, de este curso) con el mismo nombre es
   * la misma persona (optativas que mezclan grupos): índice del cuaderno → su id. Con dos
   * personas distintas del mismo nombre no se enlaza (se trae como alumno/a nuevo).
   */
  // Nombre (clave) → id en los grupos activos del curso; null = homónimos. Se arma una vez por
  // ejecución (un lote de «Traer grupos» crea varios) y se completa con lo que va entrando.
  var porNombre_ = null;
  /** Al empezar cada importación (o lote): el índice se vuelve a armar con lo que haya. */
  function nuevoLote_() { porNombre_ = null; }
  function apuntarNombre_(k, id) { porNombre_[k] = porNombre_[k] === undefined || porNombre_[k] === id ? id : null; }
  function enlacesOtrosGrupos_(ss, cu, alumnosIn) {
    if (!porNombre_) {
      porNombre_ = {};
      Clases.listar_(ss).forEach(function (c) {
        if (!vivo_(c) || !c.numAlumnos) return;
        Clases.obtener_(ss, c.claseId).alumnos.forEach(function (a) { apuntarNombre_(claveNombre_(a.nombre), a.id); });
      });
    }
    var veces = {}, out = {}, usados = {}; // mismo nombre dos veces en este grupo: tampoco (no comparten un id)
    alumnosIn.forEach(function (i) { var k = claveNombre_(cu.alumnos[i]); veces[k] = (veces[k] || 0) + 1; });
    alumnosIn.forEach(function (i) { var k = claveNombre_(cu.alumnos[i]), id = porNombre_[k]; if (id && veces[k] === 1) { out[i] = id; usados[id] = (usados[id] || 0) + 1; } });
    // Un id con dos nombres (corregido en un grupo) que aquí son dos personas: no se enlaza a ninguna.
    Object.keys(out).forEach(function (i) { if (usados[out[i]] > 1) delete out[i]; });
    return out;
  }
  /**
   * Id de cada alumno/a del cuaderno en el grupo `claseId`: i → id. Primero su vínculo (`canonA`,
   * el que eligiera el docente al emparejar); si no está en el grupo (enlazado con otro grupo, cuyo
   * vínculo es el de allí), por nombre único en el grupo.
   */
  function idsEnGrupo_(ss, cu, alumnosIn, claseId, sync, canonA) {
    var out = {}, roster = claseId ? Clases.obtener_(ss, claseId).alumnos : [], en = {}, porA = sync.porOrigen.a || {};
    roster.forEach(function (a) { en[a.id] = 1; });
    var por = {}; emparejar_(cu, roster, sync).forEach(function (x) { if (x.alumnoId) por[x.i] = x.alumnoId; });
    alumnosIn.forEach(function (i) {
      var v = porA[canonA ? canonA[i] : canonA_(cu, cu.alumnos[i])];
      if (v && en[v]) out[i] = v; else if (por[i]) out[i] = por[i];
    });
    var vistos = {}; // nunca el mismo id para dos del cuaderno
    alumnosIn.forEach(function (i) { if (out[i] && vistos[out[i]]) delete out[i]; else if (out[i]) vistos[out[i]] = 1; });
    if (porNombre_) alumnosIn.forEach(function (i) { if (out[i]) apuntarNombre_(claveNombre_(cu.alumnos[i]), out[i]); });
    return out;
  }

  function canonPropio_(sync, ups, tipo, localId, canonSx) {
    var ya = (sync.porLocal[tipo] || {})[localId];
    if (ya) return ya;
    ups.push({ localId: localId, origenId: canonSx, tipo: tipo });
    return canonSx;
  }

  /**
   * Una clase con alumnado de varios grupos de Séneca (la misma optativa en 3ºA y en 3ºB): su
   * propio grupo, con los ids que cada cual tiene en el suyo (que ya debe estar traído), vinculada
   * al cuaderno de cada grupo. `op.junta` = [{ grupo, alumnos: ['Apellidos, Nombre', …] }].
   */
  function importarJunta_(ss, cuaderno, op) {
    var base = limpiar_(cuaderno), sync = Traspaso.leerSync_(ss), porE = sync.porOrigen.e || {};
    var vivos = {}; Clases.listar_(ss).forEach(function (c) { if (vivo_(c)) vivos[c.claseId] = 1; });
    var partes = (op.junta || []).slice(0, 20).map(function (p) {
      return conCurso_(ss, sync, limpiar_({ grupo: p && p.grupo, curso: cuaderno.curso, materia: base.materia, alumnos: p && p.alumnos }));
    });
    if (partes.length < 2) throw new Error('Hacen falta al menos dos grupos.');
    // Ya creada (se repite tras un corte): la misma clase para todos.
    var ya = porE[canonE_(partes[0])];
    if (ya && partes.every(function (p) { return porE[canonE_(p)] === ya; }) &&
      Evaluaciones.listar_(ss).some(function (e) { return e.evalId === ya && vivo_(e); })) return { evalId: ya, clasesCreadas: 0 };
    // En dos grupos no hay una misma persona: con el mismo nombre son dos, y en un grupo no caben.
    var de = {};
    partes.forEach(function (p) {
      p.alumnos.forEach(function (n) {
        var k = claveNombre_(n);
        if (de[k]) throw new Error('«' + n + '» está en ' + de[k] + ' y en ' + p.grupo + ', y dos personas con el mismo nombre no caben en un grupo. Elige «Una por grupo».');
        de[k] = p.grupo;
      });
    });
    var origenes = partes.map(function (p) {
      var todos = p.alumnos.map(function (n, i) { return i; }), claseId = (sync.porOrigen.c || {})[canonC_(p)];
      if (!claseId || !vivos[claseId]) throw new Error('Antes hay que crear el grupo ' + p.grupo + '.');
      var ids = idsEnGrupo_(ss, p, todos, claseId, sync);
      if (todos.some(function (i) { return !ids[i]; })) { // alguien nuevo desde que se trajo el grupo: entra también en él
        importar_(ss, { grupo: p.grupo, curso: p.curso, alumnos: p.alumnos }, { destino: '', curso: op.curso, soloGrupo: true });
        ids = idsEnGrupo_(ss, p, todos, claseId, Traspaso.leerSync_(ss));
      }
      var falta = todos.filter(function (i) { return !ids[i]; })[0];
      if (falta != null) throw new Error('No se encuentra a «' + p.alumnos[falta] + '» en ' + p.grupo + '.');
      return { claseId: claseId, ids: todos.map(function (i) { return ids[i]; }) };
    });
    var ev = conLockUsuario_(function () {
      return Evaluaciones.crearVarios_(ss, { area: txt_(op.area, 200), grupo: base.grupo, origenes: origenes });
    }, 'La clase');
    Traspaso.vincular_(ss, partes.map(function (p) { return { localId: ev.evalId, origenId: canonE_(p), tipo: 'e' }; }));
    return { evalId: ev.evalId, clasesCreadas: 1 };
  }

  /**
   * Canónico del grupo de una clase de destino: el que ya tenga o el del cuaderno, salvo que ese
   * sea otro grupo suyo de este curso o el de destino tenga alumnado de otros grupos de Séneca (un
   * cuaderno de 3ºA que va a la optativa no convierte a esta en 3ºA, aunque 3ºA ya no esté).
   */
  function canonDestino_(ss, sync, cu, clase) {
    var claseId = clase.claseId, ya = (sync.porLocal.c || {})[claseId], canon = canonC_(cu), vinc = (sync.porOrigen.c || {})[canon];
    if (ya) return ya;
    var otro = Clases.listar_(ss).some(function (c) { return c.claseId !== claseId && vivo_(c) && (c.claseId === vinc || norm_(c.nombre) === cu.kG); });
    var porA = sync.porLocal.a || {}, mezcla = norm_(clase.nombre) !== cu.kG && clase.alumnos.some(function (a) {
      return /^sx:a:/.test(porA[a.id] || '') && porA[a.id].indexOf('sx:a:' + cu.kV + '|') !== 0;
    });
    return otro || mezcla ? claseId : canon; // su propio id: sin vínculo
  }

  function importar_(ss, cuaderno, op) {
    if (op.junta) return importarJunta_(ss, cuaderno, op);
    var sync = Traspaso.leerSync_(ss), cu = conCurso_(ss, sync, limpiar_(cuaderno)), propias = MapaPropio.filas_(ss);
    // Solo el alumnado de una clase ya traída de parte del grupo (optativa…): sin importar nada.
    if (op.recortar) {
      var evR = Evaluaciones.listar_(ss).filter(function (e) { return e.evalId === txt_(op.recortar, 40); })[0];
      if (!evR || !evR.claseId) throw new Error('No se encontró la clase.');
      var idsR = idsEnGrupo_(ss, cu, cu.alumnos.map(function (n, i) { return i; }), evR.claseId, sync);
      Evaluaciones.guardarAlumnado_(ss, evR.evalId, cu.alumnos.map(function (n, i) { return idsR[i]; }).filter(Boolean), 'fijo');
      return { evalId: txt_(op.recortar, 40), alumnadoAjustado: true };
    }
    var ups = [], canonA = {}, alumnosIn = [], destino = null, claseDestino = null, idsNuevos = {};
    var elecc = op.alumnos || {};
    if (op.destino) {
      destino = Evaluaciones.listar_(ss).filter(function (e) { return e.evalId === op.destino; })[0];
      if (!destino || !destino.claseId) throw new Error('No se encontró la clase de destino.');
    }
    var curso, area;
    if (destino) {
      claseDestino = Clases.obtener_(ss, destino.claseId);
      curso = claseDestino.curso; area = destino.area;
      var auto = emparejar_(cu, claseDestino.alumnos, sync), enClase = {}, sinId = [];
      claseDestino.alumnos.forEach(function (a) { enClase[a.id] = 1; });
      auto.forEach(function (x) {
        var e = elecc[x.i], id = e === '-' || e === '+' ? null : (e && enClase[e] ? e : x.alumnoId);
        if (e === '-') return;
        alumnosIn.push(x.i);
        canonA[x.i] = id ? canonPropio_(sync, ups, 'a', id, canonA_(cu, x.nombre)) : canonA_(cu, x.nombre);
        if (!id) sinId.push(x.i);
      });
      // Quien se añade y ya está en otro grupo entra con su id (la misma persona en los dos).
      var enlD = sinId.length ? enlacesOtrosGrupos_(ss, cu, sinId) : {};
      Object.keys(enlD).forEach(function (i) {
        if (enClase[enlD[i]]) return;
        canonA[i] = canonPropio_(sync, ups, 'a', enlD[i], canonA[i]); idsNuevos[canonA[i]] = enlD[i];
      });
    } else {
      curso = txt_(op.curso, 60); area = txt_(op.area, 200);
      if (!curso || (!area && !op.soloGrupo)) throw new Error('Elige el curso y el área de la clase nueva.');
      if (op.soloGrupo) { area = ''; cu.evaluaciones = []; } // solo el grupo: nada que cuelgue de una clase
      cu.alumnos.forEach(function (n, i) {
        if (elecc[i] === '-') return;
        alumnosIn.push(i); canonA[i] = canonA_(cu, n);
      });
    }
    // Clase nueva en un grupo ya traído de Séneca (p. ej. otra materia): se fusiona en él.
    var grupoSx = destino ? null : (sync.porOrigen.c || {})[canonC_(cu)];
    if (grupoSx && !Clases.listar_(ss).some(function (c) { return c.claseId === grupoSx && vivo_(c); })) grupoSx = null;
    // Grupo nuevo: quien ya está en otro grupo entra con su id (su canónico, el que ya tenga).
    var fijos = {}, enlazados = 0;
    if (!destino && !grupoSx) {
      var enl = enlacesOtrosGrupos_(ss, cu, alumnosIn);
      Object.keys(enl).forEach(function (i) { canonA[i] = canonPropio_(sync, ups, 'a', enl[i], canonA[i]); fijos['sxa' + i] = enl[i]; enlazados++; }); // 'sxa' + i: su id en el archivo (traspaso_)
    }
    var p = { curso: curso, area: area, valido: codigosCurriculo_(curso, area, propias),
      alumnosIn: alumnosIn, canonA: canonA, canonC: destino ? canonDestino_(ss, sync, cu, claseDestino) : canonC_(cu), canonE: canonE_(cu) };
    if (destino) {
      p.canonE = canonPropio_(sync, ups, 'e', destino.evalId, canonE_(cu));
      // Ya vinculada a otro cuaderno de Séneca (la optativa en otro grupo): también a este.
      if (p.canonE !== canonE_(cu) && /^sx:/.test(p.canonE)) ups.push({ localId: destino.evalId, origenId: canonE_(cu), tipo: 'e' });
    }
    var d = traspaso_(cu, p);
    Traspaso.vincular_(ss, ups);
    var res;
    if (destino || grupoSx) {
      res = Traspaso.fusionar_(ss, d, { sxc: destino ? destino.claseId : grupoSx }, { ids: idsNuevos });
    } else {
      var r = Traspaso.importar_(ss, d, [], fijos);
      res = { clasesCreadas: r.clases, unidadesCreadas: r.unidades, actividadesCreadas: r.actividades,
        alumnosAnadidos: alumnosIn.length - enlazados, alumnosEnlazados: enlazados, notasAnadidas: d.nNotas };
    }
    var tras = Traspaso.leerSync_(ss); // con los vínculos que acaba de apuntar la importación
    res.evalId = destino ? destino.evalId : ((tras.porOrigen.e || {})[p.canonE] || '');
    // Id final de cada uno en el grupo (por vínculo o, si no lo tiene propio —enlazado con otro grupo—, por nombre).
    var porA = tras.porOrigen.a || {}, claseG = destino ? destino.claseId : grupoSx || (tras.porOrigen.c || {})[p.canonC];
    var idDe = idsEnGrupo_(ss, cu, alumnosIn, claseG, tras, canonA);
    alumnosIn.forEach(function (i) { if (!idDe[i]) idDe[i] = porA[canonA[i]] || canonA[i]; });
    res.notasEval = notasEval_(ss, cu, tras, res.evalId, alumnosIn, idDe, !destino);
    // Materia con solo parte del grupo (optativa, desdoble, ámbito…): la clase, con solo los suyos.
    // Solo en una clase creada ahora (una ya existente —por vínculo o por área— no se recorta);
    // `op.parte` (Traer grupos): su lista tal cual, aunque hoy sea todo el grupo.
    var ids = alumnosIn.map(function (i) { return idDe[i]; });
    if (!destino && res.evalId && !op.soloGrupo && res.clasesCreadas) Evaluaciones.guardarAlumnado_(ss, res.evalId, ids, op.parte ? 'fijo' : 'siParte');
    // Clase de destino con alumnado propio: quien entra con el cuaderno, también en ella (no solo en el grupo).
    if (destino && destino.alumnado) Evaluaciones.guardarAlumnado_(ss, destino.evalId, destino.alumnado.concat(ids));
    return res;
  }

  /**
   * Nota de evaluación de Séneca → NotasEval de la clase: solo la de quien no
   * tenga ya una. En una clase nueva, cada evaluación cuenta con sus unidades.
   */
  function notasEval_(ss, cu, sync, evalId, alumnosIn, idDe, nueva) {
    if (!evalId) return 0;
    var ya = NotasEval.leer_(ss, evalId), n = 0;
    cu.evaluaciones.forEach(function (ev) {
      var per = periodo_(ev.nombre);
      if (!per) return;
      var previas = (ya[per] && ya[per].n) || {}, cambios = { n: {} };
      alumnosIn.forEach(function (i) {
        var v = num_(ev.notaEval[i]), al = idDe[i];
        if (v == null || previas[al] != null) return;
        cambios.n[al] = v; n++;
      });
      // Sus unidades, salvo que la evaluación ya cuente con todas (u: null).
      if (nueva && !(ya[per] && !ya[per].u)) {
        var previasU = (ya[per] && ya[per].u) || [], us = {};
        ev.actividades.forEach(function (a) {
          var u = (sync.porOrigen.u || {})[canonU_(cu, a.categoria)];
          if (u && previasU.indexOf(u) < 0) us[u] = 1;
        });
        if (Object.keys(us).length) cambios.u = previasU.concat(Object.keys(us));
      }
      if (Object.keys(cambios.n).length || cambios.u) NotasEval.guardar_(ss, evalId, per, cambios);
    });
    return n;
  }

  /**
   * Cada grupo de Séneca frente a los de Evaluanda: 'nuevo', 'traido' (ya vino de
   * Séneca: se le pueden añadir las clases que falten) o 'existe' (uno propio con
   * ese nombre: no se toca). Con el curso y, por materia, el área que mejor encajan.
   */
  function gruposCotejar_(ss, grupos) {
    var sync = Traspaso.leerSync_(ss), propias = MapaPropio.filas_(ss);
    var clases = Clases.listar_(ss).filter(vivo_), rosters = {};
    var vivas = Evaluaciones.listar_(ss).filter(function (e) { return e.claseId && vivo_(e); });
    return (grupos || []).filter(function (g) { return g && txt_(g.grupo); }).slice(0, 80).map(function (g) {
      var base = conCurso_(ss, sync, limpiar_({ grupo: g && g.grupo, curso: g && g.curso, materia: '', alumnos: g && g.alumnos }));
      var vinc = (sync.porOrigen.c || {})[canonC_(base)];
      var cl = clases.filter(function (c) { return c.claseId === vinc; })[0] || null;
      var mismo = !cl && clases.some(function (c) { return norm_(c.nombre) === base.kG; });
      var vistas = {};
      var mats = ((g && g.materias) || []).map(function (m) { return txt_(m, 120); }).filter(function (m) {
        return m && !vistas[m] && (vistas[m] = 1);
      }).slice(0, 20).map(function (m) {
        var cu = limpiar_({ grupo: base.grupo, curso: base.curso, materia: m }), det = detectarArea_(cu, propias);
        cu.kV = base.kV;
        var vincE = (sync.porOrigen.e || {})[canonE_(cu)];
        var ya = !!cl && vivas.some(function (e) {
          return e.claseId === cl.claseId && (e.evalId === vincE || !!det.area && norm_(e.area) === norm_(det.area));
        });
        // Una optativa con alumnado de varios grupos: su clase está en su propio grupo.
        if (!ya) ya = vivas.some(function (e) { return e.evalId === vincE; }) ||
          !!(g.listas && Array.isArray(g.listas[m]) && claseConAlumnado_(ss, vivas, det, g.listas[m].map(function (n) { return txt_(n, 120); }), rosters));
        // Con solo parte del grupo (`listas` de la extensión): cuántos. Si su clase (la vinculada:
        // por área podría ser otra) ya está pero con todo el grupo, `recortar` la deja con los suyos.
        var parte = g.listas && Array.isArray(g.listas[m]) ? g.listas[m].length : 0;
        var suya = parte && cl && vivas.filter(function (e) { return e.claseId === cl.claseId && e.evalId === vincE && !e.alumnado; })[0];
        return { materia: m, curso: det.curso, area: det.area, ya: ya, parte: parte, recortar: suya ? suya.evalId : '' };
      });
      // Varios cursos en Séneca: Mixto, aunque una materia se reconozca por el primer número del grupo.
      var cg = cursoGrupo_(base, propias);
      var curso = cl ? cl.curso : cg === 'Mixto' ? cg : (mats.filter(function (m) { return m.curso; })[0] || {}).curso || cg;
      return { grupo: base.grupo, alumnos: base.alumnos.length, estado: cl ? 'traido' : mismo ? 'existe' : 'nuevo',
        claseId: cl ? cl.claseId : '', curso: curso || '', materias: mats };
    });
  }

  return { cotejar_: cotejar_, importar_: importar_, gruposCotejar_: gruposCotejar_, nuevoLote_: nuevoLote_ };
})();
