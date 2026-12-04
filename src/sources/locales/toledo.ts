// Fiestas locales de la provincia de Toledo: resolución anual de la Delegación Provincial de la Consejería
// de Economía, Empresas y Empleo (Junta de Comunidades de Castilla-La Mancha) en el BOP de Toledo, con la
// tabla "AYUNTAMIENTO FIESTAS LOCALES <año>": una fila por municipio, en mayúsculas, y debajo, en
// minúsculas, sus entidades (pedanías, EATIM) con fiestas propias:
//   TALAVERA DE LA REINA 15 de mayo 8 de septiembre
//   El Casar de Talavera 2 de agosto 7 de octubre
//   GERINDOTE 19 marzo 21 de septiembre          ← a veces sin "de"
// Las fechas no llevan nombre.
//
// Para 2027 no hay ampliaciones ni correcciones: revisado el BOP de Toledo del 23-10-2026 al 03-12-2026
// (buscador ebopResumen.jsp por tramos de fechas), sin más anuncios de la Delegación sobre fiestas locales.
// La Junta no publica una relación consolidada ni datos abiertos de las fiestas locales.
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { textoDe } from "../../texto.ts";
import { enMayusculas, fechaDe, type Fiesta } from "./comun.ts";
import { importarProvincia, type DocumentoLeido, type EntradaProvincial, type TipoDocumento } from "./provincial.ts";

const CCAA = "08";
const PROVINCIA = "45";
const ORGANISMO = "Junta de Comunidades de Castilla-La Mancha, Delegación Provincial de la Consejería de Economía, Empresas y Empleo en Toledo";

export interface DocumentoToledo {
  id: string;
  /** la primera es la principal; las siguientes dicen si corrigen o amplían (ver provincial.ts) */
  tipo?: TipoDocumento;
  titulo: string;
  fecha: string;
  url: string;
  urlDatos: string;
}

/** Por año, en orden de publicación (resolución principal y, si las hubiera, ampliaciones). */
export const DOCUMENTOS: Record<number, DocumentoToledo[]> = {
  2027: [
    {
      id: "BOP-Toledo-2026-10-22-fiestas-locales-2027",
      titulo: "Días inhábiles a efectos laborales en los distintos municipios de la provincia de Toledo para el año 2027 (BOP nº 203, N.º I.-4840)",
      fecha: "2026-10-22",
      url: "https://bop.diputoledo.es/webEbop/ebopResumen.jsp?publication_date=22/10/2026&publication_date_to=22/10/2026",
      urlDatos: "https://bop.diputoledo.es/webEbop/DocGet?id=26104825;0&insert_number=4840&insert_year=2026",
    },
  ],
};

const MES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre";
const CELDA = `(\\d{1,2}) (?:de )?(${MES})|no comunicad[oa]`;
const FILA = new RegExp(`^([^\\d]+?) (${CELDA}) (${CELDA})$`, "i");
// cabeceras y pies de página del BOP
const RUIDO = [
  /^Código de verificación: \d{4}\.\d+$/,
  /^Puede realizar la verificación del documento en https?:\/\//,
  /^BOLETÍN OFICIAL$/,
  /^Provincia de Toledo$/,
  /^Página \d+$/,
  /^Número \d+ · \p{L}+, \d{1,2} de \p{L}+ de \d{4}$/u,
];

export interface EntradaToledo extends EntradaProvincial {
  /** Municipio o entidad tal como lo escribe el boletín. */
  nombre: string;
  /** null = fila de municipio (en mayúsculas); si no, el municipio bajo el que aparece la entidad. */
  de: string | null;
  fiestas: Fiesta[];
  /** celdas "no comunicado" */
  noComunicadas: number;
  texto: string;
}

export function parseToledo(texto: string, year: number): EntradaToledo[] {
  const lineas = texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  const ini = lineas.findIndex((l) => l === `AYUNTAMIENTO FIESTAS LOCALES ${year}`);
  if (ini < 0) throw new Error(`Toledo: no se encuentra la tabla "AYUNTAMIENTO FIESTAS LOCALES ${year}"`);
  // la tabla acaba en la firma: "Toledo, 16 de octubre de 2026.–El Delegado Provincial…"
  const fin = lineas.findIndex((l, i) => i > ini && /^Toledo, \d{1,2} de \p{L}+ de \d{4}/u.test(l));
  if (fin < 0) throw new Error("Toledo: no se encuentra el final de la tabla (firma)");

  const out: EntradaToledo[] = [];
  let municipio: string | null = null;
  for (const l of lineas.slice(ini + 1, fin)) {
    if (!l || RUIDO.some((re) => re.test(l))) continue;
    const m = l.match(FILA);
    if (!m) throw new Error(`Toledo: línea de la tabla que no se entiende: "${l}"`);
    const nombre = m[1]!.trim();
    const fiestas: Fiesta[] = [];
    let noComunicadas = 0;
    for (const [dia, mes] of [[m[3], m[4]], [m[6], m[7]]]) {
      if (!dia) noComunicadas++;
      else fiestas.push({ fecha: fechaDe(year, dia, mes!), nombre: "Fiesta local" });
    }
    if (new Set(fiestas.map((f) => f.fecha)).size !== fiestas.length) throw new Error(`Toledo: fecha repetida en "${l}"`);
    const esMunicipio = enMayusculas(nombre);
    if (esMunicipio) municipio = nombre;
    else if (!municipio) throw new Error(`Toledo: entidad antes del primer municipio: "${l}"`);
    out.push({ nombre, de: esMunicipio ? null : municipio, fiestas, noComunicadas, texto: l });
  }
  if (!out.length) throw new Error("Toledo: la tabla está vacía");
  return out;
}

export async function importToledo(db: Database, year: number) {
  const docs = DOCUMENTOS[year];
  if (!docs?.length) throw new Error(`Toledo: no hay documentos configurados para ${year}`);
  const documentos: DocumentoLeido[] = [];
  for (const doc of docs) {
    const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
    const entradas = parseToledo(await textoDe(buf, "pdf"), year);
    registrarFuente(db, { id: doc.id, organismo: ORGANISMO, publicacion: "Boletín Oficial de la Provincia de Toledo", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true }, buf);
    documentos.push({ doc, entradas });
  }
  return importarProvincia(db, { lector: "Toledo", ccaa: CCAA, provincia: PROVINCIA, year, documentos });
}
