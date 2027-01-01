/**
 * Capa de acceso al "cuaderno" personal de cada profe.
 *
 * El cuaderno es una hoja de cálculo en el Drive del propio usuario que actúa
 * como base de datos. El profe nunca la edita a mano: toda la interacción pasa
 * por la Web App, así que es imposible "romper columnas".
 *
 * Modelo:
 *   - Clase:       lista de alumnado + curso. Se crea una vez y se reutiliza.
 *   - Evaluación:  una clase aplicada a un área concreta (clase + área).
 *   Así una misma clase ("3º A") se evalúa en varias áreas sin repetir la lista.
 */

/** Cabeceras de cada pestaña interna. */
var ESQUEMA = {
  _meta: ['clave', 'valor'],
  _clases: ['claseId', 'nombre', 'curso', 'creado', 'alumnos', 'color', 'icono', 'orden', 'cursoAcademico', 'bajas', 'archivado', 'classroom'],
  // 'sinCriterios' (v31): clases cuya área NO evalúa por criterios (Religión,
  // ATEDU, centros de adultos…). En ellas la nota de unidad es la media
  // PONDERADA de las actividades (por su 'peso'), no de los criterios.
  // 'acs' (col 13): JSON {alumnoId: nivel} (Adaptaciones Curriculares Significativas de la clase).
  // 'alumnado' (v57): JSON [alumnoId] cuando la clase es de solo parte del grupo (optativa,
  // desdoble, ámbito…); vacía = todo el grupo. Solo ids (no son datos personales). Aditiva.
  _evaluaciones: ['evalId', 'claseId', 'area', 'creado', 'color', 'icono', 'nombre', 'orden', 'cursoAcademico', 'archivado', 'horario', 'sinCriterios', 'acs', 'alumnado'],
  // 'carpetas' (v43): JSON [{id, nombre, color, criterios}] con las carpetas de
  // columnas de la unidad (la actividad apunta a la suya por id en su columna
  // 'carpeta'). Con criterios, la carpeta es un instrumento (ver Resumen.gs).
  _unidades: ['unidadId', 'evalId', 'nombre', 'orden', 'carpetas'],
  // 'peso' (v31): ponderación de la actividad. Vacío = 1. Pondera la aportación
  // de la actividad a la media (a su criterio con criterios; a la unidad sin
  // ellos). Peso 0 = no cuenta para la nota (columna informativa).
  // 'evidencia' (v35): la columna admite adjuntar una foto-prueba por celda
  // (opt-in; ver Evidencias.gs). Vacío = no. Va al final para que la migración no
  // descoloque las columnas existentes.
  // 'color' (v38): tinte de la columna en la rejilla del evaluador (HEX #rrggbb;
  // vacío = sin color). 'anchoObs' (v38): ancho de una columna de Observación
  // ('s'/'m'/'l'; vacío = por defecto). Aditivas: van al final para no descolocar.
  // 'fecha' (v39): fecha opcional de la actividad ('yyyy-MM-dd'; vacío = sin
  // fecha), que se muestra bajo el nombre en la cabecera. Aditiva: va al final.
  // 'calculo' (v47): JSON {op, fuentes} de una columna de cálculo.
  // 'escala' (v49): JSON de la escala personalizada de una columna «personal».
  // 'carpeta' (v42): id de la carpeta de columnas (de _unidades.carpetas) en la
  // que se agrupa en la rejilla (solo visual: no cambia medias ni pesos). Vacío =
  // columna suelta. Un valor sin carpeta en la lista (dato de v42) es su nombre.
  _actividades: ['actividadId', 'unidadId', 'nombre', 'criterios', 'numItems', 'orden', 'tipo', 'desglose', 'rubricaId', 'rubMap', 'peso', 'evidencia', 'color', 'anchoObs', 'fecha', 'carpeta', 'calculo', 'classroom', 'escala', 'saberes'],
  _notas: ['unidadId', 'items'],
  // Comentarios por celda (v40): un JSON {act:{alumno:texto}} por unidad, con los
  // textos cifrados. Complementa a las columnas de Observación.
  _comentarios: ['unidadId', 'items'],
  // Asistencia por clase (v41): un JSON {fecha:{alumno:estado}} por evaluación.
  // Estado = 'F' (falta) | 'J' (justificada) | 'R' (retraso); presente = ausente
  // del mapa. Códigos estructurados (como las notas): no se cifran.
  _asistencia: ['evalId', 'items'],
  // Notas personales del profe (v44): una fila por pestaña de nota. Título y
  // html van cifrados; 'color' es la clave de la paleta; 'actualizado' ISO.
  _apuntes: ['id', 'titulo', 'color', 'orden', 'html', 'actualizado'],
  // Tareas del profe (v45): texto cifrado; 'inicio'/'fin' 'yyyy-MM-dd' (vacío =
  // sin fecha); 'claseId' = evalIds separados por comas (vacío = general); 'hecha' booleano.
  // 'sesionId' (v46): sesión/reunión/evento a la que pertenece (vacío = suelta).
  _tareas: ['id', 'texto', 'inicio', 'fin', 'claseId', 'hecha', 'orden', 'creado', 'actualizado', 'sesionId'],
  // 'meta' (v50): JSON ligero para pintar la papelera sin leer la foto (ver Papelera.gs).
  _papelera: ['papeleraId', 'tipo', 'etiqueta', 'fecha', 'contenido', 'meta'],
  // Banco de rúbricas del profe (v12). 'indicadores' y 'niveles' son JSON; en
  // cada indicador se reserva un campo 'criterios' para la futura asociación por
  // indicador. 'criterios' (columna) = códigos asociados a la rúbrica completa.
  _rubricas: ['rubricaId', 'nombre', 'indicadores', 'niveles', 'criterios', 'creado', 'orden'],
  // Planificador de sesiones (v16). 'criterios' es JSON (códigos trabajados);
  // 'asignaciones' es JSON [{evalId, fecha, estado}]: la misma sesión puede
  // programarse en varias clases, cada una con su fecha y su estado.
  // 'categoria' (v28) solo aplica a los eventos: claustro, ciclo, tutoría,
  // plazo… 'actaUrl' es el enlace al Doc del acta que crea la app.
  // 'enlace' (v36): URL de la videollamada de una reunión/evento telemático. Va
  // al final para que la migración no descoloque las columnas existentes.
  // 'cursoAcademico' (v37): año escolar de la sesión de clase, para separar en el
  // cuaderno único las de un curso de las de otro (vacío = general: se ve siempre).
  _planner: ['sesionId', 'titulo', 'descripcion', 'criterios', 'asignaciones', 'creado', 'orden', 'tipo', 'unidadId', 'paginas', 'deberes', 'categoria', 'actaUrl', 'enlace', 'cursoAcademico', 'fechasPerdidas', 'variante'],
  // Unidades de planificación del profe (v21), por materia/área (independientes
  // de las unidades de evaluación). Una sesión puede colgar de una. 'curso' es el
  // NIVEL (p. ej. «3º EP»); 'cursoAcademico' (v37) es el AÑO escolar, para separar
  // las unidades de un curso académico de otro. 'numero' (v55): su número (UD01…)
  // mientras no esté en ninguna clase (si lo está, manda el de la clase).
  _planUnidades: ['unidadId', 'area', 'nombre', 'orden', 'creado', 'curso', 'cursoAcademico', 'numero'],
  // Plantillas de sesión del profe (v32): contenido "de partida" (descripción,
  // criterios, páginas, deberes) que se vuelca sobre una sesión al editarla,
  // para no empezar de cero cada vez (una plantilla de "Música", de "Lectura"…).
  // NO lleva fechas ni clases: eso es de cada sesión. (Distinta de la plantilla
  // de ACTA, que es un Doc de Google para las reuniones.)
  _planPlantillas: ['plantillaId', 'nombre', 'descripcion', 'criterios', 'paginas', 'deberes', 'creado', 'orden'],
  // Calendario por curso académico (v23): inicio/fin del curso y 'festivos'
  // (JSON [{desde, hasta, nombre}]). Una fila por curso académico.
  _calendario: ['cursoAcademico', 'inicio', 'fin', 'festivos', 'evaluaciones'],
  // Cursos académicos como entidad (v26). Lo NORMAL es que un curso sea solo su
  // año ("2025-2026") y NO tenga fila aquí: se comporta como siempre. Se
  // "materializa" una fila cuando el profe le pone nombre/centro/config, o
  // cuando crea un SEGUNDO curso del mismo año (interino con varios centros);
  // entonces 'cursoId' es un id opaco. 'config' es JSON ({fp:bool, ...}). El
  // campo cursoAcademico de _clases y _evaluaciones guarda este cursoId (para
  // los cursos-año, el propio año, así los datos existentes no migran).
  _cursos: ['cursoId', 'anio', 'nombre', 'centro', 'config', 'orden', 'creado'],
  // Criterios propios del profe (v27), pensado para FP: area = módulo,
  // competencia = RA. Pesos opcionales (los fija el centro); el motor los
  // aplicará en la fase de cálculo ponderado.
  // 'raTexto' (v29): denominación completa del RA (Séneca la trae en el CSV de
  // criterios). Va al final para que la migración no descoloque las columnas.
  _mapaPropio: ['curso', 'area', 'competencia', 'pesoRA', 'codigo', 'texto', 'pesoCriterio', 'raTexto'],
  // Vínculo clase↔calendario de Google (v25): una fila por clase publicada.
  _calsync: ['evalId', 'calendarId', 'creado'],
  // Clases provisionales del planificador (v18): solo un nombre y su horario,
  // para planificar antes de crear grupos/clases. 'horario' como en
  // _evaluaciones (JSON [{dia,hora}]). Al vincular a una clase real, la fila
  // desaparece (su horario y sus asignaciones pasan a la clase).
  _provisionales: ['provId', 'nombre', 'horario', 'creado'],
  // Foto (miniatura) del alumnado (v30). Una fila por foto. La imagen NO va aquí:
  // se guarda comprimida en una carpeta privada del Drive del profe y 'fileId'
  // es el enlace a ese archivo. Se indexa por 'alumnoId' (estable), así una baja
  // y reincorporación con el mismo id recupera su foto sola.
  _fotos: ['claseId', 'alumnoId', 'fileId', 'actualizado'],
  // Plano de clase (v51): un JSON por grupo con sus planos, reglas y niveles (ver Planos.gs).
  _planos: ['claseId', 'datos', 'actualizado'],
  // Textos del profe para el informe individual (v33). Una fila por evaluación:
  // 'datos' es JSON { alumnoId: { c, r, o } } con c=comportamiento/actitud,
  // r=recomendaciones/aspectos a mejorar, o=observaciones. Los textos van
  // CIFRADOS (como las observaciones y los nombres), y se descifran solo al
  // mostrarlos. Se lee/escribe el bloque completo de la evaluación, como _notas.
  _informes: ['evalId', 'datos'],
  // Nota de evaluación para Séneca (v56): una fila por clase; 'datos' es JSON
  // { '1'|'2'|'O': { u: [unidadId]|null, n: { alumnoId: nota 1-10 } } } (ver NotasEval.gs).
  _notasEval: ['evalId', 'datos'],
  // Evidencia (foto-prueba) de una CELDA de la rejilla (v34): el trabajo de un
  // alumno/a en una actividad concreta, como prueba al calificar. Una fila por
  // celda (unidadId + actividadId + alumnoId + fileId + fecha). La imagen NO va
  // aquí: se guarda comprimida en una carpeta privada del Drive del profe y
  // 'fileId' es el enlace. Se carga BAJO DEMANDA (al abrir la celda), no en bloque.
  _evidencias: ['unidadId', 'actividadId', 'alumnoId', 'fileId', 'actualizado']
};

