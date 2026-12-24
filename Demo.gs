/**
 * Datos de EJEMPLO para estrenar la app.
 *
 * Quien instala Evaluanda por primera vez ve una pantalla vacía y no sabe por
 * dónde empezar. Este generador crea, de un clic, un conjunto coherente y
 * BORRABLE: un grupo con alumnado, una clase en un área con criterios reales
 * del mapa curricular, una unidad con actividades ya evaluadas (con notas) y
 * una rúbrica de muestra. Así se ve el funcionamiento completo sin teclear nada.
 *
 * No duplica lógica: se apoya en las MISMAS funciones públicas que usa la
 * interfaz (crearClase, crearEvaluacion, crearUnidad, crearActividades,
 * guardarNotasUnidad, crearRubrica), de modo que la validación, el cifrado de
 * nombres y la serialización son exactamente los de siempre.
 *
 * Es idempotente en lo esencial: cada llamada crea un grupo NUEVO (con su id),
 * así que pulsarlo dos veces genera dos ejemplos, no un error. El profe borra
 * lo que sobre desde la interfaz.
 */
function crearDatosEjemplo() {
  var ss = abrirCuaderno_();

  // 1) Elige un área + curso que tenga criterios de verdad en el mapa cargado.
  //    Preferimos estrenar con algo reconocible de PRIMARIA —Lengua de 3º—, que
  //    encaja con las actividades de ejemplo (lectura, comprensión, escritura).
  //    Se puntúan los combos y gana el de mayor puntuación con ≥2 criterios:
  //    Lengua de 3º > otra de Primaria > cualquiera, y se penaliza Infantil para
  //    que solo salga si no hubiera nada mejor. Si el mapa no trae ninguna con
  //    criterios (instalación sin currículo), se crea la clase «sin criterios» y
  //    las actividades llevan nota simple.
  var propias = MapaPropio.filas_(ss);
  var combos = Curriculo.listarAreasCursos(propias) || [];
  function puntuarCombo_(c) {
    var p = 0;
    if (/Primaria/i.test(c.curso)) p += 2;      // etapa preferida
    if (/^\s*3º\s*Primaria/i.test(c.curso)) p += 2; // curso concreto de estreno
    if (/Lengua/i.test(c.area)) p += 3;         // área concreta de estreno
    if (/Infantil/i.test(c.curso)) p -= 5;      // evita Infantil salvo sin más
    return p;
  }
  var elegido = null, criterios = [], mejorP = -Infinity;
  for (var i = 0; i < combos.length; i++) {
    var cs = Curriculo.criteriosDe(combos[i].curso, combos[i].area, propias) || [];
    if (cs.length < 2) continue;
    var p = puntuarCombo_(combos[i]);
    if (p > mejorP) { mejorP = p; elegido = combos[i]; criterios = cs; }
  }
  var curso = elegido ? elegido.curso : '3º Primaria';
  var area = elegido ? elegido.area : '';
  var cods = criterios.slice(0, 4).map(function (c) { return c.codigo; });
  var color = '#4f8cff';

  // 2) Grupo con alumnado ficticio (el apellido «Ejemplo» deja claro que es demo).
  var nombres = ['Ana Ejemplo', 'Bruno Ejemplo', 'Carla Ejemplo',
    'Diego Ejemplo', 'Elena Ejemplo', 'Hugo Ejemplo'];
  var grupo = crearClase({
    nombre: 'Grupo de ejemplo', curso: curso, color: color, icono: '',
    alumnos: nombres.map(function (n) { return { nombre: n }; })
  });
  var alIds = (grupo.alumnos || []).map(function (a) { return a.id; });

  // 3) Clase (evaluación) de ese grupo en el área elegida.
  var evalu = crearEvaluacion({
    claseId: grupo.claseId, area: area, color: color, icono: '',
    nombre: area || 'Clase de ejemplo',
    sinCriterios: cods.length ? false : true
  });

  // 4) Unidad.
  var unidad = crearUnidad(evalu.evalId, 'Unidad de ejemplo');

  // 5) Actividades (tipo «items» con 10 ítems: así el valor guardado ES la nota
  //    de 0 a 10). Cada una toca uno o dos criterios de los disponibles.
  var defsAct = [
    { nombre: 'Lectura en voz alta',  criterios: cods.slice(0, 1), numItems: 10 },
    { nombre: 'Comprensión lectora',  criterios: cods.slice(0, 2), numItems: 10 },
    { nombre: 'Expresión escrita',    criterios: cods.slice(1, 3), numItems: 10 },
    { nombre: 'Trabajo en equipo',    criterios: cods.slice(2, 4), numItems: 10 }
  ];
  var acts = crearActividades(unidad.unidadId, defsAct);

  // 6) Notas variadas (para que se vea el semáforo de colores). El bloque es
  //    { actividadId: { alumnoId: valor } }; con 10 ítems, valor = nota.
  var patrones = [
    [9, 7, 5, 8, 4, 6],
    [8, 6, 7, 9, 5, 3],
    [7, 8, 4, 6, 9, 5],
    [6, 9, 8, 7, 5, 7]
  ];
  var items = {};
  acts.forEach(function (act, ai) {
    var fila = {}, p = patrones[ai % patrones.length];
    alIds.forEach(function (id, si) { fila[id] = p[si % p.length]; });
    items[act.actividadId] = fila;
  });
  guardarNotasUnidad(unidad.unidadId, items);

  // 7) Rúbrica de muestra en el banco (reutilizable en cualquier columna).
  crearRubrica({
    nombre: 'Rúbrica de ejemplo: exposición oral',
    indicadores: [
      { texto: 'Claridad y vocalización', peso: 1 },
      { texto: 'Contenido y orden de las ideas', peso: 1 },
      { texto: 'Uso de apoyos y ejemplos', peso: 1 }
    ],
    niveles: [
      { etiqueta: 'Insuficiente', valor: 0 },
      { etiqueta: 'Adecuado', valor: 5 },
      { etiqueta: 'Bien', valor: 7 },
      { etiqueta: 'Excelente', valor: 10 }
    ],
    criterios: cods.slice(0, 2)
  });

  return {
    ok: true,
    resumen: 'Datos de ejemplo creados: un grupo con ' + nombres.length +
      ' alumnos/as, una clase' + (area ? ' de ' + area : '') +
      ', una unidad con ' + defsAct.length + ' actividades evaluadas y una rúbrica.',
    // Estado inicial YA recalculado: así el cliente pinta de una sola llamada,
    // sin un segundo viaje al servidor para releer todo lo recién creado.
    estado: getEstadoInicial()
  };
}
