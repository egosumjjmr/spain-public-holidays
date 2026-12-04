// Piezas comunes a los lectores de fiestas locales de comunidad completa (src/sources/locales/<ccaa>.ts).
import type { Database } from "bun:sqlite";
import { normalizar } from "../../names.ts";

// ── Meses ────────────────────────────────────────────────────────────────────
const MESES: string[][] = [
  ["enero", "gener", "xaneiro", "urtarrila"],
  ["febrero", "febrer", "febreiro", "otsaila"],
  ["marzo", "marc", "martxoa"],
  ["abril", "apirila"],
  ["mayo", "maig", "maio", "maiatza"],
  ["junio", "juny", "xuno", "ekaina"],
  ["julio", "juliol", "xullo", "uztaila"],
  ["agosto", "agost", "abuztua"],
  ["septiembre", "setiembre", "setembre", "setembro", "iraila"],
  ["octubre", "outubro", "urria"],
  ["noviembre", "novembre", "novembro", "azaroa"],
  ["diciembre", "desembre", "decembro", "abendua"],
];

/** "Septiembre" → 9. Lanza si no es un mes: mejor fallar que inventar una fecha. */
export function numeroMes(nombre: string): number {
  const n = normalizar(nombre);
  const i = MESES.findIndex((ms) => ms.includes(n));
  if (i < 0) throw new Error(`mes desconocido: "${nombre}"`);
  return i + 1;
}

