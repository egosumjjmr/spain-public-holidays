// Fiestas locales de la provincia de Ciudad Real: resolución anual de la Delegación Provincial de la
// Consejería de Economía, Empresas y Empleo (Junta de Comunidades de Castilla-La Mancha) en el BOP de
// Ciudad Real, con un anexo de una fila por municipio en mayúsculas y sin tildes:
//   ABENOJAR 15/may 24/jun
//   EL ROBLEDO 03/sep 31/dic
// y resoluciones posteriores de corrección de errores, que dan la fila completa de los municipios
// corregidos ("ABENÓJAR 15-mar 24-jun") y la sustituyen entera. Las fechas no llevan nombre.
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { textoDe } from "../../texto.ts";
import { aplicarErratas, fechaDe } from "./comun.ts";
import { importarCLM, organismo, type DocumentoCLM, type EntradaCLM } from "./delegaciones-clm.ts";

const PROVINCIA = "13";

/** Por año, en orden de publicación: resolución principal y correcciones. */
export const DOCUMENTOS: Record<number, DocumentoCLM[]> = {
  2027: [
    {
      id: "BOP-Ciudad-Real-2026-10-20-fiestas-locales-2027",
      titulo: "Fiestas Locales para el año 2027 (BOP nº 202, anuncio 3389)",
      fecha: "2026-10-20",
      url: "https://bop.dipucr.es/bop/2026/10/20",
      urlDatos: "https://se1.dipucr.es:4443/SIGEM_BuscadorDocsWeb/getDocument.do?entidad=005&doc=7828286",
      tipo: "principal",
    },
    {
      id: "BOP-Ciudad-Real-2026-11-11-fiestas-locales-2027-correccion",
      titulo:
        "Resolución por la que se corrige error material o de hecho en la publicación de las Fiestas Locales de los municipios de Abenójar, Almuradiel y Anchuras para el año 2027 (BOP nº 218, anuncio 3679)",
      fecha: "2026-11-11",
      url: "https://bop.dipucr.es/bop/2026/11/11",
      urlDatos: "https://se1.dipucr.es:4443/SIGEM_BuscadorDocsWeb/getDocument.do?entidad=005&doc=7878028",
      tipo: "correccion",
    },
  ],
};

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const NOMBRE = "[\\p{Lu}][\\p{Lu} .'-]*?";
const FILA_ANEXO = new RegExp(`^(${NOMBRE}) (\\d{1,2})/(\\p{L}{3}) (\\d{1,2})/(\\p{L}{3})$`, "u");
const FILA_CORRECCION = new RegExp(`^(${NOMBRE}) (\\d{1,2})-(\\p{L}{3}) (\\d{1,2})-(\\p{L}{3})$`, "u");
const PIE = [
  /^Documento firmado electrónicamente/,
  /^reflejado al margen en la sede electrónica/,
  /^Número \d+ · /,
  /^Firmado por /,
  /^El documento consta de /,
  /^S e d e e l e c t r ó n i c a/,
  /^B O P$/,
  /^Ciudad Real$/,
];

function fecha(year: number, dia: string, mes: string, linea: string): string {
  const m = MESES.indexOf(mes.toLowerCase());
  if (m < 0) throw new Error(`Ciudad Real: mes que no se entiende en "${linea}"`);
  return fechaDe(year, dia, m + 1);
}

function entrada(m: RegExpMatchArray, year: number, l: string): EntradaCLM {
  const fechas = [fecha(year, m[2]!, m[3]!, l), fecha(year, m[4]!, m[5]!, l)];
  if (fechas[0] === fechas[1]) throw new Error(`Ciudad Real: fecha repetida en "${l}"`);
  return { nombre: m[1]!.trim(), de: null, fechas, noComunicadas: 0, texto: l };
}

/** Anexo de la resolución principal: de "FIESTAS LOCALES A CELEBRAR EN LA PROVINCIA" a "Anuncio número". */
export function parseCiudadReal(texto: string, year: number, erratas: [string, string][] = []): EntradaCLM[] {
  const lineas = aplicarErratas("Ciudad Real", texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim()), erratas);
  if (!lineas.some((l) => new RegExp(`^Fiestas Locales para el año ${year}\\.?$`, "i").test(l)))
    throw new Error(`Ciudad Real: no es la resolución de fiestas locales de ${year}`);
  const ini = lineas.findIndex((l) => /^FIESTAS LOCALES A CELEBRAR EN LA PROVINCIA DE CIUDAD REAL$/.test(l));
  const fin = lineas.findIndex((l, i) => i > ini && /^Anuncio número \d+$/.test(l));
  if (ini < 0 || fin < 0) throw new Error("Ciudad Real: no se encuentra el anexo de fiestas locales");
  const out: EntradaCLM[] = [];
  for (const l of lineas.slice(ini + 1, fin)) {
    if (!l || PIE.some((re) => re.test(l))) continue;
    const m = l.match(FILA_ANEXO);
    if (!m) throw new Error(`Ciudad Real: línea del anexo que no se entiende: "${l}"`);
    out.push(entrada(m, year, l));
  }
  if (!out.length) throw new Error("Ciudad Real: el anexo está vacío");
  return out;
}

/**
 * Resolución de corrección: filas "MUNICIPIO dd-mes dd-mes" entre los párrafos. Comprueba que hay tantas
 * filas como apartados "SUBSANAR" y que cada una nombra un municipio citado en el título.
 */
export function parseCorreccionCiudadReal(texto: string, year: number): EntradaCLM[] {
  const plano = texto.replace(/\s+/g, " ");
  const titulo = plano.match(new RegExp(`corrige error material o de hecho en la publicación de las Fiestas Loca ?-? ?les de los municipios de (.+?) para el año ${year}\\.`, "i"));
  if (!titulo) throw new Error(`Ciudad Real: no es una corrección de las fiestas locales de ${year}`);
  const citados = titulo[1]!.split(/,| y /).map((s) => s.trim().toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, ""));
  const out: EntradaCLM[] = [];
  for (const l of texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim())) {
    const m = l.match(FILA_CORRECCION);
    if (!m) continue;
    const e = entrada(m, year, l);
    const n = e.nombre.normalize("NFD").replace(/[̀-ͯ]/g, "");
    if (!citados.includes(n)) throw new Error(`Ciudad Real: la corrección da fechas a ${e.nombre}, que no está en el título (${citados.join(", ")})`);
    out.push(e);
  }
  const apartados = (plano.match(/\bSUBSANAR\b/g) ?? []).length;
  if (!out.length || out.length !== apartados || out.length !== citados.length)
    throw new Error(`Ciudad Real: la corrección tiene ${out.length} filas, ${apartados} apartados SUBSANAR y ${citados.length} municipios en el título`);
  return out;
}

export async function importCiudadReal(db: Database, year: number) {
  const docs = DOCUMENTOS[year];
  if (!docs?.length) throw new Error(`Ciudad Real: no hay documentos configurados para ${year}`);
  const documentos = [];
  for (const doc of docs) {
    const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
    const texto = await textoDe(buf.slice(0), "pdf");
    const entradas = doc.tipo === "principal" ? parseCiudadReal(texto, year, doc.erratas) : parseCorreccionCiudadReal(texto, year);
    registrarFuente(
      db,
      { id: doc.id, organismo: organismo("Ciudad Real"), publicacion: "Boletín Oficial de la Provincia de Ciudad Real", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true },
      buf,
    );
    documentos.push({ doc, entradas });
  }
  return importarCLM(db, { lector: "Ciudad Real", year, provincia: PROVINCIA, documentos });
}
