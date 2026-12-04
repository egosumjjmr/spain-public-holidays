// Fiestas locales de la Comunitat Valenciana: una resolución por provincia de la Dirección Territorial
// de Vivienda, Empleo, Juventud e Igualdad, publicada en el BOP de Alicante, Castellón y Valencia.
// La Conselleria publica copia de los tres BOP en habitatge.gva.es (se descargan sin bloqueo).
//
// Formatos del anexo:
//   Alicante:   "AGOST." y debajo una línea por fecha: "3 de marzo, miércoles, Día de la Vella."
//   Castellón:  "AÍN: 16 de agosto, viernes, El Cristo y 7 de diciembre, San Ambrosio."
//   Valencia:   "ADOR: 18 de agosto, Mare de Déu del Loreto; 19 de agosto, Santíssim Crist de l’Empar."
// Las EATIM (entidades locales menores) se cargan como entidad de su municipio:
//   "EATIM de La XARA (Dénia)" · "BARRACA D’AIGÜES VIVES, LA, EATIM dependiente de Alzira: …"
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { nombreLegible } from "../../names.ts";
import { textoDe } from "../../texto.ts";
import { capitalizar, emparejador, fechasConNombre, insertarLocales, type Fiesta, type FilaLocal } from "./comun.ts";

export { fechasConNombre };

const CCAA = "10";

interface Documento {
  id: string;
  provincia: "03" | "12" | "46";
  boletin: string;
  titulo: string;
  fecha: string;
  url: string;
  urlDatos: string;
}

export const DOCUMENTOS: Record<number, Documento[]> = {
  2027: [
    {
      id: "BOP-Alicante-2026-224-edicto-8970",
      provincia: "03",
      boletin: "Boletín Oficial de la Provincia de Alicante",
      titulo:
        "Resolución de 18 de noviembre de 2026 de la Dirección Territorial de Vivienda, Empleo, Juventud e Igualdad de Alicante, de rectificación de errores: calendario de fiestas locales de la provincia de Alicante para 2027 (anexo íntegro que sustituye a las publicaciones anteriores). BOP n.º 224, de 24/11/2026, edicto 8970",
      fecha: "2026-11-24",
      url: "https://www.dip-alicante.es/bop2/",
      urlDatos: "https://habitatge.gva.es/documents/21189/417703197/BOP+ALICANTE+COMPLETO.pdf/02a2870a-8d5c-8ef6-5402-fc17b9d4c52c?t=1795679695868",
    },
    {
      id: "BOP-Castellon-2026-136-04772",
      provincia: "12",
      boletin: "Boletín Oficial de la Provincia de Castellón",
      titulo:
        "Resolución de 29 de octubre de 2026 de la Dirección Territorial de Vivienda, Empleo, Juventud e Igualdad de Castellón, por la que se aprueba el calendario de fiestas locales de la provincia de Castellón para 2027. BOP n.º 136, de 10/11/2026, anuncio 04772-2026",
      fecha: "2026-11-10",
      url: "https://bop.dipcas.es/",
      urlDatos: "https://habitatge.gva.es/documents/21189/417703197/BOP+CASTELL%C3%93N.pdf/8cf34794-cb05-30bc-b3c1-73c5fb732aab?t=1795178974381",
    },
    {
      id: "BOP-Valencia-2026-14547",
      provincia: "46",
      boletin: "Boletín Oficial de la Provincia de Valencia",
      titulo:
        "Resolución de 10 de noviembre de 2026 de la Dirección Territorial de Vivienda, Empleo, Juventud e Igualdad de Valencia, por la que se aprueba el calendario de fiestas locales de la provincia de Valencia para 2027 (corrección de errores 2026/14547: publicación íntegra con el anexo). BOP n.º 224, de 20/11/2026",
      fecha: "2026-11-20",
      url: "https://bop.dival.es/bop",
      urlDatos: "https://habitatge.gva.es/documents/21189/417703197/BOP+VALENCIA+COMPLETO.pdf/a01c23ed-8061-d1fc-9633-0c0e9607c223?t=1795178986841",
    },
  ],
};