/**
 * Texto de una celda de fecha. Sheets convierte un 'yyyy-MM-dd' escrito con
 * setValues en una fecha real, y al releerla llega un Date: se devuelve a
 * 'yyyy-MM-dd' con la zona del script. Cualquier otro valor, como texto.
 */
function textoFechaCelda_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return String(v == null ? '' : v).trim();
}

/**
 * Texto de una celda de NOMBRE (actividad, unidad). Sheets convierte al
 * escribir «1» en el número 1 y «1.1» en la FECHA 1 de enero: se devuelve el
 * texto que se escribió («1», «1.1»). Desde nombresComoTexto_ la columna es de
 * texto y ya no pasa; esto cubre lo guardado antes.
 */
function textoNombreCelda_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'd.M');
  return String(v == null ? '' : v);
}

/**
 * Una vez por profe: la columna de nombres de _unidades, _actividades y
 * _planUnidades pasa a formato TEXTO (así Sheets no vuelve a convertir «1.1» en
 * fecha ni «1» en número) y los nombres que ya se convirtieron se reescriben
 * como el texto original.
 */
function nombresComoTexto_(ss) {
  if (propUsuario_('nombresTexto') === '1') return;
  [HOJAS.UNIDADES, HOJAS.ACTIVIDADES, HOJAS.PLAN_UNIDADES].forEach(function (nombre) {
    var sh = ss.getSheetByName(nombre);
    if (!sh) return;
    sh.getRange('C:C').setNumberFormat('@'); // col 3 = nombre en las tres
    var n = Math.max(0, sh.getLastRow() - 1);
    if (!n) return;
    var rango = sh.getRange(2, 3, n, 1), vals = rango.getValues(), cambia = false;
    vals.forEach(function (f) {
      if (f[0] instanceof Date || typeof f[0] === 'number') { f[0] = textoNombreCelda_(f[0]); cambia = true; }
    });
    if (cambia) rango.setValues(vals);
  });
  ponerPropUsuario_('nombresTexto', '1');
}

