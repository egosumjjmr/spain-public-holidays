import { expect, test } from "bun:test";
import { parseToledo } from "./toledo.ts";

const texto = await Bun.file(new URL("../../../test/fixtures/BOP-Toledo-2026-10-22-203-extracto.txt", import.meta.url)).text();
const entradas = parseToledo(texto, 2027);
const de = (n: string) => entradas.find((e) => e.nombre === n);
const fechas = (n: string) => de(n)?.fiestas.map((f) => f.fecha);

test("municipios en mayúsculas y sus entidades debajo, en minúsculas", () => {
  expect(entradas[0]).toMatchObject({ nombre: "TOLEDO", de: null });
  expect(fechas("TOLEDO")).toEqual(["2027-03-19", "2027-03-29"]);
  expect(de("Gamonal")).toMatchObject({ de: "TALAVERA DE LA REINA", fiestas: [{ fecha: "2027-02-02" }, { fecha: "2027-09-08" }] });
  // tras el salto de página la entidad sigue colgando del último municipio
  expect(de("Alberche del Caudillo")?.de).toBe("CALERA Y CHOZAS");
  expect(de("El Membrillo")?.de).toBe("LAS HERENCIAS");
  expect(["Los Alares", "Robledo del Buey", "Valdeazores"].map((n) => de(n)?.de)).toEqual(Array(3).fill("LOS NAVALUCILLOS"));
  expect(entradas.some((e) => /Código|BOLETÍN|Provincia de Toledo|Página|Número|Toledo, /.test(e.nombre))).toBe(false);
  expect(entradas.at(-1)?.nombre).toBe("YUNCOS");
});

test("fechas con y sin \"de\"", () => {
  expect(fechas("GERINDOTE")).toEqual(["2027-03-19", "2027-09-21"]);
  expect(fechas("NOVÉS")).toEqual(["2027-09-27", "2027-09-29"]);
});

test("no comunicado: se cuenta y no se inventa la fecha", () => {
  const t = texto.replace("CALZADA DE OROPESA 14 de septiembre 15 de septiembre", "CALZADA DE OROPESA 14 de septiembre No comunicado");
  expect(parseToledo(t, 2027).find((e) => e.nombre === "CALZADA DE OROPESA")).toMatchObject({ fiestas: [{ fecha: "2027-09-14" }], noComunicadas: 1 });
});

test("para si una fila no se entiende", () => {
  const fila = "CALZADA DE OROPESA 14 de septiembre 15 de septiembre";
  expect(() => parseToledo(texto.replace(fila, "CALZADA DE OROPESA 14 de septiembre"), 2027)).toThrow(/no se entiende/);
  expect(() => parseToledo(texto.replace(fila, "CALZADA DE OROPESA 14 de septiembre 15 de setpiembre"), 2027)).toThrow(/no se entiende/);
  expect(() => parseToledo(texto.replace(fila, "CALZADA DE OROPESA 31 de septiembre 15 de septiembre"), 2027)).toThrow(/fecha inexistente/);
  expect(() => parseToledo(texto.replace(fila, "CALZADA DE OROPESA 14 de septiembre 14 de septiembre"), 2027)).toThrow(/repetida/);
  expect(() => parseToledo(texto, 2028)).toThrow(/tabla/);
  expect(() => parseToledo("sin tabla", 2027)).toThrow(/tabla/);
});
