#!/usr/bin/env bun
import type { Database } from "bun:sqlite";
import { calendario } from "./calendario.ts";
import { CAPITALES } from "./catalog.ts";
import { openDb } from "./db.ts";
import { exportar } from "./exportar.ts";
import { normalizar } from "./names.ts";
import { importComarcasCatalunya, importIslasCanarias } from "./sources/ambitos.ts";
import { BOE_FIESTAS, importBoeFiestas } from "./sources/boe-fiestas.ts";
import { importMunicipios } from "./sources/ine-municipios.ts";
import { importLocalesCuradas } from "./sources/locales-curadas.ts";
import { GRUPOS, LECTORES, type Lector, type ResultadoLector } from "./sources/locales/registro.ts";
import { importSoftlineGeo } from "./sources/softlinegeodb.ts";

const [cmd, ...args] = Bun.argv.slice(2);
const db = openDb();

async function municipios(year?: number) {
  const r = await importMunicipios(db, year);
  console.log(`[${r.fuente}] ${r.count} municipios`);
}

async function ambitos() {
  const islas = await importIslasCanarias(db);
  console.log(`[${islas.fuente}] islas de Canarias:`, islas.islas);
  if (islas.sinMunicipio.length) console.log(`  ⚠ municipios del ISTAC que no están en el INE: ${islas.sinMunicipio.join(", ")}`);
  const com = await importComarcasCatalunya(db);
  for (const [comarca, munis] of Object.entries(com.comarcas)) {
    console.log(`[${com.fuente}] ${comarca}: ${munis.length} municipios (${munis.join(", ")})`);
  }
}

async function festivos(year: number) {
  const r = await importBoeFiestas(db, year);
  console.log(`[${r.id}] ${year}: ${r.festivos} festivos nacionales/autonómicos (por CCAA) + ${r.insulares.length} insulares/comarcales`);
  for (const n of r.insulares) {
    console.log(`  ${n.fecha} ${n.ambito.padEnd(15)} ${n.nombre}${n.sustituye ? ` (sustituye ${n.sustituyeNombre} ${n.sustituye})` : ""} — ${n.cita}`);
  }
}

async function locales() {
  const r = await importLocalesCuradas(db);
  console.log(`[curated/fiestas-locales.json] ${r.festivos} fiestas locales verificadas contra ${r.documentos} documentos oficiales`);
  for (const f of r.ocr) console.log(`  ⚠ ${f.municipio} ${f.fecha}: leído por OCR de ${f.documento}, pendiente de revisión humana`);
  for (const f of r.provisionales) console.log(`  ⚑ ${f.municipio}${f.entidad ? ` · ${f.entidad}` : ""} ${f.fecha}: fuente municipal (${f.documento}), pendiente de la orden autonómica`);
  for (const p of r.pendientes) console.log(`  ⏳ ${p.municipio} ${p.year}: ${p.motivo}`);
}

function imprimir(l: Lector, r: ResultadoLector) {
  console.log(`[${r.id}] ${l.ambito}: ${r.municipios}/${r.total} municipios con fechas, ${r.entidades} entidades, ${r.insertados} filas`);
  if (r.faltan.length) console.log(`  sin fechas en el boletín (${r.faltan.length}): ${r.faltan.join(", ")}`);
  for (const [que, lista] of Object.entries(r.revisar)) console.log(`  ${que} (${lista.length}): ${lista.join("; ")}`);
  for (const a of r.aproximados) console.log(`  ≈ ${a}`);
  for (const a of r.avisos) console.log(`  ⚠ ${a}`);
}

/** Ejecuta los lectores de comunidad/provincia indicados (en el orden del registro). */
async function leer(lectores: Lector[], year: number) {
  for (const l of lectores) for (const r of await l.leer(db, year)) imprimir(l, r);
}

function listarFuentes(db: Database) {
  const rows = db
    .query(
      `SELECT f.id, f.oficial, f.organismo, f.fecha_publicacion AS publicado, f.consultado_at AS consultado, f.url,
         (SELECT COUNT(*) FROM festivos WHERE fuente = f.id) AS festivos,
         (SELECT COUNT(*) FROM municipios WHERE fuente = f.id) AS municipios,
         (SELECT COUNT(*) FROM municipio_ambitos WHERE fuente = f.id) AS ambitos
       FROM fuentes f ORDER BY f.oficial DESC, f.id`,
    )
    .all();
  console.table(rows);
  const citas = db.query("SELECT DISTINCT fuente, cita FROM festivos WHERE cita IS NOT NULL ORDER BY fuente, cita").all();
  if (citas.length) {
    console.log("Normas autonómicas citadas por esas fuentes:");
    console.table(citas);
  }
}

