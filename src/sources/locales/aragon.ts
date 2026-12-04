// Fiestas locales de Aragón: resolución anual del Director General de Trabajo (BOA) con un anexo por
// provincia (Huesca, Teruel, Zaragoza). Cada municipio va en una línea con guion y sus entidades (pueblos,
// pedanías) debajo, con viñeta:
//   - Alcalá del Obispo. 28 de mayo y 27 de septiembre.
//   • Pueyo de Fañanás. 29 de abril y 15 de octubre.
//   - Almudévar. 15 de mayo y 8 de septiembre. San Isidro y La Virgen de la Corona.
// La relación es la de "la mayoría de los ayuntamientos": los que comunican tarde salen en una resolución
// complementaria (en 2026, la de 10 de marzo de 2026), que se añadirá a DOCUMENTOS cuando se publique.
//
// Se lee el PDF y no el texto HTML que da el BOA en sus datos abiertos (campo "Texto" del JSON de
// búsqueda): ese texto pierde los guiones y viñetas, y con ellos qué filas son entidades de qué municipio.
//
// Nombres: el boletín da los nombres de las fiestas en una lista aparte ("22 de enero y 10 de agosto.
// San Vicente y San Lorenzo."). Se asignan por orden solo si hay tantos nombres como fechas; si no (un
// nombre para dos fechas, tres para dos…), no se adivina: "Fiesta local" y queda en `nombresAmbiguos`.
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { normalizar } from "../../names.ts";
import { textoDe } from "../../texto.ts";
import { articuloDelante, emparejador, fechasConNombre, insertarLocales, TablaRevisada, type Emparejador, type FilaLocal } from "./comun.ts";

const CCAA = "02";
const PROVINCIAS: Record<string, string> = { huesca: "22", teruel: "44", zaragoza: "50" };

export interface DocumentoAragon {
  id: string;
  titulo: string;
  fecha: string;
  url: string;
  urlDatos: string;
  /** "principal": la relación anual; "complementaria": fija de nuevo la fila entera de algunos municipios */
  tipo: "principal" | "complementaria";
}

/** Por año, en orden de publicación. Mismos metadatos que curated/fiestas-locales.json ("documentos"). */
export const DOCUMENTOS: Record<number, DocumentoAragon[]> = {
  2027: [
    {
      id: "BOA-Res-20261113-FiestasLocales2027",
      titulo:
        "RESOLUCIÓN de 13 de noviembre de 2026, del Director General de Trabajo, por la que se determinan las fiestas laborales, de carácter retribuido, no recuperables e inhábiles, para el año 2027, en los municipios de las provincias de Huesca, Teruel y Zaragoza.",
      fecha: "2026-11-27",
      url: "https://www.aragon.es/trabajo-y-relaciones-laborales/calendario-laboral",
      urlDatos: "https://www.boa.aragon.es/cgi-bin/EBOA/BRSCGI?CMD=VEROBJ&MLKOB=1476882940808",
      tipo: "principal",
    },
  ],
};

const ORGANISMO = "Dirección General de Trabajo (Departamento de Economía, Competitividad y Empleo, Gobierno de Aragón)";

/**
 * Filas con guion que no son municipios del INE sino entidades, sin que el boletín diga de cuál dependen
 * (las de La Sotonera van detrás de "Sotonera (La) (Bolea)" con guion en vez de viñeta; Ontinar de Salz y
 * Sofuentes van sueltas, en orden alfabético entre los municipios de Zaragoza). Municipio y
 * unidad poblacional según el Nomenclátor del INE (relación de unidades poblacionales a 1-1-2025,
 * https://www.ine.es/nomen2/). Una fila que no casa con el INE ni está aquí hace parar el importador.
 */
