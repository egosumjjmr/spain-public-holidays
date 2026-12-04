// Fiestas locales de la provincia de Zamora: calendario anual de la Oficina Territorial de Trabajo (BOP de
// Zamora). Tabla "Localidad / Día y mes / Denominación": el municipio en mayúsculas con su primera fiesta,
// la segunda en la línea siguiente, y sus entidades debajo, precedidas de "- ":
//   ZAMORA 17 de mayo La Hiniesta
//   29 de junio San Pedro
//   - RIBAS 7 y 9 de diciembre Santa María Inmaculada
//   ROBLEDA-CERVANTES                 ← municipio sin fechas propias, solo las de sus entidades
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { textoDe } from "../../texto.ts";
import { aplicarErratas, enMayusculas, fechasDe, nombreFiesta } from "./comun.ts";
import { importarProvincia, type EntradaProvincial } from "./provincial.ts";

const CCAA = "07"; // Castilla y León
const PROVINCIA = "49";

export const DOCUMENTOS: Record<
  number,
  { id: string; titulo: string; fecha: string; url: string; urlDatos: string; erratas: [string, string][] }
> = {
  2027: {
    id: "BOP-Zamora-2026-07-31-fiestas-locales-2027",
    titulo: "Corrección de errores - Calendario de fiestas locales para el año 2027 (republicación íntegra; BOP nº 88, ref. R-202601897)",
    fecha: "2026-07-31",
    url: "https://www.diputaciondezamora.es/opencms/servicios/BOP/",
    urlDatos: "https://www.diputaciondezamora.es/opencms/export/sites/dipu-zamora/servicios/BOP/.Archivos/documentos/BOP/anuncios/2026/88/202601897.pdf",
    // erratas del boletín, corregidas antes de leer (línea exacta → línea corregida); revisadas a mano
    erratas: [["15 de mayor San Isidro", "15 de mayo San Isidro"]], // Riego del Camino (Manganeses de la Lampreana)
  },
};

const PIE = [
  /^BOLETÍN OFICIAL DE LA PROVINCIA DE ZAMORA$/,
  /^N\.º \d+ - \p{L}+ \d{1,2} DE \p{L}+ DE \d{4} Pág\. \d+$/u,
  /^www\.diputaciondezamora\.es - /,
  /^R-\d+$/,
  /^Verificación: https?:\/\//,
  /^Documento firmado electrónicamente/,
  /^Localidad Día y mes Denominación$/,
];
const MES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre";
// [- ]NOMBRE? fechas denominación
const FILA = new RegExp(`^(-\\s*)?([^\\d]*?)\\s*(\\d{1,2}(?:\\s+y\\s+\\d{1,2})?\\s+(?:de\\s+)?\\p{L}+)(?:\\s+(.*))?$`, "u");
const SOLO_MES = new RegExp(`(?:^|\\s)(${MES})$`, "i");

export function parseZamora(texto: string, year: number, erratas: [string, string][] = []): EntradaProvincial[] {
  const lineas = texto.split("\n").map((l) =>
    l
      .replace(/\s+/g, " ")
      .replace(/\s*Cód\. Validación:.*$/, "") // el pie de página se pega al final de la última fila
      .trim(),
  );
  const ini = lineas.findIndex((l) => /^FIESTAS TRADICIONALES DE ÁMBITO LOCAL/i.test(l));
  if (ini < 0) throw new Error("Zamora: no se encuentra la tabla de fiestas locales");
  const out: EntradaProvincial[] = [];
  let municipio: string | null = null;
  let actual: EntradaProvincial | null = null;
  for (const l of aplicarErratas("Zamora", lineas.slice(ini + 1), erratas)) {
    if (!l || PIE.some((re) => re.test(l)) || /^Y PROVINCIA PARA EL AÑO \d{4}$/.test(l)) continue;
    const m = l.match(FILA);
    if (!m) {
      // municipio sin fechas propias ("ROBLEDA-CERVANTES"): sus entidades vienen debajo
      if (!enMayusculas(l) || /\d/.test(l) || l.startsWith("-")) throw new Error(`Zamora: línea que no se entiende: "${l}"`);
      actual = { nombre: l, de: null, fiestas: [], noComunicadas: 0, texto: l };
      municipio = l;
      out.push(actual);
      continue;
    }
    const [, guion, nombre, fechasTxt, denominacion] = m;
    if (!SOLO_MES.test(fechasTxt!)) throw new Error(`Zamora: mes que no se entiende en "${l}"`);
    const fiestas = fechasDe(fechasTxt!, year).map((fecha) => ({ fecha, nombre: nombreFiesta(denominacion) }));
    if (nombre) {
      if (!enMayusculas(nombre)) throw new Error(`Zamora: localidad que no está en mayúsculas: "${l}"`);
      if (!guion) municipio = nombre;
      else if (!municipio) throw new Error(`Zamora: entidad antes del primer municipio: "${l}"`);
      actual = { nombre, de: guion ? municipio : null, fiestas, noComunicadas: 0, texto: l };
      out.push(actual);
    } else {
      // segunda fecha de la localidad anterior
      if (guion || !actual) throw new Error(`Zamora: fecha sin localidad: "${l}"`);
      actual.fiestas.push(...fiestas);
      actual.texto += ` / ${l}`;
    }
    const fechas = actual.fiestas.map((f) => f.fecha);
    if (new Set(fechas).size !== fechas.length || fechas.length > 2) throw new Error(`Zamora: fechas repetidas o más de dos en "${actual.texto}"`);
  }
  if (!out.length) throw new Error("Zamora: la tabla está vacía");
  return out;
}

export async function importZamora(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`Zamora: no hay documento configurado para ${year}`);
  const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
  const entradas = parseZamora(await textoDe(buf, "pdf"), year, doc.erratas);
  registrarFuente(
    db,
    { id: doc.id, organismo: "Junta de Castilla y León - Oficina Territorial de Trabajo de Zamora", publicacion: "Boletín Oficial de la Provincia de Zamora", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true },
    buf,
  );
  return importarProvincia(db, { lector: "Zamora", ccaa: CCAA, provincia: PROVINCIA, year, documentos: [{ doc, entradas }] });
}