/** ¿El error de una API de Google dice «no encontrado» (y no permisos, cuota o un fallo pasajero)? */
function noEncontrado_(e) {
  return /not\s*found|no\s+(se\s+)?(ha\s+)?encontr|no\s+existe/i.test(String(e));
}

/**
 * Ejecuta una LECTURA (sin efectos) y, si Google falla de forma pasajera
 * («Se ha producido un error de servidor mientras se leía del almacenamiento.
 * Código de error: INTERNAL», «Service invoked too many times in a short
 * time»…), la repite hasta dos veces con una espera creciente. Las primeras
 * lecturas de cada carga son las propiedades del script (Instancia) y las del
 * usuario: si ahí fallaba, fallaba la carga entera de la app. Solo para lecturas: repetir una
 * escritura a medias no siempre es inocuo.
 */
function reintentar_(fn) {
  for (var i = 0; ; i++) {
    try { return fn(); }
    catch (e) {
      if (i >= 2) throw e;
      Utilities.sleep(250 * (i + 1));
    }
  }
}

/**
 * Color HEX '#rrggbb' en minúsculas, o '' si no lo es. Se aplica también al LEER: puede venir de un
 * traspaso ajeno y el cliente lo pone tal cual en atributos style.
 */
function colorHex_(v) {
  var m = /^#?([0-9a-fA-F]{6})$/.exec(String(v == null ? '' : v).trim());
  return m ? '#' + m[1].toLowerCase() : '';
}

/** Fila para la hoja sin fórmulas: un texto que empieza por «=» (p. ej. un nombre de un archivo ajeno) entra como texto. */
function sinFormulas_(fila) { return fila.map(sinFormula_); }
function sinFormula_(v) { return typeof v === 'string' && v.charAt(0) === '=' ? "'" + v : v; }

