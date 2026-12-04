// Fiestas locales anotadas a mano (curated/fiestas-locales.json) a partir de documentos oficiales.
// Puente hasta tener el lector completo de cada boletín autonómico: cada entrada indica el
// documento oficial y un fragmento literal, y aquí se descarga el documento y se COMPRUEBA que
// el fragmento está en él. Si no aparece, la importación falla.
import type { Database } from "bun:sqlite";
import { join } from "node:path";
import { registrarFuente } from "../fuentes.ts";
import { fetchBytes } from "../http.ts";
import { canonico, textoDe, type Formato } from "../texto.ts";

export const CURATED_PATH = join(import.meta.dir, "..", "..", "curated", "fiestas-locales.json");

export interface DocumentoCurado {
  id: string;
  boletin: string;
  organismo: string;
  titulo: string;
  fecha_publicacion: string;
  url: string;
  url_datos: string;
  formato: Formato;
  /**
   * Copia descargada a mano (ruta relativa a curated/) cuando el boletín bloquea a clientes
   * automáticos (p.ej. Radware en borm.es). Se sigue citando la URL oficial; el sha256 queda registrado.
   */
  archivo?: string;
  /**
   * "municipal": documento del propio ayuntamiento (acuerdo de pleno, decreto de alcaldía, sede
   * electrónica o datos abiertos) publicado ANTES de la orden/resolución autonómica que fija las
   * fiestas locales. Es oficial, pero provisional: se sustituye por el boletín autonómico cuando salga.
   */
  naturaleza?: "municipal";
}

export interface FestivoCurado {
  ine_code: string;
  municipio: string; // solo para lectura humana; se valida contra el INE
  fecha: string;
  nombre: string;
  documento: string;
  cita_textual: string;
  entidad?: string; // si es de una entidad local menor / pedanía
  /**
   * "ocr": el documento no tiene texto extraíble (anexo escaneado) y la cita se obtuvo por OCR.
   * No se puede verificar automáticamente: la evidencia queda marcada para revisión humana.
   * "tabla": la cita sí está literal en el documento, pero la tabla del PDF sale con las columnas
   * separadas ("SANTANDER VIRGEN DEL MAR … 17 30 MAYO AGOSTO"): día y mes se emparejan por posición.
   */
  verificacion?: "ocr" | "tabla";
}

/** Datos localizados pero aún no cargables (documento bloqueado, no publicado…). */
export interface PendienteCurado {
  municipio: string;
  year: number;
  motivo: string;
  documento?: string;
}

export interface Curado {
  documentos: DocumentoCurado[];
  festivos: FestivoCurado[];
  pendientes?: PendienteCurado[];
}

// Nombres de mes (forma canónica: sin tildes, minúsculas) en castellano, catalán/valenciano, gallego y euskera.
const MESES: string[][] = [
  ["enero", "ene", "gener", "xaneiro", "urtarrila", "urtarrilaren"],
  ["febrero", "feb", "febrer", "febreiro", "otsaila", "otsailaren"],
  ["marzo", "mar", "març", "marc", "martxoa", "martxoaren"],
  ["abril", "abr", "apirila", "apirilaren"],
  ["mayo", "may", "maig", "maio", "maiatza", "maiatzaren"],
  ["junio", "jun", "juny", "xuño", "xuno", "ekaina", "ekainaren"],
  ["julio", "jul", "juliol", "xullo", "uztaila", "uztailaren"],
  ["agosto", "ago", "agost", "abuztua", "abuztuaren"],
  ["septiembre", "sep", "sept", "setiembre", "setembre", "setembro", "iraila", "irailaren"],
  ["octubre", "oct", "outubro", "urria", "urriaren"],
  ["noviembre", "nov", "novembre", "novembro", "azaroa", "azaroaren"],
  ["diciembre", "dic", "desembre", "decembro", "abendua", "abenduaren"],
];

