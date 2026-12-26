# Instalar y actualizar Evaluanda

La instala **una sola persona** del centro, desde un ordenador. Los demás solo abren una dirección web.

**¿Es difícil?** No hay que saber programar, pero sí seguir los pasos con calma. Si en tu centro hay alguien que
coordine lo digital, es la persona indicada.

## Elige cómo instalarla

| | Con el instalador | Con una extensión de Chrome |
|---|---|---|
| Para quién | La mayoría | Quien ya usa GitHub |
| Qué haces | Escribes dos órdenes y respondes a unas preguntas | Más pasos, todos en el navegador |
| Al abrir la app | Más rápida | Algo más lenta |

## Antes de empezar

1. **Elige la cuenta de Google que será la dueña.** Mejor una del centro que no sea de nadie en concreto, como
   `evaluanda@tucentro.es`. Protégela con la verificación en dos pasos: quien la controle, controla la app de todos.
2. **Da permiso para instalar.** Entra con esa cuenta en <https://script.google.com/home/usersettings> y activa
   **API de Google Apps Script**.

## Con el instalador

1. **Instala Node.js**, un programa gratuito que necesita el instalador: <https://nodejs.org>. Descarga la versión que
   ponga **LTS** y acepta todo.
2. **Descarga Evaluanda.** En la [página principal](https://github.com/maestroseb/evaluanda), pulsa el botón verde
   **Code** y después **Download ZIP**. Descomprime el archivo.
3. **Abre una terminal en esa carpeta.** Es una ventana donde se escriben órdenes:
   - *Windows:* entra en la carpeta, haz clic derecho en un hueco vacío y elige **Abrir en Terminal**.
   - *Mac:* haz clic derecho sobre la carpeta y elige **Servicios → Nuevo terminal en la carpeta**.
4. Copia esta orden, pégala, pulsa Intro y espera a que termine:

   ```bash
   npm install
   ```

5. Haz lo mismo con esta:

   ```bash
   npm run instalar-app
   ```

   Se abrirá el navegador: entra con la cuenta que elegiste. Luego te preguntará **quién podrá usar la app**. Lo normal
   es **solo las cuentas de tu dominio** (lo que va detrás de la @). Ojo: si es `g.educaand.es`, ese dominio lo comparten
   todos los centros públicos de Andalucía, y podrá entrar cualquiera que tenga el enlace; cada docente ve solo su
   propio cuaderno. Si no tenéis cuentas propias, lee antes [Sin cuentas del centro](#sin-cuentas-del-centro).
6. Al final aparece la **dirección de tu Evaluanda**. **Ábrela tú antes que nadie**: pregunta la comunidad autónoma, y
   lo que elijas valdrá para todo el centro.
7. **Guarda bien el archivo `instalacion.json`** que ha aparecido en la carpeta. Lo necesitarás para actualizar.

Pruébala con una o dos personas antes de contárselo al resto. Cuando vaya bien, tienes un
[mensaje listo para enviar](para-el-claustro.md).

### Actualizar

Cuando haya una versión nueva:

1. Descarga y descomprime otra vez Evaluanda.
2. Copia tu archivo `instalacion.json` a la carpeta nueva.
3. Abre una terminal en esa carpeta y ejecuta estas dos órdenes, una detrás de otra:

   ```bash
   npm install
   ```

   ```bash
   npm run actualizar-app
   ```

La dirección es la misma y no se borra nada. Basta con volver a cargar la página.

## Con la extensión de Chrome

Se usa **Google Apps Script GitHub Assistant**, de la Chrome Web Store. No es de Google ni de Evaluanda, y pide acceso a
tu GitHub y a tus proyectos de Google: comprueba antes que tu centro lo permite.

1. Entra en GitHub y, en la [página de Evaluanda](https://github.com/maestroseb/evaluanda), pulsa **Fork**. Crea una
   copia en tu cuenta.
2. Con la cuenta dueña de la app, entra en <https://script.google.com>, crea un **proyecto nuevo** y llámalo
   **Evaluanda**.
3. En la rueda dentada (*Configuración del proyecto*), marca **Mostrar el archivo de manifiesto «appsscript.json»**.
4. En la barra que añade la extensión, inicia sesión y elige tu copia de Evaluanda y la rama **main**.
5. Pulsa la flecha hacia abajo (**Pull**) y confirma. Se copian todos los archivos y se borra lo que hubiera.
6. Abre el archivo `appsscript.json` del proyecto y comprueba que contiene la palabra `oauthScopes`. Si no está, copia
   ahí el contenido del [archivo original](../appsscript.json).
7. Pulsa **Implementar → Nueva implementación** y elige **Aplicación web**:
   - *Ejecutar como*: **Usuario que accede a la aplicación web**. Es importante: así cada docente usa su propio Drive.
   - *Quién tiene acceso*: las cuentas de tu dominio (en `g.educaand.es`, las de todos los centros públicos de Andalucía).
8. Copia la dirección que termina en `/exec` y **ábrela tú antes que nadie** para elegir la comunidad autónoma.

**Para actualizar:**

1. En tu copia de GitHub, pulsa **Sync fork**.
2. En tu proyecto de Google, pulsa otra vez **Pull**.
3. Pulsa **Implementar → Gestionar implementaciones**, el lápiz, y en *Versión* elige **Nueva versión**. Después,
   **Implementar**.

No elijas «Nueva implementación» al actualizar: cambiaría la dirección.

## Sin cuentas del centro

Si dejas entrar a cualquier persona con cuenta de Google:

- Verán un aviso que dice **«Google no ha verificado esta aplicación»**. Asusta, pero sale porque Google no ha revisado
  tu instalación.
- Google solo deja entrar a unas **100 personas** en total.

Por eso, para un centro, es mucho mejor usar cuentas propias.

## Si algo falla

| Qué ves | Qué hacer |
|---|---|
| «Falta activar la API de Apps Script» | Haz el paso 2 de «Antes de empezar», espera un minuto y repite. |
| Google no deja iniciar sesión, o bloquea «clasp» (el programa que usa el instalador) o la app | Pide a quien administre las cuentas del centro que los permita. En la consola de Google: *Seguridad → Control de acceso y datos → Controles de API*. |
| «Necesitas acceso» o «No se puede abrir el archivo» | Suele pasar si tienes varias cuentas de Google abiertas. Cierra las demás, o usa una ventana de incógnito solo con la del centro. |
| La app dice que falta un permiso | Al entrar se quedó una casilla sin marcar. La app explica cómo arreglarlo. |
| La instalación se cortó a medias | Si ya está el archivo `instalacion.json`, ejecuta `npm run actualizar-app`: sigue donde se quedó. Si no está, empieza otra vez. |
| Google dice que hay demasiadas versiones (*limit of 200 versions*) | Abre el proyecto en <https://script.google.com>, entra en *Historial del proyecto* (el reloj) y borra las más antiguas, nunca la que esté en uso. |

¿No está aquí? [Cuéntalo en el buzón](../CONTRIBUTING.md).

---

<details>
<summary>Ajustes avanzados (casi nadie los necesita)</summary>

En <https://script.google.com>, abre el proyecto → rueda dentada → *Propiedades de la secuencia de comandos*.
Actualizar no los borra.

| Propiedad | Para qué sirve |
|---|---|
| `CCAA` | La comunidad elegida. Si la borras, la app la vuelve a preguntar. |
| `MAPA_URLS` | La dirección de vuestros propios criterios ([cómo se preparan](otras-comunidades.md)). |
| `RESPONSABLE` | El correo de la persona de contacto, que aparece en *Acerca de*. |
| `USO_URL`, `USO_TOKEN` | Para contar cuánta gente usa la app ([cómo se monta](contador/README.md)). Guarda el correo de quien entra. |

</details>
