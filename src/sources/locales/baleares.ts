// Fiestas locales de las Illes Balears: resolución anual de la Conselleria de Treball, Funció Pública i
// Diàleg Social (BOIB) con el calendario laboral general y local, más las correcciones de errores
// posteriores. Se lee la versión HTML del BOIB (en catalán), cuyo anexo trae una tabla por isla con tres
// columnas (municipio o núcleo, fecha, festividad) y una fila por fecha:
//   <strong>Alaró</strong>   29 de juny     Sant Pere           ← municipio (en negrita) con sus fechas
//                            16 d'agost     Sant Roc
//   <strong>Algaida</strong>                                   ← municipio con fiestas por núcleos
//   Algaida i Randa          16 de gener    Sant Honorat       ← núcleo (sin negrita)
//                            26 de juliol   Santa Anneta
// Las fechas de un núcleo valen solo para esa parte del municipio (FilaLocal.entidad), también cuando el
// núcleo se llama como el municipio ("Andratx" dentro de Andratx, junto a "Port d'Andratx" y "s'Arracó").
//
// Las correcciones ("on hi diu: … ha de dir, …") repiten la fila entera del municipio; se comprueba que lo
// que dicen que ponía coincide con el documento corregido y se sustituye la fila.
import type { Database } from "bun:sqlite";
import * as cheerio from "cheerio";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { normalizar } from "../../names.ts";
import { emparejador, fechaDe, insertarLocales, TablaRevisada, type Fiesta, type FilaLocal } from "./comun.ts";

const CCAA = "04";
const PROVINCIA = "07";
const ORGANISMO = "Govern de les Illes Balears, Conselleria de Treball, Funció Pública i Diàleg Social (Direcció General de Treball i Salut Laboral)";

export interface DocumentoBaleares {
  id: string;
  titulo: string;
  fecha: string;
  /** versión HTML de la disposición en el BOIB */
  url: string;
  pdf: string;
  /** resolución principal o corrección de errores */
  tipo: "principal" | "correccion";
}

/** Por año, en orden de publicación: resolución principal y correcciones. */
export const DOCUMENTOS: Record<number, DocumentoBaleares[]> = {
  2027: [
    {
      id: "BOIB-2026-122-1229309",
      titulo:
        "Resolució de la consellera de Treball, Funció Pública i Diàleg Social, per la qual es fa públic el calendari laboral general i local per a l'any 2027 en l'àmbit de les Illes Balears (BOIB núm. 122, edicte 9716)",
      fecha: "2026-09-29",
      url: "https://www.caib.es/eboibfront/ca/2026/12335/720377/resolucio-de-la-consellera-de-treball-funcio-publi",
      pdf: "https://www.caib.es/eboibfront/pdf/ca/2026/122/1229309",
      tipo: "principal",
    },
    {
      id: "BOIB-2026-142-1232329",
      titulo:
        "Resolució de la consellera de Treball, Funció Pública i Diàleg Social de correcció d'un error advertit en la Resolució de 25 de setembre de 2026, per la qual es fa públic el calendari laboral general i local per a l'any 2027 en l'àmbit de les Illes Balears (BOIB núm. 142, edicte 11225)",
      fecha: "2026-11-07",
      url: "https://www.caib.es/eboibfront/ca/2026/12356/721897/resolucio-de-la-consellera-de-treball-funcio-publi",
      pdf: "https://www.caib.es/eboibfront/pdf/ca/2026/142/1232329",
      tipo: "correccion",
    },
  ],
};

/**
 * Erratas de formato, por año: núcleos que el boletín pone en negrita (como un municipio) dentro del grupo
 * de su municipio. Si una deja de aparecer, se para: hay que revisarla.
 */
export const NUCLEOS_EN_NEGRITA: Record<number, string[]> = {
  2027: ["Santanyí"], // tras "Cala d'Or … s'Alqueria Blanca", dentro de Santanyí, en negrita y con fechas
};

export interface EntradaBaleares {
  municipio: string;
  /** núcleo o parroquia con fiestas propias; null = todo el municipio */
  nucleo: string | null;
  fiestas: Fiesta[];
  texto: string;
}

