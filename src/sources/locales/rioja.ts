// Fiestas locales de La Rioja: resolución anual "Calendario laboral de fiestas locales" (BOR).
// larioja.org bloquea clientes automáticos (Cloudflare): se lee una copia del texto en curated/docs/.
//
// Formato: "Municipio: 3 de agosto (San Esteban) y 8 de septiembre (Virgen de la Rosa)". Tras ";" pueden
// venir entidades del municipio ("Ajamil de Cameros: …; Larriba: 7 de septiembre (San Juan); Torremuña: …")
// y una entrada puede partirse en varias líneas.
import type { Database } from "bun:sqlite";
import { join } from "node:path";
import { registrarFuente } from "../../fuentes.ts";
import { emparejador, fechaDe, insertarLocales, numeroMes, type FilaLocal } from "./comun.ts";

const CCAA = "17";

export const DOCUMENTOS: Record<number, { id: string; archivo: string; titulo: string; fecha: string }> = {
  2027: {
    id: "BOR-2026-08-21-160-III-3259",
    archivo: "BOR-2026-08-21-160-III-3259.txt",
    titulo:
      "Calendario laboral de fiestas locales 2027 (BOR núm. 160, de 21 de agosto de 2026, págs. 14689-14694, anuncio III.3259). Texto copiado del PDF oficial: larioja.org bloquea clientes automáticos",
    fecha: "2026-08-21",
  },
};

const GENERICO = /^(fiestas?|festivos?) local(es)?$/i;
const MES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre";

export interface EntradaRioja {
  nombre: string; // municipio o entidad
  /** null = es el municipio; si no, nombre del municipio al que pertenece esta entidad (primer tramo) */
  de: string | null;
  fiestas: { fecha: string; nombre: string }[];
  texto: string;
}

/** "3 de agosto (San Esteban) y 8 de septiembre (Virgen de la Rosa)" → fechas con su nombre. */
export function fechasDe(texto: string, year: number): { fecha: string; nombre: string }[] {
  const re = new RegExp(`(\\d{1,2})(?:\\s+(?:de\\s+)?(${MES})\\b)?|\\(([^)]*)\\)`, "giu");
  type F = { dia: string; mes: string | null; nombre: string | null; grupo: number };
  const fs: F[] = [];
  let grupo = 0; // fechas que comparten mes ("26 y 27 de julio") comparten nombre
  for (const m of texto.matchAll(re)) {
    if (m[3] !== undefined) {
      // el paréntesis nombra la fecha anterior y las de su mismo grupo
      const ult = fs.at(-1);
      if (ult) for (const f of fs) if (f.grupo === ult.grupo && !f.nombre) f.nombre = m[3].trim();
      continue;
    }
    fs.push({ dia: m[1]!, mes: m[2] ?? null, nombre: null, grupo });
    if (m[2]) grupo++;
  }
  // "26 y 27 de julio": el día sin mes toma el mes de la siguiente fecha que lo tenga
  for (let i = fs.length - 1; i >= 0; i--) if (!fs[i]!.mes) fs[i]!.mes = fs[i + 1]?.mes ?? null;
  return fs.map((f) => {
    if (!f.mes) throw new Error(`La Rioja: fecha sin mes en "${texto}"`);
    return { fecha: fechaDe(year, f.dia, numeroMes(f.mes)), nombre: !f.nombre || GENERICO.test(f.nombre) ? "Fiesta local" : f.nombre };
  });
}

