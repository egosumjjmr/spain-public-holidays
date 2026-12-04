// Fuente: INE — Relación de municipios y sus códigos por provincias.
// https://www.ine.es/daco/daco42/codmun/codmun.htm
import type { Database } from "bun:sqlite";
import * as XLSX from "xlsx";
import { upsertProvincia } from "../db.ts";
import { registrarFuente } from "../fuentes.ts";
import { fetchBytes, HttpError } from "../http.ts";
import { nombreLegible, normalizar } from "../names.ts";

const urlFor = (year: number) =>
  `https://www.ine.es/daco/daco42/codmun/diccionario${String(year).slice(-2)}.xlsx`;

/** El fichero "diccionarioYY" refleja los municipios a 1 de enero de 20YY. */
export async function importMunicipios(db: Database, year = new Date().getFullYear()) {
  let buf: ArrayBuffer;
  try {
    buf = await fetchBytes(urlFor(year));
  } catch (e) {
    // Solo retrocedemos un año si el fichero aún no está publicado; otros errores se propagan.
    if (!(e instanceof HttpError && e.status === 404)) throw e;
    console.warn(`Aún no hay diccionario ${year}; uso el de ${year - 1}`);
    year -= 1;
    buf = await fetchBytes(urlFor(year));
  }

  const wb = XLSX.read(buf);
  const sheet = wb.Sheets[wb.SheetNames[0]!]!;
  const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false });

  const headerIdx = rows.findIndex((r) => r[0] === "CODAUTO");
  if (headerIdx < 0) throw new Error("Formato INE inesperado: no encuentro la cabecera CODAUTO");
  const titulo = String(rows[0]?.[0] ?? `Relación de municipios y sus códigos por provincias ${year}`).trim();

  const fuente = registrarFuente(
    db,
    {
      id: `INE-codmun-${year}`,
      organismo: "Instituto Nacional de Estadística (INE)",
      publicacion: "INEbase — Relación de municipios y sus códigos por provincias",
      titulo,
      fechaPublicacion: undefined,
      url: "https://www.ine.es/daco/daco42/codmun/codmun.htm",
      urlDatos: urlFor(year),
      oficial: true,
    },
    buf,
  );

  const ins = db.prepare(`
    INSERT INTO municipios (ine_code, dc, ccaa_code, provincia_code, nombre_oficial, nombre, nombre_norm, fuente)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(ine_code) DO UPDATE SET
      dc = excluded.dc, ccaa_code = excluded.ccaa_code, provincia_code = excluded.provincia_code,
      nombre_oficial = excluded.nombre_oficial, nombre = excluded.nombre,
      nombre_norm = excluded.nombre_norm, fuente = excluded.fuente
  `);

  let n = 0;
  db.transaction(() => {
    const provincias = new Set<string>();
    for (const r of rows.slice(headerIdx + 1)) {
      const [codauto, cpro, cmun, dc, nombre] = r.map((v) => String(v ?? "").trim());
      if (!codauto || !cpro || !cmun || !nombre) continue;
      const ccaa = codauto.padStart(2, "0");
      const prov = cpro.padStart(2, "0");
      if (!provincias.has(prov)) {
        upsertProvincia(db, prov, ccaa);
        provincias.add(prov);
      }
      const legible = nombreLegible(nombre);
      ins.run(`${prov}${cmun.padStart(3, "0")}`, dc ?? "", ccaa, prov, nombre, legible, normalizar(legible), fuente);
      n++;
    }
  })();

  return { year, count: n, fuente };
}
