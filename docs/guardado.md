# Guardado: cómo se asegura que no se pierde nada

Resumen de la arquitectura de guardado tras la auditoría de noviembre de 2026.
Objetivos, por este orden: **no perder datos**, **pocas llamadas** al servidor y
**rapidez** (la app la usa mucho profesorado a la vez: Apps Script admite 1.000
ejecuciones simultáneas por script).

## Notas de la rejilla

| Paso | Dónde vive la nota | Qué pasa si se cierra la app |
|---|---|---|
| Se teclea | memoria + **diario** (`ea:diario:<usuario>:<unidad>` en localStorage) | al reabrir, el diario pasa a la cola y se envía |
| Debounce 500 ms → `guardarNotasUnidad(unidad, notas, base)` | en vuelo (sigue en el diario) | ídem |
| Sin red / fallo pasajero | **cola** persistente (`ea:pend:<usuario>`) | se envía al reabrir o al volver la red |
| Confirmado | hoja `_notas` | — |

- El diario solo lo recupera otra pestaña si la que lo escribió ya no existe
  (cada pestaña mantiene un *Web Lock* mientras vive).
- Al pasar la app a segundo plano (`visibilitychange`) se envía lo pendiente sin
  esperar al debounce: en móvil `beforeunload` casi nunca llega.
- El servidor **fusiona celda a celda** contra la `base`: un bloque viejo (otro
  dispositivo, la cola, el diario) nunca borra notas puestas en otro sitio.
  Reenviar algo ya guardado no escribe ni sube la revisión.
- Un bloque que no cabe en una celda (Sheets: 50.000 caracteres) se reparte en
  las columnas siguientes de su fila (`Datos.leerBloque_` / `escribirBloque_`;
  los trozos de continuación empiezan por `~`). Igual en `_comentarios`,
  `_informes` y la foto de `_papelera` (desde la col. 7).

## Resto de escrituras de clase

Asistencia, comentarios, marcas, plano e informe pasan por `escribir_`:

- **una sola llamada en vuelo por casilla**; lo pedido entretanto espera (solo lo
  último) y sale al volver la anterior → nunca gana un valor intermedio;
- sin red o ante un fallo pasajero van a la cola persistente;
- la cola se envía **por lotes** (`guardarLote`, hasta 25 cambios por ejecución).

### Lote en curso (con conexión)

Cada llamada abre la hoja (~1,5 s) y toma el bloqueo del usuario. Lo que
coincide en el tiempo sale en **una** llamada a `guardarLote` (`loteMeter_` en
`cliente.html`):

- sin nada en vuelo, sale a los 200 ms del primer cambio (`LOTE_VENTANA_MS_`);
- con un lote en vuelo, lo nuevo espera a que vuelva y sale todo junto (como
  mucho 3 s, `LOTE_ESPERA_MAX_MS_`);
- el bloque de notas (`guardarBloque_`) sale **al momento** (ya esperó su
  debounce y hay vistas esperándolo) y se lleva lo que esperaba en el lote: el
  indicador «Guardando…» no cambia;
- con la app oculta (o al pasar a segundo plano / `beforeunload`) sale al momento;
- una sola operación viaja por su función de siempre (sin lote).

Se mantiene **una en vuelo por clave** (`enVuelo_` de `escribir_`): una clave
nunca está dos veces en el lote ni en dos lotes; dentro del lote van en el orden
en que se pidieron. Cada operación recibe su resultado en su `ok`/`fallo` como
si hubiera ido sola (mismos avisos). Si el lote entero falla por algo pasajero,
cada una sigue su camino de siempre (cola, reintento de notas); si falla con un
error real, se reenvían de una en una, en orden, para aislar la culpable.

