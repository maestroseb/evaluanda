# Maqueta local de Evaluanda

Ejecuta los `.gs` **reales** sobre un emulador mínimo de Apps Script en Node (hojas en memoria,
propiedades, caché…) y sirve `ui.html` tal cual. Sirve para **ver la app**
(capturas con Playwright), **medir** y **probar** cambios de interfaz sin desplegar.

No se despliega (`.claspignore` excluye `tools/**`) y sus datos/capturas no se versionan (`.gitignore`).

## Arrancar

```bash
cd tools/maqueta
node server.js 8080          # 1ª vez: crea los datos de ejemplo (crearDatosEjemplo) en db.json
node grande.js               # opcional: 30 alumnos/as × ~40 columnas + check + rúbrica
```

- Los `.gs` se leen **al arrancar**: tras cambiar uno, reinicia el servidor. `ui.html`,
  `cliente.html` y `estilos.html` se leen en cada petición.
- `FLAGS=unaBandera node server.js` abre a todos esas banderas (módulos aún en privado).
- `CUENTAS=1 node server.js` admite varias cuentas (módulo Centro): `/run` acepta `como: 'ana.gil@…'`. Necesita una base
  creada también así.
- `LAT=300 node server.js` simula más latencia (por defecto 120 ms por llamada).
- Otro puerto: `node server.js 8090` y `MAQUETA=http://localhost:8090/` para los demás scripts.
- Para empezar de cero: borra `db.json`.
- Playwright ya viene en el entorno de Claude Code: `export NODE_PATH=$(npm root -g)`.

## Herramientas