/** (2027, "30", "Marzo") → "2027-03-30", comprobando que la fecha existe. */
export function fechaDe(year: number, dia: string | number, mes: string | number): string {
  const m = typeof mes === "number" ? mes : numeroMes(mes);
  const d = Number(dia);
  const iso = `${year}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const t = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(t.getTime()) || t.getUTCDate() !== d) throw new Error(`fecha inexistente: ${dia} de ${mes} de ${year}`);
  return iso;
}

// ── Fechas con nombre: "16 de agosto, viernes, El Cristo y 7 de diciembre, San Ambrosio" ──
// el día de la semana solo si va suelto ("viernes, El Cristo"), no en "lunes de la Magdalena"
const DIAS_SEMANA = /^(lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo)(?:[,.]\s*|$)/i;
const GENERICO = /^(fiestas?|festes|festa|festivos?)( locales?| locals?)?$/i;

export interface Fiesta {
  fecha: string;
  nombre: string;
}

function esMes(palabra: string | undefined): number | null {
  if (!palabra) return null;
  try {
    return numeroMes(palabra);
  } catch {
    return null;
  }
}

function limpiarNombre(s: string): string {
  const n = s
    .replace(/^[\s,;:.]+/, "")
    .replace(/^de \d{4}\b[,.]?\s*/i, "") // "24 de junio de 2027 San Juan"
    .replace(DIAS_SEMANA, "")
    .replace(/[\s,;.]+$/, "")
    .replace(/(^|\s+)(y|i)$/i, "") // "5 de abril y 22 de mayo": la "y" que une dos fechas no es un nombre
    .replace(/[\s,;.]+$/, "")
    .trim();
  return !n || GENERICO.test(n) ? "Fiesta local" : n.charAt(0).toUpperCase() + n.slice(1);
}

/**
 * "16 de agosto, viernes, El Cristo y 7 de diciembre, San Ambrosio" → fechas con nombre.
 * "16 y 25 de agosto": el día sin mes toma mes (y nombre) de la fecha siguiente. "24 de junio de 2027"
 * no confunde el año con un día.
 */
export function fechasConNombre(texto: string, year: number): { fiestas: Fiesta[]; repetidas: string[] } {
  const re = /(?<!\d)(\d{1,2})(?!\d)(?:\s*(?:de\s+|d['’´]\s*)?([\p{L}]+))?/gu;
  type M = { dia: string; mes: number | null; ini: number; fin: number };
  const ms: M[] = [];
  for (const m of texto.matchAll(re)) {
    const mes = esMes(m[2]);
    const fin = m.index! + (mes ? m[0].length : m[1]!.length);
    ms.push({ dia: m[1]!, mes, ini: m.index!, fin });
  }
  const nombres = ms.map((m, i) => limpiarNombre(texto.slice(m.fin, ms[i + 1]?.ini ?? texto.length)));
  for (let i = ms.length - 1; i >= 0; i--) {
    if (ms[i]!.mes) continue;
    const sig = ms[i + 1];
    if (!sig?.mes) throw new Error(`fecha sin mes en "${texto}"`);
    ms[i]!.mes = sig.mes;
    nombres[i] = nombres[i + 1]!;
  }
  const fiestas: Fiesta[] = [];
  const repetidas: string[] = [];
  ms.forEach((m, i) => {
    const fecha = fechaDe(year, m.dia, m.mes!);
    if (fiestas.some((f) => f.fecha === fecha)) repetidas.push(fecha);
    else fiestas.push({ fecha, nombre: nombres[i]! });
  });
  return { fiestas, repetidas };
}

// ── Fechas sin nombre: "24 de junio", "2 y 3 de febrero", "15 de mayo y 17 de agosto" ──
const MES_FECHAS = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre";
const FECHAS_SIMPLES = new RegExp(`^(\\d{1,2})(?:\\s+(?:de\\s+)?(${MES_FECHAS}))?(?:\\s+y\\s+(\\d{1,2})\\s+(?:de\\s+)?(${MES_FECHAS}))?$`, "i");

/**
 * "24 de junio", "2 y 3 de febrero", "15 de mayo y 17 de agosto", "14 junio" → fechas ISO.
 * Cualquier otra forma lanza: mejor parar que perder o inventar una fecha.
 */
export function fechasDe(texto: string, year: number): string[] {
  const m = texto.trim().match(FECHAS_SIMPLES);
  if (!m) throw new Error(`fechas que no se entienden: "${texto}"`);
  const [, d1, m1, d2, m2] = m;
  if (!m1 && !m2) throw new Error(`fecha sin mes: "${texto}"`);
  const fechas = [fechaDe(year, d1!, m1 ?? m2!)];
  if (d2) fechas.push(fechaDe(year, d2, m2!));
  if (new Set(fechas).size !== fechas.length) throw new Error(`fecha repetida en "${texto}"`);
  return fechas;
}

/** "SAN LEONARDO DE YAGÜE" sí; "Villartoso", "Población de Soto" no. */
export function enMayusculas(s: string): boolean {
  return /\p{Lu}/u.test(s) && s === s.toLocaleUpperCase("es");
}

const GENERICO_SIMPLE = /^(fiestas?|festividad|festivos?)( locale?s?)?$/i;
/** Nombre de fiesta tal cual, o "Fiesta local" si viene vacío o genérico ("Fiestas locales", "Festividad Local"). */
export const nombreFiesta = (s: string | undefined) => (!s?.trim() || GENERICO_SIMPLE.test(s.trim()) ? "Fiesta local" : s.trim());

// ── Emparejar nombres del boletín con el INE ────────────────────────────────
/** Como `normalizar`, pero la ñ no se confunde con la n ("Píñar" ≠ "Pinar, El"). */
function clave(s: string): string {
  return normalizar(s.replace(/ñ/gi, "ny"));
}

/** Claves por las que se puede buscar un municipio: "Alcázares, Los" → "los alcazares", "alcazares". */
function claves(nombre: string): string[] {
  const out = new Set<string>();
  for (const parte of [nombre, ...nombre.split("/")]) {
    const p = parte.trim();
    // artículo pospuesto, con coma ("Unión, La") o entre paréntesis ("UNION (LA)")
    const m = p.match(/^(.*?)\s*(?:,\s*|\()\s*([^,()]+?)\)?$/);
    if (m) {
      out.add(clave(`${m[2]} ${m[1]}`));
      out.add(clave(m[1]!));
    }
    out.add(clave(p));
  }
  // sin "de/del/d'" ("HUÉTOR SANTILLÁN" ↔ "Huétor de Santillán"; "RÀFOL DE ALMÚNIA" ↔ "Ràfol d'Almúnia")
  for (const k of [...out]) out.add(k.replace(/ (de|del|d) /g, " "));
  // sin artículo inicial ("LA FRONTERA" ↔ "Frontera"; "EL CARPIO" ↔ "Carpio"). Si así casara con dos
  // municipios distintos, el emparejador no elige ninguno.
  for (const k of [...out]) out.add(k.replace(/^(el|la|los|las|l|els|les|o|a|os|as) /, ""));
  return [...out].filter(Boolean);
}

export interface Emparejador {
  /** Código INE del nombre, o null si no casa con ninguno (o casa con varios). */
  (nombre: string, opciones?: { soloExacto?: boolean }): string | null;
  /** Emparejamientos por prefijo ("FUENTE ALAMO" → "Fuente Álamo de Murcia"), para revisarlos. */
  aproximados: string[];
}

/** Busca por nombre entre los municipios de una comunidad (o de una provincia, con `provincia`). */
export function emparejador(db: Database, ccaa: string, provincia?: string): Emparejador {
  const munis = db
    .query<{ ine_code: string; nombre_oficial: string; nombre: string; provincia_code: string }, [string]>(
      "SELECT ine_code, nombre_oficial, nombre, provincia_code FROM municipios WHERE ccaa_code = ?",
    )
    .all(ccaa)
    .filter((m) => !provincia || m.provincia_code === provincia);
  const indice = new Map<string, Set<string>>();
  for (const m of munis) {
    for (const k of [...claves(m.nombre_oficial), ...claves(m.nombre)]) indice.set(k, (indice.get(k) ?? new Set()).add(m.ine_code));
  }
  const nombreDe = new Map(munis.map((m) => [m.ine_code, m.nombre]));
  const buscar = ((nombre: string, opciones?: { soloExacto?: boolean }) => {
    const encontrados = new Set<string>();
    for (const k of claves(nombre)) for (const ine of indice.get(k) ?? []) encontrados.add(ine);
    if (encontrados.size === 1) return [...encontrados][0]!;
    if (encontrados.size > 1 || opciones?.soloExacto) return null;
    // Intentos aproximados, en orden; cada uno solo vale si da un único candidato:
    const ks = claves(nombre);
    const sinEnye = (s: string) => s.replace(/ny/g, "n");
    const intentos: ((k: string, c: string) => boolean)[] = [
      // la ñ escrita como n o al revés ("Caniza, A" ↔ "Cañiza, A"; "Espadañedo" ↔ "Espadanedo")
      (k, c) => sinEnye(k) === sinEnye(c),
      // uno es el comienzo del otro ("FUENTE ALAMO" → "Fuente Álamo de Murcia"; "Pradillo de Cameros" → "Pradillo")
      (k, c) => c.startsWith(`${k} `) || k.startsWith(`${c} `),
      // erratas: hasta 2 letras de diferencia en nombres de 6 o más ("Tomillo" → "Tomiño")
      (k, c) => Math.min(k.length, c.length) >= 6 && distancia(sinEnye(k), sinEnye(c)) <= 2,
    ];
    for (const casa of intentos) {
      const candidatos = new Set<string>();
      for (const k of ks) for (const [c, ines] of indice) if (casa(k, c)) for (const ine of ines) candidatos.add(ine);
      if (candidatos.size > 1) return null;
      if (candidatos.size === 1) {
        const ine = [...candidatos][0]!;
        buscar.aproximados.push(`"${nombre}" → ${nombreDe.get(ine)} (${ine})`);
        return ine;
      }
    }
    return null;
  }) as Emparejador;
  buscar.aproximados = [];
  return buscar;
}

/** Distancia de edición (Levenshtein). */
export function distancia(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

// ── Mayúsculas en nombres ────────────────────────────────────────────────────
const MINUSCULAS = new Set(["de", "del", "la", "las", "los", "el", "y", "en"]);

/**
 * Nombre en mayúsculas del boletín → mayúscula inicial: "NTRA. SRA. DE LAS AGUAS" → "Ntra. Sra. de las
 * Aguas", "VIRGEN DE LA FONS-GRIEGA" → "Virgen de la Fons-Griega" (partículas en minúscula salvo al
 * principio). Con `catalan`: "BARRACA D’AIGÜES VIVES, LA" → "Barraca d’Aigües Vives, La" (también "i",
 * "dels", "les", "els" y los apóstrofos d’/l’).
 */
export function capitalizar(s: string, o: { catalan?: boolean } = {}): string {
  if (o.catalan) {
    return s
      .toLowerCase()
      .replace(/(^|[\s(,/-])(\p{L})/gu, (_, sep: string, l: string) => sep + l.toUpperCase())
      .replace(/(?<=\s)(De|Del|Dels|Les|Els|I|Y)(?=\s)/g, (w) => w.toLowerCase())
      .replace(/\b([DL])(['’])(\p{L})/gu, (_, a: string, ap: string, l: string) => a.toLowerCase() + ap + l.toUpperCase());
  }
  return s
    .toLowerCase()
    .split(" ")
    .map((w, i) => (i > 0 && MINUSCULAS.has(w) ? w : w.replace(/(^|[-(.])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())))
    .join(" ");
}

/** Artículo pospuesto entre paréntesis, delante: "Temple (El)" → "El Temple", "BAZANA (LA)" → "La BAZANA". */
export function articuloDelante(s: string): string {
  const m = s.match(/^(.+?)\s*\((el|la|los|las)\)$/i);
  return m ? `${m[2]!.charAt(0).toUpperCase()}${m[2]!.slice(1).toLowerCase()} ${m[1]}` : s;
}

// ── Tablas revisadas a mano ──────────────────────────────────────────────────
/**
 * Tabla hecha a mano para un boletín concreto (erratas, alias, filas a omitir, núcleos mal marcados…)
 * que debe usarse entera: cada consulta que acierta anota la entrada, y `comprobar()` lanza con las que
 * no se han usado. Si una deja de aparecer, el boletín ha cambiado (o se ha corregido) y hay que revisarla.
 */
export class TablaRevisada<V = true> {
  private readonly tabla: Map<string, V>;
  private readonly vistas = new Set<string>();

  constructor(
    /** qué contiene, para el mensaje de error: "Zamora: erratas configuradas" */
    readonly descripcion: string,
    entradas: Iterable<readonly [string, V]> = [],
  ) {
    this.tabla = new Map(entradas);
  }

  /** Tabla de claves sin valor (filas a omitir, núcleos…). */
  static conjunto(descripcion: string, claves: Iterable<string> = []): TablaRevisada<true> {
    return new TablaRevisada(descripcion, [...claves].map((k) => [k, true] as const));
  }

  get(clave: string): V | undefined {
    const v = this.tabla.get(clave);
    if (v !== undefined) this.vistas.add(clave);
    return v;
  }

  has(clave: string): boolean {
    return this.get(clave) !== undefined;
  }

  /** Entradas usadas hasta ahora. */
  get usadas(): string[] {
    return [...this.vistas];
  }

  /** Lanza si alguna entrada no se ha usado. */
  comprobar(): void {
    const sinUsar = [...this.tabla.keys()].filter((k) => !this.vistas.has(k));
    if (sinUsar.length) throw new Error(`${this.descripcion} que ya no aparecen: ${sinUsar.map((k) => `"${k}"`).join(", ")}`);
  }
}

/**
 * Corrige las erratas configuradas (línea exacta → línea corregida) y para si alguna ya no aparece: el
 * boletín ha cambiado y hay que revisar la tabla a mano.
 */
export function aplicarErratas(lector: string, lineas: string[], erratas: [string, string][] = []): string[] {
  const t = new TablaRevisada(`${lector}: erratas configuradas`, erratas);
  const out = lineas.map((l) => t.get(l) ?? l);
  t.comprobar();
  return out;
}

// ── Contraste con el BOE ─────────────────────────────────────────────────────
/** Diferencias entre los festivos regionales que trae el boletín y los del BOE para esa CCAA. */
export function contrastarConBoe(db: Database, ccaa: string, year: number, fechas: string[]): string[] {
  const boe = db
    .query<{ fecha: string }, [string, number]>(
      "SELECT fecha FROM festivos WHERE ccaa_code = ? AND year = ? AND tipo IN ('nacional', 'autonomico')",
    )
    .all(ccaa, year)
    .map((r) => r.fecha);
  if (!boe.length) return [`no hay festivos del BOE de ${year} cargados para contrastar`];
  const propias = new Set(fechas);
  return [
    ...boe.filter((f) => !propias.has(f)).map((f) => `el BOE tiene el ${f} como festivo de la comunidad y esta fuente no`),
    ...[...propias].filter((f) => !boe.includes(f)).map((f) => `esta fuente tiene el ${f} como festivo de la comunidad y el BOE no`),
  ];
}

// ── Inserción ────────────────────────────────────────────────────────────────
export interface FilaLocal {
  ine_code: string;
  fecha: string;
  nombre: string;
  entidad?: string | null;
  evidencia: string;
}

/**
 * Sustituye las fiestas locales de `fuente` para ese año. Si un municipio ya tiene fiestas locales de
 * otra fuente (lo anotado a mano en curated/, verificado contra su boletín), prevalecen: no se
 * insertan las de esta fuente y, si no coinciden, se avisa.
 */
export function insertarLocales(
  db: Database,
  o: {
    fuente: string;
    year: number;
    ccaa: string;
    filas: FilaLocal[];
    /**
     * La fuente da solo una parte de las fiestas de cada municipio (p.ej. el día común a toda Navarra): no
     * desplaza a otras fuentes ni la desplazan; solo se salta una fila si el municipio ya tiene ese mismo
     * día por otra fuente.
     */
    parcial?: boolean;
  },
) {
  const avisos: string[] = [];
  if (o.parcial) return insertarParcial(db, { ...o, avisos });
  const otras = db.prepare<{ fecha: string }, [string, number, string]>(
    "SELECT fecha FROM festivos WHERE ine_code = ? AND year = ? AND tipo = 'local' AND fuente <> ?",
  );
  const nombre = db.prepare<{ nombre: string }, [string]>("SELECT nombre FROM municipios WHERE ine_code = ?");
  const conOtraFuente = new Set<string>();
  for (const ine of new Set(o.filas.map((f) => f.ine_code))) {
    const ya = otras.all(ine, o.year, o.fuente).map((r) => r.fecha).sort();
    if (!ya.length) continue;
    conOtraFuente.add(ine);
    const nuestras = [...new Set(o.filas.filter((f) => f.ine_code === ine && !f.entidad).map((f) => f.fecha))].sort();
    if (ya.join() !== nuestras.join()) avisos.push(`${ine} ${nombre.get(ine)?.nombre}: otra fuente dice ${ya.join(", ")} y esta ${nuestras.join(", ")}`);
  }
  const ins = db.prepare(`
    INSERT INTO festivos (fecha, year, nombre, tipo, ccaa_code, ine_code, entidad, fuente, evidencia)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  let insertados = 0;
  db.transaction(() => {
    db.prepare("DELETE FROM festivos WHERE fuente = ? AND year = ? AND tipo IN ('local', 'entidad_local')").run(o.fuente, o.year);
    for (const f of o.filas) {
      if (conOtraFuente.has(f.ine_code) && !f.entidad) continue;
      ins.run(f.fecha, o.year, f.nombre, f.entidad ? "entidad_local" : "local", o.ccaa, f.ine_code, f.entidad ?? null, o.fuente, f.evidencia);
      insertados++;
    }
  })();
  return { insertados, avisos, prevalecenOtras: conOtraFuente.size };
}

