// Ámbitos supramunicipales con festivos propios (nivel 'insular').
//  - Islas de Canarias: ISTAC (Instituto Canario de Estadística), clasificación CL_AREA_ES.
//    En Canarias las unidades NUTS3 son las islas, y cada municipio cuelga de su NUTS3.
//  - Aran: Idescat (Institut d'Estadística de Catalunya), codificación de municipios por comarca.
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../fuentes.ts";
import { fetchText } from "../http.ts";
import { nombreLegible, normalizar } from "../names.ts";

const ISTAC_API = "https://datos.canarias.es/api/estadisticas/structural-resources/v1.0";
const ISTAC_CODELIST = `${ISTAC_API}/codelists/ISTAC/CL_AREA_ES/~latest`;

interface IstacCode {
  id: string;
  parent?: string;
  name: { text: { value: string; lang: string }[] };
}

const nombreEs = (c: { name: { text: { value: string; lang: string }[] } }) =>
  (c.name.text.find((t) => t.lang === "es") ?? c.name.text[0]!).value;

export async function importIslasCanarias(db: Database) {
  const meta = JSON.parse(await fetchText(ISTAC_CODELIST, { accept: "application/json" }));
  const codes: IstacCode[] = [];
  const raw: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await fetchText(`${ISTAC_CODELIST}/codes?limit=1000&offset=${offset}`, { accept: "application/json" });
    raw.push(page);
    const json = JSON.parse(page) as { code?: IstacCode[]; total: number };
    codes.push(...(json.code ?? []));
    if (offset + 1000 >= json.total) break;
  }

  const fuente = registrarFuente(
    db,
    {
      id: `ISTAC-CL_AREA_ES-${meta.version}`,
      organismo: "Instituto Canario de Estadística (ISTAC)",
      publicacion: "ISTAC eDatos — recursos estructurales",
      titulo: `${nombreEs(meta)} (CL_AREA_ES, versión ${meta.version})`,
      fechaPublicacion: String(meta.validFrom ?? "").slice(0, 10) || undefined,
      url: `${ISTAC_API}/codelists/ISTAC/CL_AREA_ES/${meta.version}`,
      urlDatos: `${ISTAC_CODELIST}/codes`,
      oficial: true,
    },
    raw.join("\n"),
  );

  const byId = new Map(codes.map((c) => [c.id, c]));
  const municipiosCanarias = codes.filter((c) => /^(35|38)\d{3}$/.test(c.id));
  const existe = db.prepare("SELECT 1 FROM municipios WHERE ine_code = ?");
  const insAmb = db.prepare("INSERT OR REPLACE INTO ambitos (code, tipo, nombre, ccaa_code, fuente) VALUES (?, 'isla', ?, '05', ?)");
  const insRel = db.prepare("INSERT OR REPLACE INTO municipio_ambitos (ine_code, ambito_code, fuente) VALUES (?, ?, ?)");

  const islas = new Map<string, number>();
  const sinMunicipio: string[] = [];
  db.transaction(() => {
    for (const m of municipiosCanarias) {
      const nuts3 = m.parent?.split(".").at(-1);
      const isla = nuts3 ? byId.get(nuts3) : undefined;
      if (!nuts3 || !isla || !/^ES70\d$/.test(nuts3)) throw new Error(`Municipio canario ${m.id} sin isla NUTS3 (${m.parent})`);
      const code = `nuts3:${nuts3}`;
      if (!islas.has(code)) insAmb.run(code, nombreEs(isla), fuente);
      if (!existe.get(m.id)) {
        sinMunicipio.push(m.id);
        continue;
      }
      insRel.run(m.id, code, fuente);
      islas.set(code, (islas.get(code) ?? 0) + 1);
    }
  })();

  const total = db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM municipios WHERE ccaa_code = '05'").get()!.n;
  const asignados = [...islas.values()].reduce((a, b) => a + b, 0);
  if (asignados !== total) throw new Error(`ISTAC asigna isla a ${asignados} municipios canarios y el INE tiene ${total}`);
  return { fuente, islas: Object.fromEntries(islas), sinMunicipio };
}

const IDESCAT_URL = "https://www.idescat.cat/codis/?id=50&n=9";

/** Municipios de Cataluña por comarca (Idescat). Solo registramos las comarcas con festivos propios. */
const COMARCAS_CON_FESTIVOS: Record<string, string> = { "39": "Aran" };

export async function importComarcasCatalunya(db: Database) {
  const csv = await fetchText(`${IDESCAT_URL}&f=ssv`);
  const lineas = csv.replace(/^﻿/, "").split(/\r?\n/);
  const cab = lineas.findIndex((l) => l.startsWith("Codi;Nom;Codi comarca"));
  if (cab < 0) throw new Error("Formato Idescat inesperado: no encuentro la cabecera");

  const fuente = registrarFuente(
    db,
    {
      id: "IDESCAT-codis-municipis",
      organismo: "Institut d'Estadística de Catalunya (Idescat)",
      publicacion: "Idescat — Codis territorials",
      titulo: "Codis i noms dels municipis de Catalunya, amb la comarca",
      url: IDESCAT_URL,
      urlDatos: `${IDESCAT_URL}&f=ssv`,
      oficial: true,
    },
    csv,
  );

  const insAmb = db.prepare("INSERT OR REPLACE INTO ambitos (code, tipo, nombre, ccaa_code, fuente) VALUES (?, 'comarca', ?, '09', ?)");
  const insRel = db.prepare("INSERT OR REPLACE INTO municipio_ambitos (ine_code, ambito_code, fuente) VALUES (?, ?, ?)");
  const existe = db.prepare("SELECT 1 FROM municipios WHERE ine_code = ? AND ccaa_code = '09'");
  const out: Record<string, string[]> = {};

  db.transaction(() => {
    for (const l of lineas.slice(cab + 1)) {
      const [codi, nom, codiComarca, nomComarca] = l.split(";");
      if (!codi || !codiComarca || !(codiComarca in COMARCAS_CON_FESTIVOS)) continue;
      if (normalizar(nomComarca ?? "") !== normalizar(COMARCAS_CON_FESTIVOS[codiComarca]!)) {
        throw new Error(`Idescat: la comarca ${codiComarca} se llama "${nomComarca}", esperaba ${COMARCAS_CON_FESTIVOS[codiComarca]}`);
      }
      const code = `comarca-cat:${codiComarca}`;
      insAmb.run(code, nomComarca!, fuente);
      const ine = codi.slice(0, 5); // Idescat: código INE + dígito de control
      if (!existe.get(ine)) throw new Error(`Idescat: municipio ${codi} ${nom} no está en el INE`);
      insRel.run(ine, code, fuente);
      (out[nomComarca!] ??= []).push(nombreLegible(nom!));
    }
  })();
  return { fuente, comarcas: out };
}
