// Importador común de las relaciones de fiestas locales por provincia (una fila por municipio y, según el
// boletín, sus entidades locales menores o pedanías). Lo usan los lectores de Castilla y León
// (palencia, soria, zamora, valladolid), de Castilla-La Mancha (albacete, ciudadreal, cuenca,
// guadalajara, toledo): cada lector lee su boletín y le pasa aquí las entradas de cada documento.
//
// Reglas comunes:
//  - Municipio o entidad: una fila suelta es municipio si casa EXACTAMENTE con el INE de la provincia; si
//    no, entidad si la reconoce `entidad` (tabla ENTIDADES del lector, comprobada con el Nomenclátor); si
//    no, municipio por aproximación (queda en `aproximados`). Una fila que cuelga de un municipio (`de`) es
//    entidad suya, salvo que case exactamente con un municipio del INE (entonces se toma como municipio y
//    se avisa para revisarlo).
//  - Varios documentos por año, en orden de publicación. Según su `tipo`:
//      principal   la relación de la provincia; un municipio que ya estaba en otro documento → error
//      correccion  fija de nuevo la fila entera de algunos municipios (la sustitución queda anotada)
//      ampliacion  añade municipios o completa fechas; si quita alguna fecha anterior → error
//  - Nunca se inventan fechas: lo que no está queda en `faltan`.
import type { Database } from "bun:sqlite";
import { normalizar } from "../../names.ts";
import { emparejador, insertarLocales, type Emparejador, type Fiesta, type FilaLocal } from "./comun.ts";

export interface EntradaProvincial {
  /** Municipio o entidad tal como lo escribe el boletín. */
  nombre: string;
  /** null = fila suelta; si no, nombre (en el boletín) del municipio bajo el que aparece la entidad. */
  de: string | null;
  fiestas: Fiesta[];
  /** Fiestas que el boletín da como "no comunicado". */
  noComunicadas?: number;
  /** Fragmento del boletín que respalda la fila (se guarda como evidencia). */
  texto: string;
}

export type TipoDocumento = "principal" | "correccion" | "ampliacion";

export interface DocumentoLeido {
  doc: { id: string; tipo?: TipoDocumento };
  entradas: EntradaProvincial[];
}

/** Entidad que el boletín pone como fila suelta, sin decir de qué municipio es (tabla ENTIDADES). */
export interface EntidadConocida {
  ine: string;
  /** nombre con el que se guarda; si falta, el del boletín pasado por `nombreEntidad` */
  nombre?: string;
}

export interface OpcionesUbicar {
  /** Filas sueltas que no son municipio del INE pero sí una entidad conocida. */
  entidad?: (nombre: string) => EntidadConocida | undefined;
  /** Nombre con el que se guarda una entidad (por defecto, tal cual lo escribe el boletín). */
  nombreEntidad?: (nombre: string) => string;
}

/** Municipio o entidad de una entrada (ver las reglas al principio del fichero). */
export function ubicar(
  buscar: Emparejador,
  e: Pick<EntradaProvincial, "nombre" | "de">,
  o: OpcionesUbicar & { ineDe?: Map<string, string> } = {},
): { ine: string; entidad: string | null; aviso?: string } | null {
  const nombreEntidad = o.nombreEntidad ?? ((s: string) => s);
  const exacto = buscar(e.nombre, { soloExacto: true });
  if (e.de !== null) {
    if (exacto) return { ine: exacto, entidad: null, aviso: `"${e.nombre}" aparece bajo ${e.de}, pero es un municipio del INE (${exacto}): se toma como municipio` };
    const padre = o.ineDe?.get(e.de);
    return padre ? { ine: padre, entidad: nombreEntidad(e.nombre) } : null;
  }
  if (exacto) return { ine: exacto, entidad: null };
  const ent = o.entidad?.(e.nombre);
  if (ent) return { ine: ent.ine, entidad: ent.nombre ?? nombreEntidad(e.nombre) };
  const ine = buscar(e.nombre);
  return ine ? { ine, entidad: null } : null;
}

const fechas = (e: EntradaProvincial) => e.fiestas.map((f) => f.fecha);

