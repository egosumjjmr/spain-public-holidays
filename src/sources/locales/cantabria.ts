// Fiestas locales de Cantabria: resolución anual de la Dirección General de Trabajo, Economía Social y
// Empleo Autónomo (BOC), con el calendario de fiestas nacionales, autonómicas y locales. El anexo trae la
// tabla "FIESTAS LOCALES" con cuatro columnas y dos líneas por ayuntamiento:
//   AYUNTAMIENTO        FESTIVIDAD               DÍA   MES
//   AMPUERO             NATIVIDAD DE NTRA SRA,   08    SEPTEIMBRE
//                       VIRGEN NIÑA DE AMPUERO
//                       SAN MATEO                21    SEPTIEMBRE
// En el texto plano del PDF cada columna sale por separado ("SANTANDER VIRGEN DEL MAR SANTOS MARTIRES
// EMETERIO Y CELEDONIO 17 30 MAYO AGOSTO") y no se sabe dónde acaba cada festividad. Por eso la tabla se
// reconstruye con las posiciones del PDF (`tablaCantabria`), como en avila.ts: cada día abre una fiesta (su
// mes está a la misma altura); una línea de AYUNTAMIENTO a la altura de un día abre un ayuntamiento; las
// demás líneas van con la fiesta o el ayuntamiento que tienen encima.
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { lineas, trozosPorPagina, type Trozo } from "./pdf-tabla.ts";
import { capitalizar, emparejador, fechaDe, insertarLocales, TablaRevisada, type Fiesta, type FilaLocal } from "./comun.ts";

const CCAA = "06";
const PROVINCIA = "39";

export const DOCUMENTOS: Record<number, { id: string; titulo: string; fecha: string; url: string }> = {
  2027: {
    id: "BOC-Cantabria-2026-11-20-fiestas-2027",
    titulo:
      "Resolución por la que se dispone la publicación del calendario de fiestas nacionales, autonómicas y locales en el ámbito de la Comunidad Autónoma de Cantabria para el año 2027 (BOC nº 224, CVE-2026-9104)",
    fecha: "2026-11-20",
    // el BOC devuelve el PDF del anuncio al buscar por CVE
    url: "https://boc.cantabria.es/boces/boletines.do?cve=CVE-2026-9104&boton=Buscar",
  },
};

/**
 * Erratas del boletín, por año: texto de la celda tal cual → texto corregido. Si una deja de aparecer
 * (corrección, otro documento), se para: hay que revisarla.
 */
export const ERRATAS: Record<number, Record<string, string>> = {
  2027: {
    SEPTEIMBRE: "SEPTIEMBRE", // Ampuero, Escalante, Lamasón
    SSEPTIEMBRE: "SEPTIEMBRE", // Udías
  },
};

/** Ayuntamientos con nombre abreviado en el boletín → nombre del INE. */
export const ALIAS: Record<string, string> = {
  "HDAD. CAMPOO DE SUSO": "Hermandad de Campoo de Suso",
};

// ── Reconstrucción de la tabla con las posiciones del PDF ───────────────────
/**
 * Tabla de fiestas locales como texto, un ayuntamiento por línea:
 * "AYUNTAMIENTO\tDÍA\tMES\tFESTIVIDAD\tDÍA\tMES\tFESTIVIDAD" (tantas ternas como fiestas).
 */
