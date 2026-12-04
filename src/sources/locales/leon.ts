// Fiestas locales de la provincia de León: resolución anual de la Oficina Territorial de Trabajo (Junta de
// Castilla y León) en el BOP de León. El anexo va municipio a municipio, con sus entidades debajo:
//   ARGANZA: 20 de enero, San Sebastián o Los Fabianes            ← municipio (en mayúsculas)
//       Campelo: 14 de junio, San Antonio                          ← entidad
//       Marne: 15 de junio, La octava del Hábeas y 5 de agosto, Nuestra Señora de las
//       Nieves                                                     ← continuación
//   CUADROS: 16 de septiembre, San Cipriano
//       Cabanillas: 3 de mayo, La Cruz
//   Para todo el municipio: 5 de octubre, San Froilán              ← para el municipio y todas sus entidades
//   LEÓN: Para todo el Municipio: 24 de junio, San Juan y 5 de octubre, San Froilán
// Las fechas de la línea del municipio son las del municipio; las de una entidad, las suyas; las "para todo
// el municipio" se suman a unas y otras.
//
// El PDF no tiene texto legible (fuentes sin tabla de caracteres): se lee por OCR (src/ocr.ts), línea a
// línea según el propio PDF, y además página a página por separado para contrastar las fechas (`ocrDudoso`).
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { ocrFilas, ocrPaginas } from "../../ocr.ts";
import { enMayusculas, fechaDe, TablaRevisada, type Fiesta } from "./comun.ts";
import { importarProvincia, type DocumentoLeido, type EntradaProvincial } from "./provincial.ts";

const CCAA = "07";
const PROVINCIA = "24";
const ORGANISMO = "Junta de Castilla y León, Delegación Territorial de León (Oficina Territorial de Trabajo)";

export interface DocumentoLeon {
  id: string;
  titulo: string;
  fecha: string;
  url: string;
  urlDatos: string;
  /** páginas del anexo dentro del boletín */
  paginas: number[];
}

export const DOCUMENTOS: Record<number, DocumentoLeon> = {
  2027: {
    id: "BOP-Leon-2026-07-31-fiestas-locales-2027",
    titulo:
      "Resolución de 20 de julio de 2026, de la Oficina Territorial de Trabajo de León, por la que se fijan las Fiestas Locales de los distintos Municipios de la Provincia de León para el año 2027 (BOP de León nº 144, CVE BOP-LE-2026-144033)",
    fecha: "2026-07-31",
    url: "https://bop.dipuleon.es/publica/consulta-de-bops/buscador/BOP-31-07-2026/",
    urlDatos: "https://bop.dipuleon.es/export/sites/bop/.galleries/Documentos-BOPs-en-PDF/bop-31_07_2026-2d9196df-8c0f-11f1-a9e8-dd38f9a6a5be-1785473207980.pdf",
    paginas: [57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71],
  },
};

/**
 * Líneas corregidas a mano, comprobadas sobre la imagen del boletín: línea tal como sale del OCR → línea
 * correcta. Son lecturas erróneas del OCR o erratas del propio boletín. Si alguna deja de salir (otra versión
 * de tesseract, otro boletín), se para y hay que revisarlas.
 */
export const CORRECCIONES: Record<number, [string, string][]> = {
  2027: [
    // OCR: el boletín dice "22 de enero"
    ["PAJARES DE LOS OTEROS: 2? de enero, San Vicente", "PAJARES DE LOS OTEROS: 22 de enero, San Vicente"],
    // OCR: el boletín dice "8ª del Corpus Christi" (volada)
    ["VALDEPOLO: 15 de mayo, San Isidro Labrador y 4 de junio, 8* del Corpus Christi", "VALDEPOLO: 15 de mayo, San Isidro Labrador y 4 de junio, 8ª del Corpus Christi"],
    // errata del boletín: "5 y 6 de de abril"
    ["SAN JUSTO DE LA VEGA: 5 y 6 de de abril", "SAN JUSTO DE LA VEGA: 5 y 6 de abril"],
    // el boletín da la regla, no la fecha: el primer domingo de octubre de 2027 es el día 3; el lunes, el 4
    [
      "SANTA MARÍA DEL MONTE DE CEA: primer lunes después del primer domingo de octubre",
      "SANTA MARÍA DEL MONTE DE CEA: 4 de octubre, primer lunes después del primer domingo de octubre",
    ],
  ],
};

/** Zona del texto en la página, en puntos del PDF: sin cabecera, pie ni el margen derecho (CVE en vertical). */
const COLUMNA = { x0: 75, x1: 545 };
const BANDA: [number, number] = [70, 760];

