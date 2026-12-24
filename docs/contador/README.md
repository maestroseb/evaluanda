# Contador de uso

Sirve para saber **cuánta gente usa vuestra Evaluanda**. Apunta en una hoja de cálculo privada quién entra: correo,
nombre, primer día, último día y cuántos días la ha usado.

Es **opcional**. Si no lo montas, la app funciona igual y no apunta nada.

**Antes de activarlo:** guarda datos personales de tus compañeros y compañeras, así que hay que avisarles. La app también
lo indica en *Acerca de*. No apunta nada del alumnado ni de las notas.

## Cómo se monta (unos 10 minutos)

Lo hace quien administra la app. Es un proyecto de Google aparte, para que la hoja sea solo suya.

1. **Crea el proyecto.** En [script.google.com](https://script.google.com), pulsa *Nuevo proyecto* y llámalo
   «Evaluanda — Contador».
2. **Pega el código.** Copia todo el contenido de [`Codigo.js`](Codigo.js) y pégalo en el editor, en lugar de lo que haya.
3. **Inventa una contraseña** larga, de unas 32 letras y números sin sentido. Al principio del código, sustituye por ella
   el texto `CAMBIA-ESTE-TOKEN-POR-UNO-LARGO-Y-ALEATORIO`, sin quitar las comillas. Guárdala: la usarás en el paso 5.
4. **Publícalo.** Pulsa *Implementar → Nueva implementación → Aplicación web* y elige:
   - *Ejecutar como*: **Yo**.
   - *Quién tiene acceso*: **Cualquier usuario**. Es necesario; sin la contraseña nadie puede apuntar nada.

   Acepta los permisos y **copia la dirección** que termina en `/exec`.
5. **Conéctalo con la app.** Abre el proyecto de **Evaluanda** (el principal), entra en la rueda dentada
   (*Configuración del proyecto*) y busca *Propiedades de la secuencia de comandos*. Añade estas dos:

   | Propiedad | Valor |
   |---|---|
   | `USO_URL` | La dirección del paso 4 |
   | `USO_TOKEN` | La contraseña del paso 3 |

   Ponlas ahí y no en el código: así no se borran al actualizar la app ni las ve nadie más.
6. **Actívalo.** Vuelve al proyecto del contador, elige arriba la función **`instalar`** y pulsa **Ejecutar**. Solo hay que
   hacerlo una vez.

**Para comprobarlo:** entra en Evaluanda, espera unos segundos y busca en tu Drive la hoja **«Evaluanda — Registro de
uso»**. Tu visita debe estar en la pestaña *accesos*. Si no aparece, revisa que los dos nombres del paso 5 estén escritos
exactamente así.

## Cómo se consulta

- **Resumen:** abre en el navegador la dirección que termina en `/exec`. Verás cuánta gente la usa, cuánta ha entrado en
  los últimos 30 días y cuánta es nueva. Solo lo ves tú.
- **Detalle:** abre la hoja de tu Drive. En la pestaña *usuarios* hay una fila por persona. Se pone al día cada noche y
  cada vez que abres el resumen.

Se apunta como mucho una visita al día por persona. Si el contador falla, la app sigue funcionando.

## Cómo se actualiza

El contador no se actualiza con la app. Si hay un código nuevo:

1. Pégalo en el editor, **vuelve a poner tu contraseña** y guarda.
2. Ejecuta otra vez la función `instalar` y acepta lo que pida.
3. Pulsa *Implementar → Gestionar implementaciones*, el lápiz, elige *Versión: Nueva versión* y pulsa *Implementar*. La
   dirección no cambia y no se pierden datos.

## Si algo falla

| Qué pasa | Qué hacer |
|---|---|
| El resumen dice «solo lo puede ver el autor» y eres tú | Google no ha reconocido tu cuenta. Mira la hoja de tu Drive. |
| Las visitas se acumulan en *accesos* y no pasan a *usuarios* | Ejecuta otra vez `instalar`. Si sigue igual, mira si hay errores en *Ejecuciones*. |
| Hay dos hojas «Registro de uso» | La buena es la que se abre desde el resumen. |
| Has borrado la hoja | En el proyecto del contador, borra la propiedad `hojaId`. Se creará otra con la siguiente visita. |

---

<details>
<summary>Para quien programa</summary>

- La app se ejecuta como la persona que entra, y no podría escribir en una hoja ajena; el contador se ejecuta como su
  dueño. La contraseña (`TOKEN`) solo viaja de servidor a servidor.
- Cada visita añade una línea a *accesos*, sin bloqueos; `consolidar()` las pasa a *usuarios* cada noche y al abrir `/exec`.
- El acceso debe ser `ANYONE_ANONYMOUS`. Si el proyecto usa un `appsscript.json` con `oauthScopes`, incluye
  `https://www.googleapis.com/auth/userinfo.email` (hay uno de ejemplo en esta carpeta).

Si en algún momento prefieres contar **sin identificar**, sustituye en `Uso.gs`
el correo por un hash irreversible:

```js
correo: Utilities.base64Encode(
  Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    Session.getActiveUser().getEmail() + 'sal-secreta'))
```

Sigues contando usuarios únicos, pero sin conservar quiénes son.

</details>
