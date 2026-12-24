/**
 * Criterios propios del profe (pensado para FP: Resultados de Aprendizaje y
 * sus criterios, con ponderaciones del centro; sirve para cualquier enseñanza
 * que no esté en el mapa central).
 *
 * Pestaña _mapaPropio del cuaderno: mismas columnas conceptuales que el mapa
 * central (curso | area | competencia | codigo | texto) más dos pesos
 * opcionales. En FP: area = módulo profesional, competencia = RA.
 * Los pesos se GUARDAN desde ya, aunque el motor de notas aún no los aplique
 * (llegarán con la fase de cálculo ponderado).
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

  /** Resumen por bloque curso+área: nº de RA y de criterios. */
  function resumen_(ss) {
    var bloques = {};
    filas_(ss).forEach(function (f) {
      var k = f.curso + '||' + f.area;
      var b = bloques[k] || (bloques[k] = { curso: f.curso, area: f.area, ras: {}, criterios: 0 });
      if (f.competencia) b.ras[f.competencia] = 1;
      b.criterios++;
    });
    return Object.keys(bloques).sort().map(function (k) {
      var b = bloques[k];
      return { curso: b.curso, area: b.area, numRA: Object.keys(b.ras).length, numCriterios: b.criterios };
    });
  }

  /**
   * Importa filas pegadas desde una hoja de cálculo (separadas por tabulador;
   * también acepta ';'). Columnas esperadas, con o sin fila de cabecera:
   *   curso | área | RA/competencia | peso RA | código | texto | peso criterio
   * Reemplaza los bloques curso+área que vengan en el texto (reimportar no
   * duplica) y conserva el resto.
   */
  /**
   * Ordena las columnas pegadas a [curso, área, RA, pesoRA, código, texto,
   * pesoCriterio] según cuántas haya, para que valga tanto FP como criterios
   * «estilo Primaria» (sin RA ni pesos):
   *   7+ → completo (FP);  5-6 → curso|área|RA|código|texto;  ≤4 → curso|área|código|texto.
   */
  function mapear_(c) {
    if (c.length >= 7) return [c[0], c[1], c[2], c[3], c[4], c[5], c[6]];
    if (c.length >= 5) return [c[0], c[1], c[2], '', c[3], c[4], ''];
    return [c[0], c[1], '', '', c[2], c[3], ''];
  }

  function importar_(ss, texto) {
    var filasNuevas = [], descartadas = [];
    String(texto || '').split(/\r?\n/).forEach(function (linea, i) {
      if (!linea.trim()) return;
      var c = linea.split(linea.indexOf('\t') >= 0 ? '\t' : ';').map(function (x) { return String(x).trim(); });
      // Cabecera: la saltamos si huele a nombres de columna.
      if (i === 0 && /curso/i.test(c[0] || '') && /c(ó|o)digo/i.test(linea)) return;
      var r = mapear_(c); // [curso, área, RA, pesoRA, código, texto, pesoCriterio]
      if (!r[0] || !r[4] || !r[5]) {
        descartadas.push('Línea ' + (i + 1) + ': faltan curso, código o texto.');
        return;
      }
      var pRA = r[3] === '' ? '' : Number(String(r[3]).replace(',', '.'));
      var pCr = r[6] === '' || r[6] == null ? '' : Number(String(r[6]).replace(',', '.'));
      if (pRA !== '' && isNaN(pRA)) { descartadas.push('Línea ' + (i + 1) + ': peso de RA no numérico.'); return; }
      if (pCr !== '' && isNaN(pCr)) { descartadas.push('Línea ' + (i + 1) + ': peso de criterio no numérico.'); return; }
      filasNuevas.push([r[0], r[1] || '', r[2] || '', pRA, r[4], r[5], pCr, '']);
    });
    var res = guardarFilas_(ss, filasNuevas);
    res.descartadas = descartadas;
    return res;
  }

  /**
   * Escribe filas canónicas [curso, área, RA, pesoRA, código, texto, pesoCriterio]:
   * reemplaza por completo cada bloque curso+área que aparezca (reimportar no
   * duplica) y conserva el resto. Guardado compartido por el pegado y por Séneca.
   */
  function guardarFilas_(ss, filasNuevas) {
    if (!filasNuevas.length) return { ok: false, error: 'No se encontró ninguna fila válida.' };
    // Códigos duplicados dentro del mismo bloque: aviso claro antes de guardar.
    var vistos = {};
    for (var j = 0; j < filasNuevas.length; j++) {
      var k = filasNuevas[j][0] + '||' + filasNuevas[j][1] + '||' + filasNuevas[j][4];
      if (vistos[k]) return { ok: false, error: 'Código repetido: ' + filasNuevas[j][4] + ' (en ' + filasNuevas[j][1] + ').' };
      vistos[k] = 1;
    }
    var sh = hoja_(ss);
    var bloques = {};
    filasNuevas.forEach(function (f) { bloques[f[0] + '||' + f[1]] = 1; });
    var conservadas = (sh.getLastRow() < 2 ? [] : sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues())
      .filter(function (f) { return f[0] && !bloques[String(f[0]).trim() + '||' + String(f[1]).trim()]; });
    var todas = conservadas.concat(filasNuevas);
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 8).clearContent();
    if (todas.length) sh.getRange(2, 1, todas.length, 8).setValues(todas.map(sinFormulas_));
    return { ok: true, filas: filasNuevas.length, bloques: Object.keys(bloques).length, resumen: resumen_(ss) };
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

  function importarSeneca_(ss, csvCriterios, csvPonRA, csvPonCE) {
    var p = parsearSeneca_(csvCriterios, csvPonRA, csvPonCE);
    if (!p.ok) return p;
    var res = guardarFilas_(ss, p.filas);
    if (res.ok) res.descartadas = [];
    return res;
  }

  /** Borra un bloque curso+área completo. */
  function borrar_(ss, curso, area) {
    var sh = hoja_(ss);
    if (sh.getLastRow() < 2) return { ok: true, resumen: [] };
    var datos = sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues()
      .filter(function (f) {
        return f[0] && !(String(f[0]).trim() === curso && String(f[1]).trim() === area);
      });
    sh.getRange(2, 1, sh.getLastRow() - 1, 8).clearContent();
    if (datos.length) sh.getRange(2, 1, datos.length, 8).setValues(datos.map(sinFormulas_));
    return { ok: true, resumen: resumen_(ss) };
  }

  /** Detalle de un bloque para el editor de pesos: RA con sus criterios. */
  function detalle_(ss, curso, area) {
    var ras = {}, orden = [];
    filas_(ss).forEach(function (f) {
      if (f.curso !== curso || f.area !== area) return;
      var k = f.competencia || '';
      if (!ras[k]) { ras[k] = { ra: k, raTexto: f.raTexto || '', peso: f.pesoRA, criterios: [] }; orden.push(k); }
      if (ras[k].peso === '' && f.pesoRA !== '') ras[k].peso = f.pesoRA;
      if (!ras[k].raTexto && f.raTexto) ras[k].raTexto = f.raTexto;
      ras[k].criterios.push({ codigo: f.codigo, texto: f.texto, peso: f.pesoCriterio });
    });
    return { curso: curso, area: area, ras: orden.map(function (k) { return ras[k]; }) };
  }

  /**
   * Edición de un bloque tras importar: corrige TEXTOS (de criterio y de RA) y
   * PESOS (de RA y de criterio). No toca los códigos (son la ligadura con las
   * notas ya puestas). cambios = {ras: {raEtiqueta: {peso, texto} | peso},
   * criterios: {codigo: {texto, peso} | peso}} — cada campo es opcional.
   */
  function guardarBloque_(ss, curso, area, cambios) {
    var sh = hoja_(ss);
    if (sh.getLastRow() < 2) return { ok: true };
    var n = sh.getLastRow() - 1;
    var datos = sh.getRange(2, 1, n, 8).getValues();
    var pr = (cambios && cambios.ras) || {}, cr = (cambios && cambios.criterios) || {};
    var num = function (v) {
      if (v === '' || v == null) return '';
      var x = Number(String(v).replace(',', '.'));
      return isNaN(x) ? '' : x;
    };
    datos.forEach(function (f) {
      if (String(f[0]).trim() !== curso || String(f[1]).trim() !== area) return;
      var ra = String(f[2]).trim(), cod = String(f[4]).trim();
      if (ra in pr) {
        var rp = pr[ra];
        if (rp && typeof rp === 'object') {
          if ('peso' in rp) f[3] = num(rp.peso);
          if ('texto' in rp && rp.texto != null) f[7] = String(rp.texto).trim();
        } else {
          f[3] = num(rp);
        }
      }
      if (cod in cr) {
        var c = cr[cod];
        if (c && typeof c === 'object') {
          if ('peso' in c) f[6] = num(c.peso);
          if ('texto' in c && c.texto != null) f[5] = String(c.texto).trim();
        } else {
          f[6] = num(c); // compatibilidad: un número suelto es el peso
        }
      }
    });
    sh.getRange(2, 1, n, 8).setValues(datos.map(sinFormulas_));
    return { ok: true };
  }

  return { filas_: filas_, resumen_: resumen_, importar_: importar_, borrar_: borrar_,
    detalle_: detalle_, guardarBloque_: guardarBloque_,
    importarSeneca_: importarSeneca_, parsearSeneca_: parsearSeneca_ };
})();

