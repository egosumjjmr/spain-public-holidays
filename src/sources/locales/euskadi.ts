// Fiestas locales del País Vasco a partir del calendario laboral en datos abiertos del Gobierno Vasco.
// https://opendata.euskadi.eus/contenidos/ds_eventos/calendario_laboral_<año>/opendata/calendario_laboral_<año>.json
//
// Cada fila es un festivo. Hay tres clases:
//   - territory "Todos/denak": festivos de toda la CAE (nacionales/autonómicos; se contrastan con el BOE).
//   - municipalitycode vacío y municipalityEs = territorio: fiesta de todo el territorio histórico
//     (Álava 28-abr, Bizkaia y Gipuzkoa 31-jul). Se carga como fiesta LOCAL de cada municipio.
//   - municipalitycode = CMUN del INE (sin provincia): fiesta propia del municipio, o de una entidad
//     local si el nombre es "Municipio - Entidad" (concejos de Ayala, barrios de Ezkio-Itsaso…).
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { normalizar } from "../../names.ts";
import { contrastarConBoe, distancia, insertarLocales } from "./comun.ts";

const PROVINCIA: Record<string, string> = { "Álava - Araba": "01", Gipuzkoa: "20", Bizkaia: "48" };
const TODA_LA_CAE = "Todos/denak";

export const urlEuskadi = (year: number) =>
  `https://opendata.euskadi.eus/contenidos/ds_eventos/calendario_laboral_${year}/opendata/calendario_laboral_${year}.json`;

interface Fila {
  date: string;
  descripcionEs: string;
  descriptionEu: string;
  municipalityEs: string;
  territory: string;
  municipalitycode: number | string;
}

export interface FestivoEuskadi {
  fecha: string;
  nombre: string;
  provincia: string;
  /** null = fiesta de todo el territorio histórico */
  cmun: string | null;
  municipio: string | null;
  entidad: string | null;
  evidencia: string;
}

export interface ParseEuskadi {
  cae: { fecha: string; nombre: string }[];
  festivos: FestivoEuskadi[];
}

function fecha(s: string, year: number): string {
  const m = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!m) throw new Error(`Euskadi: fecha con formato inesperado "${s}"`);
  if (Number(m[1]) !== year) throw new Error(`Euskadi: fecha ${s} fuera del año ${year}`);
  return `${m[1]}-${m[2]!.padStart(2, "0")}-${m[3]!.padStart(2, "0")}`;
}

export function parseEuskadi(json: unknown, year: number): ParseEuskadi {
  if (!Array.isArray(json)) throw new Error("Euskadi: se esperaba un array de festivos");
  const cae: ParseEuskadi["cae"] = [];
  const festivos: FestivoEuskadi[] = [];
  for (const f of json as Fila[]) {
    if (!f.date && !f.territory && !f.municipalityEs) continue; // fila vacía al final del fichero
    const nombre = f.descripcionEs.trim();
    const evidencia = JSON.stringify({ date: f.date, descripcionEs: f.descripcionEs, municipalityEs: f.municipalityEs.trim(), territory: f.territory, municipalitycode: f.municipalitycode });
    if (f.territory === TODA_LA_CAE) {
      cae.push({ fecha: fecha(f.date, year), nombre });
      continue;
    }
    const provincia = PROVINCIA[f.territory];
    if (!provincia) throw new Error(`Euskadi: territorio desconocido "${f.territory}"`);
    if (f.municipalitycode === "") {
      if (f.municipalityEs.trim() !== f.territory) throw new Error(`Euskadi: fila sin código de municipio que no es de territorio: ${evidencia}`);
      festivos.push({ fecha: fecha(f.date, year), nombre, provincia, cmun: null, municipio: null, entidad: null, evidencia });
      continue;
    }
    const cmun = String(f.municipalitycode).padStart(3, "0");
    if (!/^\d{3}$/.test(cmun)) throw new Error(`Euskadi: código de municipio inválido: ${evidencia}`);
    // "Ayala - Agiñaga": entidad local. Ojo: "Bidania-Goiatz  - Bidania" (guion sin espacios = nombre).
    const [municipio, ...resto] = f.municipalityEs.trim().split(/\s+-\s+/);
    const entidad = resto.length ? resto.join(" - ").trim() : null;
    festivos.push({ fecha: fecha(f.date, year), nombre, provincia, cmun, municipio: municipio!.trim(), entidad, evidencia });
  }
  if (!cae.length || !festivos.length) throw new Error("Euskadi: el fichero no trae festivos de la CAE o de municipios");
  // "Iruña de Oca - Nanclares de la Oca", "Leaburu - Txarama": si un municipio solo aparece con UNA
  // entidad y sin fila propia, es el municipio nombrado junto a su núcleo principal, no una entidad.
  const porMunicipio = Map.groupBy(festivos.filter((f) => f.cmun), (f) => f.provincia + f.cmun);
  for (const filas of porMunicipio.values()) {
    const entidades = new Set(filas.map((f) => f.entidad));
    if (entidades.size === 1 && !entidades.has(null)) for (const f of filas) f.entidad = null;
  }
  return { cae, festivos };
}

