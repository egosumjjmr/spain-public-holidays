# spain-public-holidays

Recopila todos los municipios de España y sus festivos laborales (nacionales, autonómicos, insulares y locales) a partir de fuentes de las administraciones públicas. Cada fecha guarda el documento oficial del que sale y un fragmento literal que se comprueba automáticamente contra ese documento.

**Estado (diciembre de 2026):** festivos nacionales, autonómicos e insulares de 2026 y 2027 para todas las comunidades; fiestas locales de 2027 de las 52 capitales y de 6.348 de los 8.132 municipios (6.049 con sus dos fechas), con un lector por boletín en `src/sources/locales/`: Andalucía, Aragón, Asturias, Baleares, Canarias, Cantabria, Castilla-La Mancha, Castilla y León (Burgos y León por OCR), Comunitat Valenciana, Extremadura, Galicia, Murcia, Navarra (solo el 3 de diciembre, común a toda la comunidad), País Vasco y La Rioja. Ver [Cobertura de 2027](#cobertura-de-2027).

## Principios

1. **De mayor a menor:** primero el territorio (municipios y ámbitos), luego los festivos nacionales, autonómicos, insulares/comarcales, locales y de entidad local.
2. **Cada dato apunta a su fuente.** Cada documento consultado se registra en la tabla `fuentes` (organismo, título, fecha de publicación, URL, fecha de consulta y sha256 de lo descargado). Si la fuente cita una norma original (decreto u orden autonómica y su boletín), esa norma va en `festivos.cita`.
3. **Fuentes oficiales primero.** Un dataset de terceros se marca `oficial = 0` y nunca determina festivos.

## Uso

Requisitos: [Bun](https://bun.sh) y, para los boletines sin texto legible (BOP de Burgos y León), `pdftoppm` (poppler) y `tesseract` (`brew install poppler tesseract`). El modelo de español de tesseract se descarga solo a `data/tessdata/` la primera vez.

```sh
bun install
bun run cli todo                 # todo lo oficial, en orden de mayor a menor
bun run cli geo                  # coordenadas, población y CP (no oficial, opcional)
bun run cli fuentes              # qué se ha consultado y qué aporta cada fuente
bun run cli calendario "Vielha e Mijaran" 2027
bun run cli capitales 2027       # fiestas locales de las 52 capitales y su fuente
bun run cli stats                # municipios con fiestas locales, por comunidad
bun run cli exportar 2027        # festivos.csv, fuentes.csv y calendarios.json en datos/2027/
bun test
```

Las descargas se guardan en `data/cache/`. Para forzar una nueva descarga, borra el fichero de la caché.

## Datos publicados (`datos/<año>/`)

Para usar los festivos sin ejecutar los lectores, descarga los ficheros de la [última release](https://github.com/egosumjjmr/spain-public-holidays/releases/latest) o usa los de `datos/2027/`, generados con `bun run cli exportar 2027`. Los cambios entre versiones están en [CHANGELOG.md](CHANGELOG.md).

- `festivos.csv`: una fila por festivo (nacional y autonómico por comunidad, insular por isla o comarca, local por municipio, de entidad local por pedanía o núcleo), con su fuente (`fuente`, que remite a `fuentes.csv`), la norma citada (`cita`) y el fragmento literal que lo respalda (`evidencia`). Dos columnas marcan los datos a tomar con cautela:
  - `provisional = 1`: sale de la web del ayuntamiento, a la espera de la orden autonómica;
  - `ocr = 1`: leído por OCR de un boletín sin texto legible (contrastado con una segunda lectura).
- `fuentes.csv`: los documentos citados, con su URL, fecha de consulta y sha256 de lo descargado.
- `calendarios.json`: el calendario laboral completo de cada municipio (un objeto por línea), con `locales` = fiestas locales cargadas (0, 1 o 2) y, en `entidades`, el calendario de cada pedanía o núcleo con fiestas propias.

## Cobertura de 2027

| Comunidad | Municipios | Con alguna fiesta local | Con las dos |
|---|---:|---:|---:|
| Andalucía | 785 | 766 | 766 |
| Aragón | 731 | 540 | 533 |
| Asturias | 78 | 77 | 74 |
| Baleares | 67 | 47 | 47 |
| Canarias | 88 | 88 | 88 |
| Cantabria | 102 | 102 | 102 |
| Castilla y León | 2.248 | 1.802 | 1.787 |
| Castilla-La Mancha | 919 | 906 | 906 |
| Cataluña | 947 | 29 | 29 |
| Comunitat Valenciana | 542 | 542 | 541 |
| Extremadura | 388 | 388 | 388 |
| Galicia | 313 | 313 | 313 |
| Madrid | 179 | 12 | 12 |
| Murcia | 45 | 45 | 45 |
| Navarra | 272 | 272 | 3 |
| País Vasco | 252 | 252 | 248 |
| La Rioja | 174 | 165 | 165 |
| Ceuta y Melilla | 2 | 2 | 2 |

Lo que falta y por qué:

- **Cataluña, Madrid y Navarra:** su boletín (DOGC, BOCM, BON) aún no ha publicado las fiestas locales de 2027. Mientras tanto hay fechas provisionales de las webs municipales de los municipios más poblados (`provisional = 1`); en Navarra está cargada la fiesta común del 3 de diciembre.
- **Municipios que no comunicaron sus fechas:** no aparecen en el boletín de su comunidad o provincia, o aparecen con una fecha y la otra «no comunicada» (sobre todo Castilla y León y Aragón; también 19 en Andalucía, 9 en La Rioja y 6 en Castilla-La Mancha). Llegan, si llegan, en resoluciones complementarias.
- **Fiestas solo por núcleo:** algunos municipios (20 en Baleares, 7 en Cuenca, algunos de Asturias y País Vasco) no tienen fiesta para todo el término, sino una por pueblo, parroquia o barrio. Se cargan como `entidad_local`, tal como las da el boletín, sin deducir una fecha común.
- **Erratas del boletín** que no se pueden resolver sin otra fuente (p. ej. Palmera, Valencia: la misma fecha dos veces).

## Fuentes

| Nivel / dato | Fuente | Oficial | Estado |
|---|---|---|---|
| Municipios, CCAA y provincias | [INE: Relación de municipios y sus códigos](https://www.ine.es/daco/daco42/codmun/codmun.htm) | ✅ | ✅ 2026 |
| Ámbito: islas de Canarias | [ISTAC: clasificación CL_AREA_ES](https://datos.canarias.es/api/estadisticas/structural-resources/v1.0/codelists/ISTAC/CL_AREA_ES/~latest) (las NUTS3 de Canarias son las islas) | ✅ | ✅ |
| Ámbito: Aran | [Idescat: códigos de municipios con comarca](https://www.idescat.cat/codis/?id=50&n=9) | ✅ | ✅ |
| 1. Nacional · 2. Autonómico | BOE, resolución anual de la Dirección General de Trabajo (tabla) | ✅ | ✅ 2026, 2027 |
| 3. Insular / comarcal | Misma resolución del BOE, en las notas aclaratorias (cita el decreto del BOC o la orden del DOGC) | ✅ | ✅ 2026, 2027 |
| 4. Local · 5. Entidad local | Boletín oficial de cada CCAA o provincia ([`curated/`](curated/fiestas-locales.json) por ahora) | ✅ | 2027: 52/52 capitales; Andalucía, C. Valenciana, Galicia, País Vasco, Murcia y La Rioja completos |
| Coordenadas, población, CP | [softlinegeodb](https://github.com/softline-informatica/softlinegeodb) (INE/CNIG 2023, GPL-3.0) | ❌ | ✅ |
| Fiestas patronales y populares | Webs de ayuntamientos, diputaciones y turismo | — | ⏳ fase 2 |

Resoluciones del BOE usadas:
- [BOE-A-2025-21667](https://www.boe.es/buscar/doc.php?id=BOE-A-2025-21667): fiestas laborales 2026
- [BOE-A-2026-21254](https://www.boe.es/buscar/doc.php?id=BOE-A-2026-21254): fiestas laborales 2027

### Fiestas locales: una fuente por comunidad

Cada CCAA publica cada año (normalmente entre septiembre y diciembre) la relación de las 2 fiestas locales de cada municipio. Hay un lector por boletín en `src/sources/locales/<ccaa o provincia>.ts` (`parseX` puro + `importX(db, año)`), que inserta filas `tipo='local'` (o `'entidad_local'` para pedanías, EATIM, concejos…) con `ine_code`.

- **Registro** (`src/sources/locales/registro.ts`): lista de lectores, en el orden de `bun run cli todo`. Cada uno es un comando (`bun run cli galicia 2027`); los de un BOP por provincia van por grupos (`bun run cli cyl 2027 soria`, `bun run cli clm 2027`). Todos devuelven el mismo resultado (municipios con fechas, `faltan`, `aproximados`, `avisos` y listas para revisar).
- **Piezas comunes** (`src/sources/locales/comun.ts`): emparejar nombres del boletín con el INE (`emparejador`: exacto, y si no, ñ/n, prefijo o errata de 2 letras, siempre anotado en `aproximados`), fechas (`fechaDe`, `fechasDe`, `fechasConNombre`), mayúsculas (`capitalizar`, `articuloDelante`), tablas revisadas a mano (`TablaRevisada`, `aplicarErratas`: erratas, alias o filas a omitir que fallan si dejan de aparecer), contraste con el BOE e inserción (`insertarLocales`: lo anotado a mano prevalece).
- **Importador provincial** (`src/sources/locales/provincial.ts`): para las relaciones de una provincia (Castilla y León, Castilla-La Mancha): municipio o entidad (exacto en el INE, tabla `ENTIDADES` comprobada con el Nomenclátor, o aproximado), varios documentos por año (`principal`, `correccion`, `ampliacion`) y el informe de lo que falta.
- **Tablas de PDF** (`src/sources/locales/pdf-tabla.ts`): reconstruye tablas a partir de la posición del texto cuando las columnas se mezclan (Ávila, Cantabria).
- **OCR** (`src/ocr.ts`): para PDF con fuentes sin tabla de caracteres o anexos escaneados (Burgos, León). Recorta cada fila (o celda) según el propio PDF (líneas de texto o rejilla de la tabla) y la lee con tesseract, de modo que el número de filas no depende del OCR; una segunda lectura de la página entera contrasta las fechas (`ocrDudoso`, `ocrContraste`). Las filas llevan la marca `[OCR]` en `evidencia`; lo corregido a mano (erratas del boletín y malas lecturas) va en una `TablaRevisada` comprobada sobre la imagen.

| CCAA | Boletín |
|---|---|
| Andalucía | BOJA |
| Aragón | BOA |
| Asturias | BOPA |
| Illes Balears | BOIB |
| Canarias | BOC |
| Cantabria | BOC de Cantabria |
| Castilla y León | BOP de cada provincia (Oficina Territorial de Trabajo). Datos abiertos de la Junta: [fiestas locales](https://analisis.datosabiertos.jcyl.es/api/explore/v2.1/catalog/datasets/fiestas-locales-calendario-de-fiestas-de-caracter-local), con código INE, aún sin 2027 |
| Castilla-La Mancha | DOCM |
| Cataluña | DOGC |
| Comunitat Valenciana | DOGV |
| Extremadura | DOE |
| Galicia | DOG |
| Madrid | BOCM |
| Murcia | BORM |
| Navarra | BON (una sola fiesta local por municipio, más el 3 de diciembre en toda Navarra) |
| País Vasco | BOB, BOG y BOTHA (no el BOPV); también [Open Data Euskadi](https://opendata.euskadi.eus/contenidos/ds_eventos/calendario_laboral_2027/opendata/calendario_laboral_2027.json) |
| La Rioja | BOR |
| Ceuta / Melilla | Las ciudades autónomas; ya están en el BOE |

En algunas comunidades, las fiestas locales se publican por provincia, en el BOP o en la delegación territorial de empleo.

No hay nivel «provincial»: cuando un boletín fija una fiesta para todo un territorio (Álava 28 de abril, Bizkaia y Gipuzkoa 31 de julio, Navarra 3 de diciembre), se guarda como fiesta local de cada municipio.

### Fiestas locales anotadas a mano (`curated/fiestas-locales.json`)

Hasta tener el lector de cada boletín, las fiestas locales de las capitales se anotan a mano. Cada entrada indica su documento y una cita literal, y `bun run cli locales` descarga el documento y comprueba que la cita aparece en él (y que el día y el mes de la cita son los de la fecha). Si no, la importación falla. Hay marcas para los casos especiales:

- `naturaleza: "municipal"` (⚑): web o datos abiertos del ayuntamiento, publicados antes que la orden autonómica. Son provisionales.
- `archivo`: copia guardada en `curated/docs/` cuando el boletín bloquea las descargas automáticas (BORM, BOR, bizkaia.eus…).
- `verificacion: "ocr"` (⚠): anexo escaneado; la cita no se puede comprobar y necesita revisión humana.
- `verificacion: "tabla"`: tabla de PDF que se extrae con las columnas separadas; el día y el mes se emparejan por posición.
- `pendientes`: datos localizados que aún no se pueden cargar.

## Modelo de datos (`data/spain.db`, SQLite)

- `fuentes`: cada documento o dataset consultado
- `comunidades`, `provincias`, `ambitos` (islas y comarcas), `municipio_ambitos`
- `municipios`: `ine_code` (5 dígitos) como clave, más el nombre oficial, el nombre legible y el nombre normalizado
- `codigos_postales` (cp ↔ municipio)
- `festivos`: cada fila apunta a `fuentes` y, si procede, a la norma original citada (`cita`). Los niveles (`tipo`) son:

| `tipo` | Ámbito (columnas) | Ejemplo |
|---|---|---|
| `nacional` | `ccaa_code` + `subtipo` (`no_sustituible` \| `no_sustituida`) | Año Nuevo, Jueves Santo |
| `autonomico` | `ccaa_code` | Día de Andalucía |
| `insular` | `ambito` (`nuts3:ES709` = Tenerife, `comarca-cat:39` = Aran) | Candelaria (Tenerife), Fiesta de Arán |
| `local` | `ine_code` | 2 por municipio |
| `entidad_local` | `ine_code` + `entidad` | Pedanías con fiestas propias |

El calendario de un municipio (`src/calendario.ts`) se compone así: nacional + autonómico de su CCAA + insular de su ámbito + local. En una entidad local con fiestas propias, estas sustituyen a las locales del municipio. Un festivo con `sustituye = <fecha>` anula el festivo de nivel superior de esa fecha (Arán: el 17 de junio sustituye cada año a un festivo distinto, que se lee de la nota del BOE). El esquema rechaza las filas cuyas columnas de ámbito no encajan con su nivel.

## Licencia

Código bajo [GPL-3.0](LICENSE). Los datos proceden de boletines y portales oficiales, reutilizables citando la fuente; cada festivo lleva la suya en la tabla `fuentes`. Las coordenadas opcionales de softlinegeodb también son GPL-3.0.
