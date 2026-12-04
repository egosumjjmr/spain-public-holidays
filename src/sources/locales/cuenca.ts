// Fiestas locales de la provincia de Cuenca: resolución anual de la Delegación Provincial de la Consejería
// de Economía, Empresas y Empleo (Junta de Comunidades de Castilla-La Mancha), publicada dentro de un número
// ordinario del BOP de Cuenca. Anexo "POBLACION PEDANÍA FESTIVO 1 FESTIVO 2":
//   Abia de la Obispalía 24/05/2027 30/09/2027      ← municipio
//   Alcala de la Vega                               ← municipio con pedanías: sin fechas, y debajo…
//   Alcala de la Vega 10/06/2027 11/06/2027         ← …el propio núcleo (mismo nombre)
//   El Cubillo 14/01/2027 15/01/2027                ← …y sus pedanías (columna PEDANÍA)
//   Castillejo del Romeral (Eatim) 14/05/2027 …    ← EATIM suelta, sin decir de qué municipio es
// En el texto extraído las columnas POBLACION y PEDANÍA se confunden: el grupo de pedanías acaba en la
// primera fila que es un municipio del INE de la provincia (lo decide `esMunicipio`, coincidencia exacta).
// Las fechas no llevan nombre.
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { textoDe } from "../../texto.ts";
import { aplicarErratas, emparejador, fechaDe } from "./comun.ts";
import { CCAA, claveNombre, importarCLM, organismo, type DocumentoCLM, type EntidadSuelta, type EntradaCLM } from "./delegaciones-clm.ts";

const PROVINCIA = "16";

/** Por año, en orden de publicación (no hay correcciones publicadas hasta el 2026-12-03). */
export const DOCUMENTOS: Record<number, DocumentoCLM[]> = {
  2027: [
    {
      id: "BOP-Cuenca-2026-11-13-fiestas-locales-2027",
      titulo:
        "Resolución de 12/11/2026 por la que se determinan los festivos locales para los municipios de la provincia de Cuenca durante el año 2027 (BOP Núm. 130, anuncio 2719)",
      fecha: "2026-11-13",
      url: "https://www.dipucuenca.es/es/boletin1",
      urlDatos: "https://www.dipucuenca.es/documents/34525/677c6742-e5d3-5de4-d58b-818c94f036b4",
      tipo: "principal",
      erratas: [
        // Año 2026 en una resolución de 2027. El 5 de febrero (Santa Águeda) se repite cada año y la segunda
        // fecha sí se ha actualizado (28/08/2026 en la resolución de 2026 → 27/08, viernes en 2027).
        ["Pinarejo 05/02/2026 27/08/2026", "Pinarejo 05/02/2027 27/08/2027"],
      ],
    },
  ],
};

/**
 * EATIM (entidades de ámbito territorial inferior al municipio) que el anexo pone como filas sueltas con
 * "(Eatim)". Municipio y código de la unidad poblacional (CPRO CMUN CC SS NN) según el Nomenclátor del INE
 * (relación de unidades poblacionales a 1-1-2025, https://www.ine.es/nomen2/). Una fila que no casa con el
 * INE ni está aquí hace parar el importador.
 */
export const ENTIDADES: Record<string, EntidadSuelta & { unidad: string }> = Object.fromEntries(
  (
    [
      ["Castillejo del Romeral", { ine: "16112", municipio: "Huete", unidad: "16112000400" }],
      ["Ribatajada", { ine: "16909", municipio: "Sotorribas", unidad: "16909000400" }],
      ["Valeria", { ine: "16903", municipio: "Las Valeras", unidad: "16903000200" }],
      ["Villar del Saz de Arcas", { ine: "16905", municipio: "Arcas", unidad: "16905000200" }],
    ] as [string, EntidadSuelta & { unidad: string }][]
  ).map(([n, e]) => [claveNombre(n), e]),
);

const PIE = [/^B O L E T I N O F I C I A L D E L A P R O V I N C I A D E C U E N C A\s*Núm\. \d+ .* Pág\. \d+$/, /^POBLACION PEDANÍA FESTIVO 1 FESTIVO 2$/];
const FECHA = "(\\d{2})/(\\d{2})/(\\d{4})";
const FILA = new RegExp(`^(\\D+?) ${FECHA} ${FECHA}$`, "u");
const FIN = /^(NÚM\. \d+|A D M I N I S T R)/;