export const ENTIDADES: Record<string, { ine: string; municipio: string; unidad: string; nombre: string }> = {
  "22/anies": { ine: "22904", municipio: "La Sotonera", unidad: "22904000100", nombre: "Aniés" },
  "22/esquedas": { ine: "22904", municipio: "La Sotonera", unidad: "22904000300", nombre: "Esquedas" },
  "22/lierta": { ine: "22904", municipio: "La Sotonera", unidad: "22904000400", nombre: "Lierta" },
  "22/plasencia": { ine: "22904", municipio: "La Sotonera", unidad: "22904000500", nombre: "Plasencia del Monte" },
  "22/puibolea": { ine: "22904", municipio: "La Sotonera", unidad: "22904000600", nombre: "Puibolea" },
  "22/quinzano": { ine: "22904", municipio: "La Sotonera", unidad: "22904000700", nombre: "Quinzano" },
  // filas sueltas en el anexo de Zaragoza
  "50/ontinar de salz": { ine: "50298", municipio: "Zuera", unidad: "50298000700", nombre: "Ontinar de Salz" },
  "50/sofuentes": { ine: "50248", municipio: "Sos del Rey Católico", unidad: "50248000400", nombre: "Sofuentes" },
};

/**
 * Filas de entidad que juntan varias entidades que el boletín da también por separado justo debajo
 * ("• Buera y Huerta de Vero. 20 de enero y 27 de agosto." y luego "• Huerta de Vero. 20 de enero." /
 * "• Buera. 27 de agosto."): no son una entidad y se omiten. Para si alguna deja de aparecer.
 */
export const OMITIR: string[] = ["22/Santa Maria de Dulcis (Huerta de Vero)/Buera y Huerta de Vero"];

/** Santos que se celebran juntos: su "y" no separa dos fiestas. */
const JUNTOS = ["San Fabián y San Sebastián", "San Abdón y San Senén", "San Cosme y San Damián", "Santas Nunilo y Alodia", "Santa Justa y Rufina"];

export interface EntradaAragon {
  provincia: string;
  /** Municipio o entidad, tal como lo escribe el boletín */
  nombre: string;
  /** null = fila de municipio (guion); si no, municipio (en el boletín) del que cuelga la entidad (viñeta) */
  de: string | null;
  fiestas: { fecha: string; nombre: string }[];
  /** lista de nombres que no se ha podido repartir entre las fechas */
  nombresAmbiguos: string | null;
  /** fila sin fechas ("no comunicado"…): se omite y se avisa */
  sinFecha: boolean;
  texto: string;
}

const MES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre";
const FECHA = `\\d{1,2}(?:\\s+(?:de\\s+)?(?:${MES})\\b)?`;
// "Nombre. 22 de enero y 11 de octubre. Nombres." / "Aneto: 29 de marzo…" / "Tramaced.10 de febrero…"
const FILA = new RegExp(`^(.+?)\\s*[.:]\\s*(${FECHA}(?:\\s*(?:y|/|,)\\s*${FECHA})*)\\s*(?:\\.\\s*(.*?))?\\.?$`, "i");
const CABECERA = /^Relación de días festivos de carácter local de los distintos municipios de la provincia de (\S+) para el año (\d{4})\.$/;
// cabecera y pie de cada página del BOA
const RUIDO = /^(BOLETÍN OFICIAL DE ARAGÓN|\d{1,2} de \p{L}+ de \d{4} Número \d+|csv: BOA\d+|\d+)$/u;

/** "San Isidro y La Virgen de la Corona" → ["San Isidro", "La Virgen de la Corona"]. */
export function nombresDe(lista: string): string[] {
  let s = lista.trim();
  if (!s) return [];
  JUNTOS.forEach((j, i) => (s = s.replaceAll(j, `\u0000${i}\u0000`)));
  const partes: string[] = [];
  for (const p of s.split(/\s*(?:,|\by\b)\s*/)) {
    if (!p) continue;
    // "Virgen de la Vega y del Rosario": lo que empieza en minúscula sigue al nombre anterior
    if (partes.length && /^\p{Ll}/u.test(p)) partes[partes.length - 1] += ` y ${p}`;
    else partes.push(p);
  }
  return partes.map((p) => p.replace(/\u0000(\d+)\u0000/g, (_, i) => JUNTOS[Number(i)]!));
}

