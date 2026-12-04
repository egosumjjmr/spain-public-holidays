// Fiesta local común a toda Navarra: la resolución anual del calendario laboral (BON) fija una de las dos
// fiestas locales para toda la Comunidad Foral (el 3 de diciembre, San Francisco Javier, Día de Navarra) y
// deja la otra a propuesta de cada ayuntamiento:
//   "En la relación anterior está incluida, en los términos del artículo 46 del mentado Real Decreto, la fiesta
//    local para todo el ámbito de la Comunidad Foral de Navarra, el día 3 de diciembre, festividad de San
//    Francisco Javier, día de Navarra."
// Se carga como fiesta local de cada municipio (no hay nivel provincial) y en modo parcial (`insertarLocales`):
// es solo una de sus dos fiestas. La otra llega con la resolución de las fiestas de cada municipio, que
// también será parcial por la misma razón.
//
// bon.navarra.es no deja enlazar el anuncio por URL estable: se lee una copia del texto en curated/docs/.
import type { Database } from "bun:sqlite";
import { join } from "node:path";
import { registrarFuente } from "../../fuentes.ts";
import { fechaDe, insertarLocales, type FilaLocal } from "./comun.ts";

const CCAA = "15";

export const DOCUMENTOS: Record<number, { id: string; archivo: string; titulo: string; fecha: string }> = {
  2027: {
    id: "BON-2026-05-28-103-F2607130",
    archivo: "BON-2026-05-28-103-F2607130.txt",
    titulo:
      "Resolución de 13 de mayo de 2026 por la que se establece el calendario de fiestas laborales de Navarra para 2027 (BON n.º 103, de 28 de mayo de 2026, código de anuncio F2607130). Texto copiado del BON",
    fecha: "2026-05-28",
  },
};

const FRASE = /la fiesta local para todo el ámbito de la Comunidad Foral de Navarra, el día (\d{1,2}) de (\p{L}+), festividad de ([^,.]+), ([^.]+)\./u;

/** Fiesta local común a toda Navarra según la resolución del calendario laboral. */
export function parseNavarra(texto: string, year: number): { fecha: string; nombre: string; cita: string } {
  const t = texto.replace(/\s+/g, " ");
  if (!t.includes(`festividades para el año ${year} en la Comunidad Foral de Navarra`)) throw new Error(`Navarra: la resolución no es la del calendario de ${year}`);
  const m = t.match(FRASE);
  if (!m) throw new Error("Navarra: no se encuentra la fiesta local común a toda la Comunidad Foral");
  const nombre = `${m[3]!.trim()}, ${m[4]!.charAt(0).toUpperCase()}${m[4]!.slice(1).trim()}`;
  return { fecha: fechaDe(year, m[1]!, m[2]!), nombre, cita: m[0] };
}

export async function importNavarra(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`Navarra: no hay documento configurado para ${year}`);
  const ruta = join(import.meta.dir, "..", "..", "..", "curated", "docs", doc.archivo);
  const file = Bun.file(ruta);
  if (!(await file.exists())) throw new Error(`Navarra ${year}: falta la copia del BON en ${ruta}`);
  const texto = await file.text();
  const f = parseNavarra(texto, year);
  registrarFuente(
    db,
    { id: doc.id, organismo: "Gobierno de Navarra, Dirección General de Economía Social y Trabajo", publicacion: "Boletín Oficial de Navarra", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: "https://bon.navarra.es", urlDatos: "https://bon.navarra.es", oficial: true },
    texto,
  );
  const munis = db.query<{ ine_code: string }, [string]>("SELECT ine_code FROM municipios WHERE ccaa_code = ? ORDER BY ine_code").all(CCAA);
  const evidencia = `[Copia aportada a mano, no descargada por el programa] ${f.cita}`;
  const filas: FilaLocal[] = munis.map((m) => ({ ine_code: m.ine_code, fecha: f.fecha, nombre: f.nombre, evidencia }));
  const r = insertarLocales(db, { fuente: doc.id, year, ccaa: CCAA, filas, parcial: true });
  return {
    id: doc.id,
    municipios: munis.length,
    total: munis.length,
    // la otra fiesta local de cada municipio no está en esta resolución
    faltan: [] as string[],
    insertados: r.insertados,
    avisos: [`solo la fiesta común (${f.fecha}); la otra fiesta local de cada municipio llega con su propia resolución`, ...r.avisos],
    aproximados: [] as string[],
  };
}
