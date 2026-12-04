// Fiestas locales de la provincia de Soria: acuerdo anual de la Oficina Territorial de Trabajo (BOP de
// Soria), cuyo anexo da una línea por municipio, en mayúsculas, y debajo sus pedanías:
//   ALMARZA: 5 de julio y 13 de diciembre
//   Cubo de la Sierra: 8 de mayo
// Las fechas no llevan nombre.
import type { Database } from "bun:sqlite";
import { enMayusculas, fechasDe } from "./comun.ts";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { normalizar } from "../../names.ts";
import { textoDe } from "../../texto.ts";
import { importarProvincia, type EntradaProvincial } from "./provincial.ts";

const CCAA = "07"; // Castilla y León
const PROVINCIA = "42";

export const DOCUMENTOS: Record<
  number,
  { id: string; titulo: string; fecha: string; url: string; urlDatos: string; entidadesEnMayusculas: string[] }
> = {
  2027: {
    id: "BOP-Soria-2026-07-15-fiestas-locales-2027",
    titulo: "FIESTAS laborales año 2027 (BOP nº 81, acuerdo de 7 de julio de 2026)",
    fecha: "2026-07-15",
    url: "https://bop.dipsoria.es/index.php/mod.boloficial/mem.detalle/id.55073/relcategoria.210",
    urlDatos: "https://bop.dipsoria.es/index.php/mod.documentos/mem.descargar/fichero.documentos_1390_b8116e16%232E%23pdf",
    // pedanías que el BOP escribe en mayúsculas como si fueran municipio (revisado a mano: no están en el INE)
    entidadesEnMayusculas: ["VERGUIZAS"], // pedanía de Vizmanos, en la línea siguiente
  },
};

const CABECERA = [
  /^Núm\. \d+\s*Pág\. \d+/,
  /^Boletín Oficial de la Provincia de Soria$/,
  /^(Lunes|Martes|Miércoles|Jueves|Viernes|Sábado|Domingo), \d{1,2} de \p{L}+ de \d{4}$/u,
];

export function parseSoria(texto: string, year: number, entidadesEnMayusculas: string[] = []): EntradaProvincial[] {
  const lineas = texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  const ini = lineas.indexOf("ANEXO");
  const fin = lineas.findIndex((l, i) => i > ini && /^Soria, \d{1,2} de \p{L}+ de \d{4}/u.test(l));
  if (ini < 0 || fin < 0) throw new Error("Soria: no se encuentra el anexo de fiestas");
  const enMay = new Set(entidadesEnMayusculas.map(normalizar));

  const out: EntradaProvincial[] = [];
  let municipio: string | null = null;
  for (const l of lineas.slice(ini + 1, fin)) {
    if (!l || CABECERA.some((re) => re.test(l))) continue;
    // "Matute de Almazán 24 y 27 de septiembre": a veces falta el ":"
    const m = l.match(/^([^\d:]+?)\s*(?::\s*|\s+)(\d.*)$/);
    if (!m) throw new Error(`Soria: línea que no se entiende: "${l}"`);
    const nombre = m[1]!.trim();
    const fiestas = fechasDe(m[2]!, year).map((fecha) => ({ fecha, nombre: "Fiesta local" }));
    const esMunicipio = enMayusculas(nombre) && !enMay.has(normalizar(nombre));
    if (esMunicipio) municipio = nombre;
    else if (!municipio) throw new Error(`Soria: entidad antes del primer municipio: "${l}"`);
    out.push({ nombre, de: esMunicipio ? null : municipio, fiestas, noComunicadas: 0, texto: l });
  }
  if (!out.length) throw new Error("Soria: el anexo está vacío");
  return out;
}

export async function importSoria(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`Soria: no hay documento configurado para ${year}`);
  const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
  const entradas = parseSoria(await textoDe(buf, "pdf"), year, doc.entidadesEnMayusculas);
  registrarFuente(
    db,
    { id: doc.id, organismo: "Junta de Castilla y León - Oficina Territorial de Trabajo de Soria", publicacion: "Boletín Oficial de la Provincia de Soria", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true },
    buf,
  );
  return importarProvincia(db, { lector: "Soria", ccaa: CCAA, provincia: PROVINCIA, year, documentos: [{ doc, entradas }] });
}