export function parseRioja(texto: string, year: number): EntradaRioja[] {
  const lineas = texto
    .replace(/￿/g, " ")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l && !/^BOLETÍN OFICIAL DE LA RIOJA/.test(l) && !/^\w+, \d+ de \w+ de \d{4} Página/.test(l));
  const ini = lineas.findIndex((l) => /se consignan para cada localidad\.$/.test(l));
  const fin = lineas.findIndex((l) => l.startsWith("Restantes municipios de La Rioja"));
  if (ini < 0 || fin < 0) throw new Error("La Rioja: no se encuentra la relación de fiestas locales");

  // Une las líneas de una misma entrada: la continuación no tiene ":" o la anterior no está cerrada.
  const registros: string[] = [];
  for (const l of lineas.slice(ini + 1, fin)) {
    const prev = registros.at(-1);
    if (prev !== undefined && (!l.includes(":") || prev.endsWith(";") || !prev.endsWith(")"))) registros[registros.length - 1] = `${prev} ${l}`;
    else registros.push(l);
  }

  const entradas: EntradaRioja[] = [];
  for (const r of registros) {
    const tramos = r.split(";").map((t) => t.trim()).filter(Boolean);
    let municipio: string | null = null;
    for (const t of tramos) {
      const m = t.match(/^([^:]+?)\s*:\s*(.+)$/);
      if (!m) throw new Error(`La Rioja: tramo sin "Nombre:" en "${r}"`);
      const fiestas = fechasDe(m[2]!, year);
      if (!fiestas.length || fiestas.length > 2) throw new Error(`La Rioja: ${fiestas.length} fechas en "${t}"`);
      entradas.push({ nombre: m[1]!, de: municipio, fiestas, texto: t });
      municipio ??= m[1]!;
    }
  }
  return entradas;
}

export async function importRioja(db: Database, year: number) {
  const doc = DOCUMENTOS[year];
  if (!doc) throw new Error(`La Rioja: no hay documento configurado para ${year}`);
  const ruta = join(import.meta.dir, "..", "..", "..", "curated", "docs", doc.archivo);
  const file = Bun.file(ruta);
  if (!(await file.exists())) throw new Error(`La Rioja ${year}: falta la copia del BOR en ${ruta}`);
  const texto = await file.text();
  const entradas = parseRioja(texto, year);

  registrarFuente(
    db,
    { id: doc.id, organismo: "Gobierno de La Rioja, Dirección General de Trabajo y Salud Laboral", publicacion: "Boletín Oficial de La Rioja", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: "https://web.larioja.org/bor-portada", urlDatos: "https://web.larioja.org/bor-portada", oficial: true },
    texto,
  );

  const buscar = emparejador(db, CCAA);
  const filas: FilaLocal[] = [];
  const vistos = new Set<string>();
  const sinCasar: string[] = [];
  const entidades: string[] = [];
  const marca = "[Copia aportada a mano, no descargada por el programa]";
  for (const e of entradas) {
    // Un tramo tras ";" es entidad salvo que sea, exactamente, otro municipio del INE.
    const comoMunicipio = e.de === null ? buscar(e.nombre) : buscar(e.nombre, { soloExacto: true });
    if (comoMunicipio) {
      if (vistos.has(comoMunicipio)) throw new Error(`La Rioja: ${e.nombre} (${comoMunicipio}) aparece dos veces`);
      vistos.add(comoMunicipio);
      for (const f of e.fiestas) filas.push({ ine_code: comoMunicipio, fecha: f.fecha, nombre: f.nombre, evidencia: `${marca} ${e.texto}` });
      continue;
    }
    const padre = e.de && buscar(e.de);
    if (!padre) {
      sinCasar.push(e.nombre);
      continue;
    }
    entidades.push(`${e.nombre} (${e.de})`);
    for (const f of e.fiestas) filas.push({ ine_code: padre, entidad: e.nombre, fecha: f.fecha, nombre: f.nombre, evidencia: `${marca} ${e.texto}` });
  }
  if (sinCasar.length) throw new Error(`La Rioja ${year}: municipios que no casan con el INE: ${sinCasar.join(", ")}`);

  const munis = db.query<{ nombre: string; ine_code: string }, [string]>("SELECT nombre, ine_code FROM municipios WHERE ccaa_code = ?").all(CCAA);
  const r = insertarLocales(db, { fuente: doc.id, year, ccaa: CCAA, filas });
  return {
    id: doc.id,
    municipios: vistos.size,
    total: munis.length,
    // "Restantes municipios de La Rioja: Las dos fiestas tradicionales de cada uno de ellos" (sin fecha)
    faltan: munis.filter((m) => !vistos.has(m.ine_code)).map((m) => m.nombre),
    entidades,
    insertados: r.insertados,
    avisos: r.avisos,
    aproximados: buscar.aproximados,
  };
}
