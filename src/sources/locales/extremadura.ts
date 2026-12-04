// Fiestas locales de Extremadura: resolución anual de la Dirección General de Trabajo (Junta de Extremadura)
// en el DOE. La versión HTML del DOE no trae el anexo ("puede contener anexos"): se lee el PDF oficial.
//
// Formato del anexo, un párrafo por municipio o entidad local menor, por provincia:
//   LA PROVINCIA DE BADAJOZ
//   BADAJOZ. 9 de febrero y 24 de junio.
//   ALBURQUERQUE 21 de mayo y 9 de septiembre.      (a veces sin punto tras el nombre)
//   BAZANA (LA). 15 de mayo.                         (algunas entidades, una sola fecha)
// Las entidades locales menores (Barbaño, Valdesalor…) van mezcladas con los municipios sin decir de cuál
// dependen: se ubican con la tabla ENTIDADES, comprobada contra el Nomenclátor del INE. El anexo no da
// nombre a las fiestas.
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { normalizar } from "../../names.ts";
import { textoDe } from "../../texto.ts";
import { articuloDelante, capitalizar, emparejador, fechaDe, insertarLocales, type Emparejador, type FilaLocal } from "./comun.ts";

const CCAA = "11";
const PROVINCIAS: Record<string, string> = { badajoz: "06", caceres: "10" };
const ORGANISMO = "Junta de Extremadura - Consejería de Economía, Empleo y Transformación Digital - Dirección General de Trabajo";

export interface DocumentoExtremadura {
  id: string;
  titulo: string;
  fecha: string;
  /** página del DOE (HTML sin anexo) */
  url: string;
  /** PDF oficial, el que se lee */
  urlDatos: string;
}

export const DOCUMENTOS: Record<number, DocumentoExtremadura> = {
  2027: {
    id: "DOE-2026-207-fiestas-locales-2027",
    titulo:
      "RESOLUCIÓN de 15 de octubre de 2026, de la Dirección General de Trabajo, por la que se hace público el calendario laboral oficial de fiestas locales para la Comunidad Autónoma de Extremadura durante el año 2027.",
    fecha: "2026-10-27",
    url: "https://doe.juntaex.es/otrosFormatos/html.php?xml=2026062650&anio=2026&doe=2070o",
    urlDatos: "https://doe.juntaex.es/pdfs/doe/2026/2070o/26062650.pdf",
  },
};

/**
 * Entidades locales menores y pedanías que el anexo pone como filas sueltas. Municipio y unidad poblacional
 * (CPRO CMUN CC SS NN) según el Nomenclátor del INE (relación de unidades poblacionales a 1-1-2025,
 * https://www.ine.es/nomen2/, entidades singulares de Badajoz y Cáceres). `ine_nombre` cuando el INE lo
 * escribe distinto que el DOE. Solo se usa si el nombre no es ya el de un municipio del INE de la provincia.
 */