/** "Huérguina, (La)" → "Huérguina (La)"; "Castillejo del Romeral (Eatim)" → "Castillejo del Romeral". */
function limpiar(nombre: string): string {
  return nombre
    .replace(/,\s*\(/, " (")
    .replace(/\s*\(Eatim\)$/i, "")
    .trim();
}

export function parseCuenca(texto: string, year: number, esMunicipio: (nombre: string) => boolean, erratas: [string, string][] = []): EntradaCLM[] {
  const lineas = aplicarErratas("Cuenca", texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim()), erratas);
  // "Resolución de 12/11/2026 de la Delegación Provincial … por / el que se determinan los festivos locales
  // para los municipios de la provincia de Cuenca durante el año 2027 y se ordena"
  const TITULO = /^Resolución de .*festivos locales para los municipios de la provincia de Cuenca durante el año (\d{4})/;
  const resolucion = lineas.findIndex((l, i) => TITULO.test(`${l} ${lineas[i + 1] ?? ""}`));
  const anyo = resolucion < 0 ? null : `${lineas[resolucion]} ${lineas[resolucion + 1]}`.match(TITULO)![1];
  const ini = lineas.findIndex((l, i) => i > resolucion && PIE[1]!.test(l));
  const fin = lineas.findIndex((l, i) => i > ini && FIN.test(l));
  if (resolucion < 0 || ini < 0 || fin < 0) throw new Error("Cuenca: no se encuentra la resolución de festivos locales");
  if (Number(anyo) !== year) throw new Error(`Cuenca: la resolución es de ${anyo}, no de ${year}`);

  const out: EntradaCLM[] = [];
  let cabecera: EntradaCLM | null = null; // municipio con pedanías: las filas siguientes cuelgan de él
  let filasDelGrupo = 0;
  const cerrarGrupo = () => {
    if (cabecera && !filasDelGrupo) throw new Error(`Cuenca: "${cabecera.nombre}" no tiene fechas ni pedanías debajo`);
    cabecera = null;
  };
  for (const l of lineas.slice(ini + 1, fin)) {
    if (!l || PIE.some((re) => re.test(l))) continue;
    const m = l.match(FILA);
    if (!m) {
      if (/\d/.test(l)) throw new Error(`Cuenca: línea que no se entiende: "${l}"`);
      cerrarGrupo();
      cabecera = { nombre: limpiar(l), de: null, fechas: [], noComunicadas: 0, texto: l };
      filasDelGrupo = 0;
      out.push(cabecera);
      continue;
    }
    const nombre = limpiar(m[1]!);
    const fechas = [2, 5].map((i) => {
      if (Number(m[i + 2]) !== year) throw new Error(`Cuenca: fecha de otro año en "${l}"`);
      return fechaDe(year, m[i]!, Number(m[i + 1]));
    });
    if (fechas[0] === fechas[1]) throw new Error(`Cuenca: fecha repetida en "${l}"`);
    const c = cabecera as EntradaCLM | null;
    if (c && claveNombre(nombre) === claveNombre(c.nombre)) {
      // el propio municipio dentro de su grupo
      if (c.fechas.length) throw new Error(`Cuenca: ${nombre} aparece dos veces en su grupo`);
      c.fechas = fechas;
      c.texto += ` / ${l}`;
      filasDelGrupo++;
      continue;
    }
    if (c && esMunicipio(nombre)) cerrarGrupo();
    const de = (cabecera as EntradaCLM | null)?.nombre ?? null;
    if (de) filasDelGrupo++;
    out.push({ nombre, de, fechas, noComunicadas: 0, texto: l });
  }
  cerrarGrupo();
  if (!out.length) throw new Error("Cuenca: el anexo está vacío");
  return out;
}

export async function importCuenca(db: Database, year: number) {
  const docs = DOCUMENTOS[year];
  if (!docs?.length) throw new Error(`Cuenca: no hay documentos configurados para ${year}`);
  const buscar = emparejador(db, CCAA, PROVINCIA);
  const esMunicipio = (n: string) => buscar(n, { soloExacto: true }) !== null;
  const documentos = [];
  for (const doc of docs) {
    const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
    const entradas = parseCuenca(await textoDe(buf.slice(0), "pdf"), year, esMunicipio, doc.erratas);
    registrarFuente(
      db,
      { id: doc.id, organismo: organismo("Cuenca"), publicacion: "Boletín Oficial de la Provincia de Cuenca", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true },
      buf,
    );
    documentos.push({ doc, entradas });
  }
  return importarCLM(db, { lector: "Cuenca", year, provincia: PROVINCIA, entidades: ENTIDADES, documentos });
}
