// Fiestas locales de la provincia de Salamanca: acuerdo anual de la Oficina Territorial de Trabajo (Junta de
// Castilla y León) en el BOP de Salamanca, con un anexo "ENTIDAD LOCAL FECHA" de una línea por municipio:
//   ALAMEDA DE GARDON (LA) 3 de mayo y 13 de agosto
// Sin nombre de la festividad: todas quedan como "Fiesta local".
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { textoDe } from "../../texto.ts";
import { emparejador, fechaDe, insertarLocales, TablaRevisada, type FilaLocal } from "./comun.ts";

const CCAA = "07";
const PROVINCIA = "37";

export const DOCUMENTOS: Record<number, { id: string; titulo: string; fecha: string; url: string; urlDatos: string }> = {
  2027: {
    id: "BOP-Salamanca-2026-07-08-fiestas-locales-2027",
    titulo:
      "ACUERDO DE 1 DE JULIO DE 2026, DE LA OFICINA TERRITORIAL DE TRABAJO DE SALAMANCA PARA LA DETERMINACIÓN DE LAS FIESTAS LOCALES, A EFECTOS LABORALES, EN LOS MUNICIPIOS DE ESTA PROVINCIA PARA EL AÑO 2027.",
    fecha: "2026-07-08",
    url: "https://sede.diputaciondesalamanca.gob.es/opencms/opencms/sede/BOP/index.jsp?fechaBoletin=20260708",
    urlDatos: "https://sede.diputaciondesalamanca.gob.es/documentacion/bop/2026/20260708/BOP-SA-20260708-001.pdf",
  },
};

const MES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre";
const LINEA = new RegExp(`^(.+?) (\\d{1,2}) de (${MES}) y (\\d{1,2}) de (${MES})$`, "i");
const CON_FECHA = new RegExp(`\\d{1,2} de (${MES})`, "i");
// cabeceras y pies de página del BOP
const RUIDO = [/^N\.º \d+ • /, /^Pág\. \d+$/, /^ENTIDAD LOCAL FECHA$/, /^CVE: /, /^https:\/\/sede\.diputaciondesalamanca/];

export interface LineaSalamanca {
  municipio: string;
  fechas: string[];
  linea: string;
}

export function parseSalamanca(texto: string, year: number): LineaSalamanca[] {
  const lineas = texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  const ini = lineas.indexOf("ANEXO");
  if (ini < 0) throw new Error("Salamanca: no se encuentra el anexo");
  const out: LineaSalamanca[] = [];
  for (const l of lineas.slice(ini + 1)) {
    if (!l || RUIDO.some((r) => r.test(l))) continue;
    const m = l.match(LINEA);
    if (m) {
      const fechas = [fechaDe(year, m[2]!, m[3]!), fechaDe(year, m[4]!, m[5]!)];
      if (fechas[0] === fechas[1]) throw new Error(`Salamanca: fecha repetida en "${l}"`);
      out.push({ municipio: m[1]!, fechas, linea: l });
    } else if (CON_FECHA.test(l) || /\d/.test(l)) {
      // una línea con fechas que no encaja: el formato ha cambiado; mejor parar que perder un municipio
      throw new Error(`Salamanca: línea con fechas que no se entiende: "${l}"`);
    } else {
      // un nombre sin fechas ("no comunicado"…) no se espera en este anexo
      throw new Error(`Salamanca: línea sin fechas en el anexo: "${l}"`);
    }
  }
  if (!out.length) throw new Error("Salamanca: el anexo está vacío");
  return out;
}

/**
 * Filas del anexo ("ENTIDAD LOCAL") que no son municipios del INE y cuyo municipio el boletín no indica. Se
 * omiten y se listan en `omitidas` (y si alguna deja de aparecer, se para); cualquier otro nombre que no case hace fallar la importación.
 */
const NO_MUNICIPIOS = ["BARCEINO", "ESCUERNAVACAS"];

export async function importSalamanca(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`Salamanca: no hay documento configurado para ${year}`);
  const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
  const lineas = parseSalamanca(await textoDe(buf, "pdf"), year);
  registrarFuente(
    db,
    { id: doc.id, organismo: "Junta de Castilla y León - Oficina Territorial de Trabajo de Salamanca", publicacion: "Boletín Oficial de la Provincia de Salamanca", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true },
    buf,
  );

  const buscar = emparejador(db, CCAA, PROVINCIA);
  const filas: FilaLocal[] = [];
  const vistos = new Set<string>();
  const sinCasar: string[] = [];
  const omitidas: string[] = [];
  const noMunicipios = TablaRevisada.conjunto("Salamanca: filas que no son municipios del INE", NO_MUNICIPIOS);
  for (const l of lineas) {
    if (noMunicipios.has(l.municipio)) {
      omitidas.push(l.linea);
      continue;
    }
    const ine = buscar(l.municipio);
    if (!ine) {
      sinCasar.push(l.municipio);
      continue;
    }
    if (vistos.has(ine)) throw new Error(`Salamanca: ${l.municipio} (${ine}) aparece dos veces`);
    vistos.add(ine);
    for (const fecha of l.fechas) filas.push({ ine_code: ine, fecha, nombre: "Fiesta local", evidencia: l.linea });
  }
  noMunicipios.comprobar();
  if (sinCasar.length) throw new Error(`Salamanca ${year}: municipios que no casan con el INE:\n  - ${sinCasar.join("\n  - ")}`);

  const munis = db
    .query<{ nombre: string; ine_code: string }, [string]>("SELECT nombre, ine_code FROM municipios WHERE provincia_code = ? ORDER BY ine_code")
    .all(PROVINCIA);
  const r = insertarLocales(db, { fuente: doc.id, year, ccaa: CCAA, filas });
  return {
    id: doc.id,
    municipios: vistos.size,
    total: munis.length,
    faltan: munis.filter((m) => !vistos.has(m.ine_code)).map((m) => m.nombre),
    entidades: [] as string[], // el BOP de Salamanca no distingue entidades locales menores
    omitidas,
    insertados: r.insertados,
    avisos: r.avisos,
    aproximados: buscar.aproximados,
  };
}