export const ENTIDADES: Record<string, { provincia: string; ine: string; municipio: string; unidad: string; ine_nombre?: string }> = {
  // Badajoz
  "ALMORCHÓN": { provincia: "06", ine: "06023", municipio: "Cabeza del Buey", unidad: "06023000100" },
  "BARBAÑO": { provincia: "06", ine: "06088", municipio: "Montijo", unidad: "06088000100" },
  "BAZANA (LA)": { provincia: "06", ine: "06070", municipio: "Jerez de los Caballeros", unidad: "06070000200" },
  "BROVALES": { provincia: "06", ine: "06070", municipio: "Jerez de los Caballeros", unidad: "06070000300" },
  "CORTEGANA": { provincia: "06", ine: "06126", municipio: "Solana de los Barros", unidad: "06126000100" },
  "ENTRERRÍOS": { provincia: "06", ine: "06153", municipio: "Villanueva de la Serena", unidad: "06153000300" },
  "ENTRÍN ALTO": { provincia: "06", ine: "06045", municipio: "Entrín Bajo", unidad: "06045000100" },
  "GARGÁLIGAS": { provincia: "06", ine: "06044", municipio: "Don Benito", unidad: "06044000300" },
  "GUADAJIRA": { provincia: "06", ine: "06072", municipio: "Lobón", unidad: "06072000100" },
  "GUADALPERALES (LOS)": { provincia: "06", ine: "06001", municipio: "Acedera", unidad: "06001000200" },
  "HELECHAL": { provincia: "06", ine: "06018", municipio: "Benquerencia de la Serena", unidad: "06018000200" },
  "HERNÁN CORTÉS": { provincia: "06", ine: "06044", municipio: "Don Benito", unidad: "06044000400" },
  "NAVA (LA)": { provincia: "06", ine: "06018", municipio: "Benquerencia de la Serena", unidad: "06018000300" },
  "OBANDO": { provincia: "06", ine: "06091", municipio: "Navalvillar de Pela", unidad: "06091000200" },
  "PALAZUELO": { provincia: "06", ine: "06156", municipio: "Villar de Rena", unidad: "06156000100" },
  "PALLARES": { provincia: "06", ine: "06086", municipio: "Montemolín", unidad: "06086000200", ine_nombre: "PALLARÉS" },
  "PUEBLA DE ALCOLLARÍN": { provincia: "06", ine: "06156", municipio: "Villar de Rena", unidad: "06156000200" },
  "PUERTO HURRACO": { provincia: "06", ine: "06018", municipio: "Benquerencia de la Serena", unidad: "06018000400" },
  "RETAMAR": { provincia: "06", ine: "06126", municipio: "Solana de los Barros", unidad: "06126000200", ine_nombre: "RETAMAL" },
  "RUECAS": { provincia: "06", ine: "06044", municipio: "Don Benito", unidad: "06044000500" },
  "SAN BENITO DE LA CONTIENDA": { provincia: "06", ine: "06095", municipio: "Olivenza", unidad: "06095000200" },
  "SAN FRANCISCO DE OLIVENZA": { provincia: "06", ine: "06095", municipio: "Olivenza", unidad: "06095000300" },
  "SAN JORGE DE ALOR": { provincia: "06", ine: "06095", municipio: "Olivenza", unidad: "06095000400" },
  "SAN RAFAEL DE OLIVENZA": { provincia: "06", ine: "06095", municipio: "Olivenza", unidad: "06095000500" },
  "SANTA MARÍA DE NAVAS": { provincia: "06", ine: "06086", municipio: "Montemolín", unidad: "06086000300", ine_nombre: "SANTA MARÍA DE NAVA" },
  "SANTO DOMINGO DE GUZMÁN": { provincia: "06", ine: "06095", municipio: "Olivenza", unidad: "06095000600", ine_nombre: "SANTO DOMINGO" },
  "TORREFRESNEDA": { provincia: "06", ine: "06060", municipio: "Guareña", unidad: "06060000400" },
  "TORVISCAL (EL)": { provincia: "06", ine: "06044", municipio: "Don Benito", unidad: "06044000600" },
  "VALDEHORNILLOS": { provincia: "06", ine: "06044", municipio: "Don Benito", unidad: "06044000700" },
  "VALDIVIA": { provincia: "06", ine: "06153", municipio: "Villanueva de la Serena", unidad: "06153000400" },
  "VALUENGO": { provincia: "06", ine: "06070", municipio: "Jerez de los Caballeros", unidad: "06070000500" },
  "VEGAS ALTAS": { provincia: "06", ine: "06091", municipio: "Navalvillar de Pela", unidad: "06091000300" },
  "VILLARREAL": { provincia: "06", ine: "06095", municipio: "Olivenza", unidad: "06095000700" },
  "VIVARES": { provincia: "06", ine: "06044", municipio: "Don Benito", unidad: "06044000800" },
  "YELBES": { provincia: "06", ine: "06080", municipio: "Medellín", unidad: "06080000200" },
  "ZURBARÁN": { provincia: "06", ine: "06153", municipio: "Villanueva de la Serena", unidad: "06153000600" },
  // Cáceres
  "ALONSO DE OJEDA": { provincia: "10", ine: "10121", municipio: "Miajadas", unidad: "10121000100" },
  "AZABAL": { provincia: "10", ine: "10050", municipio: "Casar de Palomero", unidad: "10050000100" },
  "BARQUILLA DE PINARES": { provincia: "10", ine: "10180", municipio: "Talayuela", unidad: "10180000200" },
  "BATÁN (EL)": { provincia: "10", ine: "10089", municipio: "Guijo de Galisteo", unidad: "10089000100" },
  "BRONCO (EL)": { provincia: "10", ine: "10167", municipio: "Santa Cruz de Paniagua", unidad: "10167000100" },
  "CASAR DE MIAJADAS": { provincia: "10", ine: "10121", municipio: "Miajadas", unidad: "10121000200" },
  "MOHEDA DE GATA (LA)": { provincia: "10", ine: "10084", municipio: "Gata", unidad: "10084000200" },
  "NAVATRASIERRA": { provincia: "10", ine: "10213", municipio: "Villar del Pedroso", unidad: "10213000100" },
  "PIZARRO": { provincia: "10", ine: "10043", municipio: "Campo Lugar", unidad: "10043000200" },
  "PRADOCHANO": { provincia: "10", ine: "10148", municipio: "Plasencia", unidad: "10148000200" },
  "RETAMOSA DE CABAÑAS": { provincia: "10", ine: "10033", municipio: "Cabañas del Castillo", unidad: "10033000200", ine_nombre: "RETAMOSA" },
  "ROTURA DE CABAÑAS": { provincia: "10", ine: "10033", municipio: "Cabañas del Castillo", unidad: "10033000300", ine_nombre: "ROTURAS" },
  "SAN GIL": { provincia: "10", ine: "10148", municipio: "Plasencia", unidad: "10148000300" },
  "SANTA MARÍA DE LAS LOMAS": { provincia: "10", ine: "10180", municipio: "Talayuela", unidad: "10180000900" },
  "SOLANA DE CABAÑAS": { provincia: "10", ine: "10033", municipio: "Cabañas del Castillo", unidad: "10033000400", ine_nombre: "SOLANA" },
  "TREVEJO": { provincia: "10", ine: "10210", municipio: "Villamiel", unidad: "10210000100" },
  "VALDEÍÑIGOS": { provincia: "10", ine: "10181", municipio: "Tejeda de Tiétar", unidad: "10181000200" },
  "VALDENCÍN": { provincia: "10", ine: "10189", municipio: "Torrejoncillo", unidad: "10189000200" },
  "VALDESALOR": { provincia: "10", ine: "10037", municipio: "Cáceres", unidad: "10037000400" },
  // El Nomenclátor tiene dos "Valrío": la pedanía de Guijo de Galisteo (356 hab. en 2025) y un núcleo de
  // Montehermoso (1 hab.). Se toma la primera, la entidad con población (junto a El Batán, también de Guijo).
  "VALRÍO": { provincia: "10", ine: "10089", municipio: "Guijo de Galisteo", unidad: "10089000300" },
};

