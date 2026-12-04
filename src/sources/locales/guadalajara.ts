// Fiestas locales de la provincia de Guadalajara: anuncio anual de la Delegación Provincial de la
// Consejería de Economía, Empresas y Empleo (Junta de Comunidades de Castilla-La Mancha) en el BOP de
// Guadalajara, con la "Relación de Fiestas Locales de Guadalajara": una fila por localidad, por orden
// alfabético, mezclando municipios y entidades (pedanías) sin decir de qué municipio dependen:
//   Abánades 15 mayo y 24 septiembre
//   Albares 14 y 18 junio
//   Aragosa 20 enero y 16 agosto        ← pedanía de Mandayona
//   Concha 12 agosto                    ← una sola fecha
// Las fechas no llevan nombre.
//
// Para 2027 no hay ampliaciones ni correcciones: revisado el BOP de Guadalajara de octubre a diciembre de
// 2026 (canal RSS mensual del boletín) hasta el 03-12-2026. La Junta no publica una relación consolidada
// ni datos abiertos de las fiestas locales.
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { normalizar } from "../../names.ts";
import { textoDe } from "../../texto.ts";
import { fechasDe, type Fiesta } from "./comun.ts";
import { importarProvincia, type DocumentoLeido, type TipoDocumento } from "./provincial.ts";

const CCAA = "08";
const PROVINCIA = "19";
const ORGANISMO = "Junta de Comunidades de Castilla-La Mancha, Delegación Provincial de la Consejería de Economía, Empresas y Empleo de Guadalajara";

export interface DocumentoGuadalajara {
  id: string;
  /** la primera es la principal; las siguientes dicen si corrigen o amplían (ver provincial.ts) */
  tipo?: TipoDocumento;
  titulo: string;
  fecha: string;
  url: string;
  urlDatos: string;
}

/** Por año, en orden de publicación (anuncio principal y, si las hubiera, modificaciones). */
export const DOCUMENTOS: Record<number, DocumentoGuadalajara[]> = {
  2027: [
    {
      id: "BOP-Guadalajara-2026-11-18-fiestas-locales-2027",
      titulo:
        "Anuncio de 12 de noviembre de 2026, por el que se da publicidad a la relación de fiestas de carácter local retribuidas y no recuperables para el año 2027 (BOP de Guadalajara nº 221, anuncio 3030)",
      fecha: "2026-11-18",
      url: "https://boletin.dguadalajara.es/boletin/index.php/buscar-k2-menu/1-anuncio/66655",
      urlDatos: "https://boletin.dguadalajara.es/boletin/pdf/pdf2026_3030.pdf",
    },
  ],
};

/**
 * Entidades (pedanías) de la relación, que no dice de qué municipio son. Municipio de cada una según el
 * Nomenclátor del INE (relación de unidades poblacionales a 1-1-2025, entidades singulares de la
 * provincia 19, https://www.ine.es/nomen2/), con el código de la unidad poblacional. Una fila que no casa
 * con un municipio del INE ni está aquí hace parar el importador.
 */
export const ENTIDADES: Record<string, { ine: string; municipio: string; unidad: string }> = {
  "Aldeanueva de Atienza": { ine: "19096", municipio: "Condemios de Arriba", unidad: "19096000100" },
  "Amayas": { ine: "19265", municipio: "Tartanedo", unidad: "19265000100" },
  "Anchuela del Campo": { ine: "19115", municipio: "Establés", unidad: "19115000100" },
  "Anchuela del Pedregal": { ine: "19190", municipio: "Molina de Aragón", unidad: "19190000100" },
  "Aragosa": { ine: "19168", municipio: "Mandayona", unidad: "19168000100" },
  "Balbacil": { ine: "19170", municipio: "Maranchón", unidad: "19170000100" },
  "Bujarrabal": { ine: "19257", municipio: "Sigüenza", unidad: "19257000700" },
  "Canales del Ducado": { ine: "19244", municipio: "Sacecorbo", unidad: "19244000100" },
  "Carrascosa de Henares": { ine: "19113", municipio: "Espinosa de Henares", unidad: "19113000100" },
  "Casasana": { ine: "19211", municipio: "Pareja", unidad: "19211000200" },
  "Cendejas del Padrastro": { ine: "19080", municipio: "Cendejas de Enmedio", unidad: "19080000200" },
  "Cereceda": { ine: "19211", municipio: "Pareja", unidad: "19211000300" },
  "Chera": { ine: "19227", municipio: "Prados Redondos", unidad: "19227000200" },
  "Cívica": { ine: "19053", municipio: "Brihuega", unidad: "19053000500" },
  "Clares": { ine: "19170", municipio: "Maranchón", unidad: "19170000200" },
  "Codes": { ine: "19170", municipio: "Maranchón", unidad: "19170000300" },
  "Concha": { ine: "19265", municipio: "Tartanedo", unidad: "19265000200" },
  "Córcoles": { ine: "19245", municipio: "Sacedón", unidad: "19245000200" },
  "Cubillejo de la Sierra": { ine: "19190", municipio: "Molina de Aragón", unidad: "19190000200" },
  "Cubillejo del Sitio": { ine: "19190", municipio: "Molina de Aragón", unidad: "19190000300" },
  "Gárgoles de Abajo": { ine: "19086", municipio: "Cifuentes", unidad: "19086000300" },
  "Gárgoles de Arriba": { ine: "19086", municipio: "Cifuentes", unidad: "19086000400" },
  "Gualda": { ine: "19086", municipio: "Cifuentes", unidad: "19086000500" },
  "Hinojosa": { ine: "19265", municipio: "Tartanedo", unidad: "19265000300" },
  "Labros": { ine: "19265", municipio: "Tartanedo", unidad: "19265000400" },
  "Otilla": { ine: "19277", municipio: "Torrecuadrada de Molina", unidad: "19277000100" },
  "Tabladillo": { ine: "19211", municipio: "Pareja", unidad: "19211000600" },
  "Tobillos": { ine: "19033", municipio: "Anquela del Ducado", unidad: "19033000200" },
  "Tordelpalo": { ine: "19190", municipio: "Molina de Aragón", unidad: "19190000600" },
  "Turmiel": { ine: "19170", municipio: "Maranchón", unidad: "19170000500" },
  "Val de San García": { ine: "19086", municipio: "Cifuentes", unidad: "19086001100" },
  "Valdepinillos": { ine: "19146", municipio: "La Huerce", unidad: "19146000300" },
  "Ventosa": { ine: "19099", municipio: "Corduente", unidad: "19099001100" },
  "Zarzuela de Galve": { ine: "19311", municipio: "Valverde de los Arroyos", unidad: "19311000200" },
};
const entidadPorClave = new Map(Object.entries(ENTIDADES).map(([n, e]) => [normalizar(n), { nombre: n, ...e }]));

