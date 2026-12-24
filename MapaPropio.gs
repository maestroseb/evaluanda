/**
 * Criterios propios del profe (pensado para FP: Resultados de Aprendizaje y
 * sus criterios, con ponderaciones del centro; sirve para cualquier enseñanza
 * que no esté en el mapa central).
 *
 * Pestaña _mapaPropio del cuaderno: mismas columnas conceptuales que el mapa
 * central (curso | area | competencia | codigo | texto) más dos pesos
 * opcionales. En FP: area = módulo profesional, competencia = RA.
 * Los pesos los aplica el Resumen (Resumen.agregadoPonderado_); vacíos, todo
 * cuenta igual.
 *
 * Las filas propias se FUSIONAN con el mapa central al listar áreas y
 * criterios: para el resto de la app son criterios normales.
 */
var MapaPropio = (function () {

  function hoja_(ss) { return ss.getSheetByName(HOJAS.MAPA_PROPIO); }

  /** Filas propias con el mismo formato que las del mapa central. */
  function filas_(ss, valores) {
    var datos = valores;
    if (!datos) {
      var sh = hoja_(ss);
      if (!sh || sh.getLastRow() < 2) return [];
      datos = sh.getDataRange().getValues();
    }
    return datos.slice(1) // sin la cabecera
      .filter(function (f) { return f[0] && f[4]; })
      .map(function (f) {
        return {
          curso: String(f[0]).trim(), area: String(f[1]).trim(),
          competencia: String(f[2]).trim(),
          pesoRA: f[3] === '' || f[3] == null ? '' : Number(f[3]),
          codigo: String(f[4]).trim(), texto: String(f[5]).trim(),
          pesoCriterio: f[6] === '' || f[6] == null ? '' : Number(f[6]),
          raTexto: String(f[7] == null ? '' : f[7]).trim(),
          descripcion: '', propio: true
        };
      });
  }

  /** Filas (formato de filas_) agrupadas: [{curso, area, ras: [{ra, raTexto, peso, criterios: [{codigo, texto, peso}]}]}]. */
  function agrupar_(filas) {
    var bloques = {}, orden = [];
    filas.forEach(function (f) {
      var k = f.curso + '||' + f.area, b = bloques[k];
      if (!b) { b = bloques[k] = { ras: {}, dato: { curso: f.curso, area: f.area, ras: [] } }; orden.push(b.dato); }
      var kr = 'ra:' + f.competencia, g = b.ras[kr];
      if (!g) { g = b.ras[kr] = { ra: f.competencia, raTexto: '', peso: '', criterios: [] }; b.dato.ras.push(g); }
      if (g.peso === '') g.peso = f.pesoRA;
      if (!g.raTexto) g.raTexto = f.raTexto;
      g.criterios.push({ codigo: f.codigo, texto: f.texto, peso: f.pesoCriterio });
    });
    return orden;
  }
  /** Lo mismo, desde las filas de la hoja (sin cabecera). */
  function agruparHoja_(datos) { return agrupar_(filas_(null, [[]].concat(datos))); }

  /**
   * Criterios propios ya puestos en alguna actividad (o carpeta con nota), por clase: {evalId: [código]}.
   * Por clase, y no en una lista única, porque los códigos se repiten entre
   * módulos («RA1.a» existe en todos).
   */
  function usados_(ss, propias) {
    if (!propias.length) return {};
    var son = {}, clase = {}, vistos = {}, out = {};
    var apuntar = function (ev, codigos) {
      codigos.forEach(function (c) {
        if (son[c] !== true || vistos[ev + '|' + c]) return;
        vistos[ev + '|' + c] = true;
        (out[ev] || (out[ev] = [])).push(c);
      });
    };
    propias.forEach(function (f) { son[f.codigo] = true; });
    ss.getSheetByName(HOJAS.UNIDADES).getDataRange().getValues().slice(1).forEach(function (u) {
      clase[u[0]] = u[1];
      if (u[4]) Unidades.carpetasNorm_(u[4]).forEach(function (c) { apuntar(u[1], c.criterios); }); // carpetas-instrumento
    });
    ss.getSheetByName(HOJAS.ACTIVIDADES).getDataRange().getValues().slice(1).forEach(function (a) {
      if (clase[a[1]]) apuntar(clase[a[1]], Actividades.parseCodigos_(a[3]));
    });
    return out;
  }

  /** Todo lo que enseña el módulo «Criterios propios», en una llamada. */
  function listar_(ss) {
    var propias = filas_(ss);
    return { bloques: agrupar_(propias), usados: usados_(ss, propias) };
  }

  /**
   * Ordena las columnas pegadas a [curso, área, RA, pesoRA, código, texto,
   * pesoCriterio, raTexto] según cuántas haya, para que valga tanto FP como
   * criterios «estilo Primaria» (sin RA ni pesos):
   *   7+ → completo (la 8ª, el texto del RA, la pone «Copiar como tabla»);
   *   6  → completo sin el peso del criterio (si la 4ª es un peso y la 6ª, un texto);
   *   5-6 → curso|área|RA|código|texto|peso del criterio;  ≤4 → curso|área|código|texto.
   */
  function mapear_(c) {
    if (c.length >= 7) return [c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7] || ''];
    if (c.length === 6 && c[5] && numPeso_(c[5]) === '' && esPeso_(c[3])) return [c[0], c[1], c[2], c[3], c[4], c[5], '', ''];
    if (c.length >= 5) return [c[0], c[1], c[2], '', c[3], c[4], c[5] || '', ''];
    return [c[0], c[1], '', '', c[2] || '', c[3] || '', '', ''];
  }

  /** ¿Esta celda es la de un peso? (vacía o un número) */
  function esPeso_(v) { return !v || numPeso_(v) !== ''; }

  /**
   * Interpreta filas pegadas desde una hoja de cálculo (separadas por tabulador;
   * también ';'), con o sin fila de cabecera. Devuelve {filas, descartadas}: las
   * filas canónicas y, por cada línea que no vale, el motivo.
   */
  function parsearTexto_(texto) {
    var lineas = [], cuantas = {}, filas = [], descartadas = [];
    String(texto || '').split(/\r?\n/).forEach(function (linea, i) {
      if (!linea.trim() || /^\s*```/.test(linea)) return; // las comillas del bloque de código de una IA
      var c = linea.split(linea.indexOf('\t') >= 0 ? '\t' : ';').map(function (x) { return x.trim(); });
      cuantas[c.length] = (cuantas[c.length] || 0) + 1;
      lineas.push({ n: i + 1, c: c });
    });
    // Columnas de la tabla = las de la mayoría de las filas. Una fila a medias (corta
    // y con un peso donde iría el código o el texto) se rellena con vacíos, en vez de
    // leerse como si fuera de otro formato; una corta pero completa vale tal cual.
    var cols = Number(Object.keys(cuantas).sort(function (a, b) { return cuantas[b] - cuantas[a] || b - a; })[0]) || 0;
    lineas.forEach(function (l, i) {
      var c = l.c;
      if (i === 0 && /curso/i.test(c[0]) && /c(ó|o)digo/i.test(c.join(' '))) return; // cabecera
      if (c.length < cols && esPeso_(c[3])) while (c.length < cols) c.push('');
      var r = mapear_(c), falta = [[0, 'el curso'], [1, 'el módulo o área'], [4, 'el código'], [5, 'el texto']]
        .filter(function (x) { return !r[x[0]]; }).map(function (x) { return x[1]; });
      var pRA = numPeso_(r[3]), pCr = numPeso_(r[6]);
      var mal = falta.length ? 'falta ' + falta.join(' y ')
        : r[3] !== '' && pRA === '' ? 'el peso del RA no es un número'
        : r[6] !== '' && pCr === '' ? 'el peso del criterio no es un número' : '';
      if (mal) descartadas.push('Línea ' + l.n + ': no se añade, ' + mal + '.');
      else filas.push([r[0], r[1], r[2], pRA, r[4], r[5], pCr, r[7]]);
    });
    return { filas: filas, descartadas: descartadas };
  }

  /** Por qué no se pueden guardar unas filas canónicas ('' = sí): ninguna, o códigos repetidos en un bloque. */
  function errorFilas_(filas) {
    if (!filas.length) return 'No se encontró ninguna fila válida.';
    var vistos = {};
    for (var j = 0; j < filas.length; j++) {
      var k = filas[j][0] + '||' + filas[j][1] + '||' + filas[j][4];
      if (vistos[k]) return 'Código repetido: ' + filas[j][4] + ' (en ' + filas[j][1] + ').';
      vistos[k] = 1;
    }
    return '';
  }

  /**
   * Lee lo que se quiere añadir: d = {texto} (pegado) o {criterios, pesosRA,
   * pesosCE} (los CSV de Séneca) → {ok, error, filas, descartadas}.
   */
  function leer_(d) {
    d = d || {};
    var r = d.criterios ? parsearSeneca_(d.criterios, d.pesosRA, d.pesosCE) : parsearTexto_(d.texto);
    var error = r.error || errorFilas_(r.filas);
    return { ok: !error, error: error, filas: r.filas || [], descartadas: r.descartadas || [] };
  }
  /** Vista previa: los módulos que saldrían y las líneas que no valen. No guarda nada. */
  function revisar_(d) {
    var r = leer_(d);
    return { ok: r.ok, error: r.error, bloques: r.ok ? agruparHoja_(r.filas) : [], descartadas: r.descartadas };
  }
  function importar_(ss, d) {
    var r = leer_(d);
    return r.ok ? guardarFilas_(ss, r.filas) : { ok: false, error: r.error };
  }
  /** Devuelve a su sitio un bloque recién eliminado (con la forma de agrupar_). */
  function reponer_(ss, b) {
    var filas = [], t = function (v) { return String(v == null ? '' : v); };
    ((b && b.ras) || []).forEach(function (g) {
      (g.criterios || []).forEach(function (c) {
        filas.push([t(b.curso), t(b.area), t(g.ra), numPeso_(g.peso), t(c.codigo), t(c.texto), numPeso_(c.peso), t(g.raTexto)]);
      });
    });
    // Sin mirar repetidos: vuelve tal como estaba.
    if (!filas.length) throw new Error('No hay nada que recuperar.');
    return guardarFilas_(ss, filas);
  }

  /**
   * Deja la hoja con estas filas: primero escribe y después limpia lo que sobra (un
   * corte a medias no la vacía). El peso y el texto de un RA van en TODAS sus filas:
   * el Resumen toma el peso de los criterios que ya tienen nota.
   */
  function escribir_(sh, filas) {
    var ras = {}, antes = sh.getLastRow() - 1;
    var cada = function (fn) {
      filas.forEach(function (f) { if (f[2] !== '') fn(f, 'ra:' + [f[0], f[1], f[2]].map(function (x) { return String(x).trim(); }).join('||')); });
    };
    cada(function (f, k) {
      var g = ras[k] || (ras[k] = { peso: '', texto: '' });
      if (g.peso === '') g.peso = f[3];
      if (g.texto === '') g.texto = f[7];
    });
    cada(function (f, k) {
      if (f[3] === '') f[3] = ras[k].peso;
      if (f[7] === '') f[7] = ras[k].texto;
    });
    if (filas.length) sh.getRange(2, 1, filas.length, 8).setValues(filas.map(sinFormulas_));
    if (antes > filas.length) sh.getRange(2 + filas.length, 1, antes - filas.length, 8).clearContent();
  }

  /**
   * Escribe filas canónicas (ya comprobadas con errorFilas_): reemplaza por
   * completo cada bloque curso+área que aparezca (reimportar no duplica) y
   * conserva el resto. Devuelve lo mismo que listar_ y cuáles son los `nuevos`.
   */
  function guardarFilas_(ss, filasNuevas) {
    var sh = hoja_(ss), bloques = {};
    filasNuevas.forEach(function (f) { bloques[f[0] + '||' + f[1]] = 1; });
    var conservadas = (sh.getLastRow() < 2 ? [] : sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues())
      .filter(function (f) { return f[0] && !bloques[String(f[0]).trim() + '||' + String(f[1]).trim()]; });
    var todas = conservadas.concat(filasNuevas);
    escribir_(sh, todas);
    var propias = filas_(null, [[]].concat(todas));
    return { ok: true, filas: filasNuevas.length, bloques: agrupar_(propias), usados: usados_(ss, propias),
      nuevos: agruparHoja_(filasNuevas).map(function (b) { return { curso: b.curso, area: b.area }; }) };
  }

  // ── Importación desde Séneca ────────────────────────────────────────────

  /** Parser de CSV con comillas: campos con comas o saltos de línea dentro. */
  function parseCSV_(texto, sep) {
    var s = String(texto || '').replace(/\r\n?/g, '\n');
    var filas = [], fila = [], campo = '', dentro = false;
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (dentro) {
        if (c === '"') {
          if (s.charAt(i + 1) === '"') { campo += '"'; i++; } else dentro = false;
        } else campo += c;
      } else if (c === '"') dentro = true;
      else if (c === sep) { fila.push(campo); campo = ''; }
      else if (c === '\n') { fila.push(campo); filas.push(fila); fila = []; campo = ''; }
      else campo += c;
    }
    if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
    return filas;
  }

  /** Separador del CSV: ',' o ';' según cuál dé más columnas en la 1ª línea. */
  function sepCSV_(texto) {
    var l1 = String(texto || '').split(/\r?\n/)[0] || '';
    var coma = parseCSV_(l1, ',')[0] || [], pyc = parseCSV_(l1, ';')[0] || [];
    return pyc.length > coma.length ? ';' : ',';
  }

  /** Peso numérico tolerante (admite coma decimal y símbolo %). '' si no aplica. */
  function numPeso_(v) {
    if (v === '' || v == null) return '';
    var x = Number(String(v).replace('%', '').replace(',', '.').trim());
    return isNaN(x) ? '' : x;
  }

  /** Prefijo de módulo por iniciales del área (p. ej. «Sistemas de Seguridad
   *  y Confortabilidad» → «SSC»). Reserva cuando Séneca no trae el código. */
  function prefijoDeArea_(area) {
    var stop = { de: 1, del: 1, la: 1, las: 1, el: 1, los: 1, y: 1, e: 1, o: 1,
      u: 1, en: 1, a: 1, para: 1, con: 1 };
    var ini = String(area || '').split(/\s+/).filter(function (w) {
      return w && !stop[w.toLowerCase()];
    }).map(function (w) { return w.charAt(0); }).join('').toUpperCase();
    return ini || 'RA';
  }

  /** Reparte 100 en n enteros lo más iguales posible (los primeros +1 al redondear). */
  function repartir_(n) {
    if (n <= 0) return [];
    var cada = Math.floor(100 / n), resto = 100 - cada * n, arr = [];
    for (var i = 0; i < n; i++) arr.push(cada + (i < resto ? 1 : 0));
    return arr;
  }

  /**
   * Cuando Séneca NO trae ponderaciones, las reparte a partes iguales para que
   * sumen 100: los RA de cada área entre sí, y los criterios de cada RA entre sí.
   * Solo rellena un grupo si viene entero sin pesos (no pisa los que sí llegaron).
   */
  function rellenarPesosSeneca_(filas) {
    var areas = {};
    filas.forEach(function (f, i) {
      var ka = f[0] + '||' + f[1];
      var a = areas[ka] || (areas[ka] = { ras: {}, orden: [] });
      if (!a.ras[f[2]]) { a.ras[f[2]] = []; a.orden.push(f[2]); }
      a.ras[f[2]].push(i);
    });
    Object.keys(areas).forEach(function (ka) {
      var a = areas[ka];
      // Pesos de RA: si ninguno del área trae peso, repartir 100 entre los RA.
      var algunRA = a.orden.some(function (ra) { return filas[a.ras[ra][0]][3] !== ''; });
      if (!algunRA) {
        var pRA = repartir_(a.orden.length);
        a.orden.forEach(function (ra, k) { a.ras[ra].forEach(function (i) { filas[i][3] = pRA[k]; }); });
      }
      // Pesos de criterio: por cada RA, si ninguno trae peso, repartir 100 entre ellos.
      a.orden.forEach(function (ra) {
        var idxs = a.ras[ra];
        var algunCE = idxs.some(function (i) { return filas[i][6] !== ''; });
        if (!algunCE) {
          var pCE = repartir_(idxs.length);
          idxs.forEach(function (i, k) { filas[i][6] = pCE[k]; });
        }
      });
    });
    return filas;
  }

  /**
   * Interpreta los CSV que exporta Séneca y devuelve filas canónicas
   * [curso, área, RA, pesoRA, código, texto, pesoCriterio]:
   *   csvCriterios (OBLIGATORIO): Curso | Módulo | RA «1. …» | Criterio «a) …»
   *   csvPonRA (opcional):        «SSC.1»   | denominación | %  (los RA suman 100)
   *   csvPonCE (opcional):        «SSC.1.a» | denominación | %  (CE de un RA = 100)
   * Un módulo por importación (los ficheros de ponderación son de un módulo).
   * El RA se etiqueta con su código Séneca («SSC.1»); el criterio, «SSC.1.a».
   */
  function parsearSeneca_(csvCriterios, csvPonRA, csvPonCE) {
    var prefijo = '';
    // 1) Ponderaciones de RA: nº de RA → peso; de paso capturamos el prefijo.
    var pesoRAxNum = {};
    parseCSV_(csvPonRA || '', sepCSV_(csvPonRA || '')).forEach(function (r) {
      var partes = String(r[0] || '').trim().split('.');
      if (partes.length < 2) return;
      var num = partes[partes.length - 1].trim();
      if (!/^\d+$/.test(num)) return;
      if (!prefijo) prefijo = partes.slice(0, -1).join('.').trim().toUpperCase();
      pesoRAxNum[num] = numPeso_(r[2]);
    });
    // 2) Ponderaciones de CE: «nº|letra» → peso.
    var pesoCExClave = {};
    parseCSV_(csvPonCE || '', sepCSV_(csvPonCE || '')).forEach(function (r) {
      var partes = String(r[0] || '').trim().split('.');
      if (partes.length < 3) return;
      var letra = partes[partes.length - 1].trim().toLowerCase();
      var num = partes[partes.length - 2].trim();
      if (!/^\d+$/.test(num) || !/^[a-zñ]+$/.test(letra)) return;
      if (!prefijo) prefijo = partes.slice(0, -2).join('.').trim().toUpperCase();
      pesoCExClave[num + '|' + letra] = numPeso_(r[2]);
    });
    // 3) Criterios (obligatorio): la espina dorsal con curso, módulo y textos.
    var filas = [], vistos = {};
    parseCSV_(csvCriterios || '', sepCSV_(csvCriterios || '')).forEach(function (r) {
      if (r.length < 4) return;
      var curso = String(r[0] || '').trim(), area = String(r[1] || '').trim();
      var mRA = String(r[2] || '').match(/^\s*(\d+)\s*[.\-]\s*([\s\S]*)$/);
      var mCE = String(r[3] || '').match(/^\s*([a-zA-ZñÑ]+)\s*\)\s*([\s\S]*)$/);
      if (!curso || !area || !mRA || !mCE) return; // cabecera o fila incompleta
      var pre = prefijo || prefijoDeArea_(area);
      var num = mRA[1], letra = mCE[1].toLowerCase();
      var codigo = pre + '.' + num + '.' + letra;
      var k = curso + '||' + area + '||' + codigo;
      if (vistos[k]) return; // criterio repetido dentro del propio CSV
      vistos[k] = 1;
      filas.push([
        curso, area, pre + '.' + num,
        (num in pesoRAxNum) ? pesoRAxNum[num] : '',
        codigo, String(mCE[2] || '').trim(),
        ((num + '|' + letra) in pesoCExClave) ? pesoCExClave[num + '|' + letra] : '',
        String(mRA[2] || '').trim()   // raTexto: denominación completa del RA
      ]);
    });
    if (!filas.length) {
      return { ok: false, error: 'El CSV de criterios de Séneca no tiene filas válidas ' +
        '(se esperan columnas Curso · Módulo · Resultado de Aprendizaje · Criterios de Evaluación).' };
    }
    return { ok: true, filas: rellenarPesosSeneca_(filas) };
  }

  /** Borra un bloque curso+área completo. */
  function borrar_(ss, curso, area) {
    var sh = hoja_(ss);
    if (sh.getLastRow() < 2) return { ok: true, bloques: [] };
    var datos = sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues()
      .filter(function (f) {
        return f[0] && !(String(f[0]).trim() === curso && String(f[1]).trim() === area);
      });
    escribir_(sh, datos);
    return { ok: true, bloques: agruparHoja_(datos) };
  }

  /**
   * Edición de un bloque tras importar: corrige TEXTOS (de criterio y de RA) y
   * PESOS (de RA y de criterio). No toca los códigos (son la ligadura con las
   * notas ya puestas). cambios = {ras: {raEtiqueta: {peso, texto} | peso},
   * criterios: {codigo: {texto, peso} | peso}} — cada campo es opcional.
   */
  function guardarBloque_(ss, curso, area, cambios) {
    var sh = hoja_(ss);
    if (sh.getLastRow() < 2) return { ok: true, bloques: [] };
    var n = sh.getLastRow() - 1;
    var datos = sh.getRange(2, 1, n, 8).getValues();
    var pr = (cambios && cambios.ras) || {}, cr = (cambios && cambios.criterios) || {};
    var num = function (v) {
      if (v === '' || v == null) return '';
      var x = Number(String(v).replace(',', '.'));
      return isNaN(x) ? '' : x;
    };
    var tiene = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
    datos.forEach(function (f) {
      if (String(f[0]).trim() !== curso || String(f[1]).trim() !== area) return;
      var ra = String(f[2]).trim(), cod = String(f[4]).trim();
      if (tiene(pr, ra)) {
        var rp = pr[ra];
        if (rp && typeof rp === 'object') {
          if ('peso' in rp) f[3] = num(rp.peso);
          if ('texto' in rp && rp.texto != null) f[7] = String(rp.texto).trim();
        } else {
          f[3] = num(rp);
        }
      }
      if (tiene(cr, cod)) {
        var c = cr[cod];
        if (c && typeof c === 'object') {
          if ('peso' in c) f[6] = num(c.peso);
          if ('texto' in c && c.texto != null) f[5] = String(c.texto).trim();
        } else {
          f[6] = num(c); // compatibilidad: un número suelto es el peso
        }
      }
    });
    escribir_(sh, datos);
    return { ok: true, bloques: agruparHoja_(datos) };
  }

  return { filas_: filas_, listar_: listar_, revisar_: revisar_, importar_: importar_, borrar_: borrar_,
    reponer_: reponer_, guardarBloque_: guardarBloque_ };
})();

/** Criterios propios del profe: {bloques: [curso+área con sus RA y criterios], usados: {evalId: [código]}}. */
function listarMapaPropio() {
  return MapaPropio.listar_(abrirCuaderno_());
}

/** Vista previa de lo que se va a añadir (ver MapaPropio.leer_); no guarda nada. */
function revisarMapaPropio(d) { return MapaPropio.revisar_(d); }

/** Añade criterios propios: d = {texto} pegado o {criterios, pesosRA, pesosCE} de Séneca. */
function importarMapaPropio(d) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return MapaPropio.importar_(ss, d); }, 'El mapa');
}

/** «Deshacer» de eliminarMapaPropio. */
function reponerMapaPropio(bloque) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return MapaPropio.reponer_(ss, bloque); }, 'El mapa');
}

/** Elimina un bloque curso+área de criterios propios. */
function eliminarMapaPropio(curso, area) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return MapaPropio.borrar_(ss, curso, area); }, 'El mapa');
}

/** Guarda la edición de un bloque: textos de criterio y pesos (RA y criterio). */
function guardarBloqueMapaPropio(curso, area, cambios) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return MapaPropio.guardarBloque_(ss, curso, area, cambios); }, 'El mapa');
}
