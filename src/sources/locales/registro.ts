// Registro de los lectores de fiestas locales de comunidad completa (o de provincia), en el orden en que
// se ejecutan con `bun run cli todo` (después de lo anotado a mano en curated/, que prevalece). Cada lector
// es un comando de la CLI con su `clave`; los de un mismo `grupo` (cyl, clm) se ejecutan juntos con
// `bun run cli <grupo> [año] [clave…]`.
import type { Database } from "bun:sqlite";
import { importAlbacete } from "./albacete.ts";
import { importAndalucia } from "./andalucia.ts";
import { importAragon } from "./aragon.ts";
import { importAsturias } from "./asturias.ts";
import { importAvila } from "./avila.ts";
import { importBaleares } from "./baleares.ts";
import { importBurgos } from "./burgos.ts";
import { importCanarias } from "./canarias.ts";
import { importCantabria } from "./cantabria.ts";
import { importCiudadReal } from "./ciudadreal.ts";
import { importCuenca } from "./cuenca.ts";
import { importEuskadi } from "./euskadi.ts";
import { importExtremadura } from "./extremadura.ts";
import { importGalicia } from "./galicia.ts";
import { importGuadalajara } from "./guadalajara.ts";
import { importLeon } from "./leon.ts";
import { importMurcia } from "./murcia.ts";
import { importNavarra } from "./navarra.ts";
import { importPalencia } from "./palencia.ts";
import { importRioja } from "./rioja.ts";
import { importSalamanca } from "./salamanca.ts";
import { importSegovia } from "./segovia.ts";
import { importSoria } from "./soria.ts";
import { importToledo } from "./toledo.ts";
import { importValenciana } from "./valenciana.ts";
import { importValladolid } from "./valladolid.ts";
import { importZamora } from "./zamora.ts";

/** Resultado de un lector, igual para todos (lo que imprime la CLI). */
export interface ResultadoLector {
  /** fuente(s) leída(s); varias unidas con " + " */
  id: string;
  /** municipios con fechas propias / municipios del INE del ámbito del lector */
  municipios: number;
  total: number;
  /** entidades locales menores con fiestas propias */
  entidades: number;
  insertados: number;
  /** municipios (y entidades) sin fechas en el boletín */
  faltan: string[];
  /** nombres emparejados con el INE por aproximación, para revisarlos */
  aproximados: string[];
  avisos: string[];
  /** otras listas que el lector pide revisar: "sustituciones", "unaFecha", "soloNucleos"… */
  revisar: Record<string, string[]>;
}

export interface Lector {
  /** comando de la CLI: `bun run cli <clave> [año]` */
  clave: string;
  /** "Andalucía", "Castilla y León · Ávila"… */
  ambito: string;
  /** boletín o portal del que lee */
  boletin: string;
  /** cyl, clm: provincias de una comunidad que publica un BOP por provincia */
  grupo?: string;
  leer: (db: Database, year: number) => Promise<ResultadoLector[]>;
}

const CONOCIDOS = new Set(["id", "ids", "municipios", "total", "totalMunicipios", "entidades", "insertados", "faltan", "aproximados", "avisos"]);

/** Lleva el resultado de cualquier lector a `ResultadoLector`. */
export function normalizarResultado(r: Record<string, unknown>): ResultadoLector {
  const lista = (v: unknown) => (Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : JSON.stringify(x))) : []);
  const revisar: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(r)) if (!CONOCIDOS.has(k) && Array.isArray(v) && v.length) revisar[k] = lista(v);
  return {
    id: String(r.id),
    municipios: Number(r.municipios),
    total: Number(r.total ?? r.totalMunicipios),
    entidades: Array.isArray(r.entidades) ? r.entidades.length : Number(r.entidades ?? 0),
    insertados: Number(r.insertados),
    faltan: lista(r.faltan),
    aproximados: lista(r.aproximados),
    avisos: lista(r.avisos),
    revisar,
  };
}

const uno =
  (leer: (db: Database, year: number) => Promise<object>) =>
  async (db: Database, year: number): Promise<ResultadoLector[]> => [normalizarResultado((await leer(db, year)) as Record<string, unknown>)];

