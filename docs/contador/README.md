# Contador de uso

Registra **quién entra en la app** (correo, nombre, primer y último acceso, días
de uso) en una hoja de cálculo **privada tuya**. Es opcional: con
`CONFIG.USO.URL` vacío, la app funciona exactamente igual sin registrar nada.

## Por qué es un proyecto aparte

La app principal se despliega como *«ejecutar como el usuario que accede»*, así
que **no puede escribir** en una hoja tuya. Este mini-proyecto se despliega como
*«ejecutar como YO»*: el registro lo escribe siempre **tu** identidad.

Ventajas frente a una hoja compartida con el dominio:

- Ningún profe puede leer ni modificar el registro (no se comparte nada).
- El token secreto vive solo en el servidor: nunca llega al navegador.
- Es un proyecto nuevo, con su propio contador de versiones (el principal está
  al límite de 200).

## Puesta en marcha (10 minutos)

1. **Crea el proyecto**: [script.google.com](https://script.google.com) →
   *Nuevo proyecto*. Llámalo, por ejemplo, «Evaluanda — Contador».
2. **Pega el código** de `Codigo.gs` en el editor.
3. **Elige un token**: cambia la constante `TOKEN` por una cadena larga y
   aleatoria (por ejemplo, 32 caracteres). Guárdala, la necesitas en el paso 6.
4. **Despliega**: *Implementar → Nueva implementación → Aplicación web*, con:
   - *Ejecutar como*: **Yo** (tu cuenta).
   - *Quién tiene acceso*: **Cualquier usuario**.

   Autoriza cuando lo pida y **copia la URL** que acaba en `/exec`.

   > *Cualquier usuario* suena abierto, pero sin el token no se puede escribir
   > nada: el endpoint descarta cualquier petición que no lo traiga.
5. En el proyecto de la **app principal**, ve a **⚙ Configuración del proyecto
   → Propiedades de la secuencia de comandos → Añadir propiedad** y crea dos:

   | Propiedad | Valor |
   |---|---|
   | `USO_URL` | la URL `/exec` del paso 4 |
   | `USO_TOKEN` | el mismo token del paso 3 |

   > **No los escribas en `Config.gs`.** El despliegue automático hace
   > `clasp push -f`, que **sobrescribe los archivos del proyecto** con los del
   > repositorio: al siguiente merge perderías la URL y el token (y el contador
   > dejaría de registrar sin avisar). Las propiedades del script no son código,
   > así que sobreviven a los despliegues — y tampoco acaban publicadas en
   > GitHub.
6. Recarga la app. No hace falta volver a desplegar: las propiedades se leen en
   cada ejecución.
7. En el editor del contador, elige la función **`instalar`** y pulsa
   **Ejecutar** (una sola vez; autoriza lo que pida). Deja programada la
   consolidación nocturna del registro (ver *Cómo funciona*) y hace la primera.

Para comprobar que ha quedado bien: entra en la app, espera unos segundos y
abre la hoja del registro — debería aparecer tu línea en la pestaña
*accesos* (pasa a *usuarios* al consolidar). Si no aparece, revisa que
los nombres de las propiedades sean exactamente `USO_URL` y `USO_TOKEN`.

La hoja del registro se crea sola con el primer ping, en tu Drive, con el nombre
**«Evaluanda — Registro de uso»**.

## Cómo consultarlo

- **Resumen rápido**: abre en el navegador la misma URL `/exec` del contador.
  Verás el total de usuarios, cuántos han entrado en los últimos 30 días,
  cuántos son nuevos, y un enlace a la hoja. Solo se muestra a **tu cuenta** (la
  que desplegó el contador); a cualquier otra visita, o si Google no puede
  identificarte, le sale un aviso y no se consolida nada. Si te pasa a ti, usa
  la hoja de tu Drive (ejecuta antes `consolidar` en el editor para ponerla al día).
- **Detalle**: la hoja «Evaluanda — Registro de uso» de tu Drive. La pestaña
  *usuarios* tiene una fila por profesor (al día tras abrir la URL `/exec` o
  tras la consolidación nocturna):

  | correo | nombre | primer acceso | último acceso | días de uso | versión |
  |---|---|---|---|---|---|

Con eso puedes ver altas por mes (ordenando por *primer acceso*), quién sigue
usándola (*último acceso*) y quién la probó y la dejó.

## Cómo funciona

- La app principal llama a `registrarUso()` en segundo plano tras cargar.
- Se envía **como mucho un ping al día por usuario** (se marca la fecha en sus
  propiedades), de servidor a servidor.
- Si el contador está caído o mal configurado, **no pasa nada**: va en
  `try/catch` y no bloquea ni retrasa la app.
- Pensado para muchos profes entrando a la vez: cada ping solo **añade una
  línea** a la pestaña *accesos* (sin bloqueos ni búsquedas, no hace cola).
  `consolidar()` pasa esas líneas a *usuarios* (primer/último acceso, días de
  uso) y las vacía. Se ejecuta al abrir la URL `/exec` y cada noche si
  ejecutaste `instalar()`.

## Actualizar un contador ya instalado

El despliegue automático **no toca** este proyecto. Para pasar a una versión
nueva de `Codigo.gs`:

1. Pega el código nuevo en el editor del contador, **vuelve a poner tu
   `TOKEN`** y guarda. Si tu proyecto usa un `appsscript.json` con `oauthScopes`,
   añade ahí `https://www.googleapis.com/auth/userinfo.email` (el resumen lo
   necesita para comprobar que eres tú). El acceso debe seguir siendo «Cualquier
   usuario» (`ANYONE_ANONYMOUS`): los pings llegan sin identificar.
2. Ejecuta `instalar` y autoriza lo que pida. Hazlo siempre, y antes de
   implementar: así los pings no se topan con un permiso sin conceder. Además
   vacía lo atrasado y, si algo falla, verás el error.
3. *Implementar → Gestionar implementaciones → ✏ editar → Versión: nueva →
   Implementar*. La URL `/exec` no cambia. Después, entra en la app y comprueba
   que aparece una línea nueva en *accesos*.

Los datos de la pestaña *usuarios* se conservan.

**Si *accesos* no se vacía** (debería quedarse solo con lo de hoy): comprueba en
*Activadores* que existe uno de `consolidar` y en *Ejecuciones* si da error.

**Si ves dos hojas «Evaluanda — Registro de uso»** en tu Drive (las versiones
antiguas podían crear otra tras un fallo de Google), la que se usa es la que
enlaza el resumen de `/exec`.

**Si borras la hoja del registro**, el contador no crea otra por su cuenta: quita la
propiedad `hojaId` en *Configuración del proyecto → Propiedades de la secuencia de
comandos* y la creará con el siguiente acceso.

## Nota sobre privacidad

El registro guarda **datos personales de compañeros** (correo y nombre). Lo
correcto es que sea transparente: añade una línea visible en la app, por ejemplo
en *Más → Acerca de*:

> Esta aplicación registra tu correo, tu nombre y la fecha de acceso con el fin
> de conocer su uso. No se registra ningún dato de tu alumnado ni de tus
> calificaciones. Responsable: [tu nombre] · [tu correo].

Si en algún momento prefieres contar **sin identificar**, sustituye en `Uso.gs`
el correo por un hash irreversible:

```js
correo: Utilities.base64Encode(
  Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    Session.getActiveUser().getEmail() + 'sal-secreta'))
```

Sigues contando usuarios únicos, pero sin conservar quiénes son.