function insertarParcial(db: Database, o: { fuente: string; year: number; ccaa: string; filas: FilaLocal[]; avisos: string[] }) {
  const ya = db.prepare<{ n: number }, [string, number, string, string, string]>(
    "SELECT COUNT(*) AS n FROM festivos WHERE ine_code = ? AND year = ? AND fecha = ? AND COALESCE(entidad, '') = ? AND tipo IN ('local', 'entidad_local') AND fuente <> ?",
  );
  const ins = db.prepare(`
    INSERT INTO festivos (fecha, year, nombre, tipo, ccaa_code, ine_code, entidad, fuente, evidencia)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  let insertados = 0;
  let prevalecenOtras = 0;
  db.transaction(() => {
    db.prepare("DELETE FROM festivos WHERE fuente = ? AND year = ? AND tipo IN ('local', 'entidad_local')").run(o.fuente, o.year);
    for (const f of o.filas) {
      if (ya.get(f.ine_code, o.year, f.fecha, f.entidad ?? "", o.fuente)!.n) {
        prevalecenOtras++;
        continue;
      }
      ins.run(f.fecha, o.year, f.nombre, f.entidad ? "entidad_local" : "local", o.ccaa, f.ine_code, f.entidad ?? null, o.fuente, f.evidencia);
      insertados++;
    }
  })();
  return { insertados, avisos: o.avisos, prevalecenOtras };
}