Al salir (`pagehide`) lo que no salió del lote pasa a la cola persistente, y
también una copia de lo que salió ya saliendo (`beforeunload`, que en Chromium
llega antes que el `pagehide` y con la página aún visible) o con la app oculta
y no ha vuelto: antes habría salido al tocar; al cerrar puede no llegar (en la
maqueta, a veces no llega). Lo pedido después del `pagehide` va directo a la
cola. Reenviarlo es inocuo («X = valor»); al reabrir sale el cartel de cambios
pendientes, como con la cola. `beforeunload` marca la salida **antes** de vaciar
las notas: el bloque de notas que sale entonces se lleva lo que esperaba en el
lote (un comentario…) y deja también su copia.

En el servidor, `guardarLote` abre el cuaderno una vez **antes** del bloqueo,
toma **un** bloqueo de usuario para todo el lote (el de cada función es
reentrante y no espera: nadie escribe entre dos operaciones) y ejecuta cada
operación por su función de siempre. Bloqueo ocupado → error pasajero del lote.

Medido en la maqueta (`pruebas/lotes.js`, 25 alumnos/as y 35 toques: cada
5ª casilla, tres seguidos), llamadas de escritura y aperturas de la hoja,
`main` → lote:

| Escenario | `LAT=1500` (como abrir la hoja) | `LAT=120` |
|---|---|---|
| deprisa (~50 ms por toque) | 30 → 3 | 30 → 9–13 |
| a 300 ms por toque | 30 → 6 | 30 → 25–26 |

La hoja `_asistencia` queda igual que en `main` (mismo texto de celda en los
dos escenarios de pasar lista y mismo contenido en todos; con fallos
inyectados, el orden de las claves dentro del JSON puede variar).

## Servidor

- Todos los bloqueos de usuario pasan por `tomarLockUsuario_` (reentrante): el
  `releaseLock()` de una función interior ya no suelta el de la exterior.
- Quien no consigue el bloqueo **lanza error** (nunca vuelve en silencio).

## Sincronización entre dispositivos

- Cada guardado de notas sube la revisión de la unidad (caché de usuario). La
  respuesta trae `rev` y `prev`: si `prev` es la que el cliente ya conocía, nadie
  más ha guardado y no se relee nada.
- Con la app en uso se pregunta cada 25 s. Solo una pantalla abandonada (10 min
  sin tocarla y sin cambios) se espacia, hasta 2 min, y vuelve a 25 s al primer
  toque o cambio. En segundo plano no se pregunta.

## Planificador

- Las escrituras (editar, duplicar, eliminar, mover, intercambiar, desplazar,
  reordenar, borrar un tipo) viajan por `conRevPlanner`, que devuelve `{r, rev,
  prev}`; `r` es la respuesta de siempre. Si `prev` es la revisión que el
  cliente conocía, la anota y la vigilancia no relee las sesiones. Solo se
  devuelve cuando la respuesta refleja todo lo escrito (lista completa, o una
  sesión sin recolocar otras). Las funciones de siempre no cambian (pestañas
  viejas, servidor MCP).
- La vigilancia anota la revisión de un cambio ajeno cuando el refresco
  (`getPlannerDatos`) **aterriza**, no al pedirlo. No se pide con una escritura
  de sesiones en vuelo, y una respuesta pedida antes de otra escritura
  (contador `planMut_`) se descarta e invalida la revisión: la siguiente vuelta
  relee. Así una lectura vieja no deshace en pantalla un guardado propio.
  Si `google.script.run` lanza al llamar (argumento no serializable),
  `servidor_` da la escritura por acabada y pasa el error a su manejador de
  fallo: la vigilancia no se queda parada esperándola.
- Crear sesiones (`crear_`, `crearVarias_`) lee la hoja, el calendario y los
  horarios una vez y escribe los empujes al final (`empujarAnclas_`), con el
  mismo resultado que releer por cada asignación.

## Papelera

- Restaurar es idempotente: si alguna fila de la foto ya está en su pestaña
  (reintento tras un fallo a medias), una fila cuyo id ya esté no se vuelve a
  añadir aunque se haya editado entretanto (lo de la hoja es más reciente; el
  id de una evidencia es unidad + actividad + alumno), y las notas y
  comentarios de la actividad se funden sin pisar lo puesto después.
