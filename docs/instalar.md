# Instalar y actualizar Evaluanda

La instala **una persona** (por ejemplo, la coordinación TIC) y el resto solo abre una dirección. Hace falta un
ordenador; el profesorado puede usarla después desde cualquier dispositivo.

Hay dos formas, y las dos dan el mismo resultado:

- **Con el instalador** (recomendada): escribes dos órdenes y lo hace casi todo. Es la que se explica aquí.
- **Con una extensión de Chrome**, si ya usas GitHub y prefieres no abrir una terminal:
  [ver más abajo](#con-la-extensión-de-chrome). Hay más pasos a mano y la app tarda algo más en abrirse.

## Antes de empezar

1. **Elige la cuenta que será dueña de la app.** Mejor una cuenta del centro que no dependa de una persona
   (por ejemplo, `evaluanda@tucentro.es`), con verificación en dos pasos. Quien controle esa cuenta controla el
   código que usa todo el claustro: ver [Protección de datos](proteccion-de-datos.md).
2. **Activa la API de Apps Script** en esa cuenta: <https://script.google.com/home/usersettings>.
3. **Instala Node.js** (versión LTS): <https://nodejs.org>.

## Instalar

1. En la página de este repositorio, pulsa **Code → Download ZIP** y descomprímelo.
2. Abre una terminal **en esa carpeta**. En Windows: clic derecho dentro de la carpeta → *Abrir en Terminal*. En Mac:
   clic derecho sobre la carpeta → *Servicios → Nuevo terminal en la carpeta*.
3. Prepara el instalador:

   ```bash
   npm install
   ```

4. Instala la app:

   ```bash
   npm run instalar-app
   ```

   Se abre el navegador para que entres con la cuenta elegida. Después te pregunta **quién podrá entrar**:
   - **Solo tu dominio**: lo normal en un centro con Google Workspace.
   - **Cualquier persona con cuenta de Google**: si no tenéis dominio. Lee antes «Sin dominio propio».

5. Al terminar te da la **dirección de tu Evaluanda**. **Ábrela tú antes que nadie**: la primera vez pregunta la
   comunidad autónoma, y esa elección vale para todo el mundo.
6. Guarda en lugar seguro el archivo **`instalacion.json`**. Sin él no se puede actualizar.

Prueba con una o dos personas antes de compartir la dirección con el claustro
([mensaje listo para enviar](para-el-claustro.md)).

## Actualizar

1. Descarga otra vez el ZIP y descomprímelo.
2. Copia tu `instalacion.json` a la carpeta nueva.
3. Abre una terminal en ella y ejecuta:

   ```bash
   npm install
   ```

   ```bash
   npm run actualizar-app
   ```

La dirección no cambia y los datos del profesorado no se tocan: basta con recargar la página. Si has cambiado algo del
código, vuelve a aplicarlo antes de actualizar.

## Con la extensión de Chrome

Usa **Google Apps Script GitHub Assistant**, de la Chrome Web Store. No es de Google ni de Evaluanda: pide acceso a tu
GitHub y a tus proyectos de Apps Script, así que comprueba antes que tu centro lo permite.

1. En GitHub, haz un **fork** (copia en tu cuenta) de este repositorio.
2. Con la cuenta dueña de la app, crea un proyecto en <https://script.google.com> y llámalo **Evaluanda**.
3. En ⚙ *Configuración del proyecto*, marca **Mostrar el archivo de manifiesto `appsscript.json`**.
4. En la barra de la extensión, inicia sesión y elige tu copia del repositorio y la rama `main`. Pulsa **Pull** (↓) y
   confirma: sustituye lo que haya en el proyecto.
5. Comprueba que en `appsscript.json` aparece `oauthScopes`. Si no, copia ahí el contenido del de este repositorio.
6. **Implementar → Nueva implementación → Aplicación web**. *Ejecutar como*: **Usuario que accede a la aplicación web**.
   *Quién tiene acceso*: tu dominio. Autoriza los permisos si los pide.
7. Copia la dirección que termina en `/exec` y **ábrela tú antes que nadie** para elegir la comunidad autónoma.

**Para actualizar:** en tu copia de GitHub, **Sync fork**; en Apps Script, **Pull**; y después **Implementar → Gestionar
implementaciones → ✏ → Versión: Nueva versión → Implementar**. No crees una implementación nueva: cambiaría la dirección.

## Ajustes de tu instalación

En <https://script.google.com>, abre el proyecto **Evaluanda** → ⚙ *Configuración del proyecto* → *Propiedades de la
secuencia de comandos*. Las actualizaciones no tocan estas propiedades.

| Propiedad | Para qué |
|---|---|
| `CCAA` | La comunidad elegida. Bórrala para que la app la vuelva a preguntar. |
| `MAPA_URLS` | Currículo propio ([cómo prepararlo](otras-comunidades.md)). |
| `RESPONSABLE` | Correo de quien responde de la instalación. Esa cuenta ve los tiempos de carga en *Acerca de*. |
| `USO_URL`, `USO_TOKEN` | Contador de uso, opcional: [cómo montarlo](contador/README.md). Registra el correo de quien entra. |

## Sin dominio propio

Con la opción «cualquier persona con cuenta de Google», quien entre desde fuera del dominio de la cuenta dueña verá un
aviso de Google: **«Google no ha verificado esta aplicación»**. Además, Google limita a 100 las personas que pueden
autorizar una app sin verificar. Quitar el aviso exige pasar la verificación de Google. Para un centro es mucho mejor
una cuenta del propio dominio.

## Si algo falla

| Qué pasa | Qué hacer |
|---|---|
| «Falta activar la API de Apps Script» | Paso 2 de «Antes de empezar». Espera un minuto y repite. |
| Google bloquea el inicio de sesión del instalador («clasp») o la app | La administración del dominio debe permitirlos en la consola de Google Workspace: *Seguridad → Control de acceso y datos → Controles de API*. |
| «Necesitas acceso» o «No se puede abrir el archivo» | Suele pasar con varias cuentas abiertas en el navegador. Entra solo con la del centro o usa otro perfil de Chrome. |
| La app dice que falta un permiso | Al autorizar se dejó una casilla sin marcar. La propia app explica cómo concederlo. |
| Se cortó a mitad de la instalación | Si ya existe `instalacion.json`, ejecuta `npm run actualizar-app`: continúa donde se quedó. |
| Tras muchas actualizaciones, Google no deja crear más versiones | El límite es de 200 por proyecto. Borra las antiguas en el proyecto → *Historial del proyecto*. |
