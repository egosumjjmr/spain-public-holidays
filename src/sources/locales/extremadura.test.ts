import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { articuloDelante, capitalizar, emparejador } from "./comun.ts";
import { parseExtremadura, ubicar } from "./extremadura.ts";

const texto = await Bun.file(new URL("../../../test/fixtures/DOE-2026-207-anexo-extracto.txt", import.meta.url)).text();

test("lee el anexo del DOE por provincia", () => {
  const fs = parseExtremadura(texto, 2027);
  const de = (n: string) => fs.find((f) => f.nombre === n);
  expect(de("BADAJOZ")).toMatchObject({ provincia: "06", fechas: ["2027-02-09", "2027-06-24"] });
  expect(de("CÁCERES")).toMatchObject({ provincia: "10", fechas: ["2027-04-23", "2027-05-28"] });
  // sin punto tras el nombre
  expect(de("ALBURQUERQUE")?.fechas).toEqual(["2027-05-21", "2027-09-09"]);
  // entidad con una sola fecha
  expect(de("BAZANA (LA)")?.fechas).toEqual(["2027-05-15"]);
  expect(de("SANCTI-SPÍRITUS")?.provincia).toBe("06");
  expect(de("ZARZA-CAPILLA")?.fechas).toEqual(["2027-02-04", "2027-08-24"]);
  // cabeceras de página fuera
  expect(fs.some((f) => /NÚMERO|Martes/.test(f.nombre))).toBe(false);
  expect(fs).toHaveLength(20);
});

test("para si el formato cambia", () => {
  expect(() => parseExtremadura(texto.replace("BERLANGA. 14 de mayo y 26 de julio.", "BERLANGA. 14 de mayo, 26 de julio."), 2027)).toThrow(/no se entiende/);
  expect(() => parseExtremadura(texto.replace("BADAJOZ. 9 de febrero", "BADAJOZ. 30 de febrero"), 2027)).toThrow(/inexistente/);
  expect(() => parseExtremadura(texto, 2028)).toThrow(/2027/);
  expect(() => parseExtremadura("nada", 2027)).toThrow(/anexo/);
});

test("ubica municipios, entidades del Nomenclátor y nombres aproximados", () => {
  const db = new Database(":memory:");
  db.run("CREATE TABLE municipios (ine_code TEXT, nombre_oficial TEXT, nombre TEXT, provincia_code TEXT, ccaa_code TEXT)");
  for (const [ine, n] of [["10037", "Cáceres"], ["10114", "Majadas"], ["10089", "Guijo de Galisteo"], ["10210", "Villamiel"]] as const)
    db.run("INSERT INTO municipios VALUES (?, ?, ?, '10', '11')", [ine, n, n]);
  const b = emparejador(db, "11", "10");
  expect(ubicar(b, { nombre: "CÁCERES", provincia: "10" })).toEqual({ ine: "10037", entidad: null });
  expect(ubicar(b, { nombre: "VALDESALOR", provincia: "10" })).toEqual({ ine: "10037", entidad: "Valdesalor" });
  expect(ubicar(b, { nombre: "VALRÍO", provincia: "10" })).toEqual({ ine: "10089", entidad: "Valrío" });
  expect(ubicar(b, { nombre: "MAJADAS DE TIETAR", provincia: "10" })).toEqual({ ine: "10114", entidad: null });
  expect(b.aproximados).toHaveLength(1);
  expect(ubicar(b, { nombre: "NO EXISTE", provincia: "10" })).toBeNull();
  expect(() => ubicar(b, { nombre: "BARBAÑO", provincia: "10" })).toThrow(/otra provincia/);
  expect(capitalizar(articuloDelante("BAZANA (LA)"))).toBe("La Bazana");
  expect(capitalizar(articuloDelante("SAN JORGE DE ALOR"))).toBe("San Jorge de Alor");
});
