// Fiestas locales de la provincia de Burgos: resolución anual de la Oficina Territorial de Trabajo (Junta de
// Castilla y León) en el BOP de Burgos, más las resoluciones complementarias con los municipios que
// comunicaron tarde.
//
// El anexo es una tabla "ENTIDAD LOCAL | FECHA | FESTIVIDAD", una fila por fecha:
//   BAÑUELOS DE BUREBA | 26/08/2027 | FIESTA LOCAL
//   CASTRILLO DE MURCIA (SASAMÓN) | 27/05/2027 | CORPUS CRISTI      ← entidad, con su municipio entre paréntesis
// El PDF no tiene texto legible (fuentes sin tabla de caracteres) y la complementaria es una imagen: se lee
// por OCR (src/ocr.ts). La principal, celda a celda siguiendo la rejilla de la tabla; además se lee cada
// página entera por separado y se contrastan las fechas de las dos lecturas (`ocrDudoso`).
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { ocrFilas, ocrPaginas } from "../../ocr.ts";
import { capitalizar, emparejador, TablaRevisada, type Emparejador } from "./comun.ts";
import { importarProvincia, type DocumentoLeido, type EntradaProvincial, type OpcionesUbicar, type TipoDocumento } from "./provincial.ts";

const CCAA = "07";
const PROVINCIA = "09";
const ORGANISMO = "Junta de Castilla y León, Delegación Territorial de Burgos (Oficina Territorial de Trabajo)";

export interface DocumentoBurgos {
  id: string;
  tipo?: TipoDocumento;
  titulo: string;
  fecha: string;
  url: string;
  urlDatos: string;
  /** páginas del anexo dentro del PDF */
  paginas: number[];
  /** "tabla": texto del PDF, celda a celda; "imagen": el anexo es una imagen, página entera */
  lectura: "tabla" | "imagen";
}

export const DOCUMENTOS: Record<number, DocumentoBurgos[]> = {
  2027: [
    {
      id: "BOP-Burgos-2026-08-04-fiestas-locales-2027",
      titulo:
        "Resolución de 21 de julio de 2026, de la Oficina Territorial de Trabajo de Burgos, sobre calendario de fiestas locales, retribuidas y no recuperables, para el año 2027 (BOP de Burgos nº 145, BOPBUR-2026-03251)",
      fecha: "2026-08-04",
      url: "https://bopbur.diputaciondeburgos.es/bopbur-2026-145",
      urlDatos: "https://bopbur.diputaciondeburgos.es/sites/default/files/private/publicado/bopbur-2026-145/bopbur-2026-145-anuncio-202603251.pdf",
      paginas: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      lectura: "tabla",
    },
    {
      id: "BOP-Burgos-2026-10-23-fiestas-locales-2027",
      tipo: "ampliacion",
      titulo:
        "Resolución de 13 de octubre de 2026, de la Oficina Territorial de Trabajo de Burgos, sobre calendario de fiestas locales, retribuidas y no recuperables, para el año 2027, complementaria a la publicada el 4 de agosto de 2026 (BOP de Burgos nº 202, BOPBUR-2026-04503)",
      fecha: "2026-10-23",
      url: "https://bopbur.diputaciondeburgos.es/bopbur-2026-202",
      urlDatos: "https://bopbur.diputaciondeburgos.es/sites/default/files/private/publicado/bopbur-2026-202/bopbur-2026-202-anuncio-202604503.pdf",
      paginas: [2],
      lectura: "imagen",
    },
  ],
};

/**
 * Erratas del boletín (comprobadas a mano sobre el PDF): "NOMBRE|fecha tal cual" → fecha ISO corregida. Si
 * alguna deja de aparecer, se para.
 */
export const ERRATAS: Record<number, [string, string][]> = {
  // el anexo de 2027 da "11/06/2026" a Hontoria de Valdearados (su otra fecha es 20/01/2027)
  2027: [["HONTORIA DE VALDEARADOS|11/06/2026", "2027-06-11"]],
};

/**
 * Nombres mal escritos en el boletín (comprobados a mano sobre el PDF) → como lo escribe en las demás filas,
 * para que las dos fechas de una entidad vayan juntas. Si alguno deja de aparecer, se para.
 */
export const NOMBRES: Record<number, [string, string][]> = {
  2027: [
    ["CILLAPERALTA", "CILLAPERLATA"], // "CILLAPERLATA 14/09/2027" y "CILLAPERALTA 24/09/2027"
    ["IGLESAS", "IGLESIAS"], // "IGLESIAS 15/05/2027" e "IGLESAS 11/11/2027"
  ],
};