const FECHA = /^(\d{1,2}) (?:de |d['’])(\p{L}+)$/u;

function fiesta(fecha: string, nombre: string, year: number, fila: string): Fiesta {
  const m = fecha.match(FECHA);
  if (!m) throw new Error(`Baleares: fecha que no se entiende en "${fila}"`);
  return { fecha: fechaDe(year, m[1]!, m[2]!), nombre: nombre || "Fiesta local" };
}

/** Filas [nombre, fecha, festividad, negrita] de una tabla del BOIB. */
function filasDe($: cheerio.CheerioAPI, tabla: Parameters<cheerio.CheerioAPI>[0]) {
  return $(tabla)
    .find("tr")
    .toArray()
    .map((tr) => {
      const tds = $(tr).children("td").toArray();
      const textos = tds.map((td) => $(td).text().replace(/\s+/g, " ").trim());
      return { tds: textos, negrita: tds.length > 0 && $(tds[0]).find("strong, b").length > 0 };
    });
}

/** NUCLEOS_EN_NEGRITA del año como tabla revisada (anota los usados; `comprobar()` lanza si sobra alguno). */
export const negritasDe = (year: number) => TablaRevisada.conjunto(`Baleares ${year}: núcleos en negrita`, NUCLEOS_EN_NEGRITA[year] ?? []);

/**
 * Lee el anexo de fiestas locales (apartado "2. Festes d'àmbit local", una tabla por isla). `negritas`
 * anota los núcleos de NUCLEOS_EN_NEGRITA que se han usado.
 */
export function parseBaleares(html: string, year: number, negritas = negritasDe(year)): EntradaBaleares[] {
  const $ = cheerio.load(html);
  const inicio = $("p")
    .toArray()
    .find((p) => /^2\. Festes d.àmbit local$/.test($(p).text().replace(/\s+/g, " ").trim()));
  if (!inicio) throw new Error("Baleares: no se encuentra el apartado de fiestas locales");
  const tablas = $(inicio).nextAll("table").toArray();
  if (!tablas.length) throw new Error("Baleares: no hay tablas de fiestas locales");
  const out: EntradaBaleares[] = [];
  let grupo: string | null = null; // municipio con fiestas por núcleos
  let actual: EntradaBaleares | null = null;
  for (const tabla of tablas) {
    for (const { tds, negrita } of filasDe($, tabla)) {
      const fila = tds.join(" | ");
      if (tds.length === 1) {
        // municipio con núcleos, en una celda que ocupa toda la fila
        if (!negrita || !tds[0]) throw new Error(`Baleares: fila que no se entiende: "${fila}"`);
        grupo = tds[0];
        actual = null;
        continue;
      }
      if (tds.length !== 3) throw new Error(`Baleares: fila con ${tds.length} columnas: "${fila}"`);
      const [nombre, fecha, festividad] = tds as [string, string, string];
      if (!nombre) {
        // otra fecha de la fila anterior
        if (!actual || !fecha) throw new Error(`Baleares: fila que no se entiende: "${fila}"`);
        actual.fiestas.push(fiesta(fecha, festividad, year, fila));
        actual.texto += ` ${fecha} ${festividad}`.trimEnd();
        continue;
      }
      if (negrita && !fecha) {
        if (festividad) throw new Error(`Baleares: municipio sin fecha y con festividad: "${fila}"`);
        grupo = nombre;
        actual = null;
        continue;
      }
      let nucleo: string | null = null;
      if (!negrita) {
        if (!grupo) throw new Error(`Baleares: núcleo fuera de un municipio con núcleos: "${fila}"`);
        nucleo = nombre;
      } else if (grupo && nombre === grupo && negritas.has(nombre)) {
        nucleo = nombre;
      } else grupo = null;
      if (!fecha) throw new Error(`Baleares: ${nombre} sin fecha: "${fila}"`);
      actual = { municipio: nucleo ? grupo! : nombre, nucleo, fiestas: [fiesta(fecha, festividad, year, fila)], texto: `${nombre} ${fecha} ${festividad}`.trimEnd() };
      out.push(actual);
    }
  }
  for (const e of out) {
    const fechas = e.fiestas.map((f) => f.fecha);
    if (e.fiestas.length > 2 || new Set(fechas).size !== fechas.length) throw new Error(`Baleares: ${e.nucleo ?? e.municipio} trae ${fechas.join(", ")}`);
  }
  if (!out.length) throw new Error("Baleares: el anexo está vacío");
  return out;
}

export interface CorreccionBaleares {
  nombre: string;
  antes: Fiesta[];
  despues: Fiesta[];
  texto: string;
}

/** Lee una corrección de errores: tablas "on hi diu" / "ha de dir" de la versión catalana. */
export function parseCorreccionBaleares(html: string, year: number): CorreccionBaleares[] {
  const $ = cheerio.load(html);
  const ps = $("p").toArray();
  const titulo = (re: RegExp) => ps.filter((p) => re.test($(p).text().replace(/\s+/g, " ").trim()));
  const [diu] = titulo(/^En la versió catalana, on hi diu:$/);
  if (!diu) throw new Error("Baleares: la corrección no trae la versión catalana");
  const tablaDe = (p: unknown) => {
    const t = $(p as Parameters<cheerio.CheerioAPI>[0]).nextAll("table").first();
    if (!t.length) throw new Error("Baleares: corrección sin tabla");
    // filas: "nombre | fecha | festividad" y, debajo, " | fecha | festividad"
    const out: { nombre: string; fiestas: Fiesta[]; texto: string }[] = [];
    for (const { tds } of filasDe($, t[0]!)) {
      const fila = tds.join(" | ");
      if (tds.length !== 3) throw new Error(`Baleares: fila de corrección con ${tds.length} columnas: "${fila}"`);
      const [nombre, fecha, festividad] = tds as [string, string, string];
      if (nombre) out.push({ nombre, fiestas: [], texto: nombre });
      const e = out.at(-1);
      if (!e || !fecha) throw new Error(`Baleares: fila de corrección que no se entiende: "${fila}"`);
      e.fiestas.push(fiesta(fecha, festividad, year, fila));
      e.texto += ` ${fecha} ${festividad}`.trimEnd();
    }
    return out;
  };
  const antes = tablaDe(diu);
  // "ha de dir," que sigue a la tabla de "on hi diu" catalana
  const dir = $(diu).nextAll("p").toArray().find((p) => /^ha de dir,?$/.test($(p).text().replace(/\s+/g, " ").trim()));
  if (!dir) throw new Error("Baleares: corrección sin \"ha de dir\"");
  const despues = tablaDe(dir);
  if (antes.length !== despues.length || antes.some((a, i) => a.nombre !== despues[i]!.nombre))
    throw new Error("Baleares: la corrección no trae las mismas filas en \"on hi diu\" y \"ha de dir\"");
  return antes.map((a, i) => ({ nombre: a.nombre, antes: a.fiestas, despues: despues[i]!.fiestas, texto: `on hi diu: ${a.texto}; ha de dir: ${despues[i]!.texto}` }));
}

/** Aplica las correcciones a las entradas (en su sitio). Devuelve la descripción de cada sustitución. */
export function aplicarCorrecciones(entradas: EntradaBaleares[], correcciones: CorreccionBaleares[]): { entrada: EntradaBaleares; descripcion: string }[] {
  const igual = (a: Fiesta[], b: Fiesta[]) => JSON.stringify(a) === JSON.stringify(b);
  return correcciones.map((c) => {
    const es = entradas.filter((e) => normalizar(e.nucleo ?? e.municipio) === normalizar(c.nombre));
    if (es.length !== 1) throw new Error(`Baleares: la corrección de "${c.nombre}" casa con ${es.length} filas del anexo`);
    const e = es[0]!;
    if (!igual(e.fiestas, c.antes))
      throw new Error(`Baleares: la corrección dice que "${c.nombre}" tenía ${JSON.stringify(c.antes)} y el anexo trae ${JSON.stringify(e.fiestas)}`);
    const descripcion = `${c.nombre}: ${c.antes.map((f) => f.fecha).join(", ")} → ${c.despues.map((f) => f.fecha).join(", ")}`;
    e.fiestas = c.despues;
    e.texto = c.texto;
    return { entrada: e, descripcion };
  });
}

export async function importBaleares(db: Database, year: number) {
  const docs = DOCUMENTOS[year];
  if (!docs?.length || docs[0]!.tipo !== "principal") throw new Error(`Baleares: no hay resolución principal configurada para ${year}`);
  const fuente = (doc: DocumentoBaleares, buf: ArrayBuffer) =>
    registrarFuente(db, { id: doc.id, organismo: ORGANISMO, publicacion: "Butlletí Oficial de les Illes Balears", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.url, oficial: true }, buf);

  const [principal, ...correcciones] = docs;
  const buf = await fetchBytes(principal!.url);
  const negritas = negritasDe(year);
  const entradas = parseBaleares(new TextDecoder().decode(buf), year, negritas);
  negritas.comprobar();
  fuente(principal!, buf);
  // documento del que sale cada entrada
  const docDe = new Map<EntradaBaleares, DocumentoBaleares>(entradas.map((e) => [e, principal!]));
  const sustituciones: string[] = [];
  for (const doc of correcciones) {
    if (doc.tipo !== "correccion") throw new Error(`Baleares: ${doc.id} no es una corrección`);
    const b = await fetchBytes(doc.url);
    for (const { entrada, descripcion } of aplicarCorrecciones(entradas, parseCorreccionBaleares(new TextDecoder().decode(b), year))) {
      docDe.set(entrada, doc);
      sustituciones.push(`${descripcion} [${doc.id}]`);
    }
    fuente(doc, b);
  }

  const buscar = emparejador(db, CCAA, PROVINCIA);
  const nombreIne = new Map(
    db.query<{ ine_code: string; nombre: string }, [string]>("SELECT ine_code, nombre FROM municipios WHERE provincia_code = ? ORDER BY ine_code").all(PROVINCIA).map((m) => [m.ine_code, m.nombre]),
  );
  const porDoc = new Map<string, FilaLocal[]>(docs.map((d) => [d.id, []]));
  const conFechas = new Set<string>();
  const nombrados = new Set<string>();
  const entidades: string[] = [];
  const sinCasar: string[] = [];
  const avisos: string[] = [];
  const vistas = new Set<string>();
  for (const e of entradas) {
    let ine = buscar(e.municipio);
    if (!ine) {
      sinCasar.push(e.municipio);
      continue;
    }
    let entidad = e.nucleo;
    if (entidad) {
      // un núcleo que se llama exactamente como otro municipio del INE se toma como ese municipio
      const exacto = buscar(entidad, { soloExacto: true });
      if (exacto && exacto !== ine) {
        avisos.push(`"${entidad}" aparece bajo ${e.municipio}, pero es un municipio del INE (${exacto}): se toma como municipio`);
        ine = exacto;
        entidad = null;
      }
    }
    const clave = `${ine}/${entidad ?? ""}`;
    if (vistas.has(clave)) throw new Error(`Baleares: ${entidad ?? e.municipio} (${ine}) aparece dos veces`);
    vistas.add(clave);
    nombrados.add(ine);
    if (entidad) entidades.push(`${entidad} (${nombreIne.get(ine)}, ${ine})`);
    else conFechas.add(ine);
    if (e.fiestas.length < 2) avisos.push(`${entidad ?? e.municipio} (${ine}): solo ${e.fiestas.length} fecha en el boletín`);
    for (const f of e.fiestas) porDoc.get(docDe.get(e)!.id)!.push({ ine_code: ine, entidad, fecha: f.fecha, nombre: f.nombre, evidencia: e.texto });
  }
  if (sinCasar.length) throw new Error(`Baleares ${year}: municipios que no casan con el INE:\n  - ${sinCasar.join("\n  - ")}`);
  const soloNucleos = [...nombrados].filter((ine) => !conFechas.has(ine)).map((ine) => `${nombreIne.get(ine)} (${ine})`);
  if (soloNucleos.length) avisos.push(`sin fechas para todo el municipio, solo por núcleos: ${soloNucleos.join(", ")}`);

  let insertados = 0;
  for (const doc of docs) {
    const r = insertarLocales(db, { fuente: doc.id, year, ccaa: CCAA, filas: porDoc.get(doc.id)! });
    insertados += r.insertados;
    avisos.push(...r.avisos);
  }
  return {
    id: docs.map((d) => d.id).join(" + "),
    ids: docs.map((d) => d.id),
    municipios: conFechas.size,
    total: nombreIne.size,
    // del INE y sin fechas para todo el municipio: no están en el boletín o solo traen fechas por núcleos
    faltan: [...nombreIne].filter(([ine]) => !conFechas.has(ine)).map(([, nombre]) => nombre),
    soloNucleos,
    entidades,
    sustituciones,
    insertados,
    avisos,
    aproximados: buscar.aproximados,
  };
}
