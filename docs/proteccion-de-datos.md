# Protección de datos

Información para dirección y para la persona delegada de protección de datos. Describe cómo funciona la app; **no es
asesoramiento jurídico** ni sustituye la valoración del centro.

## Lo esencial

- **El centro decide y responde.** Lo habitual es que el centro (o su administración educativa) sea el responsable del
  tratamiento, y Google, el encargado, con el contrato de Google Workspace que ya tengáis.
- **El autor de Evaluanda no recibe datos** de vuestra instalación: ni del alumnado ni del profesorado.
- Es una instalación vuestra: el autor no puede entrar en ella, actualizarla ni daros soporte sobre sus datos.

## Qué datos hay y dónde

| Dato | Dónde queda |
|---|---|
| Grupos, notas, asistencia, observaciones, informes | Hoja de cálculo en el Drive de cada docente |
| Fotos del alumnado y de trabajos (opcionales) | Archivos privados en el Drive de cada docente |
| Copias de seguridad: una al día, se guardan 7 | Drive de cada docente |
| Programaciones, claustro y fichas de diversidad (opcionales) | Archivos compartidos entre quienes participan en el «centro» de la app |

Los **nombres y las observaciones se guardan cifrados** en la hoja. Protege si alguien abre o recibe el archivo; no es un
cifrado de extremo a extremo, porque la app tiene que poder leerlos. Las notas y las fotos no van cifradas. **Las fichas de
diversidad tampoco**: las protegen los permisos de Drive, y solo se comparten con las personas elegidas y con la
administración y jefatura del «centro» de la app.
Los archivos que cada docente descarga (traspasos, copias, PDF, Excel) llevan los datos **legibles**.

## La cuenta que instala

Quien pueda editar el proyecto de Apps Script puede cambiar el código que se ejecuta con los permisos de todo el
profesorado. Por eso:

- usad una cuenta del centro, con verificación en dos pasos y acceso para el mínimo de personas;
- no compartáis el proyecto de Apps Script ni `instalacion.json`;
- instalad solo versiones descargadas del repositorio oficial.

## Conexiones con el exterior

- **Google**: Drive, Hojas, Documentos, Calendar y Classroom, según lo que use cada docente, y las tipografías de Google
  Fonts, que carga el navegador.
- **evaluanda.github.io** (GitHub): el currículo, el icono y, si se usa, la página del dictado por voz. No se le envían
  notas ni nombres, pero, como cualquier web, recibe la dirección IP de quien la visita.
- **YouTube y otras webs**: solo si alguien pone un vídeo o una imagen suya en una sesión.
- **Séneca** (Andalucía): solo con la extensión, en el navegador de cada docente.
- **Inteligencia artificial**: la app no envía datos a ninguna por su cuenta. Hay dos usos que decide cada docente:
  copiar un texto para pegarlo en una IA, o conectar una IA a su planificación. El conector no da acceso a alumnado ni a
  notas. Conviene que el centro diga qué se puede pegar en una IA.
- **Contador de uso**: apagado salvo que lo montéis. Registra correo, nombre y fechas de acceso del profesorado, y hay
  que informarle.

## Permisos que pide

Cada docente los ve al entrar por primera vez y *Ajustes → Permisos* explica para qué sirve cada uno. En Drive, la app
solo alcanza los archivos que ella misma crea o que se abren con ella; el permiso de Hojas de cálculo es más amplio,
porque Google no ofrece uno más limitado para lo que necesita.

## Lista para el centro

- [ ] Dirección ha autorizado el uso y se ha consultado a la persona delegada de protección de datos.
- [ ] El tratamiento está en el registro de actividades del centro, si procede.
- [ ] Decidido si se usan fotos y fichas de diversidad, que son datos más delicados.
- [ ] El profesorado sabe que no debe compartir su cuaderno ni dejar descargas en equipos comunes.
- [ ] Acordado qué pasa con los datos al acabar el curso y cuando alguien deja el centro. Al borrar una cuenta de Google
      se pierde su cuaderno: antes hay que traspasar los grupos.