export interface EntradaValenciana {
  nombre: string;
  /** municipio del que depende, si es una EATIM */
  de: string | null;
  fiestas: Fiesta[];
  texto: string;
  /** fechas repetidas dentro de la misma entrada (errata del boletín) */
  repetidas: string[];
}

/** Quita cabeceras y pies de página de los tres BOP. */
function lineasUtiles(texto: string): string[] {
  return texto
    .split("\n")
    .map((l) => l.replace(/CSV:[A-Z0-9]{8}:.*$/, "").replace(/\s+/g, " ").trim())
    .filter(
      (l) =>
        l &&
        !/^(Butlletí Oficial|Boletín Oficial de la Provincia|edita excma|Nº \d+ de \d|Pág\. \d+ \d+ \/ \d{4}|Número \d+ - |Verificable en|CSV: |Núm\. \d+ Pág|\d{2}-\d{2}-\d{4} \d+$|\d+$)/.test(l),
    );
}

export function parseAlicante(texto: string, year: number): EntradaValenciana[] {
  const ls = lineasUtiles(texto);
  const ini = ls.findIndex((l) => /^RELACIÓN DE FIESTAS LOCALES EN LA PROVINCIA DE ALICANTE/.test(l));
  if (ini < 0) throw new Error("Alicante: no se encuentra el anexo");
  const entradas: EntradaValenciana[] = [];
  type Bloque = { nombre: string; de: string | null; lineas: string[] };
  const bloques: Bloque[] = [];
  for (const l of ls.slice(ini + 1)) {
    const eatim = l.match(/^EATIM de (.+?) \((.+)\)\.?$/);
    if (eatim) bloques.push({ nombre: eatim[1]!, de: eatim[2]!, lineas: [] });
    else if (/^\d{1,2} de /.test(l)) bloques.at(-1)?.lineas.push(l);
    else if (!/\p{Ll}/u.test(l.replace(/\(.*?\)/g, ""))) bloques.push({ nombre: l.replace(/\.$/, ""), de: null, lineas: [] });
    else if (bloques.at(-1)?.lineas.length) {
      // continuación del nombre de la fiesta en la línea siguiente
      const b = bloques.at(-1)!;
      b.lineas[b.lineas.length - 1] += ` ${l}`;
    } else throw new Error(`Alicante: línea inesperada "${l}"`);
  }
  for (const b of bloques) {
    if (!b.lineas.length) throw new Error(`Alicante: ${b.nombre} sin fechas`);
    const { fiestas, repetidas } = fechasConNombre(b.lineas.join(" "), year);
    entradas.push({ nombre: b.nombre, de: b.de, fiestas, texto: `${b.nombre}. ${b.lineas.join(" ")}`, repetidas });
  }
  return entradas;
}

/** Castellón y Valencia: "NOMBRE: fechas…" con entradas que pueden partirse en varias líneas. */
export function parseRegistros(texto: string, year: number, cabecera: RegExp): EntradaValenciana[] {
  const ls = lineasUtiles(texto);
  const ini = ls.findIndex((l) => cabecera.test(l));
  if (ini < 0) throw new Error(`no se encuentra el anexo (${cabecera})`);
  const registros: string[] = [];
  for (const l of ls.slice(ini + 1)) {
    if (/^RELACIÓ DE FESTES LOCALS/.test(l)) continue;
    // nueva entrada: nombre en mayúsculas (opcionalmente ", EATIM dependiente de X") seguido de ":"
    if (/^[^:\p{Ll}]+(?:, EATIM dependiente de [^:]+)?\s*:/u.test(l)) registros.push(l);
    else if (registros.length) {
      const prev = registros[registros.length - 1]!;
      // "festivi-" + "dad" → "festividad"
      registros[registros.length - 1] = /\p{L} ?-$/u.test(prev) && /^\p{Ll}/u.test(l) ? prev.replace(/ ?-$/, "") + l : `${prev} ${l}`;
    } else throw new Error(`línea antes de la primera entrada: "${l}"`);
  }
  return registros.map((r) => {
    const m = r.match(/^(.+?)(?:, EATIM dependiente de ([^:]+))?\s*:\s*(.*)$/)!;
    const { fiestas, repetidas } = fechasConNombre(m[3]!, year);
    if (!fiestas.length || fiestas.length > 2) throw new Error(`${fiestas.length} fechas en "${r}"`);
    return { nombre: m[1]!.trim(), de: m[2]?.trim() ?? null, fiestas, texto: r, repetidas };
  });
}

