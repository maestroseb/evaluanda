/**
 * Configuración global de la aplicación.
 *
 * Valores comunes a todas las instalaciones. Lo propio de cada una (comunidad,
 * mapa) va en las propiedades del script: ver Instancia.gs.
 */
var CONFIG = {
  // Nombre visible de la aplicación (marca única para todas las instalaciones):
  // título de la pestaña, barra lateral y nombre del cuaderno de Drive.
  // La comunidad autónoma y el mapa curricular son de cada instalación y viven
  // en las propiedades del script (ver Instancia.gs).
  NOMBRE_APP: 'Evaluanda',

  // Alternativa/legado: hoja de cálculo con el mapa completo. Solo la usa el
  // Exportador para regenerar los JSON de data/.
  MAPA_CURRICULAR_ID: '',

  // Versión del esquema de datos del cuaderno. Permite migraciones futuras.
  // v2: campo "icono" en las evaluaciones (icono SVG por clase).
  // v3: campo "nombre" en las evaluaciones (título editable, por defecto el área).
  // v4: campos "color" e "icono" en los grupos (_clases).
  // v5: notas por unidad en _notas (un JSON por unidad); _items pasa a ser
  //     copia de seguridad congelada tras la migración.
  // v6: campo "orden" en evaluaciones y grupos (reordenar tarjetas arrastrando).
  // v7: campo "cursoAcademico" en evaluaciones y grupos (multi-curso en un solo
  //     cuaderno; la interfaz filtra por el curso académico activo).
  // v8: se retira la pestaña legado _items (las notas viven solo en _notas). La
  //     migración _items→_notas ya no forma parte del código.
  // v9: columna "bajas" en _clases: alumnado retirado de la lista (id + nombre
  //     cifrado). Si se re-añade a alguien con el mismo nombre, recupera su id
  //     y con él todas sus notas (reincorporación).
  // v10: columna "tipo" en _actividades: tipos de columna en la rejilla
  //      (items = actual, nota directa, check, contador, escalas IN-SB y
  //      POC-EXC, y "texto" = observación libre, siempre informativa; el blob
  //      de _notas admite cadenas para ese tipo). Los criterios pueden ir
  //      vacíos en cualquier tipo (columna informativa: no cuenta).
  // v11: columna "desglose" en _actividades: con varios criterios, la actividad
  //      puede llevar nota independiente por criterio; el blob de _notas guarda
  //      entonces un objeto {criterio: valor} en vez de un número.
  // v12: pestaña "_rubricas": banco de rúbricas del profe (indicadores, niveles
  //      y, opcionalmente, criterios de evaluación asociados). Migración no
  //      destructiva: solo añade la pestaña; ningún dato existente se toca. La
  //      superficie de UI va oculta tras la bandera FLAGS.rubricas.
  // v13: columna "rubricaId" en _actividades: una columna de tipo "rubrica" se
  //      engancha a una rúbrica del banco. El blob de _notas guarda, para ese
  //      tipo, el nivel elegido por indicador; la nota /10 se calcula al vuelo.
  // v14: columna "rubMap" en _actividades: mapa criterio↔indicador de una
  //      columna rúbrica. Vacío = criterios globales (toda la rúbrica → los
  //      criterios de la columna); con contenido = un criterio por indicador
  //      (JSON: un código por posición de indicador). Así una misma rúbrica se
  //      asocia a criterios distintos según el área de la clase.
  // v15: columna "archivado" en _clases y _evaluaciones: quitar de la vista sin
  //      eliminar. Un grupo archivado oculta también sus clases (derivado, sin
  //      tocar sus filas); una clase puede archivarse suelta. Restaurable desde
  //      la sección "Archivados" de cada lista.
  // v16: pestaña "_planner": planificador de sesiones del profe. Una sesión es
  //      contenido reutilizable (título, descripción, criterios) con
  //      asignaciones por clase (evalId + fecha + estado): la misma
  //      planificación sirve para varios grupos del mismo nivel y cada uno
  //      avanza a su ritmo. Migración no destructiva: solo añade la pestaña.
  //      La superficie de UI va oculta tras la bandera FLAGS.planner.
  // v17: columna "horario" en _evaluaciones: días de la semana (y hora
  //      opcional) en que se imparte cada clase (JSON [{dia:0-6, hora}],
  //      0 = lunes). Lo usa el planificador para enseñar los huecos sin
  //      sesión de cada día y sugerir fechas al asignar.
  // v18: pestaña "_provisionales": clases provisionales del planificador (solo
  //      nombre, sin grupo ni alumnado), para montar el horario y planificar
  //      ANTES de crear grupos y clases (principio de curso). Al vincularlas a
  //      una clase real, su horario y sus sesiones pasan a ella.
  // v19: una clase (evaluación) puede existir SIN grupo y sin área todavía:
  //      se crea desde el planificador y se completa (grupo + área) al pulsarla
  //      en "Clases". Sustituye a las clases provisionales, que se migran solas
  //      a clases reales sin grupo (conservando su horario y sus sesiones); la
  //      pestaña _provisionales queda vacía tras la migración.
  // v20: columna "tipo" en _planner: una sesión puede ser 'clase' (por defecto,
  //      con grupos), 'evento' (reunión, examen… sin grupo, fila OTROS) o
  //      'aviso' (recordatorio de la semana). Aditiva: las filas sin tipo son
  //      'clase'. También se guarda 'observaciones' por asignación (nota del
  //      desvío en cada grupo), dentro del JSON de asignaciones (sin columna).
  // v21: pestaña "_planUnidades": unidades de planificación del profe, por
  //      materia/área e independientes de las unidades de evaluación (una
  //      sesión puede colgar de una). Columna "unidadId" en _planner (a qué
  //      unidad de planificación pertenece la sesión). Aditiva.
  // v22: columna "curso" en _planUnidades: las unidades de planificación van por
  //      materia Y curso (una misma materia tiene unidades distintas en cursos
  //      distintos). Aditiva; las filas sin curso quedan como "sin curso".
  // v23: pestaña "_calendario": calendario de cada curso académico (fecha de
  //      inicio y fin + festivos). Lo usa el planificador para sugerir fechas
  //      saltando findes y festivos y para señalar los días no lectivos.
  // v24: columnas "paginas" y "deberes" en _planner (campos rápidos de la
  //      sesión, p. ej. «12-13» y «1-4»). Aditivas. El orden de las sesiones
  //      dentro de una unidad de planificación se guarda en la columna "orden"
  //      ya existente (reordenables arrastrando).
  // v25: pestaña "_calsync": vínculo clase↔calendario de Google (para compartir
  //      con las familias). Una fila por clase: evalId + calendarId creado por la
  //      app (scope calendar.app.created). Aditiva. La sincronización es
  //      unidireccional (Evaluanda manda) y va tras FLAGS.planner.
  // v28: columnas "categoria" y "actaUrl" en _planner. La categoría clasifica
  //      los EVENTOS (claustro, equipo de ciclo, tutoría, formación, plazo,
  //      salida): le da color propio en el calendario y permite tener las
  //      reuniones junto a las clases sin inventarse grupos. actaUrl guarda el
  //      Doc del acta que crea la app para ese evento. Aditiva.
  // v30: pestaña "_fotos": foto (miniatura) de cada alumno/a. Una fila por foto
  //      (claseId + alumnoId + fileId del archivo privado en Drive + fecha). Las
  //      imágenes NO viven en la hoja: se guardan comprimidas en una carpeta
  //      privada del Drive del profe (scope drive.file) y aquí solo va el enlace
  //      (fileId). Migración aditiva no destructiva: solo añade la pestaña.
  // v31: columna "sinCriterios" en _evaluaciones y "peso" en _actividades. Una
  //      clase puede evaluar un área SIN criterios (Religión, ATEDU, centros de
  //      adultos…): la nota de unidad es la media PONDERADA de sus actividades
  //      (por "peso"), no de los criterios. El "peso" también pondera, en las
  //      clases con criterios, la aportación de cada actividad a su criterio.
  //      Aditivas: peso vacío = 1 (comportamiento idéntico al de antes).
  // v33: pestaña "_informes": textos que el profe rellena para el informe
  //      individual de cada alumno/a (comportamiento/actitud, recomendaciones y
  //      observaciones). Una fila por evaluación (evalId + datos JSON
  //      {alumnoId:{c,r,o}}); los textos van CIFRADOS como las observaciones.
  //      Migración aditiva no destructiva: solo añade la pestaña.
  // v34: pestaña "_evidencias": una foto (opcional) asociada a una CELDA de la
  //      rejilla —el trabajo de un alumno/a en una actividad concreta— como
  //      prueba a la hora de calificar (p. ej. un trabajo de Plástica). Una fila
  //      por celda (unidadId + actividadId + alumnoId + fileId del archivo
  //      privado en Drive + fecha). Como en "_fotos", la imagen NO vive en la
  //      hoja: se guarda comprimida en una carpeta privada del Drive del profe
  //      (scope drive.file) y aquí solo va el enlace. Se carga BAJO DEMANDA (al
  //      abrir la celda). Migración aditiva no destructiva: solo añade la pestaña.
  // v35: columna "evidencia" en _actividades: marca (opt-in) que una columna
  //      admite adjuntar una foto-prueba por celda, para que la cámara solo salga
  //      donde el profe la quiere. Aditiva: vacío = no (comportamiento de antes).
  // v36: columna "enlace" en _planner: enlace de la videollamada de una reunión o
  //      evento telemático (Meet, Zoom…). Se muestra en el editor y en la lista de
  //      reuniones, y viaja al evento de «Mi agenda» para que el recordatorio del
  //      móvil lleve el enlace. Aditiva: vacío = sin enlace (comportamiento de antes).
  // v37: columna "cursoAcademico" en _planner y _planUnidades: separa en el
  //      cuaderno único las sesiones/unidades de un curso escolar de las de otro.
  //      El servidor entrega al cliente solo las del curso activo. Aditiva y
  //      fail-safe: vacío = se ve siempre (una migración perezosa la rellena).
  // v38: columnas "color" y "anchoObs" en _actividades. "color" tiñe la columna
  //      en la rejilla del evaluador (HEX; vacío = sin color, comportamiento de
  //      antes); "anchoObs" fija el ancho de una columna de Observación (s/m/l;
  //      vacío = por defecto). Ambas aditivas: vacío = como hasta ahora.
  // v42: columna "carpeta" en _actividades: agrupa columnas de la rejilla en
  //      carpetas plegables (solo visual). Aditiva: vacío = columna suelta.
  // v43: columna "carpetas" en _unidades: las carpetas de la unidad con su
  //      nombre y color; la actividad guarda el id de la suya. Aditiva.
  //      Cada carpeta puede llevar además "criterios" (carpeta-instrumento): va
  //      en el mismo JSON, así que no cambia el esquema.
  // v44: pestaña "_apuntes": las notas personales del profe («Notas» de la barra
  //      lateral), sin fecha ni clase. Una fila por pestaña de nota (id, título,
  //      color, orden, html, actualizado); título y texto van CIFRADOS (pueden
  //      nombrar alumnado). Migración aditiva: solo añade la pestaña.
  // v45: pestaña "_tareas": tareas del profe con inicio/vencimiento opcionales y
  //      clase opcional (pestaña fija «Tareas» de las Notas). El texto va
  //      CIFRADO. Migración aditiva: solo añade la pestaña.
  // v46: columna "sesionId" en _tareas: la tarea pertenece a una sesión, reunión
  //      o evento (caja «Tareas» de su editor). Aditiva: vacío = tarea suelta.
  // v47: columna "calculo" en _actividades: config de una columna de tipo
  //      «calculo» ({op, fuentes:[actividadId]}); solo informativa.
  //      Aditiva: vacío = columna normal.
  // v48: columna "classroom" en _clases (vínculo del grupo con su curso de
  //      Classroom: {c: courseId, m: mapa alumnoId→userId CIFRADO}) y en
  //      _actividades (columna importada de una tarea: {c, t: courseWorkId,
  //      b: con borradores, u: {alumnoId: valor importado}}). Aditivas.
  // v49: columna "escala" en _actividades: copia de la escala personalizada
  //      ({id, nombre, niveles:[{id, cod, nombre, nota}]}) de una columna de
  //      tipo «personal». Aditiva: vacío = columna normal.
  // v50: columna "meta" en _papelera (nombre, color, contexto, contenedor y
  //      lote de cada entrada, para pintarla sin leer la foto). Aditiva.
  // v51: pestaña _planos (plano de clase de cada grupo: un JSON por grupo).
  // v52: columna "saberes" en _actividades: saberes básicos marcados en la
  //      actividad (códigos oficiales, p. ej. ["LC.02.B.3.5"]). Aditiva.
  // v53: columna "evaluaciones" en _calendario: fin de la 1.ª y 2.ª evaluación
  //      (JSON ['YYYY-MM-DD'|'', …]; vacío = deducido de Navidad y Semana Santa). Aditiva.
  // v54: columna "fechasPerdidas" en _planner: grupo y fecha que una sesión de
  //      clase tenía y perdió al editarla ([{evalId, fecha}]), para devolverla. Aditiva.
  // v55: columna "numero" en _planUnidades: número de la unidad creada en el
  //      planificador (el de la clase manda si también está en una). Aditiva.
  // v56: pestaña _notasEval (nota de cada evaluación de Séneca por clase: un JSON por clase). Aditiva.
  // v57: columnas "acs" (ya en uso, sin cabecera) y "alumnado" en _evaluaciones: alumnado de
  //      la clase cuando es solo parte del grupo (JSON [alumnoId]; vacío = todo el grupo). Aditiva.
  ESQUEMA_VERSION: 57,
  // Compatibilidad con la API del conector de IA (tools/mcp): súbelo (y también
  // ESQUEMA_VERSION, para que la app lo apunte en el cuaderno) con cualquier cambio
  // que una API ANTERIOR pudiera estropear al escribir: una columna que cambia de
  // sentido o de formato, un JSON de celda con claves nuevas que los normalizadores
  // de antes tirarían (p. ej. las carpetas de _unidades), una hoja que se quita...
  // Las columnas nuevas al final NO lo necesitan. Con él más alto que el del código
  // descargado, la API para y pide el código nuevo (ver api.js esquemaCompatible_).
  MCP_COMPAT: 1,

  // Correo de quien responde de esta instalación: sale en «Acerca de» si el contador de
  // uso está activo, y a esa cuenta se le enseñan ahí los tiempos de carga. Otra
  // instalación pone el suyo en la propiedad del script RESPONSABLE (ver Instancia.gs).
  RESPONSABLE: '',

  // Contador de uso (opcional). Un mini-proyecto aparte —desplegado como
  // «ejecutar como YO»— recibe un ping diario por usuario y anota quién entra
  // en una hoja privada del autor. Ver docs/contador/README.md.
  // Con URL vacía el contador queda DESACTIVADO (la app funciona igual).
  //
  // NO pongas aquí tu URL ni tu token: el despliegue automático sobrescribe
  // este archivo con el del repositorio y los perderías en el siguiente merge
  // (además de acabar publicados en GitHub si se subieran). Van en las
  // PROPIEDADES DEL SCRIPT, con los nombres USO_URL y USO_TOKEN:
  //   Apps Script → ⚙ Configuración del proyecto → Propiedades de la secuencia
  //   de comandos → Añadir propiedad.
  // Se leen en usoConfig_() (Uso.gs) y sobreviven a los despliegues.
  USO: {
    URL: '',   // solo para instalaciones manuales, sin despliegue automático
    TOKEN: ''
  },

  // Banderas de funcionalidad. Cada bandera es la lista de correos que la ven
  // (o '*' para todo el profesorado). Sirve para lanzar módulos "ocultos": se
  // despliega el código pero solo lo ve quien esté en la lista, hasta que se
  // decida abrirlo a todos cambiando su valor por '*' (sin re-desplegar nada).
  FLAGS: {
    // Módulo de rúbricas: ABIERTO a todo el profesorado desde julio de 2026
    // (probado en privado con la lista de correos que hubo aquí hasta entonces).
    rubricas: '*',
    // Planificador de sesiones: ABIERTO a todo el profesorado (probado en
    // privado hasta julio de 2026 con la lista de correos que hubo aquí).
    planner: '*',
    // Lectura rápida del arranque (una sola llamada batchGet en vez de 6
    // lecturas, y planificador incrustado). Validada en cuenta propia (rápida y
    // datos correctos) y con red de seguridad: si falla, cae a las lecturas de
    // siempre. ABIERTA a todo el profesorado.
    lecturaRapida: '*',
    // Centro (claustro compartido): programaciones de un centro sincronizadas en
    // un cuaderno común, para que el profesorado vea las de los demás, con
    // tablón de ausencias del día. EN PRUEBAS: solo la lista de correos de aquí
    // ve la superficie. La pestaña «Centro» además solo aparece si perteneces a
    // un centro; la puerta para crear/unirte va en «Editar curso» (opt-in, por
    // defecto NO). ABIERTA a todo el profesorado para probar de punta a punta
    // con varias cuentas; la puerta sigue siendo opt-in y la pestaña solo
    // aparece si perteneces a un centro, así que quien no la use no ve nada.
    centro: '*',
    // Planificación compartida (trasvase entre compañeros del mismo centro, ver
    // PlanCompartido.gs): cada profe SUBE el guion de sus sesiones por area+curso
    // y BAJA la unidad de otro a su planificador (con sus clases y fechas).
    // Probada en privado y ABIERTA a todo el profesorado. Sigue exigiendo
    // pertenecer a un centro, y la opción solo aparece en el ⚙ del Planificador,
    // así que quien no la use no ve nada.
    planCompartido: '*',
    // Atención a la diversidad (ver Diversidad.gs): fichas de alumnado NEAE
    // compartidas solo con sus profesionales (PT, AL, apoyo…). Exige pertenecer
    // a un centro; quien no esté en uno no ve nada.
    diversidad: '*',
    // «Enviar a Séneca» con la extensión propia (extension-seneca/): crea en
    // Séneca categorías y actividades evaluables y pone sus notas por criterio.
    // Abierta a todos (Chrome Web Store). Donde se ve, retira «Copiar para Séneca».
    senecaExt: '*',
    // «Traer de Séneca» (SenecaTraer.gs): importa el cuaderno de Séneca (actividades,
    // notas por criterio y nota de evaluación) que lee la extensión. Abierta a todos.
    senecaTraer: '*'
  }
};

