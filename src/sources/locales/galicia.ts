// Fiestas locales de Galicia: resolución anual de la Secretaría General de Empleo y Relaciones
// Laborales (DOG), con un anexo por provincia y un párrafo por ayuntamiento:
//   <p>Provincia: A Coruña.</p>
//   <p>1. Abegondo: 9 de febrero, Martes de Carnaval; 24 de junio, San Juan.</p>
import type { Database } from "bun:sqlite";
import * as cheerio from "cheerio";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { normalizar } from "../../names.ts";
import { emparejador, fechasConNombre, insertarLocales, type Emparejador, type Fiesta, type FilaLocal } from "./comun.ts";

const CCAA = "12";
const PROVINCIAS: Record<string, string> = { "a coruna": "15", lugo: "27", ourense: "32", pontevedra: "36" };

export const DOCUMENTOS: Record<number, { id: string; titulo: string; fecha: string; url: string }> = {
  2027: {
    id: "DOG-2026-10-26-fiestas-locales-2027",
    titulo:
      "Resolución de 15 de octubre de 2026, de la Secretaría General de Empleo y Relaciones Laborales, por la que se da publicidad a las fiestas laborales de carácter local para el año 2027 en los ayuntamientos de Galicia",
    fecha: "2026-10-26",
    url: "https://www.xunta.gal/dog/Publicados/2026/20261026/AnuncioG0767-161026-0001_es.html",
  },
};

export interface EntradaGalicia {
  provincia: string;
  municipio: string;
  fiestas: Fiesta[];
  texto: string;
}

export function parseGalicia(html: string, year: number): EntradaGalicia[] {
  const $ = cheerio.load(html);
  const parrafos = $("p")
    .toArray()
    .map((p) => $(p).text().replace(/\s+/g, " ").trim());
  const ini = parrafos.indexOf("ANEXO I");
  if (ini < 0) throw new Error("Galicia: no se encuentra el anexo I");
  const out: EntradaGalicia[] = [];
  let provincia: string | null = null;
  for (const p of parrafos.slice(ini)) {
    const prov = p.match(/^Provincia: (.+?)\.?$/);
    if (prov) {
      provincia = PROVINCIAS[normalizar(prov[1]!)] ?? null;
      if (!provincia) throw new Error(`Galicia: provincia desconocida "${prov[1]}"`);
      continue;
    }
    const m = p.match(/^\d+\. (.+?): (.+)$/);
    if (!m) continue; // "ANEXO II", "Calendario laboral 2027"…
    if (!provincia) throw new Error(`Galicia: ayuntamiento antes de la provincia: "${p}"`);
    const { fiestas, repetidas } = fechasConNombre(m[2]!, year);
    if (fiestas.length !== 2 || repetidas.length) throw new Error(`Galicia: se esperaban 2 fechas distintas en "${p}"`);
    out.push({ provincia, municipio: m[1]!, fiestas, texto: p });
  }
  if (!out.length) throw new Error("Galicia: el anexo está vacío");
  return out;
}

export async function importGalicia(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`Galicia: no hay documento configurado para ${year}`);
  const buf = await fetchBytes(doc.url);
  const entradas = parseGalicia(new TextDecoder().decode(buf), year);
  registrarFuente(
    db,
    { id: doc.id, organismo: "Xunta de Galicia, Consellería de Emprego, Comercio e Emigración (Secretaría General de Emprego e Relacións Laborais)", publicacion: "Diario Oficial de Galicia", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.url, oficial: true },
    buf,
  );
  const buscadores = new Map<string, Emparejador>();
  const buscarEn = (prov: string) => buscadores.get(prov) ?? buscadores.set(prov, emparejador(db, CCAA, prov)).get(prov)!;
  const filas: FilaLocal[] = [];
  const vistos = new Set<string>();
  const sinCasar: string[] = [];
  for (const e of entradas) {
    const ine = buscarEn(e.provincia)(e.municipio);
    if (!ine) {
      sinCasar.push(`${e.municipio} (${e.provincia})`);
      continue;
    }
    if (vistos.has(ine)) throw new Error(`Galicia: ${e.municipio} (${ine}) aparece dos veces`);
    vistos.add(ine);
    for (const f of e.fiestas) filas.push({ ine_code: ine, fecha: f.fecha, nombre: f.nombre, evidencia: e.texto });
  }
  if (sinCasar.length) throw new Error(`Galicia ${year}: ayuntamientos que no casan con el INE:\n  - ${sinCasar.join("\n  - ")}`);
  const munis = db.query<{ nombre: string; ine_code: string }, [string]>("SELECT nombre, ine_code FROM municipios WHERE ccaa_code = ?").all(CCAA);
  const r = insertarLocales(db, { fuente: doc.id, year, ccaa: CCAA, filas });
  return {
    id: doc.id,
    municipios: vistos.size,
    total: munis.length,
    faltan: munis.filter((m) => !vistos.has(m.ine_code)).map((m) => m.nombre),
    insertados: r.insertados,
    avisos: r.avisos,
    aproximados: [...buscadores.values()].flatMap((b) => b.aproximados),
  };
}