/** Columnas de la tabla del anexo, en puntos del PDF (dentro de los bordes de cada celda). */
const COLUMNAS = [{ x0: 102, x1: 276 }, { x0: 279, x1: 332, permitidos: "0123456789/" }, { x0: 335, x1: 492 }];
const BANDA: [number, number] = [60, 705];

export interface FilaBurgos {
  nombre: string;
  /** fecha ISO */
  fecha: string;
  festividad: string;
  texto: string;
}

const FECHA = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const CABECERA = /^ENTIDAD LOCAL$/i;

/** Limpia un nombre leído por OCR: en los nombres no hay cifras (un "0" es una "O") ni espacios en los paréntesis. */
export function limpiarNombre(s: string): string {
  return s.replace(/0/g, "O").replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim();
}

function fila(nombre: string, fecha: string, festividad: string, year: number, erratas: TablaRevisada<string>): FilaBurgos {
  const n = limpiarNombre(nombre);
  const texto = `${n} | ${fecha} | ${festividad}`.trim();
  const m = fecha.match(FECHA);
  if (!m) throw new Error(`Burgos: fecha que no se entiende en "${texto}"`);
  let iso = `${m[3]}-${m[2]}-${m[1]}`;
  if (Number(m[3]) !== year) {
    const c = erratas.get(`${n}|${fecha}`);
    if (!c) throw new Error(`Burgos: fecha de otro año en "${texto}" (si es una errata del boletín, añadirla a ERRATAS)`);
    iso = c;
  }
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) throw new Error(`Burgos: fecha imposible en "${texto}"`);
  return { nombre: n, fecha: iso, festividad: festividad.trim(), texto };
}

/** Filas del anexo leídas celda a celda (`ocrFilas`): [entidad, fecha, festividad]. */
export function filasDeCeldas(celdas: string[][], year: number, erratas: TablaRevisada<string>): FilaBurgos[] {
  const out: FilaBurgos[] = [];
  for (const [nombre = "", fecha = "", festividad = ""] of celdas) {
    if (CABECERA.test(nombre)) continue;
    if (!nombre || !fecha) throw new Error(`Burgos: fila del anexo incompleta: "${nombre} | ${fecha} | ${festividad}"`);
    out.push(fila(nombre, fecha, festividad, year, erratas));
  }
  if (!out.length) throw new Error("Burgos: el anexo está vacío");
  return out;
}

const LINEA = /^(.+?)\s+(\d{2})\s?\/\s?(\d{2})\s?\/\s?(\d{4})\s*\|?\s*(.*)$/;

/**
 * Filas del anexo en el texto de una página entera. Las líneas sin fecha (cabeceras, pies, ruido del OCR) se
 * saltan; por eso esta lectura no garantiza que estén todas las filas y solo se usa para la complementaria
 * (que es una imagen) y para contrastar.
 */
export function filasDeTexto(texto: string, year: number, erratas: TablaRevisada<string>, o: { tolerante?: boolean } = {}): FilaBurgos[] {
  const out: FilaBurgos[] = [];
  for (const l of texto.split("\n")) {
    const m = l.replace(/\s+/g, " ").trim().match(LINEA);
    if (!m) continue;
    try {
      out.push(fila(m[1]!, `${m[2]}/${m[3]}/${m[4]}`, m[5]!, year, erratas));
    } catch (e) {
      if (!o.tolerante) throw e; // segunda lectura: una línea mal leída solo deja esa fila sin contrastar
    }
  }
  return out;
}

/** Une las filas de cada entidad (una por fecha) en una entrada. */
export function agrupar(filas: FilaBurgos[], nombres = new TablaRevisada<string>("Burgos: nombres corregidos")): EntradaProvincial[] {
  const porNombre = new Map<string, FilaBurgos[]>();
  for (const f of filas) {
    const n = nombres.get(f.nombre) ?? f.nombre;
    porNombre.set(n, [...(porNombre.get(n) ?? []), f]);
  }
  return [...porNombre].map(([nombre, fs]) => {
    const fechas = fs.map((f) => f.fecha);
    if (new Set(fechas).size !== fechas.length) throw new Error(`Burgos: ${nombre} tiene una fecha repetida`);
    if (fs.length > 2) throw new Error(`Burgos: ${nombre} tiene ${fs.length} fechas`);
    return {
      nombre,
      de: null,
      fiestas: fs
        .sort((a, b) => a.fecha.localeCompare(b.fecha))
        .map((f) => ({ fecha: f.fecha, nombre: !f.festividad || /^FIESTA LOCAL$/i.test(f.festividad) ? "Fiesta local" : capitalizar(f.festividad) })),
      texto: `[OCR] ${fs.map((f) => f.texto).join(" / ")}`,
    };
  });
}

