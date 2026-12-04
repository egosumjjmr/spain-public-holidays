// Composición del calendario de un municipio a partir de los 5 niveles de festivo.
import type { Database } from "bun:sqlite";

export interface Festivo {
  fecha: string;
  nombre: string;
  tipo: "nacional" | "autonomico" | "insular" | "local" | "entidad_local";
  subtipo: string | null;
  ambito: string | null;
  entidad: string | null;
  sustituye: string | null;
  fuente: string;
  cita: string | null;
}

interface Municipio {
  ine_code: string;
  nombre: string;
  ccaa_code: string;
}

/** Ámbitos supramunicipales (islas, comarcas) a los que pertenece el municipio. */
function ambitosDe(db: Database, ineCode: string): Set<string> {
  return new Set(
    db
      .query<{ ambito_code: string }, [string]>("SELECT ambito_code FROM municipio_ambitos WHERE ine_code = ?")
      .all(ineCode)
      .map((r) => r.ambito_code),
  );
}

/**
 * Calendario laboral de un municipio (o de una entidad local suya):
 *   nacional + autonómico de su CCAA + insular de sus ámbitos + local del municipio.
 * Si se pide una entidad local que tiene fiestas propias, éstas sustituyen a las locales.
 * Un festivo con `sustituye` anula el nacional/autonómico de esa fecha.
 */
export function calendario(db: Database, ineCode: string, year: number, entidad?: string): Festivo[] {
  const m = db
    .query<Municipio, [string]>("SELECT ine_code, nombre, ccaa_code FROM municipios WHERE ine_code = ?")
    .get(ineCode);
  if (!m) throw new Error(`Municipio no encontrado: ${ineCode}`);

  const todos = db
    .query<Festivo & { ccaa_code: string; ine_code: string | null }, [number, string, string]>(
      `SELECT fecha, nombre, tipo, subtipo, ambito, entidad, sustituye, fuente, cita, ccaa_code, ine_code
       FROM festivos WHERE year = ? AND (ccaa_code = ? OR ine_code = ?)`,
    )
    .all(year, m.ccaa_code, m.ine_code);

  const ambitos = ambitosDe(db, m.ine_code);
  const deEntidad = entidad
    ? todos.filter((f) => f.tipo === "entidad_local" && f.ine_code === m.ine_code && f.entidad === entidad)
    : [];

  const aplicables = todos.filter((f) => {
    switch (f.tipo) {
      case "nacional":
      case "autonomico":
        return f.ccaa_code === m.ccaa_code;
      case "insular":
        return f.ambito !== null && ambitos.has(f.ambito);
      case "local":
        return f.ine_code === m.ine_code && deEntidad.length === 0;
      case "entidad_local":
        return deEntidad.includes(f);
    }
  });

  const anuladas = new Set(aplicables.map((f) => f.sustituye).filter(Boolean));
  return aplicables
    .filter((f) => !(anuladas.has(f.fecha) && (f.tipo === "nacional" || f.tipo === "autonomico")))
    .map(({ ccaa_code, ine_code, ...f }) => f)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
}