switch (cmd) {
  case "todo": {
    // De mayor a menor: territorio → ámbitos → festivos nacionales/autonómicos/insulares.
    await municipios();
    await ambitos();
    for (const y of Object.keys(BOE_FIESTAS).map(Number)) await festivos(y);
    await locales();
    // Lectores de comunidad completa, después de lo anotado a mano (que prevalece).
    await leer(LECTORES, 2027);
    break;
  }
  case "locales":
    await locales();
    break;
  case "capitales": {
    const years = args.length ? args.map(Number) : Object.keys(BOE_FIESTAS).map(Number);
    const q = db.prepare<{ fechas: string | null; fuentes: string | null }, [string, number]>(
      `SELECT GROUP_CONCAT(fecha || IIF(evidencia LIKE '%[OCR%', ' ⚠OCR', '') || IIF(evidencia LIKE '%[Fuente municipal%', ' ⚑mun', ''), ' · ') AS fechas, GROUP_CONCAT(DISTINCT fuente) AS fuentes
       FROM (SELECT * FROM festivos WHERE ine_code = ? AND year = ? AND tipo = 'local' ORDER BY fecha)`,
    );
    const rows = Object.entries(CAPITALES).sort(([a], [b]) => a.localeCompare(b)).map(([prov, ine]) => {
      const m = db.query<{ nombre: string }, [string]>("SELECT nombre FROM municipios WHERE ine_code = ?").get(ine);
      const row: Record<string, string> = { prov, capital: m?.nombre ?? ine };
      for (const y of years) {
        const r = q.get(ine, y);
        row[`año ${y}`] = r?.fechas ? `${r.fechas}  [${r.fuentes}]` : "—";
      }
      return row;
    });
    console.table(rows);
    for (const y of years) {
      const n = rows.filter((r) => r[`año ${y}`] !== "—").length;
      console.log(`${y}: ${n}/${rows.length} capitales con fiestas locales`);
    }
    break;
  }
  case "municipios":
    await municipios(args[0] ? Number(args[0]) : undefined);
    break;
  case "ambitos":
    await ambitos();
    break;
  case "geo": {
    const r = await importSoftlineGeo(db);
    console.log(`[softlinegeodb · NO oficial] ${r.geo} municipios con coordenadas, ${r.cps} relaciones CP-municipio`);
    if (r.sinDatos.length) console.log(`  Sin datos (municipios posteriores a 2023): ${r.sinDatos.map((m) => `${m.nombre} (${m.ine_code})`).join(", ")}`);
    break;
  }
  case "festivos":
    await festivos(Number(args[0] ?? new Date().getFullYear()));
    break;
  case "fuentes":
    listarFuentes(db);
    break;
  case "calendario": {
    // calendario <municipio|código INE> [año] [entidad local]
    const [q, yearArg, entidad] = args;
    const year = Number(yearArg ?? new Date().getFullYear());
    if (!q) throw new Error("Uso: calendario <municipio|código INE> [año] [entidad]");
    const muni = db
      .query<{ ine_code: string; nombre: string }, [string, string]>(
        "SELECT ine_code, nombre FROM municipios WHERE ine_code = ? OR nombre_norm = ? LIMIT 1",
      )
      .get(q, normalizar(q));
    if (!muni) throw new Error(`Municipio no encontrado: ${q}`);
    const cal = calendario(db, muni.ine_code, year, entidad);
    console.log(`${muni.nombre} (${muni.ine_code})${entidad ? ` · ${entidad}` : ""} — ${year}`);
    console.table(
      cal.map(({ fecha, nombre, tipo, subtipo, fuente, cita }) => ({
        fecha,
        nombre,
        nivel: subtipo ? `${tipo} (${subtipo})` : tipo,
        fuente: cita ? `${fuente} → ${cita}` : fuente,
      })),
    );
    const locales = cal.filter((f) => f.tipo === "local" || f.tipo === "entidad_local").length;
    // sin entidad pedida: si el municipio tiene fiestas por núcleos o entidades, decirlo (Baleares: algunos solo las tienen así)
    const nucleos = entidad
      ? []
      : db
          .query<{ entidad: string; n: number }, [string, number]>(
            "SELECT entidad, count(*) n FROM festivos WHERE ine_code = ? AND year = ? AND tipo = 'entidad_local' GROUP BY entidad ORDER BY entidad",
          )
          .all(muni.ine_code, year);
    if (locales < 2)
      console.log(
        nucleos.length && !locales
          ? `⚠ sin fiestas locales para todo el municipio: el boletín las da por núcleo. Pedir una entidad para verlas`
          : `⚠ ${locales}/2 fiestas locales cargadas para este municipio`,
      );
    if (nucleos.length) console.log(`  entidades con fiestas propias: ${nucleos.map((e) => `"${e.entidad}" (${e.n})`).join(", ")}`);
    break;
  }
  case "exportar": {
    // exportar [año] [carpeta]: ficheros planos para publicar (por defecto en datos/<año>/)
    const year = Number(args[0] ?? 2027);
    const r = await exportar(db, year, args[1] ?? "datos");
    console.log(`${r.destino}: ${r.festivos} festivos, ${r.fuentes} fuentes, ${r.municipios} municipios (${r.conAlguna} con alguna fiesta local, ${r.conLasDos} con las dos)`);
    break;
  }
  case "stats": {
    // municipios con al menos una fiesta local del año y con las dos (Navarra: el 3 de diciembre es común a todos)
    const year = Number(args[0] ?? 2027);
    console.table(
      db
        .query(
          `WITH n AS (SELECT ine_code, COUNT(DISTINCT fecha) AS fechas FROM festivos WHERE year = ? AND tipo = 'local' GROUP BY ine_code)
           SELECT c.nombre AS ccaa, COUNT(m.ine_code) AS municipios,
                  COUNT(n.ine_code) AS con_alguna, SUM(COALESCE(n.fechas, 0) >= 2) AS con_las_dos
           FROM comunidades c LEFT JOIN municipios m ON m.ccaa_code = c.code LEFT JOIN n ON n.ine_code = m.ine_code
           GROUP BY c.code ORDER BY c.code`,
        )
        .all(year),
    );
    break;
  }
  default: {
    // Lectores de fiestas locales del registro: `<clave> [año]` o `<grupo> [año] [clave…]`
    const year = Number(args[0] ?? 2027);
    const lector = LECTORES.find((l) => l.clave === cmd);
    if (lector) {
      await leer([lector], year);
      break;
    }
    if (cmd && GRUPOS[cmd]) {
      const delGrupo = LECTORES.filter((l) => l.grupo === cmd);
      const pedidas = args.slice(1);
      const desconocidas = pedidas.filter((c) => !delGrupo.some((l) => l.clave === c));
      if (desconocidas.length) throw new Error(`${GRUPOS[cmd]}: no hay lector para ${desconocidas.join(", ")} (hay: ${delGrupo.map((l) => l.clave).join(", ")})`);
      await leer(pedidas.length ? delGrupo.filter((l) => pedidas.includes(l.clave)) : delGrupo, year);
      break;
    }
    const sueltos = LECTORES.filter((l) => !l.grupo).map((l) => `  bun run cli ${`${l.clave} [año]`.padEnd(30)}Fiestas locales: ${l.ambito} (${l.boletin})`);
    const grupos = Object.entries(GRUPOS).map(
      ([g, nombre]) => `  bun run cli ${`${g} [año] [provincia…]`.padEnd(30)}Fiestas locales: ${nombre} (${LECTORES.filter((l) => l.grupo === g).map((l) => l.clave).join(", ")})`,
    );
    console.log(`Uso (de mayor a menor nivel):
  bun run cli todo                          Todo lo oficial, en orden: municipios → ámbitos → festivos
  bun run cli municipios [año]              Municipios del INE
  bun run cli ambitos                       Islas (ISTAC) y comarcas con festivos propios (Idescat)
  bun run cli festivos [año]                Festivos nacionales, autonómicos e insulares (BOE)
  bun run cli locales                       Fiestas locales anotadas (curated/), verificadas contra su boletín
${[...sueltos, ...grupos].join("\n")}
  bun run cli capitales [año…]              Fiestas locales de las 52 capitales y su fuente
  bun run cli geo                           Coordenadas/población/CP (softlinegeodb, NO oficial)
  bun run cli fuentes                       Fuentes consultadas y qué aporta cada una
  bun run cli calendario <muni> [año] [entidad]
  bun run cli exportar [año] [carpeta]      festivos.csv, fuentes.csv y calendarios.json en <carpeta>/<año>/ (por defecto datos/)
  bun run cli stats [año]                   Cobertura de fiestas locales por comunidad (alguna / las dos)`);
  }
}
