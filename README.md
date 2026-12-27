# Evaluanda

![Evaluanda: evalúa por criterios, sin fórmulas](docs/capturas/portada.jpg)

Un cuaderno digital para **evaluar por criterios** (LOMLOE), hecho por un docente para docentes: grupos, unidades,
actividades, rúbricas, planificador e informes.

Se usa desde el navegador, también en el móvil. Las notas de cada docente se guardan en **su propio Google Drive**.

[Conoce el proyecto](https://evaluanda.github.io) · [Aprende a usarla](https://evaluanda.github.io/guia-companeros.html)

## Así es por dentro

| | |
|---|---|
| **Notas.** Pones la nota y el resto se calcula solo<br>[![Rejilla de notas de una unidad](docs/capturas/notas.jpg)](docs/capturas/notas.jpg) | **Rúbricas.** Se evalúan a golpe de clic<br>[![Rúbrica de una exposición oral](docs/capturas/rubrica.jpg)](docs/capturas/rubrica.jpg) |
| **Planificador.** Tu semana, de un vistazo<br>[![Planificador semanal con el horario](docs/capturas/planificador.jpg)](docs/capturas/planificador.jpg) | **Informes.** Uno por cada alumno o alumna<br>[![Informe individual](docs/capturas/informe.jpg)](docs/capturas/informe.jpg) |
| **Plano de clase.** Sitios y equipos<br>[![Plano de clase con equipos](docs/capturas/plano.jpg)](docs/capturas/plano.jpg) | **Tema oscuro**<br>[![Rejilla de notas en tema oscuro](docs/capturas/tema-oscuro.jpg)](docs/capturas/tema-oscuro.jpg) |

<sub>Los nombres y las notas de las capturas son inventados. El botón «Enviar a Séneca» solo sirve en Andalucía.</sub>

## ¿Qué necesitas?

| Tu caso | Lee esto |
|---|---|
| Mi centro es **andaluz** y usa cuentas propias (`@micentro.es`) | [Centros andaluces](docs/centro-andaluz.md) |
| Soy de **otra comunidad** | [Otras comunidades](docs/otras-comunidades.md) |
| Quiero **instalarla** ya | [Instalar y actualizar](docs/instalar.md) |
| Estoy en el **equipo directivo** o llevo la protección de datos | [Protección de datos](docs/proteccion-de-datos.md) |
| Quiero **contárselo al claustro** | [Mensaje para el profesorado](docs/para-el-claustro.md) |
| Doy clase en **FP** | [Evaluanda para FP](docs/fp.md) |
| Quiero usarla con una **inteligencia artificial** | [Conectar con una IA](https://evaluanda.github.io/conectar-ia.html) |
| Administro la app y quiero saber **cuánta gente la usa** | [Contador de uso](docs/contador/README.md) |
| He visto **un fallo** o tengo una idea | [Cómo ayudar](CONTRIBUTING.md) |

## Cómo funciona

- Una persona del centro la instala **una sola vez**. Los demás solo abren una dirección web.
- La Evaluanda de tu centro es **vuestra**: el autor no puede entrar en ella ni cambiarla.
- No hay un almacén común de notas: cada docente tiene las suyas en su Drive.
- Es gratis. Solo hacen falta cuentas de Google.

## ¿Puedo usarla y cambiarla?

**Sí, gratis**, si eres docente, un centro educativo o una administración. También puedes adaptarla y compartirla,
siempre que mantengas el nombre del autor y estas mismas condiciones.

**Lo que no se puede es venderla** ni usarla para ganar dinero.

Se ofrece tal cual, sin garantía. Lo que vale legalmente es el [texto completo de la licencia](LICENSE.md) (en inglés).

Evaluanda es un proyecto personal de Sebastián Giraldo Jiménez. No es un producto oficial de la Junta de Andalucía, de
otra administración ni de Google.

---

<details>
<summary>Para quien programa</summary>

- Funciona sobre Google Apps Script. Los `*.gs` son el servidor; `ui.html`, `estilos.html` y `cliente.html`, la interfaz.
- Pruebas: `node tests/tests.js`. En `tools/maqueta/` hay un simulador para ver la app sin publicarla.
- `docs/mcp/`, `docs/guardado.md` y `docs/cursos-academicos.md` son notas técnicas internas.
- Licencia: PolyForm Noncommercial 1.0.0.

</details>
