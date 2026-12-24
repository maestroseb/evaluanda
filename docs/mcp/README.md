# Conectar Evaluanda con una IA (MCP)

> **Para el profesorado**, la guía paso a paso está en
> [evaluanda.github.io/conectar-ia.html](https://evaluanda.github.io/conectar-ia.html)
> (vale con Claude, Codex u otra IA compatible con MCP). Este documento es la
> referencia técnica.
>
> **El código de la API no se publica**: lo genera el despliegue con los módulos
> reales de la app (`tools/mcp/construir.js`) y cada profe lo descarga, ya con su
> cuaderno, desde **Ajustes › Conector de IA**. El servidor MCP (`servidor/`) sí
> está en la web pública (`evaluanda/evaluanda.github.io`: `descargas/evaluanda-mcp.zip`):
> si cambias `servidor/`, vuelve a publicar ese zip.

Permite **planificar y preparar la evaluación conversando**: le pides a la IA que
revise una unidad, que cree sus actividades con los criterios que faltan, que
monte una rúbrica o que clone la unidad en tus otras clases, y lo hace en tu cuaderno.

```
Claude (tu ordenador)
   │  MCP por stdio — nada publicado en internet
   ▼
servidor Node (tu ordenador)
   │  HTTPS + token secreto
   ▼
Apps Script «Evaluanda — API» (ejecuta como TÚ, con el código de la app)
   │
   ▼
tu cuaderno en tu Drive
```

## Qué puede hacer la IA y qué no

**Ve y puede crear o editar**:

- tus **clases** (solo ver) y tu **planificación**: unidades, sesiones (también varias
  de golpe), reuniones y
  **tareas** (con su texto: va cifrado y la API usa tu clave);
- tus **unidades de evaluación**: crearlas, renombrarlas, cambiarles el número y
  **clonarlas** en la misma clase o en otras (adaptando los criterios al nivel);
- sus **actividades** (columnas): crear varias de golpe, editar criterios, saberes,
  peso, fecha, ítems… (también varias en una sola petición), duplicarlas, copiarlas
  a otra unidad y reordenarlas;
- las **carpetas** de columnas: crearlas, cambiarlas y meter o sacar actividades;
- tu **banco de rúbricas**: crearlas, editarlas, duplicarlas y asignarlas a una
  actividad (también un criterio por indicador);
- los **criterios** de cada clase (con Mixto, ACS y tus criterios propios), los
  **saberes básicos** de unos criterios y la **cobertura**: qué criterios de la
  clase no recoge aún ninguna actividad.

**No ve** tu alumnado ni sus calificaciones. No hay ninguna herramienta que los
exponga: no es una cuestión de confianza, es que no existe la vía. Ojo con lo que
TÚ escribes en textos libres (tareas, títulos de reuniones, descripciones de
sesiones): eso sí lo lee, así que no pongas ahí nombres si no quieres que los vea.

**No puede borrar.** Editar funde los cambios con lo que hay (lo que no se envía
se queda como está) y las carpetas se crean o cambian, nunca se quitan. Tampoco
cambia el tipo de una actividad (afectaría a sus notas), ni la nota por criterio
de una que ya tiene notas (las reparte: con la app abierta a la vez, se podría
perder alguna). Todo eso, desde la app.

## Cómo funciona por dentro

La API empaqueta los **módulos reales** de la app (Datos, Unidades, Actividades,
Rubricas, Planner, Tareas, Curriculo…) dentro de una función, más una capa de
acciones (`tools/mcp/api.js`) que es lo único que se expone. Así crear una unidad
o clonarla sigue exactamente las mismas reglas que en la app.

- **Propiedades virtuales.** El proyecto de la API tiene su propio almacén de
  propiedades, no el de la app. Lo que los módulos leen de ahí (cuaderno, marcas
  de migración) lo incrusta la app al descargar; el curso activo lo lee del
  cuaderno (`_meta`, donde la app lo apunta al cambiarlo); la clave de
  cifrado sale de `CIF_KEY`. Lo que escriben se queda en memoria: la API no toca
  las preferencias de la app. Sin `CIF_KEY` no arranca (no cifra con otra clave).
- **Lo que no viaja** (papelera, Drive, informes…) queda como sustituto que falla
  con un error claro. El manifiesto pide solo hojas de cálculo, red (mapa
  curricular) y tu correo.
- **Compatibilidad con el cuaderno.** El código descargado es de una versión de
  la app; el cuaderno puede ir por otra. Como las migraciones solo añaden pestañas
  y columnas al final, la API mira (una vez por versión) las cabeceras: si el
  cuaderno solo trae columnas de más, sigue trabajando; si le faltan las que
  espera, pide abrir la app (que lo pone al día); si alguna cambió, pide el código
  nuevo. Lo que no se ve en las cabeceras (una columna que cambia de formato, un
  JSON de celda con claves nuevas) lo marca `CONFIG.MCP_COMPAT`: si el cuaderno
  lo trae más alto que el código, también pide el código nuevo. Nunca escribe con
  reglas que no encajan. (Queda un matiz: una API antigua no rellena las columnas
  nuevas que dependen de otras —p. ej. las fechas perdidas de una sesión—; quedan
  como estaban hasta que se edite desde la app o con una API al día.) Deja en `_meta` (`mcpApi`) su
  versión y su estado, y Ajustes lo enseña: al día, versión nueva disponible o
  sin poder trabajar.
- **Herramientas definidas en la API** (`HERRAMIENTAS_` en `tools/mcp/api.js`).
  El servidor (3.0) se las pide al arrancar y las guarda en `herramientas.json`:
  una herramienta nueva llega con el código de la API, sin tocar el servidor.
- **Sin borrado** y **sin alumnado**, como arriba. `tools/mcp/prueba.js` (en
  `tests/tests.js`) ejecuta cada acción en un proyecto aparte sobre el emulador
  de la maqueta y comprueba todo esto.
- La API y la app no comparten el bloqueo de escritura (son proyectos distintos).
  Por eso la API añade filas una a una (`appendRow`, atómico; ver
  `Datos.filaAFila_`) y no en bloque como la app. Aun así, no edites a mano la
  misma unidad mientras la IA la está cambiando.
- Los cambios que haga la IA se ven en la app al recargar (el aviso entre
  dispositivos vive en las propiedades de la app, que la API no toca).

## Antes de empezar

- Un ordenador con **Node 20 o superior** (`node --version`).
- **Claude Desktop** u otra IA compatible con MCP.
- Tu cuaderno de Evaluanda ya creado (basta con haber entrado alguna vez).

---

## 1. El proyecto de Apps Script — va en Google (10 minutos)

1. **Descarga el código**: en Evaluanda, **Ajustes › Conector de IA (MCP) ›
   Código (Api.gs)** y **Manifiesto**. Ya lleva tu cuaderno (el curso activo lo lee del cuaderno: si lo cambias en la app, la API lo sigue).

2. **Crea el proyecto**: [script.google.com](https://script.google.com) →
   *Nuevo proyecto*. Llámalo «Evaluanda — API».

3. **Pega el código**: sustituye el contenido de `Código.gs` por el de `Api.gs`.

4. **Pega el manifiesto**: ⚙ *Configuración del proyecto* → marca *Mostrar el
   archivo de manifiesto «appsscript.json» en el editor*; vuelve al editor y
   sustituye el contenido de `appsscript.json` por el descargado. Así la API pide
   solo los permisos que usa.

5. **Inventa un token**: una cadena larga y aleatoria, 32 caracteres o más.

6. **Propiedades del script**: ⚙ *Configuración del proyecto* → *Propiedades de
   la secuencia de comandos* → *Añadir propiedad*, dos veces:

   | Propiedad | Valor |
   |---|---|
   | `API_TOKEN` | el token del paso 5 |
   | `CIF_KEY` | **Ajustes › Conector de IA › Clave de cifrado (CIF_KEY)** en Evaluanda |

   > Van aquí y no en el código a propósito: no acaban en ningún archivo y no se
   > pierden al actualizar.

7. **Despliega**: *Implementar → Nueva implementación → Aplicación web*, con
   *Ejecutar como* **Yo** y *Quién tiene acceso* **Cualquier usuario**. Autoriza
   cuando lo pida y **copia la URL** que acaba en `/exec`.

   > «Cualquier usuario» suena abierto, pero sin el token no se puede hacer
   > nada: el endpoint descarta toda petición que no lo traiga.

**Comprobación**: abre esa URL en el navegador. Debe salir «El despliegue
funciona» con su versión.

**Para actualizar**: solo cuando Ajustes › Conector de IA diga que hay versión
nueva (mejoras para la IA; la tuya sigue funcionando) o que la tuya ya no puede
trabajar con tu cuaderno (poco frecuente). Vuelve a descargar el código, pégalo encima y
publícalo en la MISMA implementación (*Implementar → Gestionar implementaciones
→ ✏️ → Versión: nueva*; así la URL no cambia). El servidor de tu ordenador no
hace falta actualizarlo: desde la versión 3.0 recoge solo las herramientas
nuevas. **Si tu servidor es anterior a la 3.0**, sustitúyelo una vez (`index.js`,
`comprobar.js` y `package.json` del zip, y `npm install`) y reinicia la IA.

---

## 2. El servidor MCP — va en tu ordenador (5 minutos)

1. Descarga `evaluanda-mcp.zip` (**Ajustes › Conector de IA › Servidor**, o
   [desde la web](https://evaluanda.github.io/descargas/evaluanda-mcp.zip)) y
   descomprímelo. Por ejemplo, en el Mac: `~/evaluanda-mcp`.

2. Instala las dependencias:

   ```bash
   cd ~/evaluanda-mcp
   npm install
   ```

   > `npm install` suele avisar de un par de vulnerabilidades «moderate». Son de
   > una dependencia del SDK (`@hono/node-server`) que aquí **ni se carga**: es
   > para servir MCP por HTTP, y nosotros usamos stdio. Además el fallo solo
   > afecta a Windows. **No ejecutes `npm audit fix --force`**: te bajaría el SDK
   > a una versión anterior incompatible.

3. **Compruébalo antes de enchufarlo a Claude.** Copia `config.ejemplo.json` a
   `config.json`, rellena tu URL y tu token, y lanza:

   ```bash
   cp config.ejemplo.json config.json   # y edítalo con tu URL y tu token
   npm run comprobar
   ```

   Si todo está bien verás:

   ```
   ✓ Conexión correcta (33 herramientas).
     Cuaderno: Evaluanda — Cuaderno (API 72987f8846)
   ```

   Y si no, el mensaje te dice exactamente qué falta. Esto separa los dos lados
   del problema: si esta comprobación pasa, lo que falle después está en la
   configuración de Claude Desktop, no en Apps Script.

---

## 3. Enchufarlo a Claude Desktop (3 minutos)

Abre la configuración de conectores de Claude Desktop y añade el servidor. El
archivo está en:

- **Mac**: `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "evaluanda": {
      "command": "node",
      "args": ["/Users/TU-USUARIO/evaluanda-mcp/index.js"],
      "env": {
        "EVALUANDA_URL": "https://script.google.com/macros/s/…/exec",
        "EVALUANDA_TOKEN": "tu-token"
      }
    }
  }
}
```

> La ruta de `args` tiene que ser **absoluta**. Si pones la URL y el token aquí,
> no hace falta `config.json` (y es mejor: un archivo menos con secretos).

Reinicia Claude Desktop. Deberías ver las herramientas de *evaluanda*
disponibles.

**Primera prueba**: pídele *«comprueba la conexión con Evaluanda»*. Debe
responder con el nombre de tu cuaderno.

---

## Ejemplos

> Mira la unidad 3 de 5ºA: ¿qué criterios de la clase no evalúa todavía? Propón
> actividades que los cubran y, si te digo que sí, créalas en una carpeta «Proyecto».

> Hazme una rúbrica de exposición oral con cuatro indicadores y niveles de 2 a 10,
> y úsala en una actividad nueva de la unidad de ecosistemas, un criterio por indicador.

> Clona la unidad de fracciones de 5ºA en 6ºA y 6ºB.

> Apúntame «corregir los exámenes de 5ºA» para el viernes y ponla en esa clase.

## Cómo se usa

Habla en lenguaje natural. Algunos ejemplos que funcionan bien:

> Mira mi unidad de ecosistemas de 5º. ¿Está muy cargada para las sesiones que
> le quedan?

> Añádeme una sesión de repaso antes de la evaluación, con los criterios que ya
> trabaja la unidad.

> Las tres últimas sesiones de la unidad 4 se me han quedado sin criterios.
> Propón cuáles encajan y, si te digo que sí, ponlos.

Un consejo: **pídele siempre que te enseñe lo que va a hacer antes de hacerlo.**
Las herramientas de escritura tocan tu cuaderno de verdad.

### Formato de las descripciones

Lo que escriba la IA en la descripción se traduce al formato del editor de
Evaluanda, y al revés:

| Escribe | Se ve en Evaluanda |
|---|---|
| `**negrita**` · `*cursiva*` · `<u>subrayado</u>` | negrita · cursiva · subrayado |
| `~~tachado~~` · `==resaltado==` | tachado · resaltado |
| `# Título` · `## Subtítulo` · `### Apartado` | títulos |
| `- uno` · `1. uno` (y 2 espacios delante para sublistas) | listas |
| `- [ ] pendiente` · `- [x] hecho` | casillas |
| `[la ficha](https://…)` o una URL suelta | enlace |
| `![](https://…)` · `![](drive:ID)` · `![](youtube:ID)`, con `{w=300}` | imagen o vídeo (con su ancho) |
| una línea solo con `<br>` | línea en blanco a propósito |

La traducción va **en los dos sentidos y sin pérdidas**: al leer una sesión, la
IA recibe todo su formato en Markdown, y al escribirlo de vuelta sale el mismo
HTML (lo comprueban los tests). Por eso puede editar cualquier sesión sin
estropearle imágenes, casillas ni títulos. Si algún día el editor guarda algo que
el conector aún no conoce, esa descripción se marca como no editable en vez de
arriesgarse a perderlo.

## Si algo falla

| Síntoma | Causa habitual |
|---|---|
| «La API no devolvió JSON» | La URL no acaba en `/exec`, o el despliegue no es «Ejecutar como: yo / Acceso: cualquier usuario» |
| «Token incorrecto» | El token del servidor y `API_TOKEN` no coinciden |
| «Falta CIF_KEY» | Añade la propiedad con tu clave (Ajustes › Conector de IA) |
| «Descárgalo de nuevo», «Acción desconocida» o «no trae tu cuaderno» | Vuelve a descargar el código desde la app y publícalo como versión nueva |
| «Abre la app una vez» | Tu cuaderno aún no tiene los últimos cambios: entra en Evaluanda y vuelve a probar |
| La API pide permisos de Drive, Calendar… | No pegaste el manifiesto (paso 4) |
| Claude no ve las herramientas | La ruta de `args` no es absoluta, o falta reiniciar Claude Desktop |

Ante cualquier duda, `npm run comprobar` te dice si el problema está antes o
después del servidor.

## Llevarlo a una Raspberry Pi

Lo de arriba es **solo para tu ordenador**: el servidor MCP corre en local y
Claude lo arranca él. Para usarlo **desde el móvil** hace falta que el servidor
esté siempre encendido y accesible, y ahí entra la Raspberry: el mismo
`index.js`, pero hablando MCP sobre HTTP en vez de stdio, expuesto con HTTPS
(Cloudflare Tunnel es lo más limpio) y añadido en Claude como conector
personalizado.

Eso ya es **un servicio tuyo expuesto a internet**, con lo que conlleva
mantenerlo. Merece la pena hacerlo **después** de comprobar en el Mac que el
flujo te aporta de verdad.

## Y si quieres enseñárselo a otro profe

Que repita estos mismos pasos: **su** código (descargado desde **su** app), **su**
proyecto de Apps Script, **su** token, **su** servidor. Nada es compartido y tú no custodias credenciales de nadie —
que es justo lo que hay que evitar.