/** Reparte los nombres entre las fechas, o null si no hay tantos como fechas. */
function repartir(fechas: string[], lista: string): { nombres: string[]; ambiguo: boolean } {
  const ns = nombresDe(lista);
  if (!ns.length) return { nombres: fechas.map(() => "Fiesta local"), ambiguo: false };
  if (ns.length === fechas.length) return { nombres: ns, ambiguo: false };
  return { nombres: fechas.map(() => "Fiesta local"), ambiguo: true };
}

export function parseAragon(texto: string, year: number): EntradaAragon[] {
  const lineas = texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  const ini = lineas.indexOf("ANEXO.");
  if (ini < 0) throw new Error("Aragón: no se encuentra el anexo");
  // une cada fila (que empieza por guion, viñeta o "Relación…") con sus líneas de continuación
  const filas: string[] = [];
  for (const l of lineas.slice(ini + 1)) {
    if (!l || RUIDO.test(l)) continue;
    if (/^[-•] ?/.test(l) || l.startsWith("Relación de días festivos")) filas.push(l);
    else if (filas.length) filas[filas.length - 1] += ` ${l}`;
    else throw new Error(`Aragón: texto antes de la primera fila del anexo: "${l}"`);
  }
  const out: EntradaAragon[] = [];
  let provincia: string | null = null;
  let municipio: string | null = null;
  const provinciasVistas: string[] = [];
  for (const f of filas) {
    if (f.startsWith("Relación")) {
      const c = f.match(CABECERA);
      if (!c) throw new Error(`Aragón: cabecera de provincia que no se entiende: "${f}"`);
      if (Number(c[2]) !== year) throw new Error(`Aragón: el anexo es de ${c[2]} y se pedía ${year}`);
      provincia = PROVINCIAS[normalizar(c[1]!)] ?? null;
      if (!provincia) throw new Error(`Aragón: provincia desconocida "${c[1]}"`);
      provinciasVistas.push(provincia);
      municipio = null;
      continue;
    }
    if (!provincia) throw new Error(`Aragón: fila antes de la primera provincia: "${f}"`);
    const entidad = f.startsWith("•");
    const cuerpo = f.replace(/^[-•] ?/, "").trim();
    if (entidad && !municipio) throw new Error(`Aragón: entidad sin municipio delante: "${f}"`);
    const m = cuerpo.match(FILA);
    if (!m) {
      // sin ninguna cifra: "no comunicado" o similar → se omite y se avisa; con cifras: el formato ha cambiado
      if (/\d/.test(cuerpo)) throw new Error(`Aragón: fila que no se entiende: "${f}"`);
      out.push({ provincia, nombre: cuerpo.replace(/[.:].*$/, "").trim(), de: entidad ? municipio : null, fiestas: [], nombresAmbiguos: null, sinFecha: true, texto: f });
      continue;
    }
    const nombre = m[1]!.trim();
    const lista = (m[3] ?? "").trim();
    if (/\d/.test(lista)) throw new Error(`Aragón: fechas mezcladas con los nombres: "${f}"`);
    const { fiestas: fs, repetidas } = fechasConNombre(m[2]!, year);
    if (repetidas.length) throw new Error(`Aragón: fecha repetida en "${f}"`);
    if (fs.length < 1 || fs.length > 2) throw new Error(`Aragón: se esperaban 1 o 2 fechas en "${f}"`);
    const fechas = fs.map((x) => x.fecha);
    const { nombres, ambiguo } = repartir(fechas, lista);
    out.push({
      provincia,
      nombre,
      de: entidad ? municipio : null,
      fiestas: fechas.map((fecha, i) => ({ fecha, nombre: nombres[i]! })),
      nombresAmbiguos: ambiguo ? lista : null,
      sinFecha: false,
      texto: f,
    });
    if (!entidad) municipio = nombre;
  }
  if (provinciasVistas.join() !== "22,44,50") throw new Error(`Aragón: se esperaban los anexos de Huesca, Teruel y Zaragoza y hay ${provinciasVistas.join(", ")}`);
  return out;
}