/** Bloques de criterios propios del profe (curso+área con nº de RA/criterios). */
function getMapaPropio() {
  return MapaPropio.resumen_(abrirCuaderno_());
}

/** Importa criterios propios pegados desde una hoja. Devuelve {ok, ...}. */
function importarMapaPropio(texto) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return MapaPropio.importar_(ss, texto); }, 'El mapa');
}

/**
 * Importa RA, criterios y ponderaciones desde los CSV que exporta Séneca.
 * El de criterios es obligatorio; los dos de ponderación, opcionales.
 */
function importarSenecaMapaPropio(csvCriterios, csvPonRA, csvPonCE) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () {
    return MapaPropio.importarSeneca_(ss, csvCriterios, csvPonRA, csvPonCE);
  }, 'El mapa');
}

/** Elimina un bloque curso+área de criterios propios. */
function eliminarMapaPropio(curso, area) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return MapaPropio.borrar_(ss, curso, area); }, 'El mapa');
}

/** Detalle de un bloque (RA + criterios con pesos) para el editor. */
function getMapaPropioDetalle(curso, area) {
  return MapaPropio.detalle_(abrirCuaderno_(), curso, area);
}

/** Guarda la edición de un bloque: textos de criterio y pesos (RA y criterio). */
function guardarBloqueMapaPropio(curso, area, cambios) {
  var ss = abrirCuaderno_();
  return conLockUsuario_(function () { return MapaPropio.guardarBloque_(ss, curso, area, cambios); }, 'El mapa');
}