// Nombre del cuaderno personal que se crea en el Drive de cada profe. Los
// cuadernos ya creados conservan su nombre (la app los localiza por id).
CONFIG.NOMBRE_CUADERNO = CONFIG.NOMBRE_APP + ' — Cuaderno';

/**
 * Nombres internos de las pestañas del cuaderno personal de cada profe.
 * El profe nunca las abre a mano: son solo el almacén de datos.
 */
var HOJAS = {
  META: '_meta',          // versión de esquema, fecha de creación, dueño
  CLASES: '_clases',      // clases: lista de alumnado + curso (reutilizable)
  EVALUACIONES: '_evaluaciones', // clase + área concreta a evaluar
  UNIDADES: '_unidades',  // unidades de cada evaluación
  ACTIVIDADES: '_actividades', // actividades de cada unidad y sus criterios
  NOTAS: '_notas',        // notas por unidad: un JSON {act:{alumno:valor}} por fila
  PAPELERA: '_papelera',  // elementos borrados, restaurables un tiempo
  RUBRICAS: '_rubricas',  // banco de rúbricas del profe (indicadores + niveles)
  PLANNER: '_planner',    // planificador de sesiones (asignables a varias clases)
  PROVISIONALES: '_provisionales', // clases provisionales del planificador (solo nombre)
  PLAN_UNIDADES: '_planUnidades',  // unidades de planificación del profe (por materia/área)
  PLAN_PLANTILLAS: '_planPlantillas', // plantillas de sesión (contenido de partida reutilizable)
  CALENDARIO: '_calendario',       // calendario por curso académico (inicio/fin + festivos)
  CURSOS: '_cursos',               // cursos académicos como entidad (nombre, centro, config)
  MAPA_PROPIO: '_mapaPropio',      // criterios propios del profe (FP: RA + criterios con pesos)
  CALSYNC: '_calsync',             // vínculo clase↔calendario de Google (compartir con familias)
  FOTOS: '_fotos',                 // foto (miniatura) de cada alumno/a: enlace al archivo en Drive
  INFORMES: '_informes',           // textos del profe para el informe individual (por eval + alumno)
  EVIDENCIAS: '_evidencias',       // foto-prueba de una celda (unidad+actividad+alumno): enlace al archivo en Drive
  COMENTARIOS: '_comentarios',     // comentario por celda (unidad+actividad+alumno): texto cifrado, un JSON por unidad
  ASISTENCIA: '_asistencia',       // asistencia por clase: un JSON {fecha:{alumno:estado}} por evaluación
  APUNTES: '_apuntes',             // notas personales del profe (pestañas de texto enriquecido)
  TAREAS: '_tareas',               // tareas del profe (inicio/vencimiento y clase opcionales)
  PLANOS: '_planos',               // plano de clase de cada grupo: un JSON por grupo
  NOTAS_EVAL: '_notasEval'         // nota de evaluación (1.ª, 2.ª, Ordinaria) por clase: un JSON por clase
};
