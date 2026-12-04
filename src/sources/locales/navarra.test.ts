import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { insertarLocales } from "./comun.ts";
import { parseNavarra } from "./navarra.ts";

const texto = await Bun.file(new URL("../../../test/fixtures/BON-2026-05-28-103-F2607130.txt", import.meta.url)).text();

test("fiesta local común a toda Navarra", () => {
  expect(parseNavarra(texto, 2027)).toMatchObject({ fecha: "2027-12-03", nombre: "San Francisco Javier, Día de Navarra" });
  expect(() => parseNavarra(texto, 2028)).toThrow(/calendario de 2028/);
  expect(() => parseNavarra(texto.replace("la fiesta local para todo el ámbito", "la fiesta para todo el ámbito"), 2027)).toThrow(/común/);
});

test("modo parcial: no desplaza a otras fuentes ni repite un día que ya tienen", () => {
  const db = new Database(":memory:");
  db.run(`CREATE TABLE festivos (id INTEGER PRIMARY KEY, fecha TEXT, year INTEGER, nombre TEXT, tipo TEXT, ccaa_code TEXT, ine_code TEXT, entidad TEXT, fuente TEXT, evidencia TEXT)`);
  db.run("CREATE TABLE municipios (ine_code TEXT, nombre TEXT)");
  // Pamplona ya tiene, de otra fuente, su fiesta propia y el 3 de diciembre
  db.run("INSERT INTO festivos (fecha, year, nombre, tipo, ccaa_code, ine_code, fuente) VALUES ('2027-11-29', 2027, 'San Saturnino', 'local', '15', '31201', 'AYTO'), ('2027-12-03', 2027, 'x', 'local', '15', '31201', 'AYTO')");
  // Tudela, solo su fiesta propia
  db.run("INSERT INTO festivos (fecha, year, nombre, tipo, ccaa_code, ine_code, fuente) VALUES ('2027-07-26', 2027, 'Santa Ana', 'local', '15', '31232', 'AYTO')");
  const filas = ["31201", "31232", "31001"].map((ine) => ({ ine_code: ine, fecha: "2027-12-03", nombre: "San Francisco Javier", evidencia: "e" }));
  const r = insertarLocales(db, { fuente: "BON", year: 2027, ccaa: "15", filas, parcial: true });
  expect(r).toMatchObject({ insertados: 2, prevalecenOtras: 1 });
  const de = (ine: string) => db.query<{ fecha: string }, [string]>("SELECT fecha FROM festivos WHERE ine_code = ? ORDER BY fecha").all(ine).map((x) => x.fecha);
  expect(de("31201")).toEqual(["2027-11-29", "2027-12-03"]);
  expect(de("31232")).toEqual(["2027-07-26", "2027-12-03"]);
  expect(de("31001")).toEqual(["2027-12-03"]);
  // volver a importar no duplica
  insertarLocales(db, { fuente: "BON", year: 2027, ccaa: "15", filas, parcial: true });
  expect(de("31232")).toEqual(["2027-07-26", "2027-12-03"]);
});
