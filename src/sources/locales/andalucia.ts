// Fiestas locales de Andalucía: resolución anual de la Dirección General de Trabajo (BOJA), cuyo anexo
// lista, por provincia, "MUNICIPIO dd DE MES dd DE MES".
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { normalizar } from "../../names.ts";
import { textoDe } from "../../texto.ts";
import { emparejador, fechaDe, insertarLocales, type Emparejador, type FilaLocal } from "./comun.ts";

const CCAA = "01";
const PROVINCIAS: Record<string, string> = {
  almeria: "04", cadiz: "11", cordoba: "14", granada: "18", huelva: "21", jaen: "23", malaga: "29", sevilla: "41",
};

export const DOCUMENTOS: Record<number, { id: string; titulo: string; fecha: string; url: string; urlDatos: string }> = {
  2027: {
    id: "BOJA-2026-210-Res-20261023-FiestasLocales2027",
    titulo:
      "Resolución de 23 de octubre de 2026, de la Dirección General de Trabajo, Seguridad y Salud Laboral, por la que se publica la relación de fiestas locales de los municipios de la Comunidad Autónoma de Andalucía para el año 2027.",
    fecha: "2026-10-29",
    url: "https://www.juntadeandalucia.es/boja/2026/210/25",
    urlDatos: "https://www.juntadeandalucia.es/eboja/2026/210/BOJA26-210-00021-14189-01_00345419.pdf",
  },
};

const MES = "ENERO|FEBRERO|MARZO|ABRIL|MAYO|JUNIO|JULIO|AGOSTO|SEPTIEMBRE|OCTUBRE|NOVIEMBRE|DICIEMBRE";
// "LEPE 10 DEMAYO 17 DE AGOSTO": el BOJA a veces pega "DE" y el mes
const LINEA = new RegExp(`^(.+?) (\\d{1,2}) DE ?(${MES}) (\\d{1,2}) DE ?(${MES})$`, "i");
const CON_FECHA = new RegExp(`\\d{1,2} DE ?(${MES})`, "i");

export interface LineaAndalucia {
  provincia: string;
  municipio: string;
  fechas: string[];
  linea: string;
}

export function parseAndalucia(texto: string, year: number): LineaAndalucia[] {
  const lineas = texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  const ini = lineas.findIndex((l) => /^Fiestas locales de Andalucía \d{4}$/.test(l));
  if (ini < 0) throw new Error("Andalucía: no se encuentra el anexo");
  const out: LineaAndalucia[] = [];
  let provincia: string | null = null;
  for (const l of lineas.slice(ini + 1)) {
    const cabecera = PROVINCIAS[normalizar(l.replace(/ /g, ""))];
    if (cabecera) {
      provincia = cabecera;
      continue;
    }
    const m = l.match(LINEA);
    if (m) {
      if (!provincia) throw new Error(`Andalucía: municipio antes de la primera provincia: "${l}"`);
      out.push({ provincia, municipio: m[1]!, fechas: [fechaDe(year, m[2]!, m[3]!), fechaDe(year, m[4]!, m[5]!)], linea: l });
    } else if (CON_FECHA.test(l) && !/^Número \d+ - /.test(l)) {
      // una línea con fechas que no encaja: el formato ha cambiado; mejor parar que perder un municipio
      throw new Error(`Andalucía: línea con fechas que no se entiende: "${l}"`);
    }
    // el resto son cabeceras y pies de página del BOJA
  }
  if (!out.length) throw new Error("Andalucía: el anexo está vacío");
  return out;
}

export async function importAndalucia(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`Andalucía: no hay documento configurado para ${year}`);
  const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
  const lineas = parseAndalucia(await textoDe(buf, "pdf"), year);
  registrarFuente(
    db,
    { id: doc.id, organismo: "Junta de Andalucía, Consejería de Empleo, Empresa y Trabajo Autónomo (Dirección General de Trabajo, Seguridad y Salud Laboral)", publicacion: "Boletín Oficial de la Junta de Andalucía", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true },
    buf,
  );

  const buscadores = new Map<string, Emparejador>();
  const buscarEn = (prov: string) => buscadores.get(prov) ?? buscadores.set(prov, emparejador(db, CCAA, prov)).get(prov)!;
  const filas: FilaLocal[] = [];
  const vistos = new Set<string>();
  const sinCasar: string[] = [];
  for (const l of lineas) {
    const ine = buscarEn(l.provincia)(l.municipio);
    if (!ine) {
      sinCasar.push(`${l.municipio} (${l.provincia})`);
      continue;
    }
    if (vistos.has(ine)) throw new Error(`Andalucía: ${l.municipio} (${ine}) aparece dos veces`);
    vistos.add(ine);
    for (const fecha of l.fechas) filas.push({ ine_code: ine, fecha, nombre: "Fiesta local", evidencia: l.linea });
  }
  if (sinCasar.length) throw new Error(`Andalucía ${year}: municipios que no casan con el INE:\n  - ${sinCasar.join("\n  - ")}`);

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
