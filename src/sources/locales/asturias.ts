// Fiestas locales del Principado de Asturias: resolución anual de la Consejería de Ciencia, Industria y
// Empleo en el BOPA. Se lee la versión HTML de la disposición (la del PDF sale en versalitas y pierde las
// mayúsculas de los nombres), que trae el anexo como tabla de tres columnas con celdas combinadas:
//   | OVIEDO (rowspan=2) | 18 de mayo       | Martes de Campo |
//   |                    | 21 de septiembre | San Mateo       |
// Algunos concejos dan fiestas que solo valen en una parte del concejo ("San José en Posada y Parroquia",
// "en todo el Concejo excepto en la parroquia de Lugones/Llugones"). Esas filas no se interpretan a
// ciegas: cada concejo así está en AMBITOS, revisado a mano contra el boletín, y si el boletín cambia
// (fechas distintas, o un concejo nuevo con más de dos fechas o con "excepto/solamente/parroquia/en …")
// el importador para.
import type { Database } from "bun:sqlite";
import * as cheerio from "cheerio";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { normalizar } from "../../names.ts";
import { emparejador, fechaDe, insertarLocales, type FilaLocal } from "./comun.ts";

const CCAA = "03";
const ORGANISMO = "Principado de Asturias, Consejería de Ciencia, Industria y Empleo";

export interface DocumentoAsturias {
  id: string;
  titulo: string;
  fecha: string;
  /** PDF oficial del BOPA */
  url: string;
  /** versión HTML de la misma disposición en la sede del BOPA, la que se lee */
  urlDatos: string;
}

export const DOCUMENTOS: Record<number, DocumentoAsturias> = {
  2027: {
    id: "BOPA-2026-06-10-fiestas-locales-2027",
    titulo:
      "Resolución de 22 de mayo de 2026, de la Consejería de Ciencia, Industria y Empleo, por la que se aprueba el calendario de fiestas locales para el año 2027 en la Comunidad Autónoma del Principado de Asturias (BOPA núm. 110, de 10-VI-2026, cód. 2026-04656)",
    fecha: "2026-06-10",
    url: "https://www.asturias.es/bopa/2026/06/10/2026-04656.pdf",
    urlDatos:
      "https://miprincipado.asturias.es/bopa/disposiciones?p_p_id=pa_sede_bopa_web_portlet_SedeBopaDispositionWeb&p_p_lifecycle=0&_pa_sede_bopa_web_portlet_SedeBopaDispositionWeb_mvcRenderCommandName=/disposition/detail&p_r_p_dispositionText=2026-04656&p_r_p_dispositionReference=2026-04656&p_r_p_dispositionDate=10/06/2026",
  },
};

/** "todo": todo el concejo, entidades incluidas; "resto": el concejo salvo las entidades con fiesta propia; lista: solo esas entidades. */
export type Ambito = "todo" | "resto" | string[];

export interface AmbitoConcejo {
  /** "MM-DD" → ámbito de esa fecha. Han de ser exactamente las fechas que da el boletín. */
  fechas: Record<string, Ambito>;
  /** nombre de la fiesta cuando la descripción del boletín mezcla nombre y ámbito */
  nombres?: Record<string, string>;
  /** lo que el boletín dice y no se puede convertir en fecha */
  nota?: string;
}

/**
 * Concejos con fiestas de ámbito inferior al concejo, por año, leídos a mano del boletín. Los nombres de
 * las entidades (parroquias y pueblos) son los del boletín.
 */
