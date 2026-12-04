// Fiestas locales de la Región de Murcia.
// Fuente: la resolución anual del calendario de días inhábiles (BORM), cuyo anexo II reproduce las
// fiestas locales de cada municipio fijadas por la Dirección General de Trabajo (anexo I: regionales).
// borm.es bloquea clientes automáticos (Radware): se lee una copia del texto en curated/docs/.
import type { Database } from "bun:sqlite";
import { join } from "node:path";
import { registrarFuente } from "../../fuentes.ts";
import { contrastarConBoe, emparejador, fechaDe, insertarLocales, type FilaLocal } from "./comun.ts";

const CCAA = "14";

export const DOCUMENTOS: Record<number, { id: string; archivo: string; titulo: string; fecha: string }> = {
  2027: {
    id: "BORM-2026-11-02-253-5339",
    archivo: "BORM-2026-11-02-253-5339.txt",
    titulo:
      "Resolución de 22 de octubre de 2026 por la que se fija el calendario de días inhábiles de la Región de Murcia para 2027 (BORM n.º 253, NPE A-021126-5339). Su anexo II reproduce las fiestas locales de la Resolución de 13 de julio de 2026 de la Dirección General de Trabajo (BORM n.º 171). Texto copiado del PDF oficial: borm.es bloquea clientes automáticos",
    fecha: "2026-11-02",
  },
};

export interface ParseMurcia {
  regionales: { fecha: string; nombre: string }[];
  locales: { municipio: string; fechas: [string, string]; linea: string }[];
}

export function parseMurcia(texto: string, year: number): ParseMurcia {
  const lineas = texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  const i1 = lineas.findIndex((l) => l.startsWith("DÍA DE LA SEMANA DÍA MES FESTIVIDAD"));
  const i2 = lineas.findIndex((l) => l.startsWith("MUNICIPIO 1º FESTIVO 2º FESTIVO"));
  if (i1 < 0 || i2 < 0) throw new Error("Murcia: no se encuentran las tablas de los anexos I y II");

  const regionales: ParseMurcia["regionales"] = [];
  for (const l of lineas.slice(i1 + 1)) {
    if (l.startsWith("NPE:")) break;
    const m = l.match(/^\S+ (\d{1,2}) (\S+) (.+)$/);
    if (!m) throw new Error(`Murcia, anexo I: línea inesperada "${l}"`);
    regionales.push({ fecha: fechaDe(year, m[1]!, m[2]!), nombre: m[3]! });
  }

  const locales: ParseMurcia["locales"] = [];
  for (const l of lineas.slice(i2 + 1)) {
    if (l.startsWith("NPE:")) break;
    const m = l.match(/^(.+?) (\d{1,2}) (\S+) (\d{1,2}) (\S+)$/);
    if (!m) throw new Error(`Murcia, anexo II: línea inesperada "${l}"`);
    locales.push({ municipio: m[1]!, fechas: [fechaDe(year, m[2]!, m[3]!), fechaDe(year, m[4]!, m[5]!)], linea: l });
  }
  if (!regionales.length || !locales.length) throw new Error("Murcia: anexos vacíos");
  return { regionales, locales };
}

export async function importMurcia(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`Murcia: no hay documento configurado para ${year}`);
  const ruta = join(import.meta.dir, "..", "..", "..", "curated", "docs", doc.archivo);
  const file = Bun.file(ruta);
  if (!(await file.exists())) throw new Error(`Murcia ${year}: falta la copia del BORM en ${ruta}`);
  const texto = await file.text();
  const { regionales, locales } = parseMurcia(texto, year);

  registrarFuente(
    db,
    { id: doc.id, organismo: "Región de Murcia, Dirección General de Calidad, Simplificación Administrativa e Inspección de Servicios", publicacion: "Boletín Oficial de la Región de Murcia", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: "https://www.borm.es", urlDatos: "https://www.borm.es", oficial: true },
    texto,
  );

  const avisos = contrastarConBoe(db, CCAA, year, regionales.map((r) => r.fecha));
  const buscar = emparejador(db, CCAA);
  const sinCasar: string[] = [];
  const filas: FilaLocal[] = [];
  const vistos = new Set<string>();
  for (const l of locales) {
    const ine = buscar(l.municipio);
    if (!ine) {
      sinCasar.push(l.municipio);
      continue;
    }
    if (vistos.has(ine)) throw new Error(`Murcia: ${l.municipio} (${ine}) aparece dos veces`);
    vistos.add(ine);
    for (const fecha of l.fechas) filas.push({ ine_code: ine, fecha, nombre: "Fiesta local", evidencia: `[Copia aportada a mano, no descargada por el programa] ${l.linea}` });
  }
  if (sinCasar.length) throw new Error(`Murcia ${year}: municipios que no casan con el INE: ${sinCasar.join(", ")}`);

  const total = db.query<{ n: number }, [string]>("SELECT COUNT(*) AS n FROM municipios WHERE ccaa_code = ?").get(CCAA)!.n;
  const faltan = db
    .query<{ nombre: string; ine_code: string }, [string]>("SELECT nombre, ine_code FROM municipios WHERE ccaa_code = ?")
    .all(CCAA)
    .filter((m) => !vistos.has(m.ine_code))
    .map((m) => m.nombre);

  const r = insertarLocales(db, { fuente: doc.id, year, ccaa: CCAA, filas });
  return { id: doc.id, municipios: vistos.size, total, faltan, insertados: r.insertados, prevalecenOtras: r.prevalecenOtras, avisos: [...avisos, ...r.avisos], aproximados: buscar.aproximados };
}