const MES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre";
/** "24 de junio", "27 y 28 de mayo" */
const FECHA = new RegExp(`(\\d{1,2})(?:\\s*y\\s*(\\d{1,2}))?\\s+de\\s+(${MES})\\b`, "giu");
const PARA_TODO = /^para todo d?el municipio$/i; // "Para todo del Municipio" en Oseja de Sajambre
/** "Nombre: resto" al principio de línea: empieza una entrada (las continuaciones no llevan "Nombre:") */
const ETIQUETA = /^([\p{L}(][^:\d]*?)\s*:\s*(.*)$/u;

/** "15 de mayo, San Isidro y 17 de mayo, Lunes de Pentecostés y La Virgen del Árbol" → fechas con su nombre. */
export function fiestasDe(texto: string, year: number): Fiesta[] {
  // "16 de agosto, San Roque. Se traslada al 17 de agosto": la fiesta es el 17
  texto = texto.replace(
    new RegExp(`(\\d{1,2}) de (${MES})([^.()]*?)\\.\\s*Se traslada al (?:día )?(\\d{1,2}) de (${MES})`, "giu"),
    "$4 de $5$3 (se traslada del $1 de $2)",
  );
  // lo que va entre paréntesis ("(por traslado del 17 de enero)") no son fechas de la fiesta
  const sinParentesis = texto.replace(/\([^)]*\)/g, (p) => " ".repeat(p.length));
  const ms = [...sinParentesis.matchAll(FECHA)];
  const out: Fiesta[] = [];
  ms.forEach((m, i) => {
    const fin = i + 1 < ms.length ? ms[i + 1]!.index : texto.length;
    const nombre = texto
      .slice(m.index + m[0].length, fin)
      .replace(/^\s*[,.]?\s*/, "")
      .replace(/\s*(\by\b|,|\.)?\s*$/, "")
      .trim();
    for (const dia of [m[1]!, m[2]].filter((d): d is string => !!d)) out.push({ fecha: fechaDe(year, dia, m[3]!.toLowerCase()), nombre: nombre || "Fiesta local" });
  });
  // una cifra fuera de las fechas reconocidas: el OCR ha leído mal una fecha ("2? de enero")
  const resto = ms.reduce((s, m) => s.slice(0, m.index) + " ".repeat(m[0].length) + s.slice(m.index + m[0].length), sinParentesis);
  if (/\d/.test(resto.replace(/\d+[ªº]/g, ""))) throw new Error(`León: cifras que no son una fecha en "${texto}"`);
  if (!out.length) throw new Error(`León: sin fechas en "${texto}"`);
  return out;
}

export interface MunicipioLeon {
  nombre: string;
  fiestas: Fiesta[];
  /** "Para todo el municipio": del municipio y de todas sus entidades */
  paraTodo: Fiesta[];
  entidades: { nombre: string; fiestas: Fiesta[]; texto: string }[];
  texto: string;
}

/** Líneas del anexo (una por línea del PDF) → municipios con sus entidades. */
export function parseLeon(lineas: string[], year: number, correcciones: TablaRevisada<string> = new TablaRevisada("León: correcciones")): MunicipioLeon[] {
  const ls = lineas.map((l) => l.replace(/\s+/g, " ").trim()).map((l) => correcciones.get(l) ?? l);
  const ini = ls.findIndex((l) => /^CALENDARIO DE FIESTAS LOCALES PARA EL AÑO (\d{4})$/i.test(l));
  if (ini < 0) throw new Error("León: no se encuentra el título del anexo");
  if (!ls[ini]!.endsWith(String(year))) throw new Error(`León: el anexo es de otro año: "${ls[ini]}"`);

  // entradas "Nombre: resto", con sus continuaciones
  const entradas: { etiqueta: string; texto: string }[] = [];
  for (const l of ls.slice(ini + 1)) {
    if (!/[\p{L}\d]/u.test(l)) continue; // separadores entre municipios: el OCR los lee como "- - -"
    const m = l.match(ETIQUETA);
    if (m) entradas.push({ etiqueta: m[1]!, texto: m[2]! });
    else if (entradas.length) entradas[entradas.length - 1]!.texto += ` ${l}`;
    else throw new Error(`León: línea antes del primer municipio: "${l}"`);
  }

  const out: MunicipioLeon[] = [];
  for (const { etiqueta, texto } of entradas) {
    const actual = out.at(-1);
    const completo = `${etiqueta}: ${texto}`;
    if (PARA_TODO.test(etiqueta)) {
      if (!actual) throw new Error(`León: "${completo}" sin municipio`);
      actual.paraTodo.push(...fiestasDe(texto, year));
      actual.texto += ` / ${completo}`;
    } else if (enMayusculas(etiqueta)) {
      const pt = texto.match(/^para todo d?el municipio\s*:\s*(.*)$/i);
      out.push({ nombre: etiqueta, fiestas: pt ? [] : fiestasDe(texto, year), paraTodo: pt ? fiestasDe(pt[1]!, year) : [], entidades: [], texto: completo });
    } else {
      if (!actual) throw new Error(`León: entidad "${etiqueta}" sin municipio`);
      actual.entidades.push({ nombre: etiqueta, fiestas: fiestasDe(texto, year), texto: completo });
    }
  }
  if (!out.length) throw new Error("León: el anexo está vacío");
  return out;
}

