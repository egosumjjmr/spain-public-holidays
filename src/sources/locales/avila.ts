// Fiestas locales de la provincia de Ávila: anuncio anual de la Oficina Territorial de Trabajo (Junta de
// Castilla y León) en el BOP de Ávila, con una tabla "CALENDARIO DE FIESTAS DE CARÁCTER LOCAL":
//   LOCALIDAD                FIESTAS
//   ARÉVALO                  9 de febrero y 7 de julio. NTRA. SRA. VIRGEN DE LAS
//                            ANGUSTIAS y SAN VICTORINO MÁRTIR
//   NAVA DE ARÉVALO - MAGAZOS
//   (ANEJO)                  15 de mayo y 14 de agosto
// Las dos columnas se parten en varias líneas por separado, y en el texto plano del PDF no se sabe si una
// línea sin fechas sigue los nombres de la fila anterior o empieza la localidad siguiente. Por eso la tabla
// se reconstruye con las posiciones del PDF (`tablaAvila`): una fila "LOCALIDAD\tFIESTAS" por celda.
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { lineas, trozosPorPagina } from "./pdf-tabla.ts";
import { capitalizar, emparejador, fechaDe, insertarLocales, type FilaLocal } from "./comun.ts";

const CCAA = "07";
const PROVINCIA = "05";

export const DOCUMENTOS: Record<number, { id: string; titulo: string; fecha: string; url: string; urlDatos: string }> = {
  2027: {
    id: "BOP-Avila-2026-07-08-fiestas-locales-2027",
    titulo: "Calendario de fiestas de carácter local año 2027 (BOP nº 129, anuncio 1448/26)",
    fecha: "2026-07-08",
    url: "https://www.diputacionavila.es/boletin-oficial/2026/08-07-2026.html",
    urlDatos: "https://www.diputacionavila.es/bops/2026/08-07-2026/08-07-2026_144826.pdf",
  },
};

// ── Reconstrucción de la tabla con las posiciones del PDF ───────────────────
/**
 * Tabla del anexo como texto, una fila por línea: "LOCALIDAD\tFIESTAS". Cada celda de FIESTAS empieza por
 * una fecha; las líneas de LOCALIDAD van con la celda de FIESTAS cuyo centro tienen más cerca (las filas
 * están centradas verticalmente).
 */
export async function tablaAvila(buf: ArrayBuffer): Promise<string> {
  const filas: string[] = [];
  for (const [i, trozos] of (await trozosPorPagina(buf)).entries()) {
    const p = i + 1;
    const cab = trozos.find((t) => t.str.trim() === "LOCALIDAD");
    const cabFiestas = trozos.find((t) => t.str.trim() === "FIESTAS" && cab && Math.abs(t.y - cab.y) < 2);
    if (!cab || !cabFiestas) continue; // páginas sin la tabla
    // cuerpo: bajo la cabecera de la tabla y por encima del número de página
    const cuerpo = trozos.filter((t) => t.y < cab.y - 2 && t.y > 80);
    const inicioFechas = Math.min(...cuerpo.filter((t) => /^\d{1,2}( de|$)/.test(t.str.trim()) && t.x > cab.x).map((t) => t.x));
    if (!Number.isFinite(inicioFechas) || inicioFechas > cabFiestas.x) throw new Error(`Ávila: no se encuentra la columna FIESTAS en la página ${p}`);
    const izq = lineas(cuerpo.filter((t) => t.x < inicioFechas - 5));
    const der = lineas(cuerpo.filter((t) => t.x >= inicioFechas - 5));
    // celdas de FIESTAS: una línea que empieza por una fecha abre celda; las demás la continúan
    const celdas: { ys: number[]; textos: string[]; localidad: string[] }[] = [];
    for (const l of der) {
      if (/^\d{1,2} de /.test(l.texto)) celdas.push({ ys: [l.y], textos: [l.texto], localidad: [] });
      else if (celdas.length) celdas.at(-1)!.ys.push(l.y), celdas.at(-1)!.textos.push(l.texto);
      else throw new Error(`Ávila: texto antes de la primera fecha en la página ${p}: "${l.texto}"`);
    }
    if (!celdas.length) continue;
    const centro = (c: { ys: number[] }) => (Math.max(...c.ys) + Math.min(...c.ys)) / 2;
    for (const l of izq) {
      const c = celdas.reduce((a, b) => (Math.abs(centro(b) - l.y) < Math.abs(centro(a) - l.y) ? b : a));
      c.localidad.push(l.texto);
    }
    for (const c of celdas) filas.push(`${c.localidad.join(" ")}\t${c.textos.join(" ")}`);
  }
  if (!filas.length) throw new Error("Ávila: no se encuentra la tabla de fiestas locales");
  return filas.join("\n");
}

// ── Lectura de las filas ─────────────────────────────────────────────────────
const MES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre";
const FECHAS = new RegExp(`^(\\d{1,2}) de (${MES})(?: y (\\d{1,2}) de (${MES}))?(?:\\.\\s*(.*))?$`, "i");
const ARTICULO = /^(el|la|los|las)$/i;

export interface FilaAvila {
  municipio: string;
  /** núcleo o anejo del municipio con fiestas propias ("NAVA DE ARÉVALO - MAGAZOS (ANEJO)") */
  entidad: string | null;
  fiestas: { fecha: string; nombre: string }[];
  /** un solo nombre para dos fechas no consecutivas: no se sabe a cuál va y no se asigna */
  nombreAmbiguo: string | null;
  texto: string;
}