export interface FilaExtremadura {
  provincia: string;
  nombre: string;
  /** 1 o 2 fechas, en orden */
  fechas: string[];
  texto: string;
}

const RUIDO = /^(NÚMERO \d+|(Lunes|Martes|Miércoles|Jueves|Viernes|Sábado|Domingo) \d{1,2} de \p{L}+ de \d{4}\d*|•[\s•]*)$/u;
const FILA = /^(\D+?)\.?\s+(\d{1,2}) de (\p{L}+)(?: y (\d{1,2}) de (\p{L}+))?\.$/u;

export function parseExtremadura(texto: string, year: number): FilaExtremadura[] {
  const lineas = texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  const ini = lineas.indexOf("ANEXO");
  if (ini < 0) throw new Error("Extremadura: no se encuentra el anexo");
  const cab = lineas[ini + 1]?.match(/^Calendario oficial de fiestas locales año (\d{4}) para:$/);
  if (!cab) throw new Error(`Extremadura: cabecera del anexo inesperada: "${lineas[ini + 1]}"`);
  if (Number(cab[1]) !== year) throw new Error(`Extremadura: el anexo es de ${cab[1]}, no de ${year}`);
  const out: FilaExtremadura[] = [];
  let provincia: string | null = null;
  for (const l of lineas.slice(ini + 2)) {
    if (!l || RUIDO.test(l)) continue;
    const p = l.match(/^LA PROVINCIA DE (.+)$/);
    if (p) {
      provincia = PROVINCIAS[normalizar(p[1]!)] ?? null;
      if (!provincia) throw new Error(`Extremadura: provincia desconocida "${p[1]}"`);
      continue;
    }
    const m = l.match(FILA);
    if (!m) throw new Error(`Extremadura: línea del anexo que no se entiende: "${l}"`);
    if (!provincia) throw new Error(`Extremadura: fila antes de la provincia: "${l}"`);
    const fechas = [fechaDe(year, m[2]!, m[3]!)];
    if (m[4]) fechas.push(fechaDe(year, m[4], m[5]!));
    if (new Set(fechas).size !== fechas.length) throw new Error(`Extremadura: fecha repetida en "${l}"`);
    out.push({ provincia, nombre: m[1]!.replace(/\s*-\s*/g, "-").trim(), fechas, texto: l });
  }
  if (!out.length) throw new Error("Extremadura: el anexo está vacío");
  if (!out.some((f) => f.provincia === "06") || !out.some((f) => f.provincia === "10")) throw new Error("Extremadura: falta una de las dos provincias");
  return out;
}