export const AMBITOS: Record<number, Record<string, AmbitoConcejo>> = {
  2027: {
    // "La Magdalena / Santa Ana (excepto Posada, Nueva y Valle de San Jorge)", "San José / Santa Lucía en
    // Posada y Parroquia", "San Jorge / El Cristo en Nueva y Valle de San Jorge"
    LLANES: {
      fechas: {
        "07-22": "resto",
        "07-26": "resto",
        "03-19": ["Posada y su parroquia"],
        "12-13": ["Posada y su parroquia"],
        "04-23": ["Nueva y Valle de San Jorge"],
        "09-14": ["Nueva y Valle de San Jorge"],
      },
    },
    // "San Juan, en todo el Municipio excepto en el Valle de Turón", "Santísimo Cristo de la Paz, en el
    // Valle de Turón", "Mártires de Valdecuna…, en todo el Municipio"
    MIERES: { fechas: { "06-24": "resto", "09-14": ["Valle de Turón"], "09-27": "todo" } },
    // "en Infiesto y resto del Concejo" / "en Villamayor" / "en Sevares"
    PILONA: {
      fechas: { "06-14": "resto", "10-15": "resto", "05-28": ["Villamayor"], "05-31": ["Villamayor"], "06-25": ["Sevares"], "10-11": ["Sevares"] },
    },
    // "19 de marzo: San José para todo el Municipio. La propia Fiesta Mayor o Patronal de cada pueblo con
    // ámbito sólo a su localidad…" / "23 de agosto: Festivo en Colombres, La Sacramental"
    RIBADEDEVA: {
      fechas: { "03-19": "todo", "08-23": ["Colombres"] },
      nombres: { "03-19": "San José" },
      nota: "la segunda fiesta de cada pueblo es «la propia Fiesta Mayor o Patronal de cada pueblo», sin fecha en el boletín",
    },
    // "martes de Ferias en todo el Concejo" / "San Juan Bautista en Cornellana" / "La Festona en La
    // Espina" / "del Bollo en Salas"
    SALAS: { fechas: { "04-27": "todo", "06-24": ["Cornellana"], "07-05": ["La Espina"], "08-23": ["Salas"] } },
    // "Martes de Carnaval en todo el Concejo" / San Martín "en las parroquias de San Martín, Santa Bárbara y
    // Blimea" / San Andrés "en las parroquias de San Andrés en L'Entregu/El Entrego y Cocañín en la Güeria"
    "SAN MARTIN DEL REY AURELIO": {
      fechas: { "02-09": "todo", "11-11": ["San Martín", "Santa Bárbara", "Blimea"], "11-30": ["San Andrés", "Cocañín"] },
      nombres: { "11-11": "San Martín, Patrono del Concejo, y fiesta gastronómica de Los Nabos", "11-30": "San Andrés y Fiesta Gastronómica Les Cebolles Rellenes" },
    },
    // "Huevos Pintos, en todo el Concejo" / "El Carmín, … excepto en la parroquia de Lugones/Llugones" /
    // "Santa Isabel, en la Parroquia de Lugones/Llugones"
    SIERO: { fechas: { "03-30": "todo", "07-19": "resto", "08-30": ["Lugones/Llugones"] } },
    // "San Pedro en todo el municipio" / "…en todo el municipio excepto en la Parroquia de Navelgas" /
    // "La Caridad, en la Parroquia de Navelgas"
    TINEO: { fechas: { "06-29": "todo", "08-19": "resto", "08-27": ["Navelgas"] } },
    // "Día del Fuero de Valdés, en todo el Concejo, excepto en Trevías" / "San Timoteo en todo el Concejo" /
    // "San Miguel, solamente en la Parroquia Rural de Trevías"
    VALDES: { fechas: { "05-21": "resto", "08-23": "todo", "09-29": ["Trevías"] } },
    // "En Yernes, San Antonio" / "En Tameza, Nª Señora del Rosario": ninguna fiesta común al concejo
    "YERNES Y TAMEZA": { fechas: { "06-21": ["Yernes"], "10-11": ["Tameza"] } },
  },
};

export interface FilaAsturias {
  concejo: string;
  fecha: string;
  descripcion: string;
}

/** Celdas de una tabla HTML con rowspan/colspan desplegados: cada fila con todas sus columnas. */
function rejilla($: cheerio.CheerioAPI, tabla: Parameters<cheerio.CheerioAPI>[0]): string[][] {
  const filas: string[][] = [];
  const arrastre: { texto: string; quedan: number }[] = [];
  for (const tr of $(tabla).find("tr").toArray()) {
    const fila: string[] = [];
    const tds = $(tr).children("td, th").toArray();
    let col = 0;
    for (;;) {
      const a = arrastre[col];
      if (a && a.quedan > 0) {
        fila.push(a.texto);
        a.quedan--;
        col++;
        continue;
      }
      const td = tds.shift();
      if (!td) break;
      const texto = $(td).text().replace(/\s+/g, " ").trim();
      const rs = Number($(td).attr("rowspan") ?? 1);
      const cs = Number($(td).attr("colspan") ?? 1);
      for (let i = 0; i < cs; i++) {
        arrastre[col] = { texto, quedan: rs - 1 };
        fila.push(texto);
        col++;
      }
    }
    filas.push(fila);
  }
  return filas;
}