| Script | Qué hace |
|---|---|
| `shot.js <carpeta>` | Capturas de la rejilla: escritorio claro/oscuro (+ foco, menú ⚙ y evaluador de rúbrica) y móvil. Con `CSS_FILE=… JS_FILE=…` inyecta un prototipo antes de capturar. |
| `temas.js <carpeta>` | Cabecera de la rejilla en los 5 estilos (elegante, aurora, medianoche, cuaderno, bento), escritorio y móvil. |
| `bench.js` | Tiempos (CPU ×4): repintar, teclear, deshacer/rehacer, check. Compara siempre contra `main` en la misma máquina (hay ruido). |
| `traza.js "<expr>"` | Desglose del navegador (estilo, layout, pintado, composición) de una acción. `CSS="…"` para probar una regla. |
| `perfil.js "<expr>"` | Perfil de CPU (tiempo por función) de una acción. |
| `pruebas/*.js` | Pruebas funcionales con Playwright (teclado y notas, fluidez, accesibilidad, cálculo como Séneca, guardado a prueba de cierres). Requieren `grande.js`. |
| `pruebas/planificador.js` | Planificador con servidor y Playwright: un guardado propio (editar, adelantar/retrasar) no hace releer las sesiones (imprime cuántos `getPlannerDatos` pide la vigilancia), un cambio de otro dispositivo sí, un guardado que recoloca otras sesiones tampoco anota la revisión, y un refresco de un cambio ajeno cuya respuesta llega después de un guardado propio (retenida con `page.route`) se descarta y se relee. Crea y borra sus propias sesiones. |
| `pruebas/reintentos.js` | Ediciones optimistas con fallos inyectados (`page.route`): editar una clase con dos fallos pasajeros se reintenta y se guarda sin deshacer; con el servidor fallando siempre, 3 reintentos y deshace; dos ediciones seguidas no se pisan. |
| `pruebas/apuntes.js` | Notas personales sin enviar de la sesión anterior, con el pósit cerrado: salen al arrancar; si otro dispositivo cambió la nota entretanto (marca `t`) se conservan las dos versiones; una nueva se crea; nada se envía vacío. En un equipo compartido no se ve ni se envía lo de otra persona, y lo suyo sin enviar la espera; con la versión anterior abierta en otra pestaña no se pierde nada; poner el cursor antes de que lleguen las notas no pisa la guardada. |
| `pruebas/guardado-servidor.js [db]` | Guardado en el servidor sin servidor ni Playwright (copias de `db.json`, reloj e ids deterministas, hojas comparadas enteras): `conRevPlanner` (misma respuesta y hoja que la función de siempre, `{rev, prev}`); crear sesiones (`crearSesiones` con 40, `crearSesion`) con festivos, clase partida, evento que bloquea y empujes da el mismo cuaderno que el `Planner.gs` de antes (`REF`, por defecto `4be92b2`; también con ids repetidos) y cuenta lecturas/escrituras de celdas; restaurar de la papelera (actividad con notas y comentarios, unidad, sesión, clase con asignaciones) da lo mismo que antes y, con un fallo inyectado antes o después de cada escritura y un reintento, el mismo cuaderno que sin fallo (sin duplicados ni notas pisadas, también si se edita lo ya repuesto antes de reintentar); restaurar una sesión sube la revisión del planificador; y una escritura tardía de notas y comentarios con la unidad borrada (fila huérfana) se funde al restaurarla con el bloque de la foto (troceado y cifrado). |
| `pruebas/lotes.js` | Lote en curso (escrituras de clase que coinciden, en una llamada a `guardarLote`): pasar lista a 25 alumnos/as deprisa y a 300 ms por toque contando llamadas y aperturas de la hoja (`GET /contadores` del servidor), hoja final y orden por casilla; error real de una operación (su aviso de siempre), red caída a mitad, cerrar la pestaña con cambios esperando y fallos del lote entero. `MEDIR=1` solo mide (para comparar con `main` en otro puerto; `DBFILE` = su `db.json`). Requiere `grande.js`. |
| `pruebas/traer-seneca.js [db]` | Traer de Séneca en el servidor (sin servidor ni Playwright): clase nueva (curso y área detectados, criterios fuera del currículo, notas por criterio y de evaluación), repetir sin duplicar y clase existente (emparejar «Apellidos, Nombre», «No traer»); y solo grupos (un grupo con dos clases, otro sin clase, uno propio que no se toca, y al repetir no duplica); optativa en varios grupos (una clase con su grupo, sus dos cuadernos juntos). |
| `pruebas/centro.js` | Módulo «Centro» con un claustro de varias cuentas, en PC, tablet y dos móviles: sin centro, Hoy, ausencias, hoja de sustitución, programaciones, calendario, claustro, compartir y deshacer. Con `CUENTAS=1 FLAGS=centro,diversidad` y base propia. `SOLO=pc`, `SHOTS=<carpeta>`, `OSCURO=1`. |
| `pruebas/criterios-propios.js` | Módulo «Criterios propios» en PC, tablet y dos móviles: añadir (pegar, CSV de Séneca) con vista previa, uso por clase, buscar, teclado, editar pesos y textos, copiar, eliminar y deshacer. Escribe en la base y deja vacíos los criterios propios. `SOLO=pc` una pantalla; `SHOTS=<carpeta>` capturas. |
| `pruebas/enviar-seneca.js` | Diálogo «Enviar a Séneca» desde el Resumen (PC y móvil): avisa si va solo la nota de evaluación. No escribe notas. |
| `pruebas/dado.js` | Dado de la rejilla en la interfaz (PC, tablet y dos móviles): evaluar sale plegado, se mantiene desplegado con «Otro/a», se pliega al cerrar y cabe en la tarjeta. Escribe en la base del servidor. |
| `pruebas/traer-optativa.js` | Traer grupos de Séneca con una optativa en varios grupos, en la interfaz (PC, tablet y móvil): una clase con todos o una por grupo, crear y repetir. Escribe en la base del servidor. |
| `pruebas/varios-grupos.js [db]` | Clase con alumnado de varios grupos (optativa): grupo nuevo con los mismos ids, Mixto con cursos distintos, homónimos y errores sin dejar nada a medias. Con `MAQUETA=http://localhost:8080/`, también la interfaz (PC, tablet y móvil): «Varios grupos» en «Nueva clase» y elegir a quién copiar en «Otro grupo»; nombres, marcas, fotos, altas y bajas entre grupos. `SHOTS=<carpeta>` guarda capturas. |
| `pruebas/traspaso-seguro.js` | Traspaso y unidad compartida manipulados (HTML en todos sus textos y en el «length» de sus listas): no se ejecuta nada en ninguna pantalla ni en la vista previa al elegir el archivo. Escribe en la base del servidor. |
| `pruebas/carga-externa.js` | CSS y JS desde la web (servidor con `EXTERNO=1`): normal, web bloqueada, colgada, archivo alterado, llegada tardía y todo caído. |
| `pruebas/arranque.js [db]` | Arranque y lecturas sin abrir la hoja (vía perezosa): mismo estado que el camino de siempre, y mismo resultado de `getRejilla`, `getEvaluacionCompleta`, `getUnidadConClase`, `getResumen`, `getAsistencia`… para todas las clases y unidades (también con un bloque de notas troceado, textos cifrados y fechas), 0 `openById`, volumen del batch con 80 unidades, casos de respaldo y guardado intacto; la unidad incrustada en `doGet` (URL `?v=unidad&id=…&eid=…`: lo mismo que `getUnidadConClase`, sin viajes de más si la URL no es de una unidad, y `null` ante unidad inexistente o excepción); y la vía en paralelo (`fetchAll` a la API REST): misma respuesta que el servicio avanzado, viajes por arranque, zona horaria cambiada y fallos de `fetchAll` (vuelta a la vía en serie). Sin servidor ni Playwright: trabaja sobre copias de `db.json`. |

## Limitaciones

Cada petición es una ejecución nueva (las variables globales se reinician, como en Apps Script).
De la API avanzada de Sheets se emulan `Values.batchGet` (con la semántica de la API real, también con rangos A1 de columnas, filas o bloques) y la
zona horaria del cuaderno (`Spreadsheets.get`), y lo mismo por la API REST con `UrlFetchApp.fetchAll`
(`sheets.googleapis.com/v4/spreadsheets/{id}/values:batchGet` y `?fields=properties.timeZone`, con
`Authorization: Bearer` + `ScriptApp.getOAuthToken()`); `gas.contadores` (también en `GET /contadores` del servidor) cuenta `openById`, esas llamadas
y las rondas de `fetchAll` con peticiones REST (`fetchAll`, `rest`).
De Drive se emulan crear, consultar, mover y tirar archivos (`pruebas/copias.js`: copias de seguridad; `pruebas/clave.js`: clave y archivo de recuperación); el resto de Drive, Docs, Classroom, Gmail, etc. son objetos vacíos (no fallan, no hacen nada); el mapa
curricular sale de `data/`. Para probar esas integraciones hay que desplegar.
