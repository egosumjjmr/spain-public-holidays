// Fuente: BOE — Resolución anual de la Dirección General de Trabajo con la relación de
// fiestas laborales por comunidad autónoma:
//  - la tabla da los niveles nacional y autonómico;
//  - las "Notas aclaratorias" dan el nivel insular (islas Canarias) y la sustitución de Arán,
//    citando la norma autonómica original (decreto/orden y boletín), que guardamos en `cita`.
import type { Database } from "bun:sqlite";
import * as cheerio from "cheerio";
import { COMUNIDADES } from "../catalog.ts";
import { registrarFuente } from "../fuentes.ts";
import { fetchText } from "../http.ts";
import { normalizar } from "../names.ts";

/**
 * Resoluciones conocidas. Se publican cada octubre para el año siguiente.
 * Para un año nuevo: buscar "relación de fiestas laborales para el año YYYY" en boe.es
 * y añadir aquí el identificador.
 */
export const BOE_FIESTAS: Record<number, string> = {
  2026: "BOE-A-2025-21667",
  2027: "BOE-A-2026-21254",
};

const MESES: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7,
  agosto: 8, septiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
};

type Tipo = "nacional" | "autonomico";
type Subtipo = "no_sustituible" | "no_sustituida" | null;

const MARCAS: Record<string, { tipo: Tipo; subtipo: Subtipo }> = {
  "*": { tipo: "nacional", subtipo: "no_sustituible" },
  "**": { tipo: "nacional", subtipo: "no_sustituida" },
  "***": { tipo: "autonomico", subtipo: null },
};

export interface FestivoBoe {
  fecha: string;
  nombre: string;
  tipo: Tipo;
  subtipo: Subtipo;
  ccaaCode: string;
}

export function parseBoeFiestas(xml: string, year: number): FestivoBoe[] {
  return parseBoe(xml, year).festivos;
}