const MES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre";
// "18 de mayo"; Caravia escribe "2 agosto"
const FECHA = new RegExp(`^(\\d{1,2}) (?:de )?(${MES})$`, "i");

export function parseAsturias(html: string, year: number): FilaAsturias[] {
  const $ = cheerio.load(html);
  const titulo = $("p")
    .toArray()
    .map((p) => $(p).text().replace(/\s+/g, " ").trim())
    .find((t) => /^Fiestas de carácter Local retribuidas y no recuperables para el año \d{4}$/i.test(t));
  if (!titulo) throw new Error("Asturias: no se encuentra el anexo");
  if (!titulo.endsWith(String(year))) throw new Error(`Asturias: el anexo no es de ${year}: "${titulo}"`);
  const tablas = $("table").toArray();
  if (tablas.length !== 1) throw new Error(`Asturias: se esperaba una tabla y hay ${tablas.length}`);
  const out: FilaAsturias[] = [];
  for (const fila of rejilla($, tablas[0]!)) {
    if (fila.length !== 3) throw new Error(`Asturias: fila de ${fila.length} columnas: "${fila.join(" | ")}"`);
    const [concejo, celda, descripcion] = fila as [string, string, string];
    const m = celda.match(FECHA);
    if (!concejo || !m) throw new Error(`Asturias: fila que no se entiende: "${fila.join(" | ")}"`);
    out.push({ concejo, fecha: fechaDe(year, m[1]!, m[2]!), descripcion });
  }
  if (!out.length) throw new Error("Asturias: el anexo está vacío");
  return out;
}

/** Descripciones que restringen la fiesta a una parte del concejo: si aparecen fuera de AMBITOS, se para. */
const RESTRINGE = /^en |\b(excepto|solamente|parroquias?)\b/i;

export interface FiestaConcejo {
  concejo: string;
  /** fiestas del concejo (o de su parte no cubierta por entidades) */
  municipio: { fecha: string; nombre: string; texto: string }[];
  /** entidad → sus fiestas (sustituyen a las del concejo) */
  entidades: Record<string, { fecha: string; nombre: string; texto: string }[]>;
  nota?: string;
}