// cabeceras y pies de página del BOP
const RUIDO = [/^BOP BOLETÍN OFICIAL DE LA PROVINCIA DE GUADALAJARA$/, /^B\.O\.P\. DE GUADALAJARA, N\.º \d+ fecha: /];
const FILA = /^([^\d]+?) (\d.*)$/;

export interface EntradaGuadalajara {
  /** Localidad (municipio o entidad) tal como la escribe el boletín. */
  nombre: string;
  fiestas: Fiesta[];
  texto: string;
}

export function parseGuadalajara(texto: string, year: number): EntradaGuadalajara[] {
  const lineas = texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  const titulo = lineas.findIndex((l) => /^Relación de Fiestas Locales de Guadalajara$/i.test(l));
  const ini = lineas.findIndex((l, i) => i > titulo && l === "Municipio Fiestas");
  const fin = lineas.findIndex((l, i) => i > ini && /^Sede electrónica:/.test(l));
  if (titulo < 0 || ini < 0 || fin < 0) throw new Error("Guadalajara: no se encuentra la relación de fiestas locales");
  if (!lineas.slice(0, ini).some((l) => l.includes(`PARA EL AÑO ${year}`))) throw new Error(`Guadalajara: el anuncio no es del año ${year}`);

  const out: EntradaGuadalajara[] = [];
  for (const l of lineas.slice(ini + 1, fin)) {
    if (!l || RUIDO.some((re) => re.test(l))) continue;
    const m = l.match(FILA);
    if (!m) throw new Error(`Guadalajara: línea de la relación que no se entiende: "${l}"`);
    // "15 mayo y 24 septiembre", "14 y 18 junio", "17 y 24 de mayo", "12 agosto"; cualquier otra forma lanza
    const fiestas = fechasDe(m[2]!, year).map((fecha) => ({ fecha, nombre: "Fiesta local" }));
    out.push({ nombre: m[1]!.trim(), fiestas, texto: l });
  }
  if (!out.length) throw new Error("Guadalajara: la relación está vacía");
  return out;
}

export async function importGuadalajara(db: Database, year: number) {
  const docs = DOCUMENTOS[year];
  if (!docs?.length) throw new Error(`Guadalajara: no hay documentos configurados para ${year}`);
  const documentos: DocumentoLeido[] = [];
  for (const doc of docs) {
    const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
    const entradas = parseGuadalajara(await textoDe(buf, "pdf"), year);
    registrarFuente(db, { id: doc.id, organismo: ORGANISMO, publicacion: "Boletín Oficial de la Provincia de Guadalajara", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true }, buf);
    documentos.push({ doc, entradas: entradas.map((e) => ({ ...e, de: null })) });
  }
  // El anexo mezcla pedanías con municipios sin decir de cuál son: tabla ENTIDADES (Nomenclátor del INE).
  const vistas = new Set<string>();
  const r = importarProvincia(db, {
    lector: "Guadalajara",
    ccaa: CCAA,
    provincia: PROVINCIA,
    year,
    documentos,
    entidad: (nombre) => {
      const ent = entidadPorClave.get(normalizar(nombre));
      if (ent) vistas.add(ent.nombre);
      return ent;
    },
  });
  const sinUsar = Object.keys(ENTIDADES).filter((n) => !vistas.has(n));
  if (sinUsar.length) r.avisos.push(`entidades de la tabla que no aparecen en ${year}: ${sinUsar.join(", ")}`);
  return r;
}
