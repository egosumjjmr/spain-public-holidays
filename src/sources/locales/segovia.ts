// Fiestas locales de la provincia de Segovia: resolución anual de la Oficina Territorial de Trabajo (Junta de
// Castilla y León), publicada dentro de un número completo del BOP de Segovia. Anexo de una línea por
// localidad, con las entidades del municipio debajo precedidas de "-":
//   SEGOVIA 29.06.2027 San Pedro 25.10.2027 San Frutos
//   ALDEONTE 24.05.2027 Pinalejo 29.11.2027 San Andrés
//   - OLMILLO 24.05.2027 Pinalejo 29.11.2027 San Andrés
//   RIAZA* 11.05.2026 San Gregorio 08.09.2026 Ntra. Sra. del Manto
// "*": el ayuntamiento no remitió sus fiestas y el anexo repite las del año anterior; no son fechas del año
// pedido, así que esas localidades se saltan y quedan en `faltan` / `noComunicados`.
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { textoDe } from "../../texto.ts";
import { normalizar } from "../../names.ts";
import { capitalizar, emparejador, fechaDe, insertarLocales, TablaRevisada, type FilaLocal } from "./comun.ts";

const CCAA = "07";
const PROVINCIA = "40";

export const DOCUMENTOS: Record<number, { id: string; titulo: string; fecha: string; url: string; urlDatos: string }> = {
  2027: {
    id: "BOP-Segovia-2026-07-06-fiestas-locales-2027",
    titulo: "Fiestas locales de la provincia de Segovia para el año 2027 (BOP nº 80, resolución de 30 de junio de 2026)",
    fecha: "2026-07-06",
    url: "https://www.dipsegovia.es/bop",
    urlDatos: "https://www.dipsegovia.es/documents/39512/56aab79e-edee-6aff-6ffd-544ebb560401",
  },
};

const F = String.raw`(\d{2})\.(\d{2})\.(\d{4})`;
const LINEA = new RegExp(String.raw`^(-\s*)?(.+?)(\*?)\s+${F}\s+(.+?)\s+${F}\s+(.+)$`);
const CON_FECHA = /\d{2}\.\d{2}\.\d{4}/;
const GENERICO = /^(fiestas?|festivos?) local(es)?$/i;
// cabeceras y pies de página del BOP
const RUIDO = [
  /^Verificación: https:\/\/sede\.dipsegovia\.es/,
  /^Documento firmado electrónicamente/,
  /^\p{L}+, \d{1,2} de \p{L}+ de \d{4}$/u, // "Lunes, 6 de julio de 2026"
  /^www\.dipsegovia\.es /,
  /^Boletín Oficial de la Provincia de Segovia/,
  /^Núm\. \d+\s*Pág\. \d+$/,
  /^LOCALIDAD FECHA FESTIVIDAD FECHA FESTIVIDAD$/,
];

export interface FilaSegovia {
  /** como viene en el boletín ("ALDEALENGUA DE STA. MARIA") */
  localidad: string;
  /** null = la localidad es un municipio; si no, la fila anterior sin "-" (el municipio de esta entidad) */
  de: string | null;
  /** "*": no comunicadas, el boletín repite las del año anterior */
  noComunicada: boolean;
  fiestas: { fecha: string; nombre: string }[];
  texto: string;
}

export function parseSegovia(texto: string, year: number): FilaSegovia[] {
  const lineas = texto.split("\n").map((l) => l.replace(/Cód\. Validación:.*$/, "").replace(/\s+/g, " ").trim());
  const ini = lineas.findIndex((l) => l === `FIESTAS LOCALES DE LA PROVINCIA DE SEGOVIA PARA EL AÑO ${year}`);
  if (ini < 0) throw new Error(`Segovia: no se encuentra el anexo de fiestas locales de ${year}`);
  const out: FilaSegovia[] = [];
  let municipio: string | null = null;
  let nota: string | null = null;
  for (const l of lineas.slice(ini + 1)) {
    if (!l || RUIDO.some((r) => r.test(l))) continue;
    if (l.startsWith("*")) {
      nota = l; // "* AL NO HABER SIDO REMITIDAS LAS FIESTAS LOCALES…": fin del anexo
      break;
    }
    const m = l.match(LINEA);
    if (!m) {
      if (CON_FECHA.test(l) || /\d/.test(l)) throw new Error(`Segovia: línea con fechas que no se entiende: "${l}"`);
      // "Apóstol": el nombre de la segunda fiesta sigue en la línea siguiente
      const prev = out.at(-1);
      if (!prev) throw new Error(`Segovia: texto antes de la primera localidad: "${l}"`);
      prev.fiestas[1]!.nombre = limpiar(`${prev.fiestas[1]!.nombre} ${l}`);
      prev.texto += ` ${l}`;
      continue;
    }
    const [, guion, localidad, asterisco, d1, m1, y1, n1, d2, m2, y2, n2] = m;
    const noComunicada = asterisco === "*";
    const esperado = noComunicada ? year - 1 : year;
    if (Number(y1) !== esperado || Number(y2) !== esperado) throw new Error(`Segovia: año inesperado en "${l}"`);
    const fiestas = [
      { fecha: fechaDe(Number(y1), d1!, Number(m1)), nombre: limpiar(n1!) },
      { fecha: fechaDe(Number(y2), d2!, Number(m2)), nombre: limpiar(n2!) },
    ];
    if (fiestas[0]!.fecha === fiestas[1]!.fecha) throw new Error(`Segovia: fecha repetida en "${l}"`);
    if (guion && !municipio) throw new Error(`Segovia: entidad sin municipio: "${l}"`);
    if (!guion) municipio = localidad!;
    out.push({ localidad: localidad!, de: guion ? municipio : null, noComunicada, fiestas, texto: l });
  }
  if (!out.length) throw new Error("Segovia: el anexo está vacío");
  if (out.some((f) => f.noComunicada) && !/^\* AL NO HABER SIDO REMITIDAS/i.test(nota ?? ""))
    throw new Error(`Segovia: hay localidades con "*" y no se encuentra la nota que lo explica`);
  return out;
}