/** "CASTRILLO DE MURCIA (SASAMÓN)": entidad de Sasamón. Un artículo entre paréntesis ("AUSINES (LOS)") no lo es. */
export function entidadConMunicipio(buscar: Emparejador, nombre: string) {
  const m = nombre.match(/^(.+?)\s*\(([^)]+)\)$/);
  if (!m || /^(el|la|los|las)$/i.test(m[2]!.trim())) return undefined;
  const ine = buscar(m[2]!);
  return ine ? { ine, nombre: capitalizar(m[1]!) } : undefined;
}

/**
 * Contraste de la lectura principal con la segunda (página entera). La segunda se salta filas, así que solo
 * cuenta una entidad cuando trae al menos tantas fechas como la principal: si entonces no coinciden, es una
 * duda del OCR (`dudosas`). `confirmadas`: filas de la principal que la segunda lee igual.
 */
export function contrastar(principal: FilaBurgos[], segunda: FilaBurgos[]): { confirmadas: number; dudosas: string[] } {
  const clave = (s: string) => s.normalize("NFD").replace(/[^A-Z]/gi, "").toUpperCase();
  const agrupa = (fs: FilaBurgos[]) => {
    const m = new Map<string, FilaBurgos[]>();
    for (const f of fs) m.set(clave(f.nombre), [...(m.get(clave(f.nombre)) ?? []), f]);
    return m;
  };
  const otras = agrupa(segunda);
  let confirmadas = 0;
  const dudosas: string[] = [];
  for (const [k, fs] of agrupa(principal)) {
    const o = otras.get(k) ?? [];
    const fechas = new Set(o.map((f) => f.fecha));
    confirmadas += fs.filter((f) => fechas.has(f.fecha)).length;
    if (o.length >= fs.length && fs.some((f) => !fechas.has(f.fecha)))
      dudosas.push(`${fs.map((f) => f.texto).join(" / ")} (segunda lectura: ${o.map((f) => f.fecha).join(", ")})`);
  }
  return { confirmadas, dudosas };
}

export async function importBurgos(db: Database, year: number) {
  const docs = DOCUMENTOS[year];
  if (!docs?.length) throw new Error(`Burgos: no hay documentos configurados para ${year}`);
  const erratas = new TablaRevisada<string>("Burgos: erratas configuradas", ERRATAS[year] ?? []);
  const nombres = new TablaRevisada<string>("Burgos: nombres corregidos", NOMBRES[year] ?? []);
  const buscar = emparejador(db, CCAA, PROVINCIA);
  const documentos: DocumentoLeido[] = [];
  const ocrDudoso: string[] = [];
  const ocrContraste: string[] = [];
  for (const doc of docs) {
    const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
    let filas: FilaBurgos[];
    if (doc.lectura === "tabla") {
      const celdas = await ocrFilas(buf, { paginas: doc.paginas, banda: BANDA, columnas: COLUMNAS, filas: "rejilla" });
      filas = filasDeCeldas(
        celdas.map((c) => c.celdas),
        year,
        erratas,
      );
      const segunda = filasDeTexto((await ocrPaginas(buf, { paginas: doc.paginas, psm: 4, dpi: 450 })).join("\n"), year, erratas, { tolerante: true });
      const c = contrastar(filas, segunda);
      ocrDudoso.push(...c.dudosas);
      ocrContraste.push(`${doc.id}: ${c.confirmadas} de ${filas.length} filas leídas igual en la segunda lectura`);
    } else {
      filas = filasDeTexto((await ocrPaginas(buf, { paginas: doc.paginas, psm: 4, dpi: 300 })).join("\n"), year, erratas);
      if (!filas.length) throw new Error(`Burgos: ${doc.id}: el OCR no encuentra filas en el anexo`);
    }
    registrarFuente(db, { id: doc.id, organismo: ORGANISMO, publicacion: "Boletín Oficial de la Provincia de Burgos", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true }, buf);
    documentos.push({ doc, entradas: agrupar(filas, nombres) });
  }
  erratas.comprobar();
  nombres.comprobar();
  const opciones: OpcionesUbicar = { entidad: (n) => entidadConMunicipio(buscar, n), nombreEntidad: capitalizar };
  const r = importarProvincia(db, { lector: "Burgos", ccaa: CCAA, provincia: PROVINCIA, year, documentos, ...opciones });
  return { ...r, aproximados: [...r.aproximados, ...buscar.aproximados], ocrDudoso, ocrContraste };
}
