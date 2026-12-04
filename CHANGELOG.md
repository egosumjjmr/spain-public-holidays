# Cambios

## v0.1 — Festivos de 2027 (4 de diciembre de 2026)

Primera versión publicada. Datos en `datos/2027/` y adjuntos a la [release](https://github.com/egosumjjmr/spain-public-holidays/releases/tag/v0.1).

- Municipios del INE (8.132) y ámbitos con festivos propios (islas de Canarias, Arán).
- Festivos nacionales, autonómicos e insulares de 2026 y 2027 (BOE).
- Fiestas locales de 2027 de 6.348 municipios (6.049 con las dos fechas), con un lector por boletín: Andalucía, Aragón, Asturias, Baleares, Canarias, Cantabria, Castilla-La Mancha, Castilla y León (Burgos y León por OCR), Comunitat Valenciana, Extremadura, Galicia, Murcia, Navarra (solo el 3 de diciembre), País Vasco y La Rioja.
- Fiestas locales anotadas a mano y verificadas contra su documento (`curated/`), incluidas fechas provisionales de webs municipales de Madrid, Cataluña y Navarra.
- `bun run cli exportar <año>`: `festivos.csv`, `fuentes.csv` y `calendarios.json`.
- `bun run cli calendario`: avisa cuando un municipio solo tiene fiestas por núcleo y lista sus entidades.

Pendiente para la siguiente versión: fiestas locales de Cataluña (DOGC), Madrid (BOCM) y Navarra (BON), cuando se publiquen.
