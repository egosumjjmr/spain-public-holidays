// Piezas comunes a los lectores de fiestas locales de Castilla-La Mancha por provincia (albacete.ts,
// ciudadreal.ts, cuenca.ts): cada Delegación Provincial de la Consejería de Economía, Empresas y Empleo
// publica en el BOP una resolución con una fila por municipio (y, según la provincia, sus pedanías o
// EATIM), y a veces después resoluciones de corrección que fijan de nuevo la fila de algunos municipios.
import type { Database } from "bun:sqlite";
import { normalizar } from "../../names.ts";
import { importarProvincia } from "./provincial.ts";

export const CCAA = "08";

export const organismo = (provincia: string) =>
  `Junta de Comunidades de Castilla-La Mancha - Delegación Provincial de la Consejería de Economía, Empresas y Empleo en ${provincia}`;

export interface DocumentoCLM {
  id: string;
  titulo: string;
  fecha: string;
  /** página legible por una persona (sumario del boletín) */
  url: string;
  /** PDF que se descarga y lee */
  urlDatos: string;
  /** "principal": la relación de la provincia; "correccion": fija de nuevo la fila entera de algunos municipios */
  tipo: "principal" | "correccion";
  /** erratas del boletín, corregidas antes de leer (línea exacta → línea corregida); revisadas a mano */
  erratas?: [string, string][];
}

export interface EntradaCLM {
  /** Municipio o entidad tal como lo escribe el boletín. */
  nombre: string;
  /** null = fila de municipio (o de entidad suelta, que decide `entidades`); si no, municipio (en el boletín) del que cuelga. */
  de: string | null;
  fechas: string[];
  noComunicadas: number;
  texto: string;
}

/** Entidad (pedanía, EATIM) que el boletín pone como fila suelta, sin decir de qué municipio es. */
export interface EntidadSuelta {
  ine: string;
  municipio: string;
}

export const claveNombre = (s: string) => normalizar(s);

/**
 * Empareja con el INE e inserta, con el importador común (provincial.ts). Los documentos van en orden de
 * publicación; la fila de una corrección sustituye entera a la anterior de ese municipio o entidad.
 */
export function importarCLM(
  db: Database,
  o: {
    lector: string;
    year: number;
    provincia: string;
    entidades?: Record<string, EntidadSuelta>;
    documentos: { doc: DocumentoCLM; entradas: EntradaCLM[] }[];
  },
) {
  const entidades = o.entidades ?? {};
  return importarProvincia(db, {
    lector: o.lector,
    ccaa: CCAA,
    provincia: o.provincia,
    year: o.year,
    entidad: (nombre) => entidades[claveNombre(nombre)],
    documentos: o.documentos.map(({ doc, entradas }) => ({
      doc,
      // estos boletines no dan nombre a las fiestas
      entradas: entradas.map((e) => ({ ...e, fiestas: e.fechas.map((fecha) => ({ fecha, nombre: "Fiesta local" })) })),
    })),
  });
}
