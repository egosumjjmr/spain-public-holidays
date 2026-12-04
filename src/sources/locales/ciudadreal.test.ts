import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { DOCUMENTOS, parseCiudadReal, parseCorreccionCiudadReal } from "./ciudadreal.ts";
import { importarCLM } from "./delegaciones-clm.ts";

const fx = (f: string) => Bun.file(new URL(`../../../test/fixtures/${f}`, import.meta.url)).text();
const principal = await fx("BOP-Ciudad-Real-2026-10-20-202-3389.txt");
const correccion = await fx("BOP-Ciudad-Real-2026-11-11-218-3679.txt");

test("lee el anexo de la resolución principal", () => {
  const es = parseCiudadReal(principal, 2027);
  const fechas = (n: string) => es.find((e) => e.nombre === n)?.fechas;
  expect(es).toHaveLength(102);
  expect(fechas("CIUDAD REAL")).toEqual(["2027-05-17", "2027-07-31"]);
  expect(fechas("ABENOJAR")).toEqual(["2027-05-15", "2027-06-24"]);
  expect(fechas("EL ROBLEDO")).toEqual(["2027-09-03", "2027-12-31"]);
  expect(fechas("PUERTOLLANO")).toEqual(["2027-09-08", "2027-05-13"]);
  // salta los pies de página entre filas
  expect(fechas("ALMODOVAR DEL CAMPO")).toEqual(["2027-05-10", "2027-07-16"]);
  expect(es.at(-1)?.nombre).toBe("VISO DEL MARQUES");
});

test("lee la corrección: filas completas de los municipios del título", () => {
  const es = parseCorreccionCiudadReal(correccion, 2027);
  expect(es.map((e) => [e.nombre, e.fechas])).toEqual([
    ["ABENÓJAR", ["2027-03-15", "2027-06-24"]],
    ["ALMURADIEL", ["2027-05-14", "2027-12-07"]],
    ["ANCHURAS", ["2027-06-14", "2027-09-29"]],
  ]);
  expect(() => parseCorreccionCiudadReal(correccion.replace("ANCHURAS 14-jun 29-sep", "AGUDO 14-jun 29-sep"), 2027)).toThrow(/no está en el título/);
  expect(() => parseCorreccionCiudadReal(correccion.replace("ANCHURAS 14-jun 29-sep", "ANCHURAS 14 de junio"), 2027)).toThrow(/3 municipios/);
  expect(() => parseCorreccionCiudadReal(principal, 2027)).toThrow(/no es una corrección/);
});

test("para si el formato cambia", () => {
  expect(() => parseCiudadReal(principal.replace("AGUDO 11/jun 08/sep", "AGUDO 11/jun"), 2027)).toThrow(/no se entiende/);
  expect(() => parseCiudadReal(principal.replace("AGUDO 11/jun 08/sep", "AGUDO 11/jnu 08/sep"), 2027)).toThrow(/mes/);
  expect(() => parseCiudadReal(principal.replace("AGUDO 11/jun 08/sep", "AGUDO 31/jun 08/sep"), 2027)).toThrow(/inexistente/);
  expect(() => parseCiudadReal(principal, 2028)).toThrow(/no es la resolución/);
});

test("la corrección sustituye la fila entera del municipio", () => {
  const db = new Database(":memory:");
  db.run("CREATE TABLE municipios (ine_code TEXT, nombre_oficial TEXT, nombre TEXT, provincia_code TEXT, ccaa_code TEXT)");
  db.run("CREATE TABLE festivos (fecha TEXT, year INTEGER, nombre TEXT, tipo TEXT, ccaa_code TEXT, ine_code TEXT, entidad TEXT, fuente TEXT, evidencia TEXT)");
  for (const [ine, n] of [["13001", "Abenójar"], ["13034", "Ciudad Real"]] as const) db.run("INSERT INTO municipios VALUES (?, ?, ?, '13', '08')", [ine, n, n]);
  const [docP, docC] = DOCUMENTOS[2027]!;
  const sub = parseCiudadReal(principal, 2027).filter((e) => ["ABENOJAR", "CIUDAD REAL"].includes(e.nombre));
  const corr = parseCorreccionCiudadReal(correccion, 2027).filter((e) => e.nombre === "ABENÓJAR");
  const r = importarCLM(db, { lector: "Ciudad Real", year: 2027, provincia: "13", documentos: [{ doc: docP!, entradas: sub }, { doc: docC!, entradas: corr }] });
  expect(r.municipios).toBe(2);
  expect(r.sustituciones).toHaveLength(1);
  const filas = db.query("SELECT fecha, fuente FROM festivos WHERE ine_code = '13001' ORDER BY fecha").all();
  expect(filas).toEqual([
    { fecha: "2027-03-15", fuente: docC!.id },
    { fecha: "2027-06-24", fuente: docC!.id },
  ]);
  // dos documentos principales con el mismo municipio: no es una corrección, para
  expect(() => importarCLM(db, { lector: "Ciudad Real", year: 2027, provincia: "13", documentos: [{ doc: docP!, entradas: sub }, { doc: { ...docC!, tipo: "principal" }, entradas: corr }] })).toThrow(/no es una corrección/);
});