function limpiar(n: string): string {
  const s = n.replace(/\s+/g, " ").trim();
  return GENERICO.test(s) ? "Fiesta local" : s;
}

/** Deshace las abreviaturas del boletín para buscar en el INE: "ALDEALENGUA DE STA. MARIA", "FUENTE EL OLMO DE FDÑA.". */
export function sinAbreviaturas(nombre: string): string {
  return nombre
    .replace(/\bSTA\.\s*/gi, "SANTA ")
    .replace(/\bSTO\.\s*/gi, "SANTO ")
    .replace(/(^|\s)S\.\s*/g, "$1SAN ")
    .replace(/\bM\.ª\s*/gi, "MARÍA ")
    .replace(/\bFDÑA\./gi, "FUENTIDUEÑA")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Localidades del anexo que no son municipios del INE y cuyo municipio el boletín no indica (no van
 * precedidas de "-" bajo ningún municipio). Se omiten y se listan en `omitidas`; cualquier otro nombre que no
 * case hace fallar la importación.
 */
const NO_MUNICIPIOS = ["TEJARES"];

/** "MARTÍN MUÑOZ POSADAS" ↔ "Martín Muñoz de las Posadas": sin "de", "del" ni artículos. */
function sinParticulas(s: string): string {
  return normalizar(s)
    .split(" ")
    .filter((w) => !["de", "del", "la", "las", "los", "el"].includes(w))
    .join(" ");
}

export async function importSegovia(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`Segovia: no hay documento configurado para ${year}`);
  const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
  const filasBop = parseSegovia(await textoDe(buf, "pdf"), year);
  registrarFuente(
    db,
    { id: doc.id, organismo: "Junta de Castilla y León - Oficina Territorial de Trabajo de Segovia", publicacion: "Boletín Oficial de la Provincia de Segovia", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true },
    buf,
  );

  const munis = db
    .query<{ nombre: string; ine_code: string }, [string]>("SELECT nombre, ine_code FROM municipios WHERE provincia_code = ? ORDER BY ine_code")
    .all(PROVINCIA);
  const emparejar = emparejador(db, CCAA, PROVINCIA);
  const aproximados = emparejar.aproximados;
  // el boletín abrevia quitando "de la"/"de las" ("MONTEJO VEGA SERREZUELA"); si no casa de otro modo, se
  // compara sin partículas, y solo vale si da un único municipio
  const buscar = (nombre: string, opciones?: { soloExacto?: boolean }) => {
    const ine = emparejar(sinAbreviaturas(nombre), opciones);
    if (ine || opciones?.soloExacto) return ine;
    const cands = munis.filter((m) => sinParticulas(m.nombre) === sinParticulas(sinAbreviaturas(nombre)));
    if (cands.length !== 1) return null;
    aproximados.push(`"${nombre}" → ${cands[0]!.nombre} (${cands[0]!.ine_code})`);
    return cands[0]!.ine_code;
  };
  const omitidas: string[] = [];
  const noMunicipios = TablaRevisada.conjunto("Segovia: filas que no son municipios del INE", NO_MUNICIPIOS);
  const filas: FilaLocal[] = [];
  const vistos = new Set<string>();
  const sinCasar: string[] = [];
  const entidades: string[] = [];
  const noComunicados: string[] = [];
  for (const f of filasBop) {
    if (!f.de && noMunicipios.has(f.localidad)) {
      omitidas.push(f.texto);
      continue;
    }
    const ine = buscar(f.de ?? f.localidad);
    if (!ine) {
      sinCasar.push(f.de ?? f.localidad);
      continue;
    }
    const entidad = f.de ? capitalizar(f.localidad) : null;
    if (entidad && buscar(f.localidad, { soloExacto: true }))
      throw new Error(`Segovia: la entidad "${f.localidad}" (de ${f.de}) tiene el nombre de un municipio del INE`);
    if (f.noComunicada) {
      noComunicados.push(entidad ? `${entidad} (${f.de})` : f.localidad);
      continue;
    }
    if (entidad) {
      entidades.push(`${entidad} (${f.de})`);
    } else {
      if (vistos.has(ine)) throw new Error(`Segovia: ${f.localidad} (${ine}) aparece dos veces`);
      vistos.add(ine);
    }
    for (const x of f.fiestas) filas.push({ ine_code: ine, entidad, fecha: x.fecha, nombre: x.nombre, evidencia: f.texto });
  }
  noMunicipios.comprobar();
  if (sinCasar.length) throw new Error(`Segovia ${year}: localidades que no casan con el INE:\n  - ${sinCasar.join("\n  - ")}`);

  const r = insertarLocales(db, { fuente: doc.id, year, ccaa: CCAA, filas });
  return {
    id: doc.id,
    municipios: vistos.size,
    total: munis.length,
    faltan: munis.filter((m) => !vistos.has(m.ine_code)).map((m) => m.nombre),
    entidades,
    noComunicados,
    omitidas,
    insertados: r.insertados,
    avisos: r.avisos,
    aproximados: [...new Set(aproximados)],
  };
}