export const LECTORES: Lector[] = [
  { clave: "andalucia", ambito: "Andalucía", boletin: "BOJA", leer: uno(importAndalucia) },
  { clave: "euskadi", ambito: "País Vasco", boletin: "Open Data Euskadi", leer: uno(importEuskadi) },
  {
    clave: "valenciana",
    ambito: "Comunitat Valenciana",
    boletin: "BOP de Alicante, Castellón y Valencia",
    leer: async (db, year) => {
      // un resultado por provincia; los avisos y aproximados son comunes a las tres
      const r = await importValenciana(db, year);
      return r.resultados.map((p, i) =>
        normalizarResultado({ ...p, ...(i === r.resultados.length - 1 ? { avisos: r.avisos, aproximados: r.aproximados } : {}) }),
      );
    },
  },
  { clave: "galicia", ambito: "Galicia", boletin: "DOG", leer: uno(importGalicia) },
  { clave: "avila", ambito: "Castilla y León · Ávila", boletin: "BOP de Ávila", grupo: "cyl", leer: uno(importAvila) },
  { clave: "burgos", ambito: "Castilla y León · Burgos", boletin: "BOP de Burgos (OCR)", grupo: "cyl", leer: uno(importBurgos) },
  { clave: "leon", ambito: "Castilla y León · León", boletin: "BOP de León (OCR)", grupo: "cyl", leer: uno(importLeon) },
  { clave: "palencia", ambito: "Castilla y León · Palencia", boletin: "BOP de Palencia", grupo: "cyl", leer: uno(importPalencia) },
  { clave: "salamanca", ambito: "Castilla y León · Salamanca", boletin: "BOP de Salamanca", grupo: "cyl", leer: uno(importSalamanca) },
  { clave: "segovia", ambito: "Castilla y León · Segovia", boletin: "BOP de Segovia", grupo: "cyl", leer: uno(importSegovia) },
  { clave: "soria", ambito: "Castilla y León · Soria", boletin: "BOP de Soria", grupo: "cyl", leer: uno(importSoria) },
  { clave: "valladolid", ambito: "Castilla y León · Valladolid", boletin: "BOP de Valladolid", grupo: "cyl", leer: uno(importValladolid) },
  { clave: "zamora", ambito: "Castilla y León · Zamora", boletin: "BOP de Zamora", grupo: "cyl", leer: uno(importZamora) },
  { clave: "albacete", ambito: "Castilla-La Mancha · Albacete", boletin: "BOP de Albacete", grupo: "clm", leer: uno(importAlbacete) },
  { clave: "ciudadreal", ambito: "Castilla-La Mancha · Ciudad Real", boletin: "BOP de Ciudad Real", grupo: "clm", leer: uno(importCiudadReal) },
  { clave: "cuenca", ambito: "Castilla-La Mancha · Cuenca", boletin: "BOP de Cuenca", grupo: "clm", leer: uno(importCuenca) },
  { clave: "guadalajara", ambito: "Castilla-La Mancha · Guadalajara", boletin: "BOP de Guadalajara", grupo: "clm", leer: uno(importGuadalajara) },
  { clave: "toledo", ambito: "Castilla-La Mancha · Toledo", boletin: "BOP de Toledo", grupo: "clm", leer: uno(importToledo) },
  { clave: "canarias", ambito: "Canarias", boletin: "BOC", leer: uno(importCanarias) },
  { clave: "aragon", ambito: "Aragón", boletin: "BOA", leer: uno(importAragon) },
  { clave: "extremadura", ambito: "Extremadura", boletin: "DOE", leer: uno(importExtremadura) },
  { clave: "asturias", ambito: "Principado de Asturias", boletin: "BOPA", leer: uno(importAsturias) },
  { clave: "cantabria", ambito: "Cantabria", boletin: "BOC de Cantabria", leer: uno(importCantabria) },
  { clave: "baleares", ambito: "Illes Balears", boletin: "BOIB", leer: uno(importBaleares) },
  { clave: "murcia", ambito: "Región de Murcia", boletin: "BORM, copia local", leer: uno(importMurcia) },
  { clave: "rioja", ambito: "La Rioja", boletin: "BOR, copia local", leer: uno(importRioja) },
  { clave: "navarra", ambito: "Comunidad Foral de Navarra", boletin: "BON, copia local (solo la fiesta común a toda Navarra)", leer: uno(importNavarra) },
];

/** Grupos de lectores por provincia: cyl → Castilla y León, clm → Castilla-La Mancha. */
export const GRUPOS: Record<string, string> = { cyl: "Castilla y León", clm: "Castilla-La Mancha" };
