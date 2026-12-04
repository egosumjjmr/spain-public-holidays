// Fiestas locales de la provincia de Valladolid: resolución anual de la Oficina Territorial de Trabajo
// (Junta de Castilla y León) en el BOP de Valladolid, más las resoluciones de ampliación posteriores con
// los municipios que comunicaron sus fiestas tarde.
//
// Formato del anexo: tabla "Ayuntamiento 1ª Fiesta 2ª Fiesta", una fila por municipio:
// "ADALIA 6 de mayo 28 de agosto", "PURAS 15 de mayo No comunicada". Un nombre largo puede partirse en dos
// líneas ("VILLAVICENCIO DE LOS" / "CABALLEROS 14 de septiembre 15 de septiembre").
//
// Precedencia: los documentos se leen en orden de publicación y la fila de un documento posterior sustituye
// entera a la del anterior para ese municipio (la ampliación repite también la fecha ya comunicada). Si una
// fila posterior perdiera una fecha que daba la anterior, se para: eso no es una ampliación y hay que mirarlo.
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { textoDe } from "../../texto.ts";
import { capitalizar, fechaDe, type Emparejador } from "./comun.ts";
import { importarProvincia, ubicar as ubicarComun, type DocumentoLeido, type OpcionesUbicar, type TipoDocumento } from "./provincial.ts";

const CCAA = "07";
const PROVINCIA = "47";
const ORGANISMO = "Junta de Castilla y León, Delegación Territorial de Valladolid (Oficina Territorial de Trabajo de Valladolid)";

export interface DocumentoValladolid {
  id: string;
  /** la primera es la principal; las siguientes, "ampliacion" (ver provincial.ts) */
  tipo?: TipoDocumento;
  titulo: string;
  fecha: string;
  url: string;
}

/** Por año, en orden de publicación: resolución principal y ampliaciones. */
export const DOCUMENTOS: Record<number, DocumentoValladolid[]> = {
  2027: [
    {
      id: "BOP-Valladolid-2026-07-09-fiestas-locales-2027",
      titulo:
        "Resolución de 6 de julio de 2026, de la Oficina Territorial de Trabajo de Valladolid, para la determinación de las fiestas locales, a efectos laborales, en los municipios de la provincia de Valladolid para el año 2027 (BOP nº 2026/129, BOPVA-A-2026-02051)",
      fecha: "2026-07-09",
      url: "https://bop.sede.diputaciondevalladolid.es/boletines/2026/julio/09/BOPVA-A-2026-02051.pdf",
    },
    {
      id: "BOP-Valladolid-2026-10-23-fiestas-locales-2027",
      tipo: "ampliacion",
      titulo:
        "Resolución de 16 de octubre de 2026, de la Oficina Territorial de Trabajo de Valladolid, para la determinación de las fiestas locales, a efectos laborales, en los municipios de la provincia de Valladolid (ampliación 2027; BOP nº 2026/204, BOPVA-A-2026-03085)",
      fecha: "2026-10-23",
      url: "https://bop.sede.diputaciondevalladolid.es/boletines/2026/octubre/23/BOPVA-A-2026-03085.pdf",
    },
  ],
};

/**
 * Entidades (pedanías) que el anexo mezcla con los municipios, sin decir de cuál dependen. Municipio
 * de cada una según el Nomenclátor del INE (relación de unidades poblacionales, 1-1-2025,
 * https://www.ine.es/nomen2/), con el código de la unidad poblacional. Una fila que no casa con el INE ni
 * está aquí hace parar el importador.
 */
export const ENTIDADES: Record<string, { ine: string; municipio: string; unidad: string }> = {
  "ALDEALBAR": { ine: "47172", municipio: "Torrescárcela", unidad: "4717200010" },
  "FONCASTÍN": { ine: "47139", municipio: "Rueda", unidad: "4713900010" },
  "TORRECILLA DEL VALLE": { ine: "47139", municipio: "Rueda", unidad: "4713900030" },
  "GORDALIZA DE LA LOMA": { ine: "47026", municipio: "Bustillo de Chaves", unidad: "4702600020" },
  "LA SANTA ESPINA": { ine: "47043", municipio: "Castromonte", unidad: "4704300020" }, // "SANTA ESPINA (LA)"
  "SANTIAGO DEL ARROYO": { ine: "47145", municipio: "San Miguel del Arroyo", unidad: "4714500020" },
  "VILLAMARCIEL": { ine: "47165", municipio: "Tordesillas", unidad: "4716500070" },
  "VILLAVIEJA DEL CERRO": { ine: "47165", municipio: "Tordesillas", unidad: "4716500080" }, // "VILLAVIEJA" en el INE
  "SAN BERNARDO": { ine: "47179", municipio: "Valbuena de Duero", unidad: "4717900020" },
};