/** ¿El nombre del JSON corresponde al del INE? (bilingüe "Donostia/San Sebastián" ↔ "Donostia-San Sebastian") */
export function mismoMunicipio(json: string, ine: string): boolean {
  const n = (s: string) => normalizar(s.replace(/[-/]/g, " "));
  const a = n(json);
  const variantes = [ine, ...ine.split("/")].map(n);
  // grafías vasca/castellana: Belauntza/Belaunza, Kripan/Cripan → hasta 2 letras de diferencia
  return variantes.some((v) => v === a || v.includes(a) || a.includes(v) || (Math.min(a.length, v.length) >= 6 && distancia(a, v) <= 2));
}


export async function importEuskadi(db: Database, year: number) {
  const url = urlEuskadi(year);
  const buf = await fetchBytes(url);
  const { cae, festivos } = parseEuskadi(JSON.parse(new TextDecoder().decode(buf)), year);
  const id = `OPENDATA-Euskadi-calendario-laboral-${year}`;
  registrarFuente(
    db,
    {
      id,
      organismo: "Gobierno Vasco",
      publicacion: "Open Data Euskadi",
      titulo: `Calendario laboral ${year} de Euskadi (festivos de la CAE, de cada territorio histórico y de cada municipio), conjunto de datos abiertos`,
      url,
      urlDatos: url,
      oficial: true,
    },
    buf,
  );

  // 1. Los festivos de toda la CAE deben ser los mismos que da el BOE para el País Vasco.
  const avisos = contrastarConBoe(db, "16", year, cae.map((f) => f.fecha));

  // 2. Cada código debe existir en el INE y su nombre coincidir.
  const munis = db
    .query<{ ine_code: string; nombre: string; provincia_code: string }, []>(
      "SELECT ine_code, nombre, provincia_code FROM municipios WHERE ccaa_code = '16'",
    )
    .all();
  const porCodigo = new Map(munis.map((m) => [m.ine_code, m]));
  const errores: string[] = [];
  for (const f of festivos) {
    if (!f.cmun) continue;
    const m = porCodigo.get(f.provincia + f.cmun);
    if (!m) errores.push(`${f.provincia}${f.cmun} (${f.municipio}) no existe en el INE`);
    else if (!mismoMunicipio(f.municipio!, m.nombre)) errores.push(`${m.ine_code}: el JSON dice "${f.municipio}" y el INE "${m.nombre}"`);
  }
  if (errores.length) throw new Error(`Euskadi ${year}: códigos de municipio dudosos:\n  - ${[...new Set(errores)].join("\n  - ")}`);

  // 3. Filas a insertar: fiesta del territorio + fiesta propia, para cada municipio y cada entidad.
  const territorio = new Map<string, FestivoEuskadi[]>();
  for (const f of festivos.filter((f) => !f.cmun)) territorio.set(f.provincia, [...(territorio.get(f.provincia) ?? []), f]);
  type Fila = { ine: string; entidad: string | null; f: FestivoEuskadi };
  const filas: Fila[] = [];
  for (const m of munis) {
    for (const f of territorio.get(m.provincia_code) ?? []) filas.push({ ine: m.ine_code, entidad: null, f });
  }
  for (const f of festivos.filter((f) => f.cmun)) {
    const ine = f.provincia + f.cmun;
    filas.push({ ine, entidad: f.entidad, f });
  }
  // las entidades también celebran la fiesta del territorio (sus fiestas sustituyen a las del municipio)
  const entidades = new Map<string, Set<string>>();
  for (const f of festivos) if (f.entidad) entidades.set(f.provincia + f.cmun, (entidades.get(f.provincia + f.cmun) ?? new Set()).add(f.entidad));
  for (const [ine, ents] of entidades) {
    for (const entidad of ents) for (const f of territorio.get(ine.slice(0, 2)) ?? []) filas.push({ ine, entidad, f });
  }

  // 4. Lo anotado a mano (curated, contra el boletín) prevalece: se contrasta y no se duplica.
  const r = insertarLocales(db, {
    fuente: id,
    year,
    ccaa: "16",
    filas: filas.map((x) => ({ ine_code: x.ine, fecha: x.f.fecha, nombre: x.f.nombre, entidad: x.entidad, evidencia: x.f.evidencia })),
  });
  avisos.push(...r.avisos);
  const insertados = r.insertados;

  const cubiertos = new Set(filas.filter((r) => !r.entidad).map((r) => r.ine));
  const sinPropia = munis.filter((m) => !festivos.some((f) => f.cmun && f.provincia + f.cmun === m.ine_code && !f.entidad));
  return {
    id,
    insertados,
    municipios: cubiertos.size,
    totalMunicipios: munis.length,
    entidades: [...entidades.values()].reduce((n, s) => n + s.size, 0),
    sinPropia: sinPropia.map((m) => m.nombre),
    avisos,
  };
}