/** "SAN JUAN DE GREDOS - LA HERGUIJUELA", "GRANDES Y SAN MARTÍN (SAN MARTÍN)", "ALDEHUELA, (LA)" */
function localidad(s: string): { municipio: string; entidad: string | null } {
  const sinAnejo = s.replace(/\s*\(anejo\)\s*$/i, "").trim();
  const guion = sinAnejo.match(/^(.+?)\s+-\s*(.+)$/) ?? sinAnejo.match(/^(.+?)\s*-\s+(.+)$/);
  if (guion) return { municipio: guion[1]!.trim(), entidad: capitalizar(guion[2]!.trim()) };
  const paren = sinAnejo.match(/^([^(]+?)\s*\(([^)]+)\)$/);
  if (paren && !ARTICULO.test(paren[2]!.trim())) return { municipio: paren[1]!.trim(), entidad: capitalizar(paren[2]!.trim()) };
  return { municipio: sinAnejo, entidad: null };
}

/** Lee la tabla reconstruida por `tablaAvila` ("LOCALIDAD\tFIESTAS" por línea). */
export function parseAvila(tabla: string, year: number): FilaAvila[] {
  const out: FilaAvila[] = [];
  for (const raw of tabla.split("\n")) {
    if (!raw.trim()) continue;
    const [izq, der, ...resto] = raw.split("\t").map((c) => c.replace(/\s+/g, " ").trim());
    if (!izq || !der || resto.length) throw new Error(`Ávila: fila sin localidad o sin fechas: "${raw}"`);
    const m = der.match(FECHAS);
    if (!m) throw new Error(`Ávila: fechas que no se entienden en "${raw}"`);
    const fechas = [fechaDe(year, m[1]!, m[2]!), ...(m[3] ? [fechaDe(year, m[3], m[4]!)] : [])];
    if (fechas[0] === fechas[1]) throw new Error(`Ávila: fecha repetida en "${raw}"`);
    // nombres: "A y B" (la "y" minúscula separa; "SAN COSME Y SAN DAMIÁN" es un solo nombre)
    const nombres = (m[5] ?? "").replace(/[.\s]+$/, "").split(/ y /).map((n) => n.trim()).filter(Boolean);
    if (nombres.length > fechas.length) throw new Error(`Ávila: más nombres que fechas en "${raw}"`);
    let nombreAmbiguo: string | null = null;
    let asignados: (string | undefined)[] = nombres;
    if (fechas.length === 2 && nombres.length === 1) {
      // un nombre para dos fechas: vale para ambas si son días seguidos ("14 y 15 de septiembre. CRISTO DE LA
      // INDULGENCIA"); si no, puede ser de la primera ("LUNES DE CARNAVAL") o de la segunda ("6 de mayo y 3 de
      // febrero. SAN BLAS"): no se asigna
      const dias = (Date.parse(fechas[1]!) - Date.parse(fechas[0]!)) / 864e5;
      if (Math.abs(dias) === 1) asignados = [nombres[0], nombres[0]];
      else (nombreAmbiguo = capitalizar(nombres[0]!)), (asignados = []);
    }
    out.push({
      ...localidad(izq),
      fiestas: fechas.map((fecha, i) => ({ fecha, nombre: asignados[i] ? capitalizar(asignados[i]!) : "Fiesta local" })),
      nombreAmbiguo,
      texto: `${izq} ${der}`,
    });
  }
  if (!out.length) throw new Error("Ávila: la tabla está vacía");
  return out;
}

export async function importAvila(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`Ávila: no hay documento configurado para ${year}`);
  const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
  const filasPdf = parseAvila(await tablaAvila(buf), year);
  registrarFuente(
    db,
    { id: doc.id, organismo: "Junta de Castilla y León - Oficina Territorial de Trabajo de Ávila", publicacion: "Boletín Oficial de la Provincia de Ávila", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true },
    buf,
  );

  const buscar = emparejador(db, CCAA, PROVINCIA);
  const filas: FilaLocal[] = [];
  const vistos = new Set<string>();
  const entidades: string[] = [];
  const sinCasar: string[] = [];
  const avisosNombres: string[] = [];
  for (const f of filasPdf) {
    const ine = buscar(f.municipio);
    if (!ine) {
      sinCasar.push(f.municipio);
      continue;
    }
    if (f.nombreAmbiguo) avisosNombres.push(`${f.texto}: "${f.nombreAmbiguo}" no se sabe a qué fecha va; ambas quedan como "Fiesta local"`);
    if (f.entidad) {
      if (entidades.includes(`${f.entidad} (${f.municipio})`)) throw new Error(`Ávila: ${f.entidad} (${f.municipio}) aparece dos veces`);
      entidades.push(`${f.entidad} (${f.municipio})`);
    } else {
      if (vistos.has(ine)) throw new Error(`Ávila: ${f.municipio} (${ine}) aparece dos veces`);
      vistos.add(ine);
    }
    for (const x of f.fiestas) filas.push({ ine_code: ine, entidad: f.entidad, fecha: x.fecha, nombre: x.nombre, evidencia: f.texto });
  }
  if (sinCasar.length) throw new Error(`Ávila ${year}: localidades que no casan con el INE:\n  - ${sinCasar.join("\n  - ")}`);

  const munis = db
    .query<{ nombre: string; ine_code: string }, [string]>("SELECT nombre, ine_code FROM municipios WHERE provincia_code = ? ORDER BY ine_code")
    .all(PROVINCIA);
  const r = insertarLocales(db, { fuente: doc.id, year, ccaa: CCAA, filas });
  return {
    id: doc.id,
    municipios: vistos.size,
    total: munis.length,
    // incluye los municipios que solo traen fiestas por núcleos (p. ej. "GRANDES Y SAN MARTÍN (GRANDES)")
    faltan: munis.filter((m) => !vistos.has(m.ine_code)).map((m) => m.nombre),
    entidades,
    insertados: r.insertados,
    avisos: [...avisosNombres, ...r.avisos],
    aproximados: buscar.aproximados,
  };
}