export async function tablaCantabria(buf: ArrayBuffer): Promise<string> {
  const filas: string[] = [];
  for (const [i, trozos] of (await trozosPorPagina(buf)).entries()) {
    const p = i + 1;
    const cab = trozos.find((t) => t.str.trim() === "AYUNTAMIENTO");
    if (!cab) continue; // páginas sin la tabla de fiestas locales
    const enCab = (s: string) => trozos.find((t) => t.str.trim() === s && Math.abs(t.y - cab.y) < 2);
    const cabFest = enCab("FESTIVIDAD");
    const cabDia = enCab("DÍA");
    const cabMes = enCab("MES");
    if (!cabFest || !cabDia || !cabMes) throw new Error(`Cantabria: cabecera de la tabla incompleta en la página ${p}`);
    // cuerpo: bajo la cabecera, entre la columna AYUNTAMIENTO y la de MES (fuera quedan el pie y el CVE)
    const cuerpo = trozos.filter((t) => t.y < cab.y - 2 && t.y > 60 && t.x > cab.x - 50 && t.x < cabMes.x + 100);
    const izq = cuerpo.filter((t) => t.x < cabDia.x - 10);
    const dias = lineas(cuerpo.filter((t) => t.x >= cabDia.x - 10 && t.x < cabMes.x - 25));
    const meses = lineas(cuerpo.filter((t) => t.x >= cabMes.x - 25));
    // FESTIVIDAD: columna alineada a la izquierda, a la derecha del título AYUNTAMIENTO
    const xFest = Math.min(...izq.filter((t) => t.x > cab.x + cab.ancho).map((t) => t.x));
    if (!Number.isFinite(xFest) || xFest > cabFest.x) throw new Error(`Cantabria: no se encuentra la columna FESTIVIDAD en la página ${p}`);
    const ayto = lineas(izq.filter((t) => t.x < xFest - 1));
    const fest = lineas(izq.filter((t) => t.x >= xFest - 1));
    for (const l of fest) if (Math.abs(l.x - xFest) > 1) throw new Error(`Cantabria: línea de FESTIVIDAD fuera de columna en la página ${p}: "${l.texto}"`);

    // Filas de la tabla: el PDF dibuja cada fila celda a celda (AYUNTAMIENTO, FESTIVIDAD, DÍA, MES), así que
    // un trozo de la columna AYUNTAMIENTO que sigue a uno de otra columna abre fila. Por la altura no se
    // distingue: "BARCENA DE PIE DE / CONCHA" ocupa las mismas dos líneas que sus dos fiestas.
    const fila = new Map<Trozo, number>();
    let n = -1;
    let anteriorEnAyto = false;
    for (const t of cuerpo) {
      const enAyto = t.x < xFest - 1;
      if (enAyto && !anteriorEnAyto) n++;
      if (n < 0) throw new Error(`Cantabria: texto antes del primer ayuntamiento en la página ${p}: "${t.str}"`);
      fila.set(t, n);
      anteriorEnAyto = enAyto;
    }
    const deFila = (ls: { y: number; texto: string }[], cols: Trozo[], i: number) =>
      ls.filter((l) => cols.some((t) => fila.get(t) === i && Math.abs(t.y - l.y) < 2));
    for (let i = 0; i <= n; i++) {
      const enFila = (ls: { y: number; texto: string }[], cols: Trozo[]) => deFila(ls, cols, i);
      const nombre = enFila(ayto, izq.filter((t) => t.x < xFest - 1));
      const ds = enFila(dias, cuerpo);
      const ms = enFila(meses, cuerpo);
      const fs = enFila(fest, izq.filter((t) => t.x >= xFest - 1));
      // cada día abre una fiesta; su mes, a la misma altura; la festividad, desde esa altura hasta la siguiente
      const fiestas = ds.map((d) => {
        if (!/^\d{1,2}$/.test(d.texto)) throw new Error(`Cantabria: día que no se entiende en la página ${p}: "${d.texto}"`);
        const m = ms.filter((x) => Math.abs(x.y - d.y) < 2);
        if (m.length !== 1) throw new Error(`Cantabria: día ${d.texto} sin mes (o con varios) en la página ${p}`);
        return { y: d.y, dia: d.texto, mes: m[0]!.texto, fest: [] as string[] };
      });
      if (!fiestas.length) throw new Error(`Cantabria: ${nombre.map((l) => l.texto).join(" ")} sin fechas en la página ${p}`);
      if (ms.length !== fiestas.length) throw new Error(`Cantabria: mes sin día en la página ${p} (${nombre.map((l) => l.texto).join(" ")})`);
      if (Math.abs(nombre[0]!.y - fiestas[0]!.y) > 2) throw new Error(`Cantabria: ayuntamiento y primera fecha a distinta altura en la página ${p}`);
      for (const l of fs) {
        const f = fiestas.findLast((x) => x.y > l.y - 2);
        if (!f) throw new Error(`Cantabria: festividad por encima de la primera fecha en la página ${p}: "${l.texto}"`);
        f.fest.push(l.texto);
      }
      filas.push([nombre.map((l) => l.texto).join(" "), ...fiestas.flatMap((f) => [f.dia, f.mes, f.fest.join(" ")])].join("\t"));
    }
  }
  if (!filas.length) throw new Error("Cantabria: no se encuentra la tabla de fiestas locales");
  return filas.join("\n");
}

// ── Lectura de las filas ─────────────────────────────────────────────────────
export interface EntradaCantabria {
  municipio: string;
  fiestas: Fiesta[];
  texto: string;
}