function parseTabla($: cheerio.CheerioAPI, year: number): FestivoBoe[] {
  const table = $("table").first();

  // Orden de columnas según el texto de la última fila de cabecera, mapeado a códigos INE.
  // (La maquetación cambia entre años: en 2026 hay atributos id, en 2027 no.)
  const byAlias = new Map(COMUNIDADES.flatMap((c) => c.boeAliases.map((a) => [a, c.code] as const)));
  const columnas = table
    .find("thead tr")
    .last()
    .find("th")
    .map((_, th) => {
      const texto = normalizar($(th).text().replace(/\(\d+\)/g, ""));
      const code = byAlias.get(texto);
      if (!code) throw new Error(`Cabecera de CCAA desconocida en el BOE: "${$(th).text().trim()}"`);
      return code;
    })
    .get();
  if (columnas.length !== COMUNIDADES.length) {
    throw new Error(`Esperaba ${COMUNIDADES.length} columnas de CCAA y hay ${columnas.length}`);
  }

  const out: FestivoBoe[] = [];
  let mes = 0;
  table.find("tbody tr").each((_, tr) => {
    const celdas = $(tr).find("td").map((_, td) => $(td).text().trim()).get();
    const primera = celdas[0] ?? "";
    const mesRow = MESES[primera.toLowerCase()];
    if (mesRow) {
      mes = mesRow;
      return;
    }
    const m = primera.match(/^(\d{1,2})\s+(.+?)\.?$/);
    if (!m || !mes) throw new Error(`Fila del BOE no reconocida: "${primera}"`);
    const fecha = `${year}-${String(mes).padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
    celdas.slice(1).forEach((marca, i) => {
      if (!marca) return;
      const nivel = MARCAS[marca];
      if (!nivel) throw new Error(`Marca desconocida "${marca}" en ${fecha}`);
      out.push({ fecha, nombre: m[2]!, ...nivel, ccaaCode: columnas[i]! });
    });
  });
  return out;
}

/** Festivo de nivel insular/comarcal sacado de las notas. `ambitos` son nombres tal cual el BOE. */
export interface FestivoNota {
  fecha: string;
  nombre: string;
  ccaaCode: string;
  ambitos: string[]; // p.ej. ["Lanzarote", "La Graciosa"] o ["Arán"]
  sustituye: string | null;
  sustituyeNombre: string | null;
  cita: string; // norma autonómica original citada por la nota
}

export interface MetaBoe {
  id: string;
  titulo: string;
  departamento: string;
  fechaPublicacion: string; // YYYY-MM-DD
}

const fechaDe = (year: number, dia: string, mes: string) => {
  const m = MESES[mes.toLowerCase()];
  if (!m) throw new Error(`Mes no reconocido: ${mes}`);
  return `${year}-${String(m).padStart(2, "0")}-${dia.padStart(2, "0")}`;
};

/** "el Decreto 115/2026, de 29 de junio, por el que ... (BOC de 3 de julio de 2026) dispone" → cita corta */
function citaDe(nota: string): string {
  const m = nota.match(/((?:Decreto|Orden|Resolución)\s+[^,]+),\s+(de\s+\d{1,2}\s+de\s+\w+)[^(]*\(([^)]+)\)\s+dispone/);
  if (!m) throw new Error(`No encuentro la norma citada en la nota: "${nota.slice(0, 160)}…"`);
  return `${m[1]}, ${m[2]} (${m[3]})`;
}

export function parseNotas($: cheerio.CheerioAPI, year: number): FestivoNota[] {
  const notas = $("texto p")
    .map((_, p) => $(p).text().replace(/\s+/g, " ").trim()) // el BOE usa espacios duros (U+00A0)
    .get()
    .filter((t) => /^\d+\.\s/.test(t));

  const out: FestivoNota[] = [];
  for (const nota of notas) {
    if (/Comunidad Autónoma de Canarias/.test(nota)) {
      const cita = citaDe(nota);
      const cuerpo = nota.slice(nota.indexOf("siguientes:") + "siguientes:".length);
      const re = /en ([^:;]+?): el (\d{1,2}) de (\w+), (?:festividad de (?:la (?=Virgen))?)?([^;»]+)/g;
      let n = 0;
      for (const m of cuerpo.matchAll(re)) {
        out.push({
          fecha: fechaDe(year, m[2]!, m[3]!),
          nombre: m[4]!.trim().replace(/\.$/, ""),
          ccaaCode: "05",
          ambitos: m[1]!.split(/\s+y\s+/).map((s) => s.trim()),
          sustituye: null,
          sustituyeNombre: null,
          cita,
        });
        n++;
      }
      if (n === 0) throw new Error(`Nota de Canarias sin festivos insulares reconocibles: "${nota.slice(0, 160)}…"`);
    } else if (/Comunidad Autónoma de Cataluña/.test(nota) && /Ar[aá]n/.test(nota)) {
      const m = nota.match(
        /territorio de (Ar[aá]n), la fiesta del día (\d{1,2}) de (\w+) \(([^)]+)\) queda sustituida por la de (\d{1,2}) de (\w+) \(([^)]+)\)/,
      );
      if (!m) throw new Error(`Nota de Arán no reconocida: "${nota.slice(0, 200)}…"`);
      out.push({
        fecha: fechaDe(year, m[5]!, m[6]!),
        nombre: m[7]!,
        ccaaCode: "09",
        ambitos: [m[1]!],
        sustituye: fechaDe(year, m[2]!, m[3]!),
        sustituyeNombre: m[4]!,
        cita: citaDe(nota),
      });
    } else {
      // Una nota nueva puede traer festivos de un nivel que aún no recogemos: mejor parar.
      throw new Error(`Nota aclaratoria del BOE no reconocida: "${nota.slice(0, 200)}…"`);
    }
  }
  return out;
}

export function parseBoe(xml: string, year: number) {
  const $ = cheerio.load(xml, { xml: true });
  const meta: MetaBoe = {
    id: $("metadatos identificador").text().trim(),
    titulo: $("metadatos titulo").text().trim(),
    departamento: $("metadatos departamento").text().trim(),
    fechaPublicacion: $("metadatos fecha_publicacion").text().trim().replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3"),
  };
  return { meta, festivos: parseTabla($, year), notas: parseNotas($, year) };
}

export async function importBoeFiestas(db: Database, year: number) {
  const id = BOE_FIESTAS[year];
  if (!id) throw new Error(`No tengo la resolución del BOE para ${year}; añádela a BOE_FIESTAS`);
  const urlDatos = `https://www.boe.es/diario_boe/xml.php?id=${id}`;
  const xml = await fetchText(urlDatos);
  const { meta, festivos, notas } = parseBoe(xml, year);
  if (meta.id !== id) throw new Error(`El XML descargado es ${meta.id}, esperaba ${id}`);

  const fuente = registrarFuente(
    db,
    {
      id,
      organismo: meta.departamento,
      publicacion: "Boletín Oficial del Estado",
      titulo: meta.titulo,
      fechaPublicacion: meta.fechaPublicacion,
      url: `https://www.boe.es/buscar/doc.php?id=${id}`,
      urlDatos,
      oficial: true,
    },
    xml,
  );

  // Los nombres de isla/territorio del BOE se resuelven contra los ámbitos importados de ISTAC/Idescat.
  const ambitos = db
    .query<{ code: string; nombre: string; ccaa_code: string }, []>("SELECT code, nombre, ccaa_code FROM ambitos")
    .all();
  const resolverAmbito = (n: FestivoNota): string => {
    const encontrados = ambitos.filter(
      (a) => a.ccaa_code === n.ccaaCode && n.ambitos.some((x) => normalizar(x) === normalizar(a.nombre)),
    );
    if (encontrados.length !== 1) {
      throw new Error(
        `"${n.ambitos.join(" y ")}" (${n.fecha}) corresponde a ${encontrados.length} ámbitos importados; ¿has ejecutado \`cli ambitos\`?`,
      );
    }
    return encontrados[0]!.code;
  };
  const notasResueltas = notas.map((n) => ({ ...n, ambito: resolverAmbito(n) }));

  // Lo que una nota sustituye tiene que existir en la tabla de esa CCAA (y con el día correcto).
  for (const n of notasResueltas) {
    if (n.sustituye && !festivos.some((f) => f.ccaaCode === n.ccaaCode && f.fecha === n.sustituye)) {
      throw new Error(`La nota dice que ${n.nombre} sustituye a ${n.sustituyeNombre} (${n.sustituye}), pero ese día no es festivo en la tabla`);
    }
  }

  const ins = db.prepare(`
    INSERT INTO festivos (fecha, year, nombre, tipo, subtipo, ccaa_code, ambito, sustituye, fuente, cita)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  // Reimportar una fuente sustituye todo lo que aportó (recoge correcciones de errores).
  db.transaction(() => {
    db.prepare("DELETE FROM festivos WHERE year = ? AND fuente = ?").run(year, fuente);
    for (const f of festivos) ins.run(f.fecha, year, f.nombre, f.tipo, f.subtipo, f.ccaaCode, null, null, fuente, null);
    for (const n of notasResueltas) ins.run(n.fecha, year, n.nombre, "insular", null, n.ccaaCode, n.ambito, n.sustituye, fuente, n.cita);
  })();
  return { id, titulo: meta.titulo, festivos: festivos.length, insulares: notasResueltas };
}