/** Comprueba la coherencia interna del fichero (sin red). Devuelve la lista de errores. */
export function validarCurado(c: Curado): string[] {
  const errores: string[] = [];
  const docs = new Set<string>();
  for (const d of c.documentos) {
    if (docs.has(d.id)) errores.push(`documento duplicado: ${d.id}`);
    docs.add(d.id);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha_publicacion)) errores.push(`${d.id}: fecha_publicacion inválida`);
  }
  const porMuniAnio = new Map<string, number>();
  for (const f of c.festivos) {
    const k = `${f.ine_code}/${f.entidad ?? ""}/${f.fecha.slice(0, 4)}`;
    porMuniAnio.set(k, (porMuniAnio.get(k) ?? 0) + 1);
    if (!docs.has(f.documento)) errores.push(`${f.municipio} ${f.fecha}: documento desconocido ${f.documento}`);
    if (!/^\d{5}$/.test(f.ine_code)) errores.push(`${f.municipio}: ine_code inválido`);
    if (Number.isNaN(Date.parse(f.fecha)) || !/^\d{4}-\d{2}-\d{2}$/.test(f.fecha)) errores.push(`${f.municipio}: fecha inválida ${f.fecha}`);
    // el día del mes tiene que figurar en la cita (evita fechas mal transcritas)
    const dia = String(Number(f.fecha.slice(8, 10)));
    if (!new RegExp(`(^|\\D)0?${dia}(\\D|$)`).test(f.cita_textual)) {
      errores.push(`${f.municipio} ${f.fecha}: el día ${dia} no aparece en la cita "${f.cita_textual}"`);
    }
    // y el mes también (por nombre en cualquiera de las lenguas oficiales, o numérico 24/06, 24-6…)
    const mes = Number(f.fecha.slice(5, 7));
    const cita = canonico(f.cita_textual);
    // día y mes juntos: "24 de junio", "24 d agost"; en euskera el mes va delante en genitivo:
    // "uztailaren 25" / "uztailaren 25a". (No se acepta "agosto 8": en "3 DE AGOSTO 8 DE SEPTIEMBRE"
    // daría por buena una fecha inexistente.)
    const d = `0?${dia}`;
    const porNombre = MESES[mes - 1]!.some((m) =>
      m.endsWith("aren")
        ? new RegExp(`(^| )${m} ${d}a?( |$)`).test(cita)
        : new RegExp(`(^| )${d} ((y|i|e) ([a-z]+ )?\\d{1,2} )?(de |d )?${m}( |$)`).test(cita), // "13 y (viernes) 14 de mayo"
    );
    const numerico = new RegExp(`(^|\\D)0?${dia}\\s*[/.-]\\s*0?${mes}(\\D|$)`).test(f.cita_textual);
    // año/mes/día, como en los datos abiertos ("2027/8/27", "2027-08-27")
    const ymd = new RegExp(`(^|\\D)${f.fecha.slice(0, 4)}[/-]0?${mes}[/-]0?${dia}(\\D|$)`).test(f.cita_textual);
    const enTabla = f.verificacion === "tabla" && emparejaPorPosicion(cita, Number(dia), mes);
    if (!porNombre && !numerico && !ymd && !enTabla) errores.push(`${f.municipio} ${f.fecha}: "${dia}/${mes}" no aparece como fecha en la cita "${f.cita_textual}"`);
  }
  for (const [k, n] of porMuniAnio) if (n > 2) errores.push(`${k}: ${n} fiestas locales (máximo 2)`);
  return errores;
}

/** "17 30 mayo agosto" → (17, mayo), (30, agosto): el k-ésimo día va con el k-ésimo mes. */
function emparejaPorPosicion(cita: string, dia: number, mes: number): boolean {
  // los meses se buscan desde el primer número ("virgen del MAR" no es marzo)
  const todos = cita.split(" ");
  const tokens = todos.slice(Math.max(0, todos.findIndex((t) => /^\d{1,2}$/.test(t))));
  const dias = tokens.filter((t) => /^\d{1,2}$/.test(t)).map(Number);
  const meses = tokens.map((t) => MESES.findIndex((ms) => ms.includes(t)) + 1).filter((m) => m > 0);
  return dias.length === meses.length && dias.some((d, k) => d === dia && meses[k] === mes);
}