/**
 * Municipio de una fila con guion. "Isábena (La Puebla de Roda)", "Sotonera (La) (Bolea)": el paréntesis
 * final que no es un artículo es la capitalidad; se prueba el nombre sin él y, si no, el del paréntesis
 * ("Veracruz (Beranuy)", que el INE llama Beranuy). Luego la tabla ENTIDADES y, al final, por aproximación.
 */
function municipioDe(buscar: Emparejador, provincia: string, nombre: string): { ine: string; entidad: string | null } | null {
  const exacto = buscar(nombre, { soloExacto: true });
  if (exacto) return { ine: exacto, entidad: null };
  const p = nombre.match(/^(.+?)\s*\(([^()]+)\)$/);
  if (p && !/^(el|la|los|las)$/i.test(p[2]!)) {
    const ines = new Set([buscar(p[1]!, { soloExacto: true }), buscar(p[2]!, { soloExacto: true })].filter((x): x is string => !!x));
    if (ines.size === 1) return { ine: [...ines][0]!, entidad: null };
    if (ines.size > 1) return null; // los dos nombres casan con municipios distintos: no se elige
  }
  const ent = ENTIDADES[`${provincia}/${normalizar(nombre)}`];
  if (ent) return { ine: ent.ine, entidad: ent.nombre };
  const ine = buscar(p && !/^(el|la|los|las)$/i.test(p[2]!) ? p[1]! : nombre);
  return ine ? { ine, entidad: null } : null;
}