/** Agrupa las filas por concejo y reparte cada fecha según AMBITOS. */
export function repartir(filas: FilaAsturias[], year: number): FiestaConcejo[] {
  const ambitos = AMBITOS[year] ?? {};
  const porConcejo = new Map<string, FilaAsturias[]>();
  for (const f of filas) porConcejo.set(f.concejo, [...(porConcejo.get(f.concejo) ?? []), f]);
  const usados = new Set<string>();
  const out: FiestaConcejo[] = [];
  const nombreDe = (f: FilaAsturias, a?: AmbitoConcejo) => a?.nombres?.[f.fecha.slice(5)] ?? (f.descripcion || "Fiesta local");
  const texto = (f: FilaAsturias) => `${f.concejo} ${f.fecha.slice(5)}: ${f.descripcion}`.trim();
  for (const [concejo, fs] of porConcejo) {
    const fechas = fs.map((f) => f.fecha.slice(5));
    if (new Set(fechas).size !== fechas.length) throw new Error(`Asturias: ${concejo} repite fecha`);
    const clave = normalizar(concejo).toUpperCase();
    const a = ambitos[clave];
    if (!a) {
      if (fs.length !== 2) throw new Error(`Asturias: ${concejo} trae ${fs.length} fechas y no está en AMBITOS`);
      const r = fs.find((f) => RESTRINGE.test(f.descripcion));
      if (r) throw new Error(`Asturias: ${concejo} limita una fiesta a parte del concejo ("${r.descripcion}") y no está en AMBITOS`);
      out.push({ concejo, municipio: fs.map((f) => ({ fecha: f.fecha, nombre: nombreDe(f), texto: texto(f) })), entidades: {} });
      continue;
    }
    usados.add(clave);
    const esperadas = Object.keys(a.fechas).sort();
    if (esperadas.join() !== [...fechas].sort().join())
      throw new Error(`Asturias: AMBITOS de ${concejo} (${esperadas.join(", ")}) no coincide con el boletín (${fechas.join(", ")}): revisar a mano`);
    const fc: FiestaConcejo = { concejo, municipio: [], entidades: {}, nota: a.nota };
    const nombresEnt = [...new Set(Object.values(a.fechas).flatMap((x) => (Array.isArray(x) ? x : [])))];
    for (const e of nombresEnt) fc.entidades[e] = [];
    for (const f of fs) {
      const amb = a.fechas[f.fecha.slice(5)]!;
      const fiesta = { fecha: f.fecha, nombre: nombreDe(f, a), texto: texto(f) };
      if (amb === "todo" || amb === "resto") fc.municipio.push(fiesta);
      if (amb === "todo") for (const e of nombresEnt) fc.entidades[e]!.push(fiesta);
      if (Array.isArray(amb)) for (const e of amb) fc.entidades[e]!.push(fiesta);
    }
    out.push(fc);
  }
  const sobran = Object.keys(ambitos).filter((k) => !usados.has(k));
  if (sobran.length) throw new Error(`Asturias: concejos de AMBITOS que ya no están en el boletín: ${sobran.join(", ")}`);
  return out;
}

export async function importAsturias(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`Asturias: no hay documento configurado para ${year}`);
  const buf = await fetchBytes(doc.urlDatos);
  const concejos = repartir(parseAsturias(new TextDecoder().decode(buf), year), year);
  registrarFuente(db, { id: doc.id, organismo: ORGANISMO, publicacion: "Boletín Oficial del Principado de Asturias", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true }, buf);

  const buscar = emparejador(db, CCAA);
  const filas: FilaLocal[] = [];
  const vistos = new Set<string>();
  const sinCasar: string[] = [];
  const entidades: string[] = [];
  const incompletos: string[] = [];
  for (const c of concejos) {
    const ine = buscar(c.concejo);
    if (!ine) {
      sinCasar.push(c.concejo);
      continue;
    }
    if (vistos.has(ine)) throw new Error(`Asturias: ${c.concejo} (${ine}) aparece dos veces`);
    vistos.add(ine);
    for (const f of c.municipio) filas.push({ ine_code: ine, fecha: f.fecha, nombre: f.nombre, evidencia: f.texto });
    for (const [entidad, fs] of Object.entries(c.entidades)) {
      entidades.push(`${entidad} (${c.concejo}, ${ine}): ${fs.map((f) => f.fecha).join(", ")}`);
      for (const f of fs) filas.push({ ine_code: ine, entidad, fecha: f.fecha, nombre: f.nombre, evidencia: f.texto });
      if (fs.length !== 2) incompletos.push(`${entidad} (${c.concejo}): ${fs.length} fecha(s)`);
    }
    if (c.municipio.length !== 2) incompletos.push(`${c.concejo} (resto del concejo): ${c.municipio.length} fecha(s)${c.nota ? ` — ${c.nota}` : ""}`);
  }
  if (sinCasar.length) throw new Error(`Asturias ${year}: concejos que no casan con el INE:\n  - ${sinCasar.join("\n  - ")}`);

  const r = insertarLocales(db, { fuente: doc.id, year, ccaa: CCAA, filas });
  const munis = db.query<{ nombre: string; ine_code: string }, [string]>("SELECT nombre, ine_code FROM municipios WHERE ccaa_code = ?").all(CCAA);
  return {
    id: doc.id,
    municipios: vistos.size,
    total: munis.length,
    faltan: munis.filter((m) => !vistos.has(m.ine_code)).map((m) => m.nombre),
    entidades,
    /** concejos o entidades que no quedan con dos fiestas */
    incompletos,
    insertados: r.insertados,
    avisos: r.avisos,
    aproximados: buscar.aproximados,
  };
}