export async function importLocalesCuradas(db: Database, path = CURATED_PATH) {
  const c = (await Bun.file(path).json()) as Curado;
  const errores = validarCurado(c);

  // Municipio y fecha deben existir y no pisar un festivo nacional/autonómico de su CCAA.
  const muni = db.prepare<{ nombre: string; ccaa_code: string }, [string]>("SELECT nombre, ccaa_code FROM municipios WHERE ine_code = ?");
  const pisa = db.prepare<{ nombre: string }, [string, string]>(
    "SELECT nombre FROM festivos WHERE ccaa_code = ? AND fecha = ? AND tipo IN ('nacional', 'autonomico')",
  );
  for (const f of c.festivos) {
    const m = muni.get(f.ine_code);
    if (!m) errores.push(`${f.municipio}: ${f.ine_code} no existe en el INE`);
    else {
      const p = pisa.get(m.ccaa_code, f.fecha);
      if (p) errores.push(`${f.municipio} ${f.fecha}: coincide con el festivo "${p.nombre}" de su CCAA`);
    }
  }
  if (errores.length) throw new Error(`curated/fiestas-locales.json no es válido:\n  - ${errores.join("\n  - ")}`);

  // Descarga cada documento, lo registra como fuente y verifica las citas contra su texto.
  const usados = new Set(c.festivos.map((f) => f.documento));
  const textos = new Map<string, string>();
  for (const d of c.documentos.filter((d) => usados.has(d.id))) {
    const buf = d.archivo
      ? await Bun.file(join(CURATED_PATH, "..", d.archivo)).arrayBuffer()
      : await fetchBytes(d.url_datos, { esperado: d.formato === "pdf" ? "pdf" : undefined });
    textos.set(d.id, canonico(await textoDe(buf, d.formato)));
    registrarFuente(
      db,
      {
        id: d.id,
        organismo: d.organismo,
        publicacion: d.boletin,
        titulo: d.titulo,
        fechaPublicacion: d.fecha_publicacion,
        url: d.url,
        urlDatos: d.url_datos,
        oficial: true,
      },
      buf,
    );
  }
  const noEncontradas = c.festivos.filter(
    (f) => f.verificacion !== "ocr" && !textos.get(f.documento)!.includes(canonico(f.cita_textual)),
  );
  if (noEncontradas.length) {
    throw new Error(
      `Citas que NO aparecen en su documento:\n${noEncontradas.map((f) => `  - ${f.municipio} ${f.fecha} [${f.documento}]: "${f.cita_textual}"`).join("\n")}`,
    );
  }

  const municipales = new Set(c.documentos.filter((d) => d.naturaleza === "municipal").map((d) => d.id));
  const manuales = new Set(c.documentos.filter((d) => d.archivo).map((d) => d.id));
  const ins = db.prepare(`
    INSERT INTO festivos (fecha, year, nombre, tipo, ccaa_code, ine_code, entidad, fuente, evidencia)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  db.transaction(() => {
    // Solo las filas de los municipios anotados aquí: un mismo documento puede alimentar también a un
    // lector de comunidad completa (src/sources/locales/), y sus filas no se tocan.
    const borrar = db.prepare("DELETE FROM festivos WHERE fuente = ? AND ine_code = ? AND tipo IN ('local', 'entidad_local')");
    for (const k of new Set(c.festivos.map((f) => `${f.documento}|${f.ine_code}`))) {
      const [doc, ine] = k.split("|");
      borrar.run(doc!, ine!);
    }
    for (const f of c.festivos) {
      const m = muni.get(f.ine_code)!;
      const marcas = [
        f.verificacion === "ocr" ? "[OCR, sin verificación automática]" : "",
        municipales.has(f.documento) ? "[Fuente municipal, pendiente de la orden autonómica]" : "",
        manuales.has(f.documento) ? "[Copia aportada a mano, no descargada por el programa]" : "",
      ].filter(Boolean);
      const evidencia = [...marcas, f.cita_textual].join(" ");
      ins.run(f.fecha, Number(f.fecha.slice(0, 4)), f.nombre, f.entidad ? "entidad_local" : "local", m.ccaa_code, f.ine_code, f.entidad ?? null, f.documento, evidencia);
    }
  })();
  const ocr = c.festivos.filter((f) => f.verificacion === "ocr");
  const provisionales = c.festivos.filter((f) => municipales.has(f.documento));
  return { documentos: usados.size, festivos: c.festivos.length, ocr, provisionales, pendientes: c.pendientes ?? [] };
}
