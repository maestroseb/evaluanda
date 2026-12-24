/**
 * Promocionar al nuevo curso: duplica un grupo en otro curso académico,
 * reutilizando su estructura (clases, unidades y actividades) SIN notas. El
 * alumnado se copia con ids nuevos, de modo que el grupo nuevo empieza limpio y
 * el profe solo tiene que ajustar la lista (altas/bajas del curso siguiente).
 *
 * Si además el grupo SUBE DE NIVEL (p. ej. 4º→5º), los criterios vinculados a
 * las actividades se remapean al nivel destino sustituyendo el nivel dentro del
 * código (LCL.4.4.1 → LCL.5.4.1) y validándolos contra el catálogo del nivel
 * nuevo. Los que no tengan correspondencia se quedan sin asignar (LOMLOE no
 * garantiza equivalencia entre niveles).
 */

/**
 * Duplica el grupo `claseId` en el curso de destino. `cursoDestino` es el ID de
 * un curso EXISTENTE (para no crear duplicados); si en su lugar se pasa
 * `opciones.nuevoCurso = { anio, nombre }`, se crea un curso nuevo y el grupo se
 * archiva bajo su id. `opciones` también trae las casillas de qué copiar
 * (incluirClases/incluirUnidades/incluirActividades, en cascada). Si
 * `nivelDestino` cambia respecto al nivel del grupo, sube de nivel y remapea los
 * criterios. Devuelve {clase, curso, etiqueta, nivel, criteriosSinAsignar}.
 */
function promocionarGrupo(claseId, cursoDestino, nivelDestino, opciones) {
  return Promocion.grupo_(abrirCuaderno_(), claseId, cursoDestino, nivelDestino, opciones);
}


