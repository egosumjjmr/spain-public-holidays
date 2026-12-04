// Fiestas locales de la provincia de Albacete: resolución anual de la Delegación Provincial de la
// Consejería de Economía, Empresas y Empleo (Junta de Comunidades de Castilla-La Mancha) en el BOP de
// Albacete, con la "Relación de fiestas laborales locales para el año N". Una fila por población:
//   Abengibre 7 mayo y 29 septiembre
//   Alborea 6 y 8 septiembre
//   Higueruela 21 y 24 de mayo
//   Villavaliente 22 enero y el 14 mayo
// Las pedanías van mezcladas con los municipios, sin decir de cuál dependen (Aguas Nuevas, El Salobral…):
// se ubican con ENTIDADES. Las fechas no llevan nombre.
import type { Database } from "bun:sqlite";
import { registrarFuente } from "../../fuentes.ts";
import { fetchBytes } from "../../http.ts";
import { textoDe } from "../../texto.ts";
import { aplicarErratas, fechaDe } from "./comun.ts";
import { claveNombre, importarCLM, organismo, type DocumentoCLM, type EntidadSuelta, type EntradaCLM } from "./delegaciones-clm.ts";

const PROVINCIA = "02";

/** Por año, en orden de publicación (no hay correcciones publicadas hasta el 2026-12-03). */
export const DOCUMENTOS: Record<number, DocumentoCLM[]> = {
  2027: [
    {
      id: "BOP-Albacete-2026-11-25-fiestas-locales-2027",
      titulo: "Resolución acordando el calendario de fiestas laborales locales para el año 2027 en la provincia de Albacete (BOP nº 137, anuncio 32.620)",
      fecha: "2026-11-25",
      url: "https://bop.dipualba.es/servicesajax/descararchivobopcompleto/?a=22780",
      urlDatos: "https://bop.dipualba.es/servicesajax/descargararchivopaginaBOP/300008",
      tipo: "principal",
    },
  ],
};

/**
 * Pedanías que la relación pone como filas sueltas, con su municipio y el código de la unidad poblacional
 * (CPRO CMUN CC SS NN) según el Nomenclátor del INE (relación de unidades poblacionales a 1-1-2025,
 * https://www.ine.es/nomen2/). Una fila que no casa con el INE ni está aquí hace parar el importador.
 * "Santa Ana" es entidad singular de Albacete (0200300130) y también de Alcadozo (0200600070): se toma la
 * de Albacete, que va junto a sus otras pedanías (Aguas Nuevas, El Salobral, Tinajeros) y es la que tiene
 * alcaldía pedánea; Alcadozo tiene su propia fila. Revisarlo si el boletín llega a distinguirlas.
 */
export const ENTIDADES: Record<string, EntidadSuelta & { unidad: string }> = Object.fromEntries(
  (
    [
      ["Aguas Nuevas", { ine: "02003", municipio: "Albacete", unidad: "02003000100" }],
      ["El Salobral", { ine: "02003", municipio: "Albacete", unidad: "02003001200" }], // "SALOBRAL (EL)"
      ["Santa Ana", { ine: "02003", municipio: "Albacete", unidad: "02003001300" }],
      ["Tinajeros", { ine: "02003", municipio: "Albacete", unidad: "02003001400" }],
      ["La Felipa", { ine: "02029", municipio: "Chinchilla de Montearagón", unidad: "02029000400" }], // "FELIPA (LA)"
      ["Villar de Chinchilla", { ine: "02029", municipio: "Chinchilla de Montearagón", unidad: "02029000900" }],
      ["Bormate", { ine: "02034", municipio: "Fuentealbilla", unidad: "02034000100" }],
      ["Tiriez", { ine: "02043", municipio: "Lezuza", unidad: "02043000200" }],
      ["Reolid", { ine: "02070", municipio: "Salobre", unidad: "02070000100" }],
    ] as [string, EntidadSuelta & { unidad: string }][]
  ).map(([n, e]) => [claveNombre(n), e]),
);

const MES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre";
// "7 mayo y 29 septiembre", "6 y 8 septiembre", "21 y 24 de mayo", "12 febrero y 7 de septiembre", "22 enero y el 14 mayo"
const FILA = new RegExp(`^(\\D+?) (\\d{1,2})(?: (?:de )?(${MES}))? y (?:el )?(\\d{1,2}) (?:de )?(${MES})$`, "iu");
const PIE = /^(Lunes|Martes|Miércoles|Jueves|Viernes|Sábado|Domingo), \d{1,2} de \p{L}+ de \d{4}\s*Página \d+\s*Número \d+$/u;

export function parseAlbacete(texto: string, year: number, erratas: [string, string][] = []): EntradaCLM[] {
  const lineas = aplicarErratas(
    "Albacete",
    texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim()),
    erratas,
  );
  const titulo = lineas.findIndex((l) => new RegExp(`^Relación de fiestas laborales locales para el año ${year}$`, "i").test(l));
  const ini = lineas.findIndex((l, i) => i > titulo && /^Población Días festivos$/i.test(l));
  const fin = lineas.findIndex((l, i) => i > ini && /^En Albacete a /.test(l));
  if (titulo < 0 || ini < 0 || fin < 0) throw new Error(`Albacete: no se encuentra la relación de fiestas locales de ${year}`);

  const out: EntradaCLM[] = [];
  for (const l of lineas.slice(ini + 1, fin)) {
    if (!l || PIE.test(l)) continue;
    const m = l.match(FILA);
    if (!m) throw new Error(`Albacete: línea que no se entiende: "${l}"`);
    const [, nombre, d1, m1, d2, m2] = m;
    const fechas = [fechaDe(year, d1!, m1 ?? m2!), fechaDe(year, d2!, m2!)];
    if (fechas[0] === fechas[1]) throw new Error(`Albacete: fecha repetida en "${l}"`);
    out.push({ nombre: nombre!.trim(), de: null, fechas, noComunicadas: 0, texto: l });
  }
  if (!out.length) throw new Error("Albacete: la relación está vacía");
  return out;
}

export async function importAlbacete(db: Database, year: number) {
  const docs = DOCUMENTOS[year];
  if (!docs?.length) throw new Error(`Albacete: no hay documentos configurados para ${year}`);
  const documentos = [];
  for (const doc of docs) {
    const buf = await fetchBytes(doc.urlDatos, { esperado: "pdf" });
    const entradas = parseAlbacete(await textoDe(buf.slice(0), "pdf"), year, doc.erratas);
    registrarFuente(
      db,
      { id: doc.id, organismo: organismo("Albacete"), publicacion: "Boletín Oficial de la Provincia de Albacete", titulo: doc.titulo, fechaPublicacion: doc.fecha, url: doc.url, urlDatos: doc.urlDatos, oficial: true },
      buf,
    );
    documentos.push({ doc, entradas });
  }
  return importarCLM(db, { lector: "Albacete", year, provincia: PROVINCIA, entidades: ENTIDADES, documentos });
}
