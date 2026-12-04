// Enriquecimiento NO oficial: Soft Line Geo DB (GPL-3.0) — https://github.com/softline-informatica/softlinegeodb
// Dataset de terceros derivado de INE/CNIG (2023): centroide, población, superficie, altitud y códigos postales.
// Se registra como fuente con oficial = 0. No se usa para nada que determine festivos.
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../fuentes.ts";
import { fetchText } from "../http.ts";

const URL_SQL =
  "https://raw.githubusercontent.com/softline-informatica/softlinegeodb/main/sql/softlinegeodb-spain-minimal-db.sql";

type Valor = string | number;

/** Extrae las tuplas de todos los INSERT de una tabla de un volcado MySQL. */
export function parseInserts(sql: string, tabla: string): Valor[][] {
  const out: Valor[][] = [];
  const marker = `INSERT INTO \`${tabla}\``;
  let pos = 0;
  while ((pos = sql.indexOf(marker, pos)) >= 0) {
    let i = sql.indexOf("VALUES", pos) + "VALUES".length;
    let fila: Valor[] | null = null;
    let token = "";
    for (; i < sql.length; i++) {
      const ch = sql[i]!;
      if (fila === null) {
        if (ch === "(") fila = [];
        else if (ch === ";") break;
        continue;
      }
      if (ch === "'") {
        // literal de texto con escapes \' y ''
        let s = "";
        for (i++; i < sql.length; i++) {
          const c = sql[i]!;
          if (c === "\\") s += sql[++i];
          else if (c === "'" && sql[i + 1] === "'") (s += "'"), i++;
          else if (c === "'") break;
          else s += c;
        }
        fila.push(s);
        token = "";
      } else if (ch === "," || ch === ")") {
        if (token.trim()) fila.push(Number(token.trim()));
        token = "";
        if (ch === ")") {
          out.push(fila);
          fila = null;
        }
      } else token += ch;
    }
    pos = i;
  }
  return out;
}

const ineCode = (idMunicipio: Valor) => String(idMunicipio).slice(-5).padStart(5, "0");

export async function importSoftlineGeo(db: Database) {
  const sql = await fetchText(URL_SQL);
  const version = parseInserts(sql, "softlinegeodb_avisos_datos").at(-1);
  const fuente = registrarFuente(
    db,
    {
      id: "softlinegeodb",
      organismo: "Soft Line Informática, S.L. (dataset de terceros derivado de INE y CNIG)",
      publicacion: "GitHub softline-informatica/softlinegeodb (GPL-3.0)",
      titulo: `Soft Line Geo DB — ${version?.[2] ?? "versión mínima"}`,
      fechaPublicacion: version ? String(version[0]) : undefined,
      url: "https://github.com/softline-informatica/softlinegeodb",
      urlDatos: URL_SQL,
      oficial: false,
    },
    sql,
  );

  const geo = parseInserts(sql, "softlinegeodb_ine_municipios_geo");
  const cps = parseInserts(sql, "softlinegeodb_ine_municipios_cp");
  const existe = new Set(db.query<{ ine_code: string }, []>("SELECT ine_code FROM municipios").all().map((r) => r.ine_code));

  db.transaction(() => {
    const setGeo = db.prepare(
      "UPDATE municipios SET latitud = ?, longitud = ?, poblacion = ?, superficie_ha = ?, altitud = ?, geo_fuente = ? WHERE ine_code = ?",
    );
    for (const [id, lat, lon, , , , pob, sup, , , alt] of geo) {
      setGeo.run(Number(lat), Number(lon), Number(pob), Number(sup), Number(alt), fuente, ineCode(id!));
    }
    const insCp = db.prepare("INSERT OR IGNORE INTO codigos_postales (cp, ine_code, fuente) VALUES (?, ?, ?)");
    for (const [cp, id] of cps) {
      const code = ineCode(id!);
      if (existe.has(code)) insCp.run(String(cp).padStart(5, "0"), code, fuente);
    }
  })();

  const sinDatos = db
    .query<{ ine_code: string; nombre: string }, []>("SELECT ine_code, nombre FROM municipios WHERE latitud IS NULL")
    .all();
  return { geo: geo.length, cps: cps.length, sinDatos };
}
