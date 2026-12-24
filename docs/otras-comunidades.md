# Otras comunidades autónomas

Evaluanda funciona en cualquier comunidad. Lo que cambia respecto a Andalucía:

| | Andalucía | Resto |
|---|---|---|
| Criterios de evaluación | Se cargan solos | Los añadís vosotros (abajo, dos formas) |
| Saberes básicos | Se cargan solos | No disponibles |
| Plataforma de gestión | Envía a Séneca con una extensión | «Copiar notas», para pegarlas en la vuestra |

Todo lo demás (grupos, rejilla, rúbricas, planificador, informes, conector de IA) es igual.

## Puesta en marcha

1. Leed [Protección de datos](proteccion-de-datos.md) con dirección.
2. Seguid [Instalar y actualizar](instalar.md). Al abrirla por primera vez, elegid vuestra comunidad.
3. Decidid cómo tener los criterios. Para una prueba, la forma **A**. Para todo un claustro, la **B**: un solo currículo
   revisado y común.
4. Probadla con dos o tres personas y enviad después el [mensaje al claustro](para-el-claustro.md).

## A) Cada docente importa los suyos

En la app: *Importar criterios → Pegar*. Si los criterios están en un PDF o en
una web, el botón **«Copiar instrucciones para IA»** copia un texto. Se pega
en cualquier IA (ChatGPT, Gemini, Claude…) junto con el texto oficial, y la IA
devuelve la tabla lista para pegar. Hay que **revisarla** antes de importarla.

## B) Un mapa común para toda la instalación

Quien administre la instalación publica un JSON con todos los criterios y se lo
indica a la app:

1. Pide a una IA que convierta el texto oficial con estas instrucciones:

   ```
   Convierte los criterios de evaluación oficiales que te paso a continuación en
   un JSON: un array con un objeto por criterio, con estos campos:
   - "curso": nivel con este formato: «1º Primaria», «4º ESO», «2º Bachillerato»,
     «Infantil 5 años».
   - "area": nombre oficial del área o materia, siempre escrito igual.
   - "competencia": código de la competencia específica (p. ej. "MAT.2").
   - "codigo": SIGLAS.N.C.K, donde SIGLAS son las siglas del área (p. ej. MAT),
     N el número del curso (0 en Infantil), C el número de la competencia
     específica y K el del criterio. Ejemplo: "MAT.3.2.1".
   - "texto": el criterio copiado LITERALMENTE del texto oficial.
   Reglas: no inventes, resumas ni reordenes criterios. Si un criterio es de
   ciclo y vale para varios cursos, repítelo para cada curso del ciclo. Si falta
   información o algo es ambiguo, dímelo antes del JSON. Devuelve solo el JSON.

   Texto oficial:
   ```

2. Revisa el resultado y publícalo en una **URL pública** (p. ej. un
   repositorio público con GitHub Pages). Puede ser un fichero por etapa.
3. En el editor de Apps Script → ⚙ *Configuración del proyecto* →
   *Propiedades de la secuencia de comandos*, añade **`MAPA_URLS`** con la URL
   (o varias, separadas por comas).
4. Ejecuta `refrescarMapa` en el editor para vaciar la caché.

Al actualizar el JSON más adelante, repite el paso 4. Si no, los cambios pueden tardar unas horas en verse.

**Compártelo.** Si nos lo mandas ([cómo](../CONTRIBUTING.md)), podremos publicarlo y las demás instalaciones de tu
comunidad lo tendrán sin hacer nada.

## Pasar las notas a vuestra plataforma

«Copiar notas» copia una tabla con el alumnado («Apellidos, Nombre») y la nota de cada criterio. Se puede pegar en una
hoja de cálculo o en la plataforma de gestión, si admite pegar tablas.
