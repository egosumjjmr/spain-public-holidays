// Fiestas locales de la provincia de Palencia: acuerdo anual de la Oficina Territorial de Trabajo,
// publicado dentro de un número ordinario del BOP de Palencia. Tabla "MUNICIPIO 1ª FIESTA 2ª FIESTA" con
// los municipios en mayúsculas y, debajo, sus entidades locales menores:
//   PEDROSA DE LA VEGA 14 mayo 11 noviembre
//   Gañinas de la Vega 30 noviembre 1 diciembre
//   LOMA DE UCIEZA no comunicado no comunicado
//   VALDE-UCIEZA                      ← municipio sin fechas propias, solo las de sus entidades
// Las fechas no llevan nombre.
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { textoDe } from "../../texto.ts";
import { enMayusculas, fechaDe } from "./comun.ts";
import { importarProvincia, type EntradaProvincial } from "./provincial.ts";

const CCAA = "07"; // Castilla y León
const PROVINCIA = "34";

export const DOCUMENTOS: Record<number, { id: string; titulo: string; fecha: string; url: string; urlDatos: string }> = {
  2027: {
    id: "BOP-Palencia-2026-07-13-fiestas-locales-2027",
    titulo: "Acuerdo de determinación de las fiestas locales, a efectos laborales, en los municipios de la provincia de Palencia (2027) (BOP nº 83)",
    fecha: "2026-07-13",
    url: "https://www.diputaciondepalencia.es/servicios/boletin-oficial-provincia/bop-no-83-lunes-13-julio-2026",
    urlDatos: "https://www.diputaciondepalencia.es/system/files/bop/2026/20260713-bop-83-Ordinario.pdf",
  },
};

const PIE = [
  /^\d+(Lunes|Martes|Miércoles|Jueves|Viernes|Sábado|Domingo), \d{1,2} de \p{L}+ de \d{4} - Núm\. \d+\s*BOP de Palencia$/u,
  /^Firmado electrónicamente\. Puede consultar su autenticidad en:$/,
  /^https?:\/\/csv\.diputaciondepalencia\.es$/,
  /^Código de Verificación Electrónica \(CSV\):/,
];
const CELDA = "no comunicado|\\d{1,2} \\p{L}+";
const FILA = new RegExp(`^([^\\d]+?) (${CELDA}) (${CELDA})$`, "iu");

export function parsePalencia(texto: string, year: number): EntradaProvincial[] {
  const lineas = texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  const acuerdo = lineas.findIndex((l) => /^ACUERDO DE DETERMINACIÓN DE LAS FIESTAS LOCALES/i.test(l));
  const ini = lineas.findIndex((l, i) => i > acuerdo && /^MUNICIPIO 1ª FIESTA 2ª FIESTA$/.test(l));
  // la tabla acaba en el número de anuncio ("1814")
  const fin = lineas.findIndex((l, i) => i > ini && /^\d+$/.test(l));
  if (acuerdo < 0 || ini < 0 || fin < 0) throw new Error("Palencia: no se encuentra la tabla de fiestas locales");

  const out: EntradaProvincial[] = [];
  let municipio: string | null = null;
  for (const l of lineas.slice(ini + 1, fin)) {
    if (!l || PIE.some((re) => re.test(l))) continue;
    const m = l.match(FILA);
    const nombre = m ? m[1]!.trim() : l;
    if (!m && (!enMayusculas(l) || /\d/.test(l))) throw new Error(`Palencia: línea que no se entiende: "${l}"`);
    const celdas = m ? [m[2]!, m[3]!] : [];
    const fiestas = celdas
      .filter((c) => !/^no comunicado$/i.test(c))
      .map((c) => {
        const [dia, mes] = c.split(" ");
        return { fecha: fechaDe(year, dia!, mes!), nombre: "Fiesta local" };
      });
    if (new Set(fiestas.map((f) => f.fecha)).size !== fiestas.length) throw new Error(`Palencia: fecha repetida en "${l}"`);
    const esMunicipio = enMayusculas(nombre);
    if (esMunicipio) municipio = nombre;
    else if (!municipio) throw new Error(`Palencia: entidad antes del primer municipio: "${l}"`);
    out.push({ nombre, de: esMunicipio ? null : municipio, fiestas, noComunicadas: celdas.length - fiestas.length, texto: l });
  }
  if (!out.length) throw new Error("Palencia: la tabla está vacía");
  return out;
}

export async function importPalencia(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`Palencia: no hay documento configurado para ${year}`);
  const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
  const entradas = parsePalencia(await textoDe(buf, "pdf"), year);
  registrarFuente(
    db,
    { id: doc.id, organismo: "Junta de Castilla y León - Oficina Territorial de Trabajo de Palencia", publicacion: "Boletín Oficial de la Provincia de Palencia", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true },
    buf,
  );
  return importarProvincia(db, { lector: "Palencia", ccaa: CCAA, provincia: PROVINCIA, year, documentos: [{ doc, entradas }] });
}