export async function importAragon(db: Database, year: number) {
  const docs = DOCUMENTOS[year];
  if (!docs?.length) throw new Error(`Aragón: no hay documentos configurados para ${year}`);
  const buscadores = new Map<string, Emparejador>();
  const buscarEn = (prov: string) => buscadores.get(prov) ?? buscadores.set(prov, emparejador(db, CCAA, prov)).get(prov)!;
  const nombreIne = db.prepare<{ nombre: string }, [string]>("SELECT nombre FROM municipios WHERE ine_code = ?");

  type Vigente = { ine: string; entidad: string | null; e: EntradaAragon; doc: DocumentoAragon };
  const vigente = new Map<string, Vigente>();
  const sinCasar: string[] = [];
  const sinFecha: string[] = [];
  const omitidas: string[] = [];
  const sustituciones: string[] = [];
  const avisos: string[] = [];
  const omitir = TablaRevisada.conjunto("Aragón: filas a omitir", OMITIR);

  for (const doc of docs) {
    const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
    const entradas = parseAragon(await textoDe(buf, "pdf"), year);
    registrarFuente(db, { id: doc.id, organismo: ORGANISMO, publicacion: "BOA", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true }, buf);
    const ineDe = new Map<string, string>(); // municipio del boletín → INE, para sus entidades
    const enEste = new Set<string>();
    for (const e of entradas) {
      const buscar = buscarEn(e.provincia);
      if (omitir.has(`${e.provincia}/${e.de ?? ""}/${e.nombre}`.replace(/\/\//, "/"))) {
        omitidas.push(`${e.texto} [${doc.id}]`);
        continue;
      }
      let u: { ine: string; entidad: string | null } | null;
      if (e.de === null) u = municipioDe(buscar, e.provincia, e.nombre);
      else {
        const padre = ineDe.get(e.de);
        if (!padre) continue; // el municipio no casó: ya está en sinCasar
        const exacto = buscar(e.nombre, { soloExacto: true });
        if (exacto && exacto !== padre) {
          // el nombre de la entidad es el de otro municipio de la provincia: no se adivina
          throw new Error(`Aragón: "${e.nombre}" aparece como entidad de ${e.de}, pero es el municipio ${nombreIne.get(exacto)?.nombre} (${exacto}): revisar a mano`);
        }
        u = { ine: padre, entidad: articuloDelante(e.nombre) };
      }
      if (!u) {
        if (e.de === null) sinCasar.push(`${e.nombre} (${e.provincia}, ${doc.id})`);
        continue;
      }
      if (e.de === null && !u.entidad) ineDe.set(e.nombre, u.ine);
      if (e.sinFecha) {
        sinFecha.push(`${e.texto} (${u.entidad ? `entidad de ${nombreIne.get(u.ine)?.nombre}, ` : ""}${u.ine}) [${doc.id}]`);
        continue;
      }
      const clave = u.entidad ? `${u.ine}/${normalizar(u.entidad)}` : u.ine;
      if (enEste.has(clave)) throw new Error(`Aragón: ${e.nombre} (${clave}) aparece dos veces en ${doc.id}`);
      enEste.add(clave);
      const antes = vigente.get(clave);
      if (antes) {
        if (doc.tipo !== "complementaria") throw new Error(`Aragón: ${e.nombre} (${clave}) ya estaba en ${antes.doc.id} y ${doc.id} no es complementaria`);
        sustituciones.push(`${e.nombre} (${clave}): ${antes.e.fiestas.map((f) => f.fecha).join(", ")} [${antes.doc.id}] → ${e.fiestas.map((f) => f.fecha).join(", ")} [${doc.id}]`);
      }
      vigente.set(clave, { ...u, e, doc });
    }
  }
  omitir.comprobar();
  if (sinCasar.length) throw new Error(`Aragón ${year}: municipios que no casan con el INE:\n  - ${sinCasar.join("\n  - ")}`);

  const porDoc = new Map<string, FilaLocal[]>(docs.map((d) => [d.id, []]));
  const entidades: string[] = [];
  const nombresAmbiguos: string[] = [];
  const conFechas = new Set<string>();
  for (const [clave, { ine, entidad, e, doc }] of vigente) {
    if (entidad) entidades.push(`${entidad} (${nombreIne.get(ine)?.nombre}, ${ine})`);
    else conFechas.add(ine);
    if (e.nombresAmbiguos) nombresAmbiguos.push(`${e.nombre} (${clave}): ${e.fiestas.map((f) => f.fecha).join(", ")} ← "${e.nombresAmbiguos}"`);
    for (const f of e.fiestas) porDoc.get(doc.id)!.push({ ine_code: ine, entidad, fecha: f.fecha, nombre: f.nombre, evidencia: e.texto });
  }

  let insertados = 0;
  for (const doc of docs) {
    const r = insertarLocales(db, { fuente: doc.id, year, ccaa: CCAA, filas: porDoc.get(doc.id)! });
    insertados += r.insertados;
    avisos.push(...r.avisos);
  }

  const munis = db
    .query<{ nombre: string; ine_code: string; provincia_code: string }, [string]>("SELECT nombre, ine_code, provincia_code FROM municipios WHERE ccaa_code = ? ORDER BY ine_code")
    .all(CCAA);
  const porProvincia = Object.fromEntries(
    Object.values(PROVINCIAS).map((p) => {
      const ms = munis.filter((m) => m.provincia_code === p);
      return [p, { municipios: ms.filter((m) => conFechas.has(m.ine_code)).length, total: ms.length }];
    }),
  );
  return {
    id: docs.map((d) => d.id).join(" + "),
    municipios: conFechas.size,
    total: munis.length,
    porProvincia,
    // municipios del INE sin fila en ningún documento (la resolución recoge "la mayoría"; el resto, en la complementaria)
    faltan: munis.filter((m) => !conFechas.has(m.ine_code)).map((m) => `${m.nombre} (${m.ine_code})`),
    entidades,
    sinFecha,
    omitidas,
    nombresAmbiguos,
    sustituciones,
    insertados,
    avisos,
    aproximados: [...buscadores.values()].flatMap((b) => b.aproximados),
  };
}
