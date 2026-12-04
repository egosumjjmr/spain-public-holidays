import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { capitalizar, emparejador } from "./comun.ts";
import { ENTIDADES, parseValladolid, ubicar } from "./valladolid.ts";

const fx = (f: string) => Bun.file(new URL(`../../../test/fixtures/${f}`, import.meta.url)).text();
const principal = await fx("BOP-Valladolid-2026-07-09-anexo-extracto.txt");
const ampliacion = await fx("BOP-Valladolid-2026-10-23-anexo-extracto.txt");

test("lee el anexo de la resolución principal", () => {
  const fs = parseValladolid(principal, 2027);
  const de = (m: string) => fs.find((f) => f.municipio === m);
  expect(de("ADALIA")).toMatchObject({ fechas: ["2027-05-06", "2027-08-28"], noComunicadas: 0 });
  expect(de("ALDEALBAR")).toMatchObject({ fechas: [], noComunicadas: 2 });
  expect(de("PURAS")).toMatchObject({ fechas: ["2027-05-15"], noComunicadas: 1 });
  expect(de("VALLADOLID")).toMatchObject({ fechas: [], noComunicadas: 2 });
  // nombre partido en dos líneas, con cabecera de página por medio en otras filas
  expect(de("VILLAVICENCIO DE LOS CABALLEROS")).toMatchObject({ fechas: ["2027-09-14", "2027-09-15"] });
  expect(de("ZARATAN")?.fechas).toEqual(["2027-05-28", "2027-11-02"]);
  expect(fs.some((f) => /ID DOCUMENTO|BOLETÍN/.test(f.municipio))).toBe(false);
});

test("lee la ampliación (capital: 13 de mayo y 8 de septiembre)", () => {
  const fs = parseValladolid(ampliacion, 2027);
  expect(fs).toHaveLength(21);
  expect(fs.find((f) => f.municipio === "VALLADOLID")?.fechas).toEqual(["2027-05-13", "2027-09-08"]);
  expect(fs.find((f) => f.municipio === "SAELICES DE MAYORGA")).toMatchObject({ fechas: ["2027-07-16"], noComunicadas: 1 });
});

test("para si el formato cambia", () => {
  expect(() => parseValladolid(principal.replace("ADALIA 6 de mayo 28 de agosto", "ADALIA 6 de mayo y 28 de agosto"), 2027)).toThrow(/no se entiende/);
  expect(() => parseValladolid(principal.replace("ADALIA 6 de mayo", "ADALIA 31 de junio"), 2027)).toThrow(/inexistente/);
  expect(() => parseValladolid("sin anexo", 2027)).toThrow(/tabla/);
});

test("ubica municipios con artículo delante y entidades del Nomenclátor", () => {
  const db = new Database(":memory:");
  db.run("CREATE TABLE municipios (ine_code TEXT, nombre_oficial TEXT, nombre TEXT, provincia_code TEXT, ccaa_code TEXT)");
  for (const [ine, n] of [["47035", "Carpio"], ["47139", "Rueda"], ["47186", "Valladolid"]] as const)
    db.run("INSERT INTO municipios VALUES (?, ?, ?, '47', '07')", [ine, n, n]);
  const buscar = emparejador(db, "07", "47");
  expect(ubicar(buscar, "EL CARPIO")).toEqual({ ine: "47035", entidad: null });
  expect(buscar.aproximados).toHaveLength(0); // coincidencia exacta sin el artículo
  expect(ubicar(buscar, "FONCASTÍN")).toEqual({ ine: "47139", entidad: "Foncastín" });
  expect(ubicar(buscar, "VALLADOLID")).toEqual({ ine: "47186", entidad: null });
  expect(ubicar(buscar, "VILLANUEVA DE NINGUNA PARTE")).toBeNull();
  expect(capitalizar("LA SANTA ESPINA")).toBe("La Santa Espina");
  for (const e of Object.values(ENTIDADES)) expect(e.unidad.startsWith(e.ine)).toBe(true);
});