/**
 * Municipio o entidad de una fila: primero el nombre exacto de un municipio del INE de la provincia; si no,
 * la tabla ENTIDADES; si no, el emparejador aproximado ("MAJADAS DE TIETAR" → Majadas), que queda anotado.
 */
export function ubicar(buscar: Emparejador, fila: Pick<FilaExtremadura, "nombre" | "provincia">): { ine: string; entidad: string | null } | null {
  const exacto = buscar(fila.nombre, { soloExacto: true });
  if (exacto) return { ine: exacto, entidad: null };
  const ent = ENTIDADES[fila.nombre.toLocaleUpperCase("es")];
  if (ent) {
    if (ent.provincia !== fila.provincia) throw new Error(`Extremadura: ${fila.nombre} está en la tabla de entidades con otra provincia`);
    return { ine: ent.ine, entidad: capitalizar(articuloDelante(fila.nombre)) };
  }
  const ine = buscar(fila.nombre);
  return ine ? { ine, entidad: null } : null;
}

export async function importExtremadura(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`Extremadura: no hay documento configurado para ${year}`);
  const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
  const filas = parseExtremadura(await textoDe(buf, "pdf"), year);
  registrarFuente(db, { id: doc.id, organismo: ORGANISMO, publicacion: "Diario Oficial de Extremadura", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true }, buf);

  const buscadores: Record<string, Emparejador> = { "06": emparejador(db, CCAA, "06"), "10": emparejador(db, CCAA, "10") };
  const out: FilaLocal[] = [];
  const vistos = new Set<string>();
  const municipios = new Set<string>();
  const sinCasar: string[] = [];
  const entidades: string[] = [];
  const unaFecha: string[] = [];
  for (const f of filas) {
    const u = ubicar(buscadores[f.provincia]!, f);
    if (!u) {
      sinCasar.push(`${f.nombre} (${f.provincia})`);
      continue;
    }
    const clave = u.entidad ? `${u.ine}/${u.entidad}` : u.ine;
    if (vistos.has(clave)) throw new Error(`Extremadura: ${f.nombre} (${clave}) aparece dos veces`);
    vistos.add(clave);
    if (u.entidad) {
      const e = ENTIDADES[f.nombre.toLocaleUpperCase("es")]!;
      entidades.push(`${u.entidad} (${e.municipio}, ${u.ine}; unidad ${e.unidad}${e.ine_nombre ? `, INE "${e.ine_nombre}"` : ""})`);
    } else municipios.add(u.ine);
    if (f.fechas.length < 2) unaFecha.push(`${f.texto} → ${clave}`);
    for (const fecha of f.fechas) out.push({ ine_code: u.ine, entidad: u.entidad, fecha, nombre: "Fiesta local", evidencia: f.texto });
  }
  if (sinCasar.length) throw new Error(`Extremadura ${year}: filas que no casan con el INE ni con ENTIDADES:\n  - ${sinCasar.join("\n  - ")}`);

  const r = insertarLocales(db, { fuente: doc.id, year, ccaa: CCAA, filas: out });
  const munis = db.query<{ nombre: string; ine_code: string }, [string]>("SELECT nombre, ine_code FROM municipios WHERE ccaa_code = ?").all(CCAA);
  return {
    id: doc.id,
    municipios: municipios.size,
    total: munis.length,
    faltan: munis.filter((m) => !municipios.has(m.ine_code)).map((m) => m.nombre),
    entidades,
    /** filas con una sola fecha (todas de entidades en 2027) */
    unaFecha,
    insertados: r.insertados,
    avisos: r.avisos,
    aproximados: Object.values(buscadores).flatMap((b) => b.aproximados),
  };
}
