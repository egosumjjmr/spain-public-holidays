// Exportación de un año a ficheros planos (para publicar el resultado sin obligar a ejecutar los lectores):
//   festivos.csv      una fila por festivo de la base, con su fuente y el fragmento que lo respalda
//   fuentes.csv       los documentos citados en festivos.csv
//   calendarios.json  el calendario laboral completo de cada municipio (y de cada entidad con fiestas propias)
import type { Database } from "bun:sqlite";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { calendario } from "./calendario.ts";

const MARCA_MUNICIPAL = "[Fuente municipal";
const MARCA_OCR = "[OCR]";

/** CSV (RFC 4180): comillas solo cuando hacen falta, saltos de línea CRLF. */
export function aCsv(filas: Record<string, string | number | null>[], columnas: string[]): string {
  const celda = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return [columnas.join(","), ...filas.map((f) => columnas.map((c) => celda(f[c])).join(","))].join("\r\n") + "\r\n";
}

export const COLUMNAS_FESTIVOS = [
  "fecha", "nombre", "tipo", "subtipo", "ccaa_code", "ccaa", "ambito", "ambito_nombre", "provincia_code", "provincia",
  "ine_code", "municipio", "entidad", "sustituye", "provisional", "ocr", "fuente", "cita", "evidencia",
];

export function filasFestivos(db: Database, year: number) {
  return db
    .query<Record<string, string | number | null>, [number]>(
      `SELECT f.fecha, f.nombre, f.tipo, f.subtipo, f.ccaa_code, c.nombre AS ccaa, f.ambito, a.nombre AS ambito_nombre,
              m.provincia_code, p.nombre AS provincia, f.ine_code, m.nombre AS municipio, f.entidad, f.sustituye,
              CASE WHEN f.evidencia LIKE '${MARCA_MUNICIPAL}%' THEN 1 ELSE 0 END AS provisional,
              CASE WHEN f.evidencia LIKE '${MARCA_OCR}%' THEN 1 ELSE 0 END AS ocr,
              f.fuente, f.cita, f.evidencia
       FROM festivos f
       JOIN comunidades c ON c.code = f.ccaa_code
       LEFT JOIN ambitos a ON a.code = f.ambito
       LEFT JOIN municipios m ON m.ine_code = f.ine_code
       LEFT JOIN provincias p ON p.code = m.provincia_code
       WHERE f.year = ?
       ORDER BY f.ccaa_code, f.tipo <> 'nacional', f.tipo <> 'autonomico', f.tipo <> 'insular', f.ine_code, f.entidad IS NOT NULL, f.entidad, f.fecha`,
    )
    .all(year);
}

export const COLUMNAS_FUENTES = ["id", "organismo", "publicacion", "titulo", "fecha_publicacion", "url", "url_datos", "oficial", "consultado_at", "sha256"];

export function filasFuentes(db: Database, year: number) {
  return db
    .query<Record<string, string | number | null>, [number]>(
      `SELECT ${COLUMNAS_FUENTES.join(", ")} FROM fuentes WHERE id IN (SELECT fuente FROM festivos WHERE year = ?) ORDER BY id`,
    )
    .all(year);
}

type Dia = { fecha: string; nombre: string; tipo: string; fuente: string };
export interface CalendarioMunicipio {
  ine_code: string;
  municipio: string;
  provincia: string;
  ccaa: string;
  /** fiestas locales de todo el municipio que hay cargadas (0, 1 o 2) */
  locales: number;
  festivos: Dia[];
  /** núcleos/pedanías con fiestas propias: su calendario sustituye a las locales del municipio */
  entidades: Record<string, Dia[]>;
}

export function calendarios(db: Database, year: number): CalendarioMunicipio[] {
  const munis = db
    .query<{ ine_code: string; municipio: string; provincia: string; ccaa: string }, []>(
      `SELECT m.ine_code, m.nombre AS municipio, p.nombre AS provincia, c.nombre AS ccaa
       FROM municipios m JOIN provincias p ON p.code = m.provincia_code JOIN comunidades c ON c.code = m.ccaa_code
       ORDER BY m.ine_code`,
    )
    .all();
  const entidadesDe = db.query<{ entidad: string }, [string, number]>(
    "SELECT DISTINCT entidad FROM festivos WHERE ine_code = ? AND year = ? AND tipo = 'entidad_local' ORDER BY entidad",
  );
  const dia = (f: Dia): Dia => ({ fecha: f.fecha, nombre: f.nombre, tipo: f.tipo, fuente: f.fuente });
  return munis.map((m) => {
    const festivos = calendario(db, m.ine_code, year).map(dia);
    const entidades: Record<string, Dia[]> = {};
    for (const { entidad } of entidadesDe.all(m.ine_code, year)) entidades[entidad] = calendario(db, m.ine_code, year, entidad).map(dia);
    return { ...m, locales: festivos.filter((f) => f.tipo === "local").length, festivos, entidades };
  });
}

/** Escribe los tres ficheros en <dir>/<año>/. Un municipio por línea en el JSON, para que los cambios entre versiones se lean bien. */
export async function exportar(db: Database, year: number, dir: string) {
  const destino = join(dir, String(year));
  await mkdir(destino, { recursive: true });
  const festivos = filasFestivos(db, year);
  if (!festivos.length) throw new Error(`No hay festivos de ${year} en la base`);
  const fuentes = filasFuentes(db, year);
  const cals = calendarios(db, year);
  await Bun.write(join(destino, "festivos.csv"), aCsv(festivos, COLUMNAS_FESTIVOS));
  await Bun.write(join(destino, "fuentes.csv"), aCsv(fuentes, COLUMNAS_FUENTES));
  await Bun.write(join(destino, "calendarios.json"), `[\n${cals.map((c) => JSON.stringify(c)).join(",\n")}\n]\n`);
  return {
    destino,
    festivos: festivos.length,
    fuentes: fuentes.length,
    municipios: cals.length,
    conLasDos: cals.filter((c) => c.locales >= 2).length,
    conAlguna: cals.filter((c) => c.locales >= 1).length,
  };
}