/** Empareja con el INE, resuelve la precedencia entre documentos e inserta. */
export function importarProvincia(
  db: Database,
  o: OpcionesUbicar & { lector: string; ccaa: string; provincia: string; year: number; documentos: DocumentoLeido[] },
) {
  const buscar = emparejador(db, o.ccaa, o.provincia);
  const nombreIne = db.prepare<{ nombre: string }, [string]>("SELECT nombre FROM municipios WHERE ine_code = ?");
  type Vigente = { ine: string; entidad: string | null; e: EntradaProvincial; doc: DocumentoLeido["doc"] };
  const vigente = new Map<string, Vigente>();
  const sinCasar: string[] = [];
  const sustituciones: string[] = [];
  const avisos: string[] = [];

  o.documentos.forEach(({ doc, entradas }, i) => {
    const tipo = doc.tipo ?? (i === 0 ? "principal" : undefined);
    if (!tipo) throw new Error(`${o.lector}: el documento ${doc.id} no dice si es principal, corrección o ampliación`);
    const ineDe = new Map<string, string>(); // nombre del municipio en este boletín → INE, para sus entidades
    const enEste = new Set<string>();
    for (const e of entradas) {
      const u = ubicar(buscar, e, { ...o, ineDe });
      if (!u) {
        if (e.de === null) sinCasar.push(`${e.nombre} (${doc.id})`);
        continue; // entidad de un municipio que no casa: ya está en sinCasar
      }
      if (u.aviso) avisos.push(u.aviso);
      if (!u.entidad) ineDe.set(e.nombre, u.ine);
      const clave = u.entidad ? `${u.ine}/${normalizar(u.entidad)}` : u.ine;
      if (enEste.has(clave)) throw new Error(`${o.lector}: ${e.nombre} (${clave}) aparece dos veces en ${doc.id}`);
      enEste.add(clave);
      const antes = vigente.get(clave);
      if (antes) {
        if (tipo === "principal") throw new Error(`${o.lector}: ${e.nombre} (${clave}) ya estaba en ${antes.doc.id} y ${doc.id} no es una corrección ni una ampliación`);
        const perdidas = fechas(antes.e).filter((d) => !fechas(e).includes(d));
        if (tipo === "ampliacion" && perdidas.length)
          throw new Error(`${o.lector}: ${doc.id} quita a ${e.nombre} fechas de ${antes.doc.id} (${perdidas.join(", ")}): revisar a mano`);
        if (fechas(antes.e).join() !== fechas(e).join())
          sustituciones.push(`${e.nombre} (${clave}): ${fechas(antes.e).join(", ") || "ninguna"} [${antes.doc.id}] → ${fechas(e).join(", ") || "ninguna"} [${doc.id}]`);
      } else if (tipo === "correccion") {
        avisos.push(`${e.nombre} (${clave}): la corrección ${doc.id} le da fechas sin que estuviera en un documento anterior`);
      }
      vigente.set(clave, { ...u, e, doc });
    }
  });
  if (sinCasar.length) throw new Error(`${o.lector} ${o.year}: municipios que no casan con el INE:\n  - ${sinCasar.join("\n  - ")}`);

  const noComunicadas: string[] = [];
  const entidades: string[] = [];
  const entidadesSinFechas: string[] = [];
  const conFechas = new Set<string>();
  const porDoc = new Map<string, FilaLocal[]>(o.documentos.map(({ doc }) => [doc.id, []]));
  for (const [clave, { ine, entidad, e, doc }] of vigente) {
    const nc = e.noComunicadas ?? 0;
    if (nc) noComunicadas.push(`${e.nombre} (${clave}): ${nc} "no comunicado" [${doc.id}]`);
    if (nc && e.fiestas.length) avisos.push(`${e.nombre}: ${nc} fiesta(s) "no comunicado"; se importan solo las demás`);
    if (entidad) {
      if (e.fiestas.length) entidades.push(`${entidad} (${nombreIne.get(ine)?.nombre}, ${ine})`);
      else entidadesSinFechas.push(`${entidad} (entidad de ${nombreIne.get(ine)?.nombre}, ${ine})`);
    } else if (e.fiestas.length) conFechas.add(ine);
    else if (!nc) avisos.push(`${e.nombre} (${ine}): sin fechas propias en el boletín, solo las de sus entidades`);
    for (const f of e.fiestas) porDoc.get(doc.id)!.push({ ine_code: ine, entidad, fecha: f.fecha, nombre: f.nombre, evidencia: e.texto });
  }

  let insertados = 0;
  for (const { doc } of o.documentos) {
    const r = insertarLocales(db, { fuente: doc.id, year: o.year, ccaa: o.ccaa, filas: porDoc.get(doc.id)! });
    insertados += r.insertados;
    avisos.push(...r.avisos);
  }

  const munis = db
    .query<{ nombre: string; ine_code: string }, [string]>("SELECT nombre, ine_code FROM municipios WHERE provincia_code = ? ORDER BY ine_code")
    .all(o.provincia);
  return {
    id: o.documentos.map(({ doc }) => doc.id).join(" + "),
    municipios: conFechas.size,
    total: munis.length,
    // municipios del INE sin fechas propias (ausentes, "no comunicado" o solo con las de sus entidades) y entidades sin fechas
    faltan: [...munis.filter((m) => !conFechas.has(m.ine_code)).map((m) => m.nombre), ...entidadesSinFechas],
    noComunicadas,
    entidades,
    sustituciones,
    insertados,
    avisos,
    aproximados: buscar.aproximados,
  };
}

export type ResultadoProvincia = ReturnType<typeof importarProvincia>;
