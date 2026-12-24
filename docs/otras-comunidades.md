# Otras comunidades autónomas

Evaluanda sirve en cualquier comunidad. Solo cambian tres cosas respecto a Andalucía:

| | En Andalucía | En las demás |
|---|---|---|
| Criterios de evaluación | Ya vienen puestos | Los añadís vosotros (abajo se explica) |
| Saberes básicos | Ya vienen puestos | No están disponibles |
| Pasar las notas | Se envían a Séneca | Se copian y se pegan en vuestra plataforma |

Todo lo demás es igual: grupos, notas, rúbricas, planificador e informes.

## Los pasos

1. **Habladlo con dirección** y con quien lleve la protección de datos. Tienen [su propia guía](proteccion-de-datos.md).
2. **[Instaladla](instalar.md)**, abridla y elegid vuestra comunidad.
3. **Añadid los criterios** de una de las dos formas siguientes.
4. **Probadla** dos o tres personas durante unos días.
5. **Contádselo al resto** con este [mensaje ya preparado](para-el-claustro.md).

## Cómo añadir los criterios

### Forma sencilla: cada docente añade los suyos

Es la mejor para empezar. No hay que tocar la instalación:

1. En Evaluanda, abre *Importar criterios → Pegar* y pulsa **Copiar instrucciones para IA**.
2. Pega esas instrucciones en una inteligencia artificial (ChatGPT, Gemini, Claude…), junto con los criterios
   oficiales de tu comunidad.
3. Te dará una tabla. **Compárala con el texto oficial**, porque la IA puede equivocarse.
4. Copia la tabla y pégala en Evaluanda.

### Para todo el centro: unos criterios comunes

Así nadie tiene que añadirlos, y todo el mundo usa los mismos. Es **más técnico**: pídeselo a quien instaló la app.

1. Pega estas instrucciones en una inteligencia artificial, seguidas del texto oficial:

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

2. **Revisa el resultado** con el boletín oficial delante y guárdalo en un archivo terminado en `.json`. Puedes hacer uno
   por etapa.
3. Sube el archivo a una página web pública, por ejemplo con GitHub Pages, y copia su dirección.
4. En <https://script.google.com>, abre el proyecto de Evaluanda → rueda dentada → *Propiedades de la secuencia de
   comandos*. Añade una propiedad llamada `MAPA_URLS` con esa dirección. Si hay varias, sepáralas con comas.
5. En el mismo proyecto, entra en *Editor*, elige arriba la función `refrescarMapa` y pulsa **Ejecutar**.

Si más adelante corriges el archivo, repite el paso 5 para que se vean los cambios.

**¿Los compartes?** [Envíanoslos](../CONTRIBUTING.md) y podremos publicarlos para que otros centros de tu comunidad los
tengan sin hacer nada.

## Pasar las notas a vuestra plataforma

Con **Copiar notas** se copia una tabla con cada alumno o alumna y su nota en cada criterio. Podéis pegarla en una hoja de
cálculo o en la plataforma de vuestra comunidad, si permite pegar tablas.