/** Identificador sin comillas ni «<», «>»: va en atributos HTML y también puede venir de un archivo ajeno. */
function idSeguro_(v) { return String(v == null ? '' : v).replace(/["'<>`\\]/g, '').trim(); }

/**
 * Propiedades del usuario leídas UNA sola vez por ejecución: getProperties()
 * las trae todas en una llamada, frente a una por cada getProperty. El arranque
 * lee una docena (puntero al cuaderno, marca de esquema, curso activo, tema y
 * demás preferencias, perfil…) y cada lectura es un viaje al servicio. Las
 * variables globales se reinician en cada ejecución, así que el memo no
 * sobrevive entre llamadas. Quien lea con propUsuario_ debe escribir con
 * ponerPropUsuario_ / borrarPropUsuario_ para que el memo no quede desfasado
 * dentro de la misma ejecución. Devuelve null si la clave no existe.
 */
var propsUsuarioMemo_ = null;
function propUsuario_(clave) {
  if (!propsUsuarioMemo_) {
    propsUsuarioMemo_ = reintentar_(function () { return PropertiesService.getUserProperties().getProperties(); }) || {};
  }
  var v = propsUsuarioMemo_[clave];
  return v == null ? null : v;
}
function ponerPropUsuario_(clave, valor) {
  PropertiesService.getUserProperties().setProperty(clave, valor);
  if (propsUsuarioMemo_) propsUsuarioMemo_[clave] = String(valor);
}
/** Varias propiedades del usuario en UN viaje al servicio ({clave: valor}). */
function ponerPropsUsuario_(o) {
  PropertiesService.getUserProperties().setProperties(o);
  if (propsUsuarioMemo_) Object.keys(o).forEach(function (k) { propsUsuarioMemo_[k] = String(o[k]); });
}
function borrarPropUsuario_(clave) {
  PropertiesService.getUserProperties().deleteProperty(clave);
  if (propsUsuarioMemo_) delete propsUsuarioMemo_[clave];
}

/**
 * Cuaderno ya abierto en ESTA ejecución: si una llamada lo pide más de una vez
 * (funciones que se encadenan), openById —la operación más cara— se paga una.
 */
var cuadernoMemo_ = null;

/**
 * Abre el cuaderno del usuario actual, creándolo la primera vez y garantizando
 * que tiene todas las pestañas del esquema (para cuadernos antiguos).
 * @return {Spreadsheet}
 */
function abrirCuaderno_() {
  if (cuadernoMemo_) return cuadernoMemo_;
  return (cuadernoMemo_ = abrirCuadernoSinMemo_());
}
function abrirCuadernoSinMemo_() {
  var props = PropertiesService.getUserProperties();
  // Camino habitual: el puntero sale del memo de propiedades (sin viaje extra).
  // Dentro del lock, más abajo, se relee en fresco (otra llamada pudo crearlo).
  var id = propUsuario_('cuadernoId') || propUsuario_('cuadernoIdMirror') || '';

  if (id) {
    try {
      var ss = SpreadsheetApp.openById(id);
      Datos.asegurarEsquema_(ss);
      return ss;
    } catch (e) {
      if (e && e.versionNueva) throw e; // el cuaderno abre: es de una versión más nueva (ver exigirVersion_)
      // No tocamos la propiedad aquí: puede ser un fallo transitorio. La
      // decisión (recuperar, recrear o avisar) se toma abajo, con el lock tomado.
    }
  }

  // Bloqueo por usuario: evita que varias llamadas en paralelo (p. ej. al pegar)
  // creen cada una su propio cuaderno.
  var lock = tomarLockUsuario_('No se pudo abrir tu cuaderno (bloqueo ocupado). Reintenta en un momento.', 25000);
  try {
    // Reintenta dentro del lock: otra llamada pudo crearlo ya.
    id = leerCuadernoId_(props);
    if (id) {
      try {
        var existente = SpreadsheetApp.openById(id);
        if (props.getProperty('cuadernoId') !== id) guardarCuadernoId_(props, id); // rescatado por otro rastro
        Datos.asegurarEsquema_(existente);
        return existente;
      } catch (e2) {
        if (e2 && e2.versionNueva) throw e2;
        // Teníamos un id guardado y NO abre. NUNCA damos por hecho que "ya no
        // existe": openById también lanza por fallos transitorios (backend de
        // Drive/Sheets caído, timeout, límite de cuota, permisos que aún se
        // propagan tras un despliegue…). Solo se sigue si Sheets CONFIRMA que el
        // archivo ya no existe. Ante cualquier duda, se avisa y NO se toca nada:
        // el id se conserva y el arranque se recupera solo en cuanto Google vuelva
        // a responder.
        if (!Datos.cuadernoConfirmadoInexistente_(id)) {
          throw new Error(
            'No pudimos abrir tu cuaderno ahora mismo (posible fallo temporal de '
            + 'Google). NO se ha creado uno nuevo y tus datos siguen a salvo. '
            + 'Reintenta en unos minutos; si sigue igual, avísanos y no borres nada.');
        }
        // Confirmado inexistente: guardamos el id huérfano por si hiciera falta
        // y soltamos el puntero. Abajo se intenta recuperar antes de crear nada.
        props.setProperty('cuadernoIdHuerfano', id);
        olvidarCuadernoId_(props);
      }
    }

    // No hay puntero utilizable. ANTES de crear un cuaderno vacío, intentar
    // AUTORRECUPERAR de la copia de seguridad más reciente: así perder el puntero
    // (por un hipo de Drive, un archivo que desaparece, lo que sea) nunca se
    // convierte en "se han borrado mis datos" mientras exista una copia. La copia
    // adoptada se renombra y sale de la lista de copias (deja de ser copia).
    var rec = Respaldo.ultimaUtil_();
    if (rec) {
      Datos.asegurarEsquema_(rec.ss);
      guardarCuadernoId_(props, rec.id);
      Respaldo.dejarDeSerCopia_(props, rec.id, rec.ss); // con el puntero ya guardado: un corte no la pierde
      props.setProperty('cuadernoRecuperado', new Date().toISOString() + ' (copia ' + rec.fecha + ')');
      return rec.ss;
    }

    // Ni puntero ni copia utilizable. Si consta que este usuario YA tuvo cuaderno,
    // NO creamos uno vacío en silencio (sería borrar de facto): avisamos y paramos.
    // Solo un usuario realmente nuevo (sin rastro previo) llega a crear en blanco.
    if (huboCuadernoAntes_(props)) {
      throw new Error(
        'No encontramos tu cuaderno ni una copia para recuperarlo automáticamente. '
        + 'NO se ha creado uno nuevo, para no perder nada. Avísanos con tu usuario: '
        + 'tus copias de seguridad siguen en tu Drive (en la carpeta «'
        + CONFIG.NOMBRE_APP + ' — Copias» o sueltas en Mi unidad).');
    }

    var nuevo = SpreadsheetApp.create(CONFIG.NOMBRE_CUADERNO);
    // El puntero, lo PRIMERO: si algo corta aquí, la próxima apertura sigue con este mismo
    // archivo (asegurarEsquema_ completa las pestañas que falten).
    guardarCuadernoId_(props, nuevo.getId());
    Datos.inicializarEsquema_(nuevo);
    ponerPropUsuario_('ultimoRespaldo', Date.now()); // vacío: nada que copiar hasta mañana
    return nuevo;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Lee el id del cuaderno con un ESPEJO de respaldo: se guarda en dos claves
 * ('cuadernoId' y 'cuadernoIdMirror') que se escriben y borran siempre juntas,
 * así perder una sola clave de las propiedades no deja a la app sin el puntero a
 * los datos (con el scope 'drive.file' no se puede BUSCAR el cuaderno en Drive:
 * el id es el único hilo, conviene tenerlo por duplicado). Sin ninguna de las dos,
 * vale el id de la marca de esquema ('versión:id'): es lo único que quedaba si un alta
 * se cortaba antes de guardar el puntero (hasta diciembre de 2026 se guardaba al final).
 */
function leerCuadernoId_(props) {
  return props.getProperty('cuadernoId') || props.getProperty('cuadernoIdMirror') ||
    String(props.getProperty('esquemaOk') || '').split(':')[1] || '';
}
function guardarCuadernoId_(props, id) {
  props.setProperty('cuadernoId', id);
  props.setProperty('cuadernoIdMirror', id);
}
function olvidarCuadernoId_(props) {
  props.deleteProperty('cuadernoId');
  props.deleteProperty('cuadernoIdMirror');
}

/**
 * ¿Consta que este usuario YA tuvo un cuaderno antes? (para no crear uno vacío
 * en silencio si algo se torció). Cualquier rastro sirve: un id huérfano, la
 * marca de esquema ya verificado, una recuperación previa, o copias registradas.
 */
function huboCuadernoAntes_(props) {
  var resp = props.getProperty('respaldos');
  return !!(props.getProperty('cuadernoIdHuerfano') ||
            props.getProperty('esquemaOk') ||
            props.getProperty('cuadernoRecuperado') ||
            (resp && resp !== '[]'));
}

/**
 * Toma el lock POR USUARIO y devuelve con qué soltarlo (`.releaseLock()`).
 * TODOS los bloqueos de usuario pasan por aquí porque es REENTRANTE: dentro de
 * una ejecución el lock de Apps Script es uno solo, y el `releaseLock()` de una
 * función interior (p. ej. Notas.quitarActividad_ llamada al borrar una
 * columna) soltaría también el de la exterior, dejando sin proteger lo que
 * esta hace después (borrar una fila por un índice ya calculado…). Aquí solo
 * el nivel más externo lo toma y lo suelta.
 */
var lockNivel_ = 0;
function tomarLockUsuario_(mensaje, ms) {
  var lock = LockService.getUserLock();
  if (!lockNivel_) {
    try { lock.waitLock(ms || 20000); }
    catch (e) { throw new Error(mensaje); }
  }
  lockNivel_++;
  var suelto = false;
  return { releaseLock: function () {
    if (suelto) return;
    suelto = true;
    if (!--lockNivel_) lock.releaseLock();
  } };
}

/**
 * Serializa una escritura con el lock POR USUARIO (el mismo que usan Notas y
 * Datos). Apps Script no ordena las llamadas concurrentes de google.script.run,
 * así que dos escrituras a la vez (móvil + PC, dos pestañas o clics seguidos)
 * podrían leer y reescribir la misma fila y pisarse. Envolver la sección crítica
 * con esto las serializa. Abre el cuaderno ANTES de llamar: así el lock no
 * se retiene mientras se abre (lo más lento de cada ejecución).
 * `contexto` solo da un mensaje claro si el lock estuviera ocupado.
 */
function conLockUsuario_(fn, contexto) {
  var lock = tomarLockUsuario_((contexto || 'La app') + ' está ocupada guardando otro cambio. ' +
      'Reinténtalo en un momento.');
  try { return fn(); }
  finally { lock.releaseLock(); }
}

var Datos = (function () {

  /** Crea todas las pestañas y mete los metadatos iniciales. */
  function inicializarEsquema_(ss) {
    var defecto = ss.getSheets()[0];
    Object.keys(ESQUEMA).forEach(function (nombre) {
      crearHoja_(ss, nombre, ESQUEMA[nombre]);
    });
    setMeta_(ss, 'esquemaVersion', CONFIG.ESQUEMA_VERSION);
    setMeta_(ss, 'mcpCompat', CONFIG.MCP_COMPAT);
    setMeta_(ss, 'creado', new Date().toISOString());
    setMeta_(ss, 'dueno', Session.getActiveUser().getEmail());
    if (defecto && ESQUEMA[defecto.getName()] === undefined) ss.deleteSheet(defecto);
    // Recién creado = esquema al día: evita la verificación completa en la
    // siguiente llamada (ver asegurarEsquema_).
    ponerPropUsuario_('esquemaOk', CONFIG.ESQUEMA_VERSION + ':' + ss.getId());
  }

  /**
   * Crea las pestañas que falten y, en las existentes, añade las columnas nuevas
   * del esquema (migración no destructiva para cuadernos antiguos).
   *
   * La verificación completa cuesta ~15 accesos a la hoja, así que solo se hace
   * UNA vez por versión del esquema: al terminar se apunta en las propiedades
   * del usuario y las llamadas siguientes salen sin tocar la hoja. Al subir
   * ESQUEMA_VERSION (o cambiar de cuaderno) la marca deja de coincidir y la
   * verificación vuelve a ejecutarse.
   */
  function asegurarEsquema_(ss) {
    var marca = CONFIG.ESQUEMA_VERSION + ':' + ss.getId();
    if (propUsuario_('esquemaOk') === marca) return;
    var previas = exigirVersion_(ss);
    Object.keys(ESQUEMA).forEach(function (nombre) {
      var sh = ss.getSheetByName(nombre);
      if (!sh) { crearHoja_(ss, nombre, ESQUEMA[nombre]); return; }
      asegurarColumnas_(sh, ESQUEMA[nombre]);
    });
    // Solo suben: un código más viejo (pero compatible) no rebaja lo que apuntó uno más nuevo.
    setMeta_(ss, 'esquemaVersion', Math.max(CONFIG.ESQUEMA_VERSION, previas.esquemaVersion || 0));
    setMeta_(ss, 'mcpCompat', Math.max(CONFIG.MCP_COMPAT, previas.mcpCompat || 0)); // lo lee la API del conector de IA
    ponerPropUsuario_('esquemaOk', marca);
  }

  /**
   * Marcas de versión del cuaderno en _meta ({ esquemaVersion, mcpCompat }). Solo suben (asegurarEsquema_).
   * Un código más viejo sigue abriendo un cuaderno más nuevo si el cambio fue aditivo (como el conector de
   * IA): así «Volver atrás» sirve. Si el cuaderno trae un cambio NO aditivo (mcpCompat mayor que el de este
   * código), no se abre: escribiría formatos que la versión nueva ya no entiende. Se mira donde
   * asegurarEsquema_ mira la hoja: una vez por versión y cuaderno en cada instalación.
   */
  function exigirVersion_(ss) {
    var sh = ss.getSheetByName(HOJAS.META), meta = {};
    if (!sh) return meta; // cuaderno sin _meta: asegurarEsquema_ la crea
    sh.getDataRange().getValues().forEach(function (r) { meta[r[0]] = Number(r[1]) || 0; });
    if ((meta.mcpCompat || 0) <= CONFIG.MCP_COMPAT) return meta;
    var e = new Error('Tu cuaderno ya lo ha abierto una versión más nueva de Evaluanda (v' + (meta.esquemaVersion || '?') +
      '; esta es la v' + CONFIG.ESQUEMA_VERSION + ') con cambios que esta no entiende. Para no estropear tus datos, ' +
      'esta no lo abre: entra por tu enlace habitual o pide a quien gestiona esta instalación que la actualice. ' +
      'Tus datos están a salvo.');
    e.versionNueva = e.deAbrir = true; // deAbrir: el arranque no lo repite (getEstadoInicial)
    throw e;
  }

  /** Añade al final las cabeceras del esquema que aún no estén en la hoja. */
  function asegurarColumnas_(sh, cabeceras) {
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, cabeceras.length).setValues([cabeceras]);
      sh.setFrozenRows(1);
      return;
    }
    var lastCol = sh.getLastColumn();
    if (lastCol < cabeceras.length) {
      var faltan = cabeceras.slice(lastCol);
      sh.getRange(1, lastCol + 1, 1, faltan.length).setValues([faltan]);
    }
  }

  function crearHoja_(ss, nombre, cabeceras) {
    var sh = ss.getSheetByName(nombre) || ss.insertSheet(nombre);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, cabeceras.length).setValues([cabeceras]);
      sh.setFrozenRows(1);
    }
    return sh;
  }

  /**
   * ¿Está CONFIRMADO que el cuaderno con ese id ya NO existe? Ante la duda, FALSE.
   * Se pregunta a Sheets, NO a Drive: el cuaderno nace con SpreadsheetApp.create y
   * con 'drive.file' la API de Drive solo ve lo que se creó con ella, así que de un
   * cuaderno sano responde «no encontrado» (con eso, un fallo pasajero al abrirlo
   * acababa cambiándolo por la última copia). Sheets ve todas las hojas del usuario,
   * también en la papelera. Dos «no encontrado» separados, por si uno es pasajero.
   */
  function cuadernoConfirmadoInexistente_(id) {
    if (!id) return false;
    for (var i = 0; i < 2; i++) {
      if (i) Utilities.sleep(1500);
      try { contarSheets_(1); Sheets.Spreadsheets.get(id, { fields: 'spreadsheetId' }); return false; }
      catch (e) { if (!noEncontrado_(e)) return false; }
    }
    return true;
  }

  /** Valor de una clave de _meta ('' si no está). */
  function getMeta_(ss, clave) {
    var datos = ss.getSheetByName(HOJAS.META).getDataRange().getValues();
    for (var i = 1; i < datos.length; i++) if (datos[i][0] === clave) return String(datos[i][1]);
    return '';
  }

  function setMeta_(ss, clave, valor) {
    var sh = ss.getSheetByName(HOJAS.META);
    var datos = sh.getDataRange().getValues();
    for (var i = 1; i < datos.length; i++) {
      if (datos[i][0] === clave) {
        if (String(datos[i][1]) !== String(valor)) sh.getRange(i + 1, 2).setValue(valor);
        return;
      }
    }
    sh.appendRow([clave, valor]);
  }

  // --- utilidades compartidas para los módulos Clases/Evaluaciones ---

  /**
   * Primera fila libre al final de `sh` para escribir `n` filas con setValues,
   * añadiendo antes las que falten: a diferencia de appendRow, setValues no crea
   * filas, y la hoja va perdiendo margen (nace con 1000 y deleteRows también lo
   * reduce). Sin esto, un cuaderno con mucho uso fallaría siempre al escribir en bloque.
   */
  /**
   * Altas «fila a fila» (appendRow, atómico) en vez de un bloque con setValues. Lo
   * activa la API del conector de IA (tools/mcp/api.js): es otro proyecto, su bloqueo
   * no excluye a la app, y un bloque escrito en getLastRow()+1 podría caer encima de
   * una fila que la app añada a la vez. En la app (un solo bloqueo) se escribe en bloque.
   */
  var filaAFila = false;
  function filaAFila_(v) { if (v != null) filaAFila = !!v; return filaAFila; }

  function filaFinal_(sh, n) {
    var ini = sh.getLastRow() + 1, falta = ini + n - 1 - sh.getMaxRows();
    if (falta > 0) sh.insertRowsAfter(sh.getMaxRows(), falta);
    return ini;
  }

  /** Localiza la fila (1-based) cuyo id (col 1) coincide, o -1. */
  function filaDeId_(sh, id) {
    var n = Math.max(0, sh.getLastRow() - 1);
    if (!n) return -1;
    var ids = sh.getRange(2, 1, n, 1).getValues();
    for (var i = 0; i < ids.length; i++) if (ids[i][0] === id) return i + 2;
    return -1;
  }

  // ---- bloques JSON por fila ([id, json]) que pueden no caber en una celda ----
  // _notas y _comentarios guardan un JSON por unidad. Sheets rechaza más de
  // 50.000 caracteres por celda, y una unidad grande (desglose por criterio,
  // observaciones cifradas) los supera: el guardado fallaría para siempre. El
  // JSON se reparte entonces en las columnas siguientes de SU fila; cada trozo
  // de continuación empieza por MARCA_TROZO_ (así Sheets nunca lo toma por
  // fórmula ni número). Lo normal —un solo trozo— queda igual que siempre.
  var MAX_CELDA_ = 45000, MARCA_TROZO_ = '~';
  // Pestañas de bloques leídas A MEDIAS por la vía perezosa (lecturaPerezosa_: su
  // columna de ids y las filas de las unidades pedidas): hoja de lectura →
  // {bloque(id), filas(solo)}. Las hojas de verdad nunca están aquí.
  var parciales_ = new WeakMap();

  /** Parte un JSON en trozos que caben en una celda (sin romper un par sustituto). */
  function trocear_(json) {
    var out = [], i = 0, n = json.length;
    while (i < n) {
      var fin = Math.min(n, i + MAX_CELDA_);
      if (fin < n) { var c = json.charCodeAt(fin - 1); if (c >= 0xD800 && c <= 0xDBFF) fin--; }
      out.push((out.length ? MARCA_TROZO_ : '') + json.slice(i, fin));
      i = fin;
    }
    return out.length ? out : [''];
  }

  /** JSON completo de una fila [id, json, ~trozo…] leída de la hoja. */
  function unirBloque_(fila) {
    var s = String(fila[1] == null ? '' : fila[1]);
    for (var j = 2; j < fila.length && fila[j] !== '' && fila[j] != null; j++) s += String(fila[j]).slice(1);
    return s;
  }

  /** Fila [id, trozo…] sin celdas vacías al final, o null si no hay fila. */
  function filaBloque_(id, json) { return json == null ? null : [id].concat(trocear_(json)); }

  /** Lee el bloque de `id` (dos lecturas: ids y su fila): {fila, json, ancho}. */
  function leerBloque_(sh, id) {
    var p = parciales_.get(sh), b = p && p.bloque(id); // vía perezosa: ya leído
    if (b) return b;
    var fila = filaDeId_(sh, id);
    if (fila < 0) return { fila: -1, json: '', ancho: 0 };
    return bloqueDeFila_(fila, sh.getRange(fila + ':' + fila).getValues()[0]);
  }
  /** {fila, json, ancho} del bloque a partir de los valores `v` de su fila `fila`. */
  function bloqueDeFila_(fila, v) {
    var ancho = 1;
    while (ancho + 1 < v.length && v[ancho + 1] !== '' && v[ancho + 1] != null) ancho++;
    return { fila: fila, json: unirBloque_(v), ancho: ancho };
  }
  /**
   * Filas [cabecera, …] de los bloques de las unidades `solo` ({id: true}), para
   * los lectores de varias unidades (Notas.crudas_, Comentarios.deUnidades_): en la
   * vía perezosa, solo las leídas; null = léase la hoja entera, como siempre.
   */
  function filasDeBloques_(sh, solo) {
    var p = parciales_.get(sh);
    return p && solo ? p.filas(solo) : null;
  }

  function asegurarAncho_(sh, n) {
    var hay = sh.getMaxColumns();
    if (n > hay) sh.insertColumnsAfter(hay, n - hay);
  }

  /** Escribe el bloque (UNA escritura). `b` es lo que devolvió leerBloque_:
   *  los trozos que sobren de la versión anterior se vacían. */
  function escribirBloque_(sh, b, id, json) {
    var t = trocear_(json);
    if (t.length > 1) asegurarAncho_(sh, t.length + 1);
    if (b.fila < 0) { sh.appendRow([id].concat(t)); return; }
    while (t.length < b.ancho) t.push('');
    if (t.length === 1) sh.getRange(b.fila, 2).setValue(t[0]);
    else sh.getRange(b.fila, 2, 1, t.length).setValues([t]);
  }

  /** Añade al final varias filas de bloque ([[id, trozo…], …], de ancho desigual). */
  function anexarBloques_(sh, filas) {
    if (!filas.length) return;
    var ancho = Math.max.apply(null, filas.map(function (f) { return f.length; }));
    asegurarAncho_(sh, ancho);
    sh.getRange(filaFinal_(sh, filas.length), 1, filas.length, ancho).setValues(filas.map(function (f) {
      f = f.slice(); while (f.length < ancho) f.push(''); return f;
    }));
  }

  /**
   * Borra varias filas (números 1-based, en cualquier orden) agrupando las
   * consecutivas en un solo deleteRows y de abajo arriba (no se descolocan):
   * N filas seguidas cuestan una llamada en vez de N.
   */
  function borrarFilas_(sh, filas) {
    filas = filas.slice().sort(function (a, b) { return b - a; });
    for (var i = 0; i < filas.length;) {
      var j = i;
      while (j + 1 < filas.length && filas[j + 1] === filas[j] - 1) j++;
      sh.deleteRows(filas[j], j - i + 1);
      i = j + 1;
    }
  }

  function nuevoId_(prefijo) {
    return prefijo + '_' + Utilities.getUuid().slice(0, 8);
  }

  /**
   * Siguiente valor de 'orden' a partir de una lista de elementos con campo
   * .orden: max(orden) + 1. Robusto frente a huecos por borrados (evita
   * duplicar el orden de un elemento existente, cosa que sí pasa con length+1).
   */
  function siguienteOrden_(lista) {
    var m = 0;
    (lista || []).forEach(function (x) { var o = Number(x.orden) || 0; if (o > m) m = o; });
    return m + 1;
  }

  /**
   * Reescribe la columna de orden según la posición de cada id en la lista, en
   * UNA sola escritura. Compartida por todas las pestañas con reordenación
   * (clases, evaluaciones, unidades, actividades y rúbricas); solo cambia el
   * número de columna. Los ids ausentes de la lista conservan su orden.
   */
  function reordenarPorIds_(sh, colOrden, ids) {
    if (!ids || !ids.length) return { ok: true };
    var n = Math.max(0, sh.getLastRow() - 1);
    if (!n) return { ok: true };
    var idCol = sh.getRange(2, 1, n, 1).getValues();
    var ordenCol = sh.getRange(2, colOrden, n, 1).getValues();
    var pos = {};
    ids.forEach(function (id, idx) { pos[id] = idx + 1; });
    for (var i = 0; i < n; i++) {
      var id = idCol[i][0];
      if (id && pos[id] != null) ordenCol[i][0] = pos[id];
    }
    sh.getRange(2, colOrden, n, 1).setValues(ordenCol);
    return { ok: true };
  }

  return {
    inicializarEsquema_: inicializarEsquema_,
    asegurarEsquema_: asegurarEsquema_,
    cuadernoConfirmadoInexistente_: cuadernoConfirmadoInexistente_,
    filaDeId_: filaDeId_, borrarFilas_: borrarFilas_,
    trocear_: trocear_, unirBloque_: unirBloque_, filaBloque_: filaBloque_, leerBloque_: leerBloque_,
    bloqueDeFila_: bloqueDeFila_, filasDeBloques_: filasDeBloques_,
    hojaDeBloquesParcial_: function (hoja, p) { parciales_.set(hoja, p); return hoja; },
    escribirBloque_: escribirBloque_, anexarBloques_: anexarBloques_,
    nuevoId_: nuevoId_, getMeta_: getMeta_, setMeta_: setMeta_, filaFinal_: filaFinal_, filaAFila_: filaAFila_,
    siguienteOrden_: siguienteOrden_,
    reordenarPorIds_: reordenarPorIds_
  };
})();