/** Erratas de mes del año como tabla revisada (anota las usadas; `comprobar()` lanza si sobra alguna). */
export const erratasDe = (year: number) =>
  new TablaRevisada(`Cantabria ${year}: erratas del boletín`, Object.entries(ERRATAS[year] ?? {}));

/** Lee la tabla reconstruida por `tablaCantabria`, corrigiendo con `erratas` (se anotan las usadas). */
export function parseCantabria(tabla: string, year: number, erratas = erratasDe(year)): EntradaCantabria[] {
  const out: EntradaCantabria[] = [];
  for (const raw of tabla.split("\n")) {
    if (!raw.trim()) continue;
    const [municipio, ...celdas] = raw.split("\t").map((c) => c.replace(/\s+/g, " ").trim());
    if (!municipio || !celdas.length || celdas.length % 3) throw new Error(`Cantabria: fila incompleta: "${raw}"`);
    const fiestas: Fiesta[] = [];
    for (let i = 0; i < celdas.length; i += 3) {
      const [dia, mesBoletin, fest] = celdas.slice(i, i + 3) as [string, string, string];
      const mes = erratas.get(mesBoletin) ?? mesBoletin;
      if (!/^\d{1,2}$/.test(dia) || !/^\p{L}+$/u.test(mes)) throw new Error(`Cantabria: fecha que no se entiende en "${raw}"`);
      const fecha = fechaDe(year, dia, mes); // lanza si el mes no existe
      if (fiestas.some((f) => f.fecha === fecha)) throw new Error(`Cantabria: fecha repetida en "${raw}"`);
      // "-": el ayuntamiento no da nombre a la fiesta
      fiestas.push({ fecha, nombre: !fest || /^-+$/.test(fest) ? "Fiesta local" : capitalizar(fest) });
    }
    if (fiestas.length > 2) throw new Error(`Cantabria: más de dos fiestas en "${raw}"`);
    out.push({ municipio, fiestas, texto: `${municipio} ${celdas.join(" ")}` });
  }
  if (!out.length) throw new Error("Cantabria: la tabla está vacía");
  return out;
}

export async function importCantabria(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`Cantabria: no hay documento configurado para ${year}`);
  const buf = await fetchBytes(doc.url, { esperado: "pdf" });
  const erratas = erratasDe(year);
  const entradas = parseCantabria(await tablaCantabria(buf), year, erratas);
  erratas.comprobar();
  registrarFuente(
    db,
    { id: doc.id, organismo: "Gobierno de Cantabria, Dirección General de Trabajo, Economía Social y Empleo Autónomo", publicacion: "Boletín Oficial de Cantabria", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.url, oficial: true },
    buf,
  );
  const buscar = emparejador(db, CCAA, PROVINCIA);
  const filas: FilaLocal[] = [];
  const vistos = new Set<string>();
  const sinCasar: string[] = [];
  const avisos: string[] = [];
  const alias = new TablaRevisada(`Cantabria ${year}: alias de ayuntamientos`, Object.entries(ALIAS));
  for (const e of entradas) {
    const nombreIne = alias.get(e.municipio);
    const ine = buscar(nombreIne ?? e.municipio);
    if (!ine) {
      sinCasar.push(e.municipio);
      continue;
    }
    if (vistos.has(ine)) throw new Error(`Cantabria: ${e.municipio} (${ine}) aparece dos veces`);
    vistos.add(ine);
    if (e.fiestas.length < 2) avisos.push(`${e.municipio} (${ine}): solo ${e.fiestas.length} fiesta(s) en el boletín`);
    for (const f of e.fiestas) filas.push({ ine_code: ine, fecha: f.fecha, nombre: f.nombre, evidencia: e.texto });
  }
  if (sinCasar.length) throw new Error(`Cantabria ${year}: ayuntamientos que no casan con el INE:\n  - ${sinCasar.join("\n  - ")}`);
  alias.comprobar();
  const munis = db.query<{ nombre: string; ine_code: string }, [string]>("SELECT nombre, ine_code FROM municipios WHERE provincia_code = ? ORDER BY ine_code").all(PROVINCIA);
  const r = insertarLocales(db, { fuente: doc.id, year, ccaa: CCAA, filas });
  return {
    id: doc.id,
    municipios: vistos.size,
    total: munis.length,
    faltan: munis.filter((m) => !vistos.has(m.ine_code)).map((m) => m.nombre),
    entidades: [] as string[],
    insertados: r.insertados,
    avisos: [...avisos, ...r.avisos],
    aproximados: buscar.aproximados,
  };
}
