import { expect, test } from "bun:test";
import { openDb } from "../../db.ts";
import { importarProvincia, type DocumentoLeido, type EntradaProvincial } from "./provincial.ts";

/** BD en memoria con tres municipios de una provincia ficticia y una fuente por documento. */
function bd(...fuentes: string[]) {
  const db = openDb(":memory:");
  for (const f of ["t", ...fuentes]) db.run(`INSERT INTO fuentes VALUES ('${f}','o',NULL,'t',NULL,'u','u',1,'now','x')`);
  db.run("INSERT INTO provincias VALUES ('47','07','Valladolid')");
  const m = db.prepare("INSERT INTO municipios (ine_code, dc, ccaa_code, provincia_code, nombre_oficial, nombre, nombre_norm, fuente) VALUES (?, '0', '07', '47', ?, ?, '', 't')");
  m.run("47186", "Valladolid", "Valladolid");
  m.run("47139", "Rueda", "Rueda");
  m.run("47172", "Torrescárcela", "Torrescárcela");
  return db;
}
const fila = (nombre: string, fechas: string[], de: string | null = null): EntradaProvincial => ({
  nombre,
  de,
  fiestas: fechas.map((fecha) => ({ fecha, nombre: "Fiesta local" })),
  texto: `${nombre} ${fechas.join(" ")}`,
});
const importar = (db: ReturnType<typeof bd>, documentos: DocumentoLeido[], entidad?: (n: string) => { ine: string } | undefined) =>
  importarProvincia(db, { lector: "Prueba", ccaa: "07", provincia: "47", year: 2027, documentos, entidad });

test("municipios, entidades bajo su municipio y entidades sueltas de la tabla", () => {
  const db = bd("P");
  const r = importar(
    db,
    [{ doc: { id: "P" }, entradas: [fila("RUEDA", ["2027-05-15"]), fila("Foncastín", ["2027-08-16"], "RUEDA"), fila("ALDEALBAR", ["2027-06-24"])] }],
    (n) => (n === "ALDEALBAR" ? { ine: "47172" } : undefined),
  );
  expect(r.municipios).toBe(1);
  expect(r.entidades).toHaveLength(2);
  expect(r.faltan).toEqual(["Torrescárcela", "Valladolid"]); // municipios sin fechas propias (por código INE)
  const filas = db.query("SELECT ine_code, entidad, fecha, fuente FROM festivos ORDER BY fecha").all();
  expect(filas).toEqual([
    { ine_code: "47139", entidad: null, fecha: "2027-05-15", fuente: "P" },
    { ine_code: "47172", entidad: "ALDEALBAR", fecha: "2027-06-24", fuente: "P" },
    { ine_code: "47139", entidad: "Foncastín", fecha: "2027-08-16", fuente: "P" },
  ]);
});

test("precedencia: principal no repite, la ampliación no quita fechas y la corrección sustituye", () => {
  const principal: DocumentoLeido = { doc: { id: "P" }, entradas: [fila("VALLADOLID", ["2027-05-13"])] };
  expect(() => importar(bd("P", "Q"), [principal, { doc: { id: "Q", tipo: "principal" }, entradas: [fila("VALLADOLID", ["2027-05-13"])] }])).toThrow(/no es una corrección/);
  expect(() => importar(bd("P", "A"), [principal, { doc: { id: "A", tipo: "ampliacion" }, entradas: [fila("VALLADOLID", ["2027-09-08"])] }])).toThrow(/quita/);
  expect(() => importar(bd("P", "X"), [principal, { doc: { id: "X" }, entradas: [] }])).toThrow(/no dice si es/);

  const db = bd("P", "A", "C");
  const r = importar(db, [
    principal,
    { doc: { id: "A", tipo: "ampliacion" }, entradas: [fila("VALLADOLID", ["2027-05-13", "2027-09-08"])] },
    { doc: { id: "C", tipo: "correccion" }, entradas: [fila("RUEDA", ["2027-05-15"])] },
  ]);
  expect(r.sustituciones).toHaveLength(1);
  expect(r.avisos.some((a) => a.includes("la corrección C le da fechas sin que estuviera"))).toBe(true);
  // la fila vigente de Valladolid sale de la ampliación
  expect(db.query("SELECT fecha, fuente FROM festivos WHERE ine_code = '47186' ORDER BY fecha").all()).toEqual([
    { fecha: "2027-05-13", fuente: "A" },
    { fecha: "2027-09-08", fuente: "A" },
  ]);
});

test("una fila que no casa con el INE para la importación", () => {
  expect(() => importar(bd("P"), [{ doc: { id: "P" }, entradas: [fila("VILLANUEVA DE NINGUNA PARTE", ["2027-05-13"])] }])).toThrow(/no casan/);
});