/** Une fechas sin repetir, en orden; más de dos fiestas locales no puede ser. */
function unir(quien: string, ...grupos: Fiesta[][]): Fiesta[] {
  const porFecha = new Map<string, Fiesta>();
  for (const f of grupos.flat()) if (!porFecha.has(f.fecha)) porFecha.set(f.fecha, f);
  const fs = [...porFecha.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (fs.length > 2) throw new Error(`León: ${quien} tiene ${fs.length} fechas: ${fs.map((f) => f.fecha).join(", ")}`);
  return fs;
}

/** Municipios y entidades como entradas de `importarProvincia`. */
export function entradasLeon(municipios: MunicipioLeon[]): EntradaProvincial[] {
  return municipios.flatMap((m) => [
    { nombre: m.nombre, de: null, fiestas: unir(m.nombre, m.fiestas, m.paraTodo), texto: `[OCR] ${m.texto}` },
    ...m.entidades.map((e) => ({ nombre: e.nombre, de: m.nombre, fiestas: unir(`${e.nombre} (${m.nombre})`, e.fiestas, m.paraTodo), texto: `[OCR] ${m.nombre} · ${e.texto}` })),
  ]);
}

/**
 * Contraste con la segunda lectura (página entera, leída con el mismo parser): fechas distintas para el mismo
 * municipio o entidad. `confirmadas`: entradas con las mismas fechas en las dos lecturas.
 */
export function contrastar(principal: EntradaProvincial[], segunda: EntradaProvincial[]): { confirmadas: number; dudosas: string[] } {
  const clave = (e: EntradaProvincial) => `${e.de ?? ""}|${e.nombre}`.normalize("NFD").replace(/[^A-Z|]/gi, "").toUpperCase();
  const otras = new Map(segunda.map((e) => [clave(e), e]));
  let confirmadas = 0;
  const dudosas: string[] = [];
  for (const e of principal) {
    const o = otras.get(clave(e));
    if (!o) continue;
    const [a, b] = [e.fiestas.map((f) => f.fecha).join(), o.fiestas.map((f) => f.fecha).join()];
    if (a === b) confirmadas++;
    else dudosas.push(`${e.texto} → ${a} (segunda lectura: ${b})`);
  }
  return { confirmadas, dudosas };
}

/** Segunda lectura, tolerante: una línea que no se entienda deja sin contrastar solo su municipio. */
function segundaLectura(texto: string, year: number): EntradaProvincial[] {
  const lineas = texto.split("\n");
  try {
    return entradasLeon(parseLeon(lineas, year));
  } catch {
    // se reintenta municipio a municipio
    const ini = lineas.findIndex((l) => /CALENDARIO DE FIESTAS LOCALES/i.test(l));
    const bloques: string[][] = [];
    for (const l of lineas.slice(ini + 1)) {
      const m = l.trim().match(ETIQUETA);
      if (m && enMayusculas(m[1]!)) bloques.push([l]);
      else bloques.at(-1)?.push(l);
    }
    return bloques.flatMap((b) => {
      try {
        return entradasLeon(parseLeon([`CALENDARIO DE FIESTAS LOCALES PARA EL AÑO ${year}`, ...b], year));
      } catch {
        return [];
      }
    });
  }
}

export async function importLeon(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`León: no hay documento configurado para ${year}`);
  const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
  const filas = await ocrFilas(buf, { paginas: doc.paginas, banda: BANDA, columnas: [COLUMNA], filas: "pdf" });
  const correcciones = new TablaRevisada<string>("León: correcciones configuradas", CORRECCIONES[year] ?? []);
  const entradas = entradasLeon(parseLeon(filas.map((f) => f.celdas[0]!), year, correcciones));
  correcciones.comprobar();

  const paginas = await ocrPaginas(buf, { paginas: doc.paginas, zona: { ...COLUMNA, y0: BANDA[0], y1: BANDA[1] }, psm: 6 });
  const contraste = contrastar(entradas, segundaLectura(paginas.join("\n"), year));

  registrarFuente(db, { id: doc.id, organismo: ORGANISMO, publicacion: "Boletín Oficial de la Provincia de León", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true }, buf);
  const r = importarProvincia(db, { lector: "León", ccaa: CCAA, provincia: PROVINCIA, year, documentos: [{ doc, entradas }] satisfies DocumentoLeido[] });
  return {
    ...r,
    ocrDudoso: contraste.dudosas,
    ocrContraste: [`${doc.id}: ${contraste.confirmadas} de ${entradas.length} entradas con las mismas fechas en la segunda lectura`],
  };
}
