# Evaluanda

Cuaderno del profesorado para **evaluar por criterios** (LOMLOE): grupos, unidades, actividades, rúbricas,
planificador e informes. Funciona sobre Google Apps Script y cada docente guarda sus datos en **su propio Drive**.

Web del proyecto: <https://evaluanda.github.io> · [Guía de uso para el profesorado](https://evaluanda.github.io/guia-companeros.html)

## ¿Qué guía necesito?

| Tu caso | Empieza por |
|---|---|
| Centro **andaluz** con dominio propio de Google | [Centros andaluces con dominio propio](docs/centro-andaluz.md) |
| Centro o docentes de **otra comunidad** | [Otras comunidades](docs/otras-comunidades.md) |
| Ya lo tengo claro y quiero **instalarla** | [Instalar y actualizar](docs/instalar.md) |
| Dirección o persona delegada de **protección de datos** | [Protección de datos](docs/proteccion-de-datos.md) |
| Quiero **presentarla al claustro** | [Mensaje para el profesorado](docs/para-el-claustro.md) |
| Quiero **proponer una mejora** | [Cómo colaborar](CONTRIBUTING.md) |

## Cómo funciona

- Una persona del centro la instala **una vez**. El resto del profesorado solo abre una dirección web.
- Cada instalación es independiente: su dirección, su profesorado y sus actualizaciones.
- La app se ejecuta con la cuenta de quien la abre y crea un cuaderno en su Drive. No hay una base de datos común
  de notas.
- No tiene coste: usa las cuentas de Google que ya tengáis.

## Para desarrollar

- `*.gs` es el servidor; `ui.html`, `estilos.html` y `cliente.html`, la interfaz.
- `node tests/tests.js` pasa las pruebas. En `tools/maqueta/` hay un simulador para ver la app sin publicarla.
- `docs/mcp/` documenta el conector de IA y `docs/contador/`, el contador de uso; los dos son opcionales.

## Licencia

© 2026 Sebastián Giraldo Jiménez. [PolyForm Noncommercial 1.0.0](LICENSE.md): **centros educativos,
administraciones y docentes pueden usarla, adaptarla y compartirla gratis; nadie puede venderla** ni usarla con fines
comerciales. Se entrega tal cual, sin garantía ni soporte. Quien comparta una copia debe mantener el aviso de autoría y
la licencia. Este resumen no sustituye al texto de la licencia.

Evaluanda es un proyecto personal. No es un producto oficial de la Junta de Andalucía, de ninguna otra administración
educativa ni de Google.
