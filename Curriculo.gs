/**
 * Acceso de SOLO LECTURA al Mapa Curricular central.
 *
 * Fuente: JSON públicos (Instancia.mapas(): los de la CCAA de la instalación
 * o sus MAPA_URLS propias; uno por etapa, se fusionan al cargar), arrays de
 * objetos { curso, area, competencia, codigo, texto, areaRef? }. Al ser URLs
 * públicas no requieren permisos de Drive. Sin URLs (CCAA sin mapa publicado)
 * el mapa central queda vacío y cada profe importa sus criterios (MapaPropio).
 *
 * La hoja de cálculo (CONFIG.MAPA_CURRICULAR_ID) solo la lee el Exportador
 * (desdeHoja) para regenerar los JSON. Admite dos formatos (detectados solos):
 *  A) Largo: curso | area | competencia | criterio_codigo | criterio_texto
 *  B) "Mapa Curricular Primaria": tablas de áreas + criterios apiladas, donde
 *     el área se resuelve uniendo MATERIA con la tabla de áreas.
 */
var Curriculo = (function () {

  /** Normaliza una celda a texto recortado. */
  function txt_(v) { return String(v == null ? '' : v).trim(); }

  // ---------- caché (troceada: CacheService limita ~100 KB por valor) ----------
  // La clave depende de la fuente: si cambias de URLs, la caché se invalida.
  function urlsMapa_() { return Instancia.mapas(); }
  // VERSION_DATOS: súbela al publicar cambios en los JSON (mapa, saberes, contenidos) para
  // que se vean al desplegar, sin esperar a que caduque la caché ni ejecutar refrescarMapa.
  var VERSION_DATOS = 7;
  function claveMapa_() { return 'mapa_v' + VERSION_DATOS + '_' + urlsMapa_().join('|'); }
  function claveAreas_() { return claveMapa_() + '_areas'; }
  function claveSaberes_(url) { return 'sab_v' + VERSION_DATOS + '_' + url; }
  var CACHE_SEG = 90000;

  function getCache_(clave) {
    var cache = CacheService.getScriptCache();
    var n = cache.get(clave + '_n');
    if (!n) return null;
    n = Number(n);
    var claves = [];
    for (var i = 0; i < n; i++) claves.push(clave + '_' + i);
    var trozos = cache.getAll(claves);
    var s = '';
    for (var j = 0; j < n; j++) {
      var t = trozos[clave + '_' + j];
      if (t == null) return null;
      s += t;
    }
    try { return JSON.parse(s); } catch (e) { return null; }
  }

  function putCache_(clave, datos) {
    var cache = CacheService.getScriptCache();
    var s = JSON.stringify(datos);
    var obj = {}, n = 0;
    for (var i = 0; i < s.length; i += CACHE_SEG) {
      obj[clave + '_' + n] = s.substring(i, i + CACHE_SEG);
      n++;
    }
    obj[clave + '_n'] = String(n);
    // Sello de los datos curriculares: cambia con cada recarga del mapa o los
    // saberes; entra en la clave de los memos del servidor (claveMemoLectura_).
    obj[SELLO_] = selloMemo_ = String(Date.now());
    try { cache.putAll(obj, 21600); } catch (e) { /* sin caché si no cabe */ }
  }
  var SELLO_ = 'cur_sello', selloMemo_ = null;
  function sello_() {
    if (selloMemo_ === null) { try { selloMemo_ = CacheService.getScriptCache().get(SELLO_) || ''; } catch (e) { selloMemo_ = ''; } }
    return selloMemo_;
  }

  function borrarCache_(clave) {
    var cache = CacheService.getScriptCache();
    var n = Number(cache.get(clave + '_n') || 0);
    var claves = [clave + '_n'];
    for (var i = 0; i < n; i++) claves.push(clave + '_' + i);
    cache.removeAll(claves);
  }

  // ---------- carga ----------
  // Memo por ejecución: leer la caché cuesta varias llamadas y un JSON.parse de
  // cientos de KB; importar a varias clases lo pedía una vez por destino.
  var filasMemo_ = null;
  function leerFilas_() {
    if (filasMemo_) return filasMemo_;
    if (!urlsMapa_().length) return []; // CCAA sin mapa publicado
    var filas = getCache_(claveMapa_());
    if (!filas) { filas = leerDesdeJson_(); putCache_(claveMapa_(), filas); }
    return (filasMemo_ = filas);
  }

  /**
   * Descarga y fusiona los JSON públicos del mapa (uno por etapa) desde GitHub.
   * fetchAll los pide en paralelo: añadir etapas no encarece la carga.
   */
  function leerDesdeJson_() {
    var urls = urlsMapa_();
    var resps = UrlFetchApp.fetchAll(urls.map(function (u) {
      return { url: u, muteHttpExceptions: true };
    }));
    var filas = [];
    resps.forEach(function (resp, i) {
      if (resp.getResponseCode() !== 200) {
        throw new Error('No se pudo descargar el mapa curricular (HTTP ' +
          resp.getResponseCode() + ' en ' + urls[i] +
          '). Revisa que la URL del mapa sea pública.');
      }
      JSON.parse(resp.getContentText()).forEach(function (o) {
        filas.push({
          curso: txt_(o.curso), area: txt_(o.area),
          competencia: txt_(o.competencia), codigo: txt_(o.codigo),
          texto: txt_(o.texto), descripcion: txt_(o.descripcion)
        });
      });
    });
    return filas;
  }

  // ---------- saberes básicos (JSON aparte del mapa: solo se leen al pedirlos) ----------
  // Formato (tools/curriculo/saberes.py): { bloques: {"LC.02.B": nombre},
  // grupos: {"LC.02.B.3": nombre}, saberes: {"LC.02.B.3.5": texto},
  // criterios: {"LCL.3.5.1": ["LC.02.B.3.5", …]} } y los contenidos típicos de cada área
  // (tools/curriculo/contenidos.py): { contenidos: {"MAT": [{id: "c:MAT.raices-cuadradas",
  // t, cursos: [5, 6], saberes: [...]}]} }. Varios JSON se fusionan.
  // Cada JSON se cachea aparte y solo se leen los de las etapas que hacen falta (su URL
  // dice la etapa: «saberes-secundaria.json»…): una clase de Primaria no carga Bachillerato.
  var ETAPAS_ = ['infantil', 'primaria', 'secundaria'];
  function etapaUrl_(u) { var m = /(infantil|primaria|secundaria)/.exec(u); return m ? m[1] : 'primaria'; }
  /** Etapa de un código: criterio («S:LCL.1.1.1», «CA.02.1.1», «LCL.3.5.1»), saber («MAT.2.A.1»,
   *  «LC.02.B.3.5») o contenido («c:S.MAT.x», «c:CA.x», «c:LCL.x»). */
  function etapaCod_(c) {
    if (/^(S:|c:S\.)/.test(c) || /^[A-Z]{2,4}\.\d\.[A-ZÑ]\./.test(c)) return 'secundaria';
    if (/^(c:)?(CA|DEE|CRR)\./.test(c)) return 'infantil';
    return 'primaria';
  }
  var saberesMemo_ = {}, jsonMemo_ = {}, falloSaberes_ = false;
  /** Datos de saberes y contenidos de las etapas pedidas (todas si no se dice), fusionados. */
  function leerSaberes_(etapas) {
    etapas = (etapas || ETAPAS_).filter(function (e, i, l) { return l.indexOf(e) === i; }).sort();
    var k = etapas.join(',');
    if (saberesMemo_[k]) return saberesMemo_[k];
    var d = { bloques: {}, grupos: {}, saberes: {}, criterios: {}, contenidos: {} };
    var urls = Instancia.saberes().filter(function (u) { return etapas.indexOf(etapaUrl_(u)) >= 0; });
    var faltan = urls.filter(function (u) { return !(jsonMemo_[u] = jsonMemo_[u] || getCache_(claveSaberes_(u))); });
    // Sin saberes (red, 404, JSON roto) la app sigue igual: el fallo no se guarda en la
    // caché (se reintenta en la próxima carga) y queda marcado para no filtrar con datos vacíos.
    if (faltan.length) {
      try {
        UrlFetchApp.fetchAll(faltan.map(function (u) { return { url: u, muteHttpExceptions: true }; })).forEach(function (resp, i) {
          if (resp.getResponseCode() !== 200) { d.fallo = true; return; }
          putCache_(claveSaberes_(faltan[i]), jsonMemo_[faltan[i]] = JSON.parse(resp.getContentText()));
        });
      } catch (e) { d.fallo = true; }
      if (d.fallo) falloSaberes_ = true;
    }
    urls.forEach(function (u) {
      var j = jsonMemo_[u] || {};
      Object.keys(d).forEach(function (c) { var o = j[c] || {}; if (c !== 'fallo') Object.keys(o).forEach(function (x) { d[c][x] = o[x]; }); });
    });
    return (saberesMemo_[k] = d);
  }
  function etapasDe_(codigos) { return (codigos || []).map(etapaCod_); }

  /**
   * Saberes básicos de unos criterios: { porCrit: {criterio: [saber…]},
   * saberes: {saber: {t: texto, b: «B. Comunicación», g: sub-bloque o ''}},
   * contenidos: {id: {t, s: [sus saberes de estos criterios]}} } (los contenidos
   * típicos de las áreas y cursos de los criterios: «MAT.5.…» → los de MAT en 5º).
   * Con `fallo: true` si no se pudieron leer los JSON (el cliente reintenta después).
   */
  function saberesDe(codigos) {
    var d = leerSaberes_(etapasDe_(codigos)), porCrit = {}, saberes = {}, cursos = {}, contenidos = {};
    // «S:LCL.1.1.1»: criterio de Secundaria (el código coincide con el de 1º de Primaria).
    (codigos || []).forEach(function (c) {
      var l = (d.criterios[c] || []).filter(function (s) { return d.saberes[s]; });
      if (!l.length) return;
      var sec = c.indexOf('S:') === 0, real = sec ? c.slice(2) : c, p = real.split('.'), a = (sec ? 'S:' : '') + p[0];
      porCrit[real] = l;
      l.forEach(function (s) { if (!saberes[s]) saberes[s] = infoSaber_(d, s); });
      (cursos[a] = cursos[a] || {})[Number(p[1])] = true;
    });
    Object.keys(cursos).forEach(function (a) {
      (d.contenidos[a] || []).forEach(function (x) {
        if (!x.cursos.some(function (n) { return cursos[a][n]; })) return;
        var s = x.saberes.filter(function (k) { return saberes[k]; });
        if (s.length) contenidos[x.id] = { t: x.t, s: s };
      });
    });
    return { porCrit: porCrit, saberes: saberes, contenidos: contenidos, fallo: !!d.fallo };
  }

  /** Área de un contenido por su id: «c:MAT.x» → «MAT»; de Secundaria, «c:S.MAT.x» → «S:MAT». */
  function areaCont_(id) { var p = id.slice(2).split('.'); return p[0] === 'S' ? 'S:' + p[1] : p[0]; }

  /** Contenido típico por id («c:MAT.raices-cuadradas»), o null. */
  function contenido_(d, id) {
    if (!d.idx) {
      d.idx = {};
      Object.keys(d.contenidos).forEach(function (a) { d.contenidos[a].forEach(function (x) { d.idx[x.id] = x; }); });
    }
    return d.idx[id] || null;
  }

  /** {t: texto, b: «B. Comunicación», g: sub-bloque o ''} de un saber. */
  function infoSaber_(d, s) {
    var p = s.split('.'), b = p.slice(0, 3).join('.');
    return { t: d.saberes[s], b: d.bloques[b] ? p[2] + '. ' + d.bloques[b] : '', g: d.grupos[p.slice(0, -1).join('.')] || '' };
  }

  /** Textos de unos saberes y contenidos ({código: info}; los desconocidos, fuera). Para el informe. */
  function infoSaberes(codigos) {
    var d = leerSaberes_(etapasDe_(codigos)), out = {};
    (codigos || []).forEach(function (s) {
      var x = s.indexOf('c:') === 0 && contenido_(d, s);
      if (x) out[s] = { t: x.t };
      else if (d.saberes[s]) out[s] = infoSaber_(d, s);
    });
    return out;
  }

  /** Los saberes de la lista que casan con alguno de los criterios (al copiar a otra clase). */
  function filtrarSaberes(lista, criterios) {
    if (!Array.isArray(lista) || !lista.length) return [];
    var ok = {}, d = leerSaberes_(etapasDe_(lista).concat(etapasDe_(criterios)));
    if (d.fallo) return lista; // sin datos no se sabe: mejor conservarlos que perderlos
    var cursos = {}; // «MAT.5.…» → MAT en 5º
    // Sin la etapa del destino, un código común a Primaria y ESO vale por los dos.
    (criterios || []).forEach(function (c) {
      (d.criterios[c] || []).concat(d.criterios['S:' + c] || []).forEach(function (s) { ok[s] = true; });
      var p = c.split('.'); cursos[p[0] + '.' + Number(p[1])] = cursos['S:' + p[0] + '.' + Number(p[1])] = true;
    });
    // Un contenido sigue si es de ese área y curso y alguno de sus saberes casa.
    return lista.filter(function (s) {
      var x = s.indexOf('c:') === 0 && contenido_(d, s), a = x && areaCont_(s);
      return x ? x.cursos.some(function (n) { return cursos[a + '.' + n]; }) && x.saberes.some(function (k) { return ok[k]; }) : ok[s];
    });
  }

  /** Vacía la caché del mapa. Útil tras actualizar el JSON o la hoja. */
  function refrescar() {
    borrarCache_(claveMapa_());
    CacheService.getScriptCache().remove(claveAreas_());
    Instancia.saberes().forEach(function (u) { borrarCache_(claveSaberes_(u)); });
    filasMemo_ = null; saberesMemo_ = {}; jsonMemo_ = {};
    return leerFilas_().length;
  }

  // ---------- lectura desde hoja (alternativa) ----------
  function abrirMapa_() {
    if (!CONFIG.MAPA_CURRICULAR_ID) {
      throw new Error('Configura MAPA_CURRICULAR_ID para exportar el mapa.');
    }
    return SpreadsheetApp.openById(CONFIG.MAPA_CURRICULAR_ID);
  }

  function esCabecera_(fila, cabeceras) {
    var set = fila.map(function (c) { return txt_(c).toUpperCase(); });
    return cabeceras.every(function (h) { return set.indexOf(h) >= 0; });
  }

  /** ¿La fila es un separador de tabla (markdown/estructura :-:)? */
  function esSeparador_(fila) {
    var algo = false;
    for (var i = 0; i < fila.length; i++) {
      var c = txt_(fila[i]);
      if (c) { algo = true; if (!/^:?-+:?$/.test(c)) return false; }
    }
    return algo;
  }

  /** ¿La fila está totalmente vacía? */
  function esVacia_(fila) {
    return fila.every(function (c) { return !txt_(c); });
  }

  function leerDesdeHoja_() {
    var ss = abrirMapa_();
    var sh = ss.getSheetByName('Mapa') || ss.getSheets()[0];
    if (!sh) throw new Error('La hoja central de mapa curricular está vacía.');
    var datos = sh.getDataRange().getValues();
    return detectarCriterios_(datos)
      ? parsearMapaPrimaria_(datos)
      : parsearFormatoLargo_(datos);
  }

  function detectarCriterios_(datos) {
    for (var i = 0; i < datos.length; i++) {
      if (esCabecera_(datos[i], ['REF COMPLETA', 'DESCRIPTOR'])) return true;
    }
    return false;
  }

  function parsearFormatoLargo_(datos) {
    var filas = [];
    for (var i = 1; i < datos.length; i++) {
      var f = datos[i];
      if (!txt_(f[0]) && !txt_(f[1])) continue;
      filas.push({
        curso: txt_(f[0]), area: txt_(f[1]), competencia: txt_(f[2]),
        codigo: txt_(f[3]), texto: txt_(f[4])
      });
    }
    return filas;
  }

  /**
   * "Mapa Curricular Primaria": tablas apiladas. Cada tabla acaba donde empieza
   * la siguiente cabecera; usamos las filas separadoras (la fila tras una
   * cabecera) para delimitar y no invadir la tabla siguiente.
   */
  function parsearMapaPrimaria_(datos) {
    var areaPorRef = construirAreas_(datos);
    var t = localizarTabla_(datos, ['REF COMPLETA', 'DESCRIPTOR', 'MATERIA']);
    if (!t) return [];
    var col = t.col, filas = [];
    for (var r = t.inicio; r < t.fin; r++) {
      var f = datos[r];
      var codigo = txt_(f[col['REF COMPLETA']]);
      if (!codigo) continue;
      var materia = txt_(f[col['MATERIA']]);
      filas.push({
        curso: txt_(f[col['CURSO']]),
        area: areaPorRef[materia] || materia,
        competencia: txt_(f[col['COMP. ESPECÍFICA']]),
        codigo: codigo,
        texto: txt_(f[col['DESCRIPTOR']]) || txt_(f[col['DESCRIPCIÓN']]),
        descripcion: txt_(f[col['DESCRIPCIÓN']])
      });
    }
    return filas;
  }

  function construirAreas_(datos) {
    var mapa = {};
    var t = localizarTabla_(datos, ['CURSO', 'DESCRIPCIÓN', 'REF']);
    if (!t) return mapa;
    for (var r = t.inicio; r < t.fin; r++) {
      var ref = txt_(datos[r][t.col['REF']]);
      var nombre = txt_(datos[r][t.col['DESCRIPCIÓN']]);
      if (ref) mapa[ref] = nombre;
    }
    return mapa;
  }

  /**
   * Localiza una tabla por sus cabeceras y devuelve {col, inicio, fin}, donde
   * "fin" es el comienzo de la siguiente cabecera (o el final de los datos).
   */
  function localizarTabla_(datos, cabeceras) {
    for (var i = 0; i < datos.length; i++) {
      if (!esCabecera_(datos[i], cabeceras)) continue;
      var col = {};
      datos[i].forEach(function (c, j) { col[txt_(c).toUpperCase()] = j; });
      var inicio = i + 1;
      // Saltamos una posible fila separadora (markdown) justo bajo la cabecera.
      if (inicio < datos.length && esSeparador_(datos[inicio])) inicio++;
      // El fin es el primer límite de tabla: fila vacía (hoja real) o la
      // siguiente cabecera (fila seguida de separador, en markdown).
      var fin = datos.length;
      for (var k = inicio; k < datos.length; k++) {
        if (esVacia_(datos[k]) || (k < datos.length - 1 && esSeparador_(datos[k + 1]))) {
          fin = k; break;
        }
      }
      return { col: col, inicio: inicio, fin: fin };
    }
    return null;
  }

  // ---------- API pública ----------
  // Todas aceptan filas `propias` opcionales (criterios del profe, p. ej. FP)
  // que se fusionan con el mapa central: para el resto de la app son iguales.
  function listarAreasCursos(propias) {
    return areasDe_(areasMapa_().concat(propias || []));
  }
  /**
   * Áreas y cursos del mapa central, en su propia caché: es lo único del mapa que
   * necesita el arranque y evita leer y analizar el mapa entero (cientos de KB).
   * Vale mientras no cambie el sello, que se renueva con cada recarga del mapa.
   */
  function areasMapa_() {
    if (filasMemo_ || !urlsMapa_().length) return areasDe_(leerFilas_());
    var clave = claveAreas_(), cache = CacheService.getScriptCache(), c = {}, g = null;
    try { c = cache.getAll([SELLO_, clave]) || {}; g = JSON.parse(c[clave] || 'null'); } catch (e) { /* sin caché */ }
    if (g && g.sello && g.sello === c[SELLO_]) { selloMemo_ = g.sello; return g.areas; }
    // El sello de ANTES de leer (si se descarga el mapa, putCache_ pone el nuevo): si otra
    // ejecución lo renueva entretanto, lo guardado aquí no valdrá y se rehará.
    selloMemo_ = c[SELLO_] || '';
    var areas = areasDe_(leerFilas_());
    try { if (sello_()) cache.put(clave, JSON.stringify({ sello: sello_(), areas: areas }), 21600); } catch (e2) { /* no cabe */ }
    return areas;
  }
  /** Pares curso + área sin repetir, en su orden. */
  function areasDe_(filas) {
    var vistos = {}, out = [];
    filas.forEach(function (f) {
      var clave = f.curso + '||' + f.area;
      if (vistos[clave]) return;
      vistos[clave] = true;
      out.push({ curso: f.curso, area: f.area });
    });
    return out;
  }

  /**
   * Criterios de un área. Si se pasan `niveles` (cursos presentes: el del grupo
   * y/o los de alumnado con nivel propio —Mixto o ACS—), se devuelve la UNIÓN de
   * los criterios de ESOS niveles (un código por criterio), así no se cuelan
   * otros niveles ni etapas que comparten nombre de área. Sin `niveles`, solo los
   * del `curso` (comportamiento clásico de un grupo normal). Cada criterio incluye
   * su `curso` de origen para poder aplicar a cada alumno/a solo los de su nivel.
   */
  function criteriosDe(curso, area, propias, niveles) {
    var setNiv = null, setArea = {}, lasAreas = areas_(area);
    lasAreas.forEach(function (a) { setArea[a] = true; }); // clase globalizada: varias áreas
    var multi = lasAreas.length > 1;
    if (niveles && niveles.length) {
      setNiv = {};
      niveles.forEach(function (n) { if (n) setNiv[String(n).trim()] = true; });
    }
    var vistos = {};
    return leerFilas_().concat(propias || [])
      .filter(function (f) {
        if (!setArea[f.area]) return false;
        if (!setNiv) return f.curso === curso;           // grupo normal: solo su curso
        if (!setNiv[f.curso]) return false;              // solo los niveles indicados
        if (!f.codigo || vistos[f.codigo]) return false; // sin duplicar códigos
        vistos[f.codigo] = true;
        return true;
      })
      .map(function (f) {
        return {
          codigo: f.codigo, texto: f.texto,
          descripcion: f.descripcion || '', competencia: f.competencia,
          curso: f.curso, area: multi ? f.area : undefined
        };
      });
  }

  /**
   * Clase GLOBALIZADA (Infantil): una sola clase con varias áreas del mapa, que
   * se guardan juntas en su campo «área» separadas por SEP_AREAS. Una clase
   * normal tiene un área y devuelve [area].
   */
  var SEP_AREAS = '|';
  function areas_(area) {
    return String(area == null ? '' : area).split(SEP_AREAS)
      .map(function (a) { return a.trim(); }).filter(Boolean);
  }

  /**
   * Etapa de un curso: 'infantil', 'primaria', 'secundaria' (ESO, Bachillerato,
   * Diversificación, FP Básica) o '' (Mixto, sin curso). Los códigos de criterio se
   * repiten entre etapas (LCL.1.1.1 es 1º de Primaria y 1º de ESO): no se adaptan de una a otra.
   */
  function etapa_(curso) {
    var c = String(curso == null ? '' : curso);
    if (/Infantil/i.test(c)) return 'infantil';
    if (/Primaria/i.test(c)) return 'primaria';
    if (/ESO|BACHILLERATO|DIVERSIFICACI|GRADO B/i.test(c)) return 'secundaria';
    return '';
  }
  /** ¿Dos cursos de etapas distintas (y conocidas)? */
  function otraEtapa_(a, b) { var x = etapa_(a), y = etapa_(b); return !!(x && y && x !== y); }

  /** Curso reservado para grupos multinivel (aula rural con varios niveles). */
  function esMixto_(curso) { return String(curso == null ? '' : curso).trim() === 'Mixto'; }

  /** Niveles (cursos) distintos presentes en una lista de alumnado. */
  function nivelesDeAlumnos_(alumnos) {
    var set = {}, out = [];
    (alumnos || []).forEach(function (a) {
      var n = a && a.nivel ? String(a.nivel).trim() : '';
      if (n && !set[n]) { set[n] = true; out.push(n); }
    });
    return out;
  }

  /**
   * Niveles EFECTIVOS de un grupo: el curso del grupo (salvo Mixto, que no es un
   * nivel real) más los niveles propios del alumnado (Mixto o ACS). Es el conjunto
   * de cursos cuyos criterios hay que ofrecer y sobre el que se filtra por alumno.
   */
  function nivelesEfectivos_(alumnos, curso) {
    var set = {}, out = [];
    function add(n) {
      n = String(n || '').trim();
      if (n && n !== 'Mixto' && !set[n]) { set[n] = true; out.push(n); }
    }
    add(curso);
    (alumnos || []).forEach(function (a) { add(a && a.nivel); });
    return out;
  }

  /**
   * Todos los códigos de criterio de un nivel (de cualquier área), como objeto
   * { codigo: true } para comprobar pertenencia rápido. Se usa al promocionar
   * de nivel para validar los criterios remapeados (p. ej. LCL.4.4.1→LCL.5.4.1).
   */
  function codigosDeNivel(curso) {
    var set = {};
    leerFilas_().forEach(function (f) {
      if (f.curso === curso && f.codigo) set[f.codigo] = true;
    });
    return set;
  }

  /** Dígito de nivel de un curso ("6º Primaria" → "6"; "Mixto"/Infantil → ""). */
  function digitoNivel_(curso) {
    var m = /^\s*(\d+)/.exec(String(curso || ''));
    return m ? m[1] : '';
  }

  /**
   * Adaptador de criterios para IMPORTAR una unidad en una clase de OTRO nivel
   * (p. ej. una unidad de 5º dentro de 6º: 5.9.1 → 6.9.1). Se construye UNA vez
   * con el área y los niveles EFECTIVOS de la clase destino (curso + niveles del
   * alumnado: cubre Mixto y ACS) y luego se aplica a cada actividad.
   *
   * Política (segura, pensada para no perder nada):
   *  - si el criterio YA vale en algún nivel de la clase, se deja igual;
   *  - si no, se prueba a cambiar su dígito de nivel por el de CADA nivel de la
   *    clase y se quedan los que existan en esa área (unión: en Mixto/ACS un
   *    criterio de 4º puede pasar a 5º y 6º, y a cada alumno/a se le aplicará solo
   *    el de su nivel, como ya hace la rejilla);
   *  - si aun así no encaja (otra área, Infantil, FP…), se CONSERVA el original
   *    (quedará «no evaluado» para que el profe lo revise; nunca se descarta).
   *
   * `niveles` = niveles efectivos de la clase; `propias` = criterios propios (FP).
   * `soltarSinMapear` = si true, el criterio sin equivalente se DESCARTA (la
   * actividad queda sin ese criterio) en vez de conservarse; lo usa el clonado a
   * otras clases. Por defecto (importar) se conserva.
   */
  function adaptador_(area, niveles, propias, soltarSinMapear) {
    var validos = {};
    criteriosDe(null, area, propias, niveles).forEach(function (c) { validos[c.codigo] = true; });
    var digitos = [], vistoD = {};
    (niveles || []).forEach(function (n) {
      var d = digitoNivel_(n);
      if (d && !vistoD[d]) { vistoD[d] = true; digitos.push(d); }
    });
    /** Códigos destino para un criterio de origen (ver política). {keep, remap, sin}. */
    function equivalentes_(cod) {
      cod = String(cod || '');
      if (!cod) return { keep: [], remap: false, sin: false };
      if (validos[cod]) return { keep: [cod], remap: false, sin: false };
      var p = cod.split('.'), eq = [];
      if (p.length >= 2 && /^\d+$/.test(p[1])) {
        digitos.forEach(function (d) {
          var q = p.slice(); q[1] = d; q = q.join('.');
          if (validos[q]) eq.push(q);
        });
      }
      if (eq.length) return { keep: eq, remap: true, sin: false };
      // Sin equivalente: se descarta (clonado) o se conserva el original (importar).
      return soltarSinMapear ? { keep: [], remap: false, sin: true }
                             : { keep: [cod], remap: false, sin: true };
    }
    return {
      /** Adapta la lista de criterios de una actividad. {out, remapeados, sinMapear}. */
      lista: function (criterios) {
        var out = [], visto = {}, remapeados = 0, sinMapear = 0;
        (criterios || []).forEach(function (cod) {
          var r = equivalentes_(cod);
          if (r.remap) remapeados++;
          if (r.sin) sinMapear++;
          r.keep.forEach(function (c) { if (c && !visto[c]) { visto[c] = true; out.push(c); } });
        });
        return { out: out, remapeados: remapeados, sinMapear: sinMapear };
      },
      /** Adapta UN código (para el mapa posicional de una rúbrica): un solo destino. */
      uno: function (cod) { return cod ? (equivalentes_(cod).keep[0] || '') : ''; }
    };
  }

  return {
    listarAreasCursos: listarAreasCursos,
    criteriosDe: criteriosDe,
    etapa: etapa_,
    otraEtapa: otraEtapa_,
    saberesDe: saberesDe,
    infoSaberes: infoSaberes,
    filtrarSaberes: filtrarSaberes,
    areas: areas_,
    codigosDeNivel: codigosDeNivel,
    adaptador: adaptador_,
    esMixto: esMixto_,
    nivelesDeAlumnos: nivelesDeAlumnos_,
    nivelesEfectivos: nivelesEfectivos_,
    refrescar: refrescar,
    /** ¿Falló en esta ejecución la lectura de los saberes? (lo calculado no se memoriza). */
    huboFallo: function () { return falloSaberes_; },
    /** Versión de los datos curriculares en caché (para los memos del servidor). */
    sello: sello_,
    desdeHoja: leerDesdeHoja_  // lee SIEMPRE de la hoja (para exportar el JSON)
  };
})();

/**
 * Criterios de evaluación de un curso + área. Lo usa el banco de rúbricas para
 * asociar criterios a una rúbrica. Devuelve datos públicos del mapa (sin datos
 * personales), así que no necesita más protección que la sesión del dominio.
 */
function getCriterios(curso, area) {
  return Curriculo.criteriosDe(curso, area, MapaPropio.filas_(abrirCuaderno_()));
}

/**
 * Saberes básicos de unos criterios (pestaña «Saberes básicos» del editor de
 * actividad, ficha de la columna e informe). Datos públicos, como getCriterios.
 */
function getSaberesCriterios(codigos) {
  return Curriculo.saberesDe((codigos || []).slice(0, 400).map(String));
}

/**
 * Ejecuta esta función desde el editor de Apps Script (selecciona
 * "refrescarMapa" y pulsa ▶) para vaciar la caché tras actualizar el mapa (y los saberes).
 */
function refrescarMapa() {
  var n = Curriculo.refrescar();
  Logger.log('Mapa recargado: ' + n + ' criterios.');
  return n;
}