- Si con la unidad borrada llega tarde una escritura de sus notas o comentarios
  (cola, diario, otro dispositivo), crea una fila huérfana con su id. Al
  restaurar la unidad, el bloque de la foto se funde con esa fila (la foto de
  base y, encima, las celdas de la fila, que son posteriores), en crudo
  (cifrado) y respetando los bloques troceados. `Notas.guardar_` y
  `Comentarios.set_` no rechazan la escritura: comprobar que la unidad existe
  costaría una lectura más por guardado y el cliente descartaría el cambio.
- Restaurar una sesión sube la revisión del planificador (como borrarla), para
  que los otros dispositivos la vean sin recargar.

## Ediciones optimistas

- Actividad, clase, grupo, carpetas, columnas rápidas y rúbrica pasan por
  `editarConReintento_`: ante un fallo pasajero, 3 reintentos (1,5 s, 4 s, 9 s)
  antes de deshacer y avisar. Las de lo mismo salen en orden, una en vuelo; un
  deshacer tardío no pisa una edición posterior (se deshace de lo más nuevo a
  lo más viejo, hasta lo último guardado). La rúbrica, si al final falla,
  reabre el editor con el borrador.

## Notas personales (pósit)

- Lo no enviado de una sesión anterior sale al arrancar aunque el pósit esté
  cerrado. Con la marca `t` de cada nota: si otro dispositivo la cambió
  después, se conservan las dos versiones (lo de aquí, en una nota «… (copia)»).

## Diversidad

- Sigue con el bloqueo de script (`Centro.conLock_`): protege el cuaderno del
  centro y la ficha de cada alumno, que escriben cuentas distintas. El lock de
  usuario no las ordena, `getDocumentLock` es `null` en una Web App sin
  contenedor y un lock por archivo con `CacheService` no es fiable (la caché
  puede expulsar la marca). Las secciones críticas ya son mínimas.

## Pruebas

- `node tests/tests.js` (apartados 25 y 26).
- `node tools/maqueta/pruebas/guardado.js` (cierre con guardado en vuelo, sin
  red, lotes).
- `node tools/maqueta/pruebas/lotes.js` (lote en curso: llamadas y aperturas al
  pasar lista, hoja final, error de una operación, red caída a mitad, cerrar la
  pestaña con el lote pendiente, fallos del lote entero, cerrar con una nota
  recién tecleada y un comentario esperando). Con `MEDIR=1` solo
  mide, para comparar con `main` en otro puerto.
- `node tests/tests.js` apartados 26b (lote en curso) y 26c (`guardarLote`).
- `node tools/maqueta/pruebas/guardado-servidor.js` (revisión del planificador,
  crear sesiones igual que antes, papelera con fallos inyectados), y con el
  servidor `planificador.js`, `reintentos.js` y `apuntes.js`.
- `node tests/tests.js` apartados 27 (diversidad), 28 (reintentos) y 29 (fallo al
  lanzar una llamada).

## Pendiente

- **Planificador**: `crearSesion` y `crearSesiones` no devuelven la revisión (el
  cliente se queda con su copia local de la sesión creada, que puede diferir de
  la normalizada en el servidor): tras crear se sigue releyendo una vez.
- **Diversidad**: el bloqueo de script se mantiene (ver arriba); estrecharlo
  exigiría un bloqueo por archivo fiable, que Apps Script no ofrece.
- **Carpetas**: si una edición de carpetas con reorden se reintenta habiendo
  otra edición de carpetas esperando, no se comprueba que un arrastre de
  columnas hecho entretanto (otra vía) siga vigente.
- **Apuntes**: la comprobación por `t` solo se aplica a lo pendiente de una
  sesión anterior; dentro de la misma sesión, lo escrito aquí sigue mandando.