export async function importValenciana(db: Database, year: number) {
  const docs = DOCUMENTOS[year];
  if (!docs) throw new Error(`Comunitat Valenciana: no hay documentos configurados para ${year}`);
  const resultados = [];
  const avisos: string[] = [];
  const aproximados: string[] = [];
  for (const doc of docs) {
    const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
    const texto = await textoDe(buf, "pdf");
    const entradas =
      doc.provincia === "03"
        ? parseAlicante(texto, year)
        : parseRegistros(texto, year, doc.provincia === "12" ? /^RELACIÓN DE FIESTAS LOCALES EN LA PROVINCIA DE CASTELLÓN/ : /^RELACIÓN DE FIESTAS LOCALES EN LA PROVINCIA DE VALENCIA/);
    registrarFuente(
      db,
      { id: doc.id, organismo: "Generalitat Valenciana, Dirección Territorial de Vivienda, Empleo, Juventud e Igualdad", publicacion: doc.boletin, titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true },
      buf,
    );
    const buscar = emparejador(db, CCAA, doc.provincia);
    const filas: FilaLocal[] = [];
    const vistos = new Set<string>();
    const sinCasar: string[] = [];
    const entidades: string[] = [];
    for (const e of entradas) {
      for (const r of e.repetidas) avisos.push(`${e.nombre}: el ${r} aparece dos veces en el boletín (queda una sola fiesta)`);
      if (e.de) {
        const padre = buscar(e.de);
        if (!padre) {
          sinCasar.push(`${e.de} (municipio de la EATIM ${e.nombre})`);
          continue;
        }
        const entidad = nombreLegible(capitalizar(e.nombre, { catalan: true }));
        entidades.push(`${entidad} (${e.de})`);
        for (const f of e.fiestas) filas.push({ ine_code: padre, entidad, fecha: f.fecha, nombre: f.nombre, evidencia: e.texto });
        continue;
      }
      const ine = buscar(e.nombre);
      if (!ine) {
        sinCasar.push(e.nombre);
        continue;
      }
      if (vistos.has(ine)) throw new Error(`${doc.id}: ${e.nombre} (${ine}) aparece dos veces`);
      vistos.add(ine);
      for (const f of e.fiestas) filas.push({ ine_code: ine, fecha: f.fecha, nombre: f.nombre, evidencia: e.texto });
    }
    if (sinCasar.length) throw new Error(`${doc.id}: municipios que no casan con el INE:\n  - ${sinCasar.join("\n  - ")}`);
    const munis = db
      .query<{ nombre: string; ine_code: string }, [string]>("SELECT nombre, ine_code FROM municipios WHERE provincia_code = ?")
      .all(doc.provincia);
    const r = insertarLocales(db, { fuente: doc.id, year, ccaa: CCAA, filas });
    avisos.push(...r.avisos);
    aproximados.push(...buscar.aproximados);
    resultados.push({
      id: doc.id,
      municipios: vistos.size,
      total: munis.length,
      faltan: munis.filter((m) => !vistos.has(m.ine_code)).map((m) => m.nombre),
      entidades,
      insertados: r.insertados,
    });
  }
  return { resultados, avisos, aproximados };
}