const MES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre";
const CELDA = `(\\d{1,2}) de (${MES})(?: de \\d{4})?|No comunicada`;
const FILA = new RegExp(`^(.+?) (${CELDA}) (${CELDA})$`, "i");
const FECHA = new RegExp(`^(\\d{1,2}) de (${MES})(?: de (\\d{4}))?$`, "i");
// cabeceras y pies de página del BOP
const RUIDO = /^(ID DOCUMENTO:|Verificación código:|Pág \d+|Número \d{4}\/\d+|BOLETÍN OFICIAL DE LA PROVINCIA|(Lunes|Martes|Miércoles|Jueves|Viernes|Sábado|Domingo), \d+ de |D\.L\.:|https?:\/\/)/i;

export interface FilaValladolid {
  municipio: string;
  /** fechas comunicadas (0, 1 o 2), en orden */
  fechas: string[];
  /** celdas "No comunicada" */
  noComunicadas: number;
  linea: string;
}

function celda(c: string, year: number): string | null {
  if (/^No comunicada$/i.test(c)) return null;
  const m = c.match(FECHA);
  if (!m) throw new Error(`Valladolid: celda que no se entiende: "${c}"`);
  if (m[3] && Number(m[3]) !== year) throw new Error(`Valladolid: fecha de otro año: "${c}"`);
  return fechaDe(year, m[1]!, m[2]!);
}

export function parseValladolid(texto: string, year: number): FilaValladolid[] {
  const lineas = texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  const ini = lineas.findIndex((l) => /^Ayuntamiento 1ª Fiesta 2ª Fiesta$/i.test(l));
  if (ini < 0) throw new Error("Valladolid: no se encuentra la tabla del anexo");
  const out: FilaValladolid[] = [];
  let pendiente = ""; // primera parte de un nombre partido en dos líneas
  for (const l of lineas.slice(ini + 1)) {
    if (!l || RUIDO.test(l)) continue;
    const m = l.match(FILA);
    if (m) {
      const linea = pendiente ? `${pendiente} ${l}` : l;
      const cs = [celda(m[2]!, year), celda(m[5]!, year)];
      out.push({
        municipio: pendiente ? `${pendiente} ${m[1]}` : m[1]!,
        fechas: cs.filter((c): c is string => c !== null),
        noComunicadas: cs.filter((c) => c === null).length,
        linea,
      });
      pendiente = "";
    } else if (/^[\p{Lu}\s\-'.,()]+$/u.test(l) && !pendiente) {
      pendiente = l; // nombre en mayúsculas sin fechas: sigue en la línea siguiente
    } else {
      // una línea con fechas que no encaja, o dos líneas seguidas sin fechas: el formato ha cambiado
      throw new Error(`Valladolid: línea del anexo que no se entiende: "${pendiente ? `${pendiente} / ` : ""}${l}"`);
    }
  }
  if (pendiente) throw new Error(`Valladolid: nombre sin fechas al final del anexo: "${pendiente}"`);
  if (!out.length) throw new Error("Valladolid: el anexo está vacío");
  return out;
}

const opciones: OpcionesUbicar = {
  entidad: (nombre) => ENTIDADES[nombre.toLocaleUpperCase("es")],
  nombreEntidad: capitalizar,
};

/** Municipio o entidad de una fila suelta (el anexo mezcla pedanías con municipios: tabla ENTIDADES). */
export function ubicar(buscar: Emparejador, nombre: string): { ine: string; entidad: string | null } | null {
  const u = ubicarComun(buscar, { nombre, de: null }, opciones);
  return u && { ine: u.ine, entidad: u.entidad };
}

export async function importValladolid(db: Database, year: number) {
  const docs = DOCUMENTOS[year];
  if (!docs?.length) throw new Error(`Valladolid: no hay documentos configurados para ${year}`);
  const documentos: DocumentoLeido[] = [];
  for (const doc of docs) {
    const buf = await fetchBytes(doc.url, { esperado: "pdf" });
    const filas = parseValladolid(await textoDe(buf, "pdf"), year);
    registrarFuente(db, { id: doc.id, organismo: ORGANISMO, publicacion: "Boletín Oficial de la Provincia de Valladolid", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.url, oficial: true }, buf);
    documentos.push({
      doc,
      entradas: filas.map((f) => ({
        nombre: f.municipio,
        de: null,
        fiestas: f.fechas.map((fecha) => ({ fecha, nombre: "Fiesta local" })),
        noComunicadas: f.noComunicadas,
        texto: f.linea,
      })),
    });
  }
  const r = importarProvincia(db, { lector: "Valladolid", ccaa: CCAA, provincia: PROVINCIA, year, documentos, ...opciones });
  return { ...r, ids: docs.map((d) => d.id) };
}
