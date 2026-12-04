// Fiestas locales de Canarias: orden anual de la Consejería de Turismo y Empleo (BOC, en HTML), cuyo
// anexo lista los 88 municipios por orden alfabético, un párrafo por línea:
//   <p>ADEJE.</p>
//   <p>20 de enero: Festividad de San Sebastián.</p>
//   <p>11 de octubre: Festividad de Santa Úrsula.</p>
// Las fiestas insulares (una por isla) no están aquí: van en el decreto anual y en las notas del BOE.
import type { Database } from "bun:sqlite";
import * as cheerio from "cheerio";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { emparejador, fechaDe, insertarLocales, type Fiesta, type FilaLocal } from "./comun.ts";

const CCAA = "05";

export const DOCUMENTOS: Record<number, { id: string; titulo: string; fecha: string; url: string }> = {
  2027: {
    id: "BOC-A-2026-168-3035",
    titulo: "ORDEN de 7 de agosto de 2026, por la que se determinan las fiestas locales propias de cada municipio de la Comunidad Autónoma de Canarias para el año 2027.",
    fecha: "2026-08-21",
    url: "https://www.gobiernodecanarias.org/boc/2026/168/3035.html",
  },
};

export interface EntradaCanarias {
  municipio: string;
  fiestas: Fiesta[];
  texto: string;
}

const NOMBRE = /^([\p{Lu} .,()'’-]+)\.$/u;
// "26 de julio Festividad de Santa Ana." (a veces falta el ":")
const FECHA = /^(\d{1,2}) de (\p{L}+):?\s+(.+?)\.?$/u;

export function parseCanarias(html: string, year: number): EntradaCanarias[] {
  const $ = cheerio.load(html);
  const ps = $("p")
    .toArray()
    .map((p) => $(p).text().replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const ini = ps.findIndex((p) => /^RELACIÓN DE FIESTAS LOCALES PARA EL AÑO \d{4}$/.test(p));
  if (ini < 0) throw new Error("Canarias: no se encuentra el anexo");
  const out: EntradaCanarias[] = [];
  for (const p of ps.slice(ini + 1)) {
    if (/^© Gobierno de Canarias/.test(p)) break;
    const n = p.match(NOMBRE);
    if (n) {
      out.push({ municipio: n[1]!.trim(), fiestas: [], texto: p });
      continue;
    }
    const f = p.match(FECHA);
    const actual = out.at(-1);
    if (!f || !actual) throw new Error(`Canarias: párrafo que no se entiende: "${p}"`);
    actual.fiestas.push({ fecha: fechaDe(year, f[1]!, f[2]!), nombre: f[3]!.trim() });
    actual.texto += ` ${p}`;
  }
  for (const e of out) if (e.fiestas.length !== 2) throw new Error(`Canarias: ${e.municipio} tiene ${e.fiestas.length} fechas`);
  if (!out.length) throw new Error("Canarias: el anexo está vacío");
  return out;
}

export async function importCanarias(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`Canarias: no hay documento configurado para ${year}`);
  const buf = await fetchBytes(doc.url);
  const entradas = parseCanarias(new TextDecoder().decode(buf), year);
  registrarFuente(
    db,
    { id: doc.id, organismo: "Gobierno de Canarias, Consejería de Turismo y Empleo", publicacion: "Boletín Oficial de Canarias", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.url, oficial: true },
    buf,
  );
  const buscar = emparejador(db, CCAA);
  const filas: FilaLocal[] = [];
  const vistos = new Set<string>();
  const sinCasar: string[] = [];
  for (const e of entradas) {
    const ine = buscar(e.municipio);
    if (!ine) {
      sinCasar.push(e.municipio);
      continue;
    }
    if (vistos.has(ine)) throw new Error(`Canarias: ${e.municipio} (${ine}) aparece dos veces`);
    vistos.add(ine);
    for (const f of e.fiestas) filas.push({ ine_code: ine, fecha: f.fecha, nombre: f.nombre, evidencia: e.texto });
  }
  if (sinCasar.length) throw new Error(`Canarias ${year}: municipios que no casan con el INE:\n  - ${sinCasar.join("\n  - ")}`);
  const munis = db.query<{ nombre: string; ine_code: string }, [string]>("SELECT nombre, ine_code FROM municipios WHERE ccaa_code = ?").all(CCAA);
  const r = insertarLocales(db, { fuente: doc.id, year, ccaa: CCAA, filas });
  return {
    id: doc.id,
    municipios: vistos.size,
    total: munis.length,
    faltan: munis.filter((m) => !vistos.has(m.ine_code)).map((m) => m.nombre),
    insertados: r.insertados,
    avisos: r.avisos,
    aproximados: buscar.aproximados,
  };
}