var Promocion = (function () {

  /** Dígito de nivel a partir del nombre del curso ("4º Primaria" → "4"). */
  function digitoNivel_(curso) {
    var m = /^\s*(\d+)/.exec(String(curso || ''));
    return m ? m[1] : '';
  }

  /** Id del alumno/a en el curso de destino: el mismo para el mismo id viejo y destino. */
  function idPromovido_(id, destino) {
    var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, id + '|' + destino, Utilities.Charset.UTF_8);
    return 'a_' + d.slice(0, 4).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
  }

  /**
   * Remapea una lista de criterios de un nivel a otro sustituyendo el dígito de
   * nivel (2º token del código) y conservando solo los que existan en destino.
   * Si no se puede mapear (niveles sin dígito, p. ej. Infantil) devuelve [].
   */
  function remapearCriterios_(criterios, dOrigen, dDestino, validos) {
    var out = [];
    if (!dOrigen || !dDestino) return out;
    (criterios || []).forEach(function (cod) {
      var p = String(cod).split('.');
      if (p[1] !== dOrigen) return;            // no encaja el patrón → sin asignar
      p[1] = dDestino;
      var nuevo = p.join('.');
      if (validos[nuevo]) out.push(nuevo);      // solo si existe en el nivel destino
    });
    return out;
  }

  function grupo_(ss, claseId, cursoDestino, nivelDestino, opciones) {
    opciones = opciones || {};
    var orig = Clases.obtener_(ss, claseId); // lanza si el grupo no existe

    // Curso de destino: o un curso EXISTENTE (por su id, para no duplicar), o uno
    // NUEVO que se crea aquí con su año y —si se indicó— su nombre. Al crearlo se
    // materializa (id interno propio) y el grupo se archiva bajo ESE id, no bajo
    // el año pelado; así no aparece un curso duplicado junto a los que ya tienes.
    var destinoId = String(cursoDestino || '').trim();
    var nuevo = opciones.nuevoCurso;
    if (nuevo && nuevo.anio && String(nuevo.anio).trim()) {
      destinoId = Cursos.guardar_(ss, {
        anio: String(nuevo.anio).trim(),
        nombre: String(nuevo.nombre || '').trim()
      });
    }
    if (!destinoId) throw new Error('Falta el curso académico de destino.');

    // Nivel destino: si no se indica, se mantiene el del grupo (misma etapa).
    var nivel = (nivelDestino && String(nivelDestino).trim()) || orig.curso;
    var cambiaNivel = (nivel !== orig.curso);
    if (orig.cursoAcademico === destinoId && !cambiaNivel) {
      throw new Error('El grupo ya está en ese curso académico y nivel.');
    }

    // Qué copiar (casillas en cascada): el grupo y su alumnado se copian SIEMPRE;
    // clases, unidades y actividades son opcionales y dependen en cascada de la
    // de arriba (sin clases no hay unidades; sin unidades no hay actividades).
    var incClases = opciones.incluirClases !== false;
    var incUnidades = incClases && opciones.incluirUnidades !== false;
    var incActs = incUnidades && opciones.incluirActividades !== false;

    var dOrigen = digitoNivel_(orig.curso);
    var dDestino = digitoNivel_(nivel);
    // A otra etapa (6º Primaria → 1º ESO) los códigos no se corresponden (LCL.6.x no es LCL.1.x
    // de ESO): sin criterios válidos, las actividades pasan sin criterios para asignarlos.
    var otraEtapa = Curriculo.otraEtapa(orig.curso, nivel);
    var validos = cambiaNivel ? (otraEtapa ? {} : Curriculo.codigosDeNivel(nivel)) : null;
    var sinAsignar = 0; // criterios que no encontraron correspondencia

    // Alumnado con los mismos nombres pero ids nuevos: sin notas heredadas. El id nuevo
    // sale del viejo y del curso de destino: quien está en dos grupos (optativas) sigue
    // siendo la misma persona al promocionar ambos. Si un grupo de destino ya tiene a todo
    // este alumnado (y solo él) con esos ids, es repetir la promoción: ids al azar (otra copia, sin enlazar).
    var idNuevo = {}, derivados = (orig.alumnos || []).map(function (a) { return idPromovido_(a.id, destinoId); });
    var repetida = derivados.length > 0 && Clases.listar_(ss).some(function (c) {
      if (c.cursoAcademico !== destinoId || c.ids.length !== derivados.length) return false; // una optativa puede ser parte de otro grupo
      var hay = {}; c.ids.forEach(function (id) { hay[id] = true; });
      return derivados.every(function (id) { return hay[id]; });
    });
    var alumnos = (orig.alumnos || []).map(function (a, i) {
      idNuevo[a.id] = repetida ? Datos.nuevoId_('a') : derivados[i];
      return { nombre: a.nombre, id: idNuevo[a.id] };
    });
    var nueva = Clases.crear_(ss, {
      nombre: orig.nombre, curso: nivel, alumnos: alumnos,
      color: orig.color, icono: orig.icono, cursoAcademico: destinoId
    });

    if (incClases) {
      // Una sola lectura de _actividades para todo el grupo (solo si van a hacer
      // falta), en vez de una lectura completa de la hoja por cada unidad.
      var actsPorUnidad = incActs ? Actividades.porUnidad_(ss) : null;
      // Una clase de solo parte del grupo (optativa…) sigue con los suyos (idNuevo: id viejo → nuevo).
      // Duplica cada clase (evaluación) del grupo con su estructura, sin notas.
      Evaluaciones.listar_(ss)
        .filter(function (e) { return e.claseId === claseId; })
        .forEach(function (ev) {
          var nEval = Evaluaciones.crear_(ss, {
            claseId: nueva.claseId, area: ev.area, nombre: ev.nombre,
            color: ev.color, icono: ev.icono,
            alumnado: ev.alumnado ? ev.alumnado.map(function (id) { return idNuevo[id]; }).filter(Boolean) : null
          });
          if (!incUnidades) return;
          // Las unidades se copian con su número (orden) y se le pasa a crear_,
          // que así no relee la hoja en cada iteración (O(n)).
          Unidades.listar_(ss, ev.evalId).forEach(function (u) {
            var nu = Unidades.crear_(ss, nEval.evalId, u.nombre, u.orden); // conserva su número
            if (!incActs) return;
            Actividades.copiarLista_(ss, nu.unidadId, actsPorUnidad[u.unidadId] || [], function (a) {
              var criterios = a.criterios || [];
              if (cambiaNivel) {
                var remap = remapearCriterios_(criterios, dOrigen, dDestino, validos);
                sinAsignar += (criterios.length - remap.length);
                criterios = remap;
              }
              // El mapa criterio↔indicador de una columna rúbrica es POSICIONAL:
              // se remapea código a código conservando cada posición ('' = ese
              // indicador queda sin criterio en el nivel nuevo).
              var rubMap = a.rubMap || [];
              if (cambiaNivel && rubMap.length) {
                rubMap = rubMap.map(function (cod) {
                  return cod ? (remapearCriterios_([cod], dOrigen, dDestino, validos)[0] || '') : '';
                });
              }
              // Copia fiel de la estructura: se permite siempre quedar sin
              // criterios (la actividad original pudo quedarse sin ellos en una
              // promoción anterior; si no, la copia fallaría a medias).
              return {
                nombre: a.nombre, criterios: criterios, numItems: a.numItems,
                tipo: a.tipo, desglose: a.desglose,
                rubricaId: a.rubricaId, rubMap: rubMap, evidencia: a.evidencia, escala: a.escala,
                saberes: Actividades.saberesCopia_(a.saberes, criterios, cambiaNivel)
              };
            });
          });
        });
    }

    // Etiqueta para el aviso: nombre del curso si lo tiene, si no su año.
    var mat = Cursos.materializados_(ss);
    var fichaDest = mat[destinoId];
    var etiqueta = (fichaDest && (fichaDest.nombre || fichaDest.anio)) || destinoId;
    return { clase: nueva, curso: destinoId, etiqueta: etiqueta, nivel: nivel, criteriosSinAsignar: sinAsignar, otraEtapa: otraEtapa };
  }

  return { grupo_: grupo_ };
})();
