import { expect, test } from "bun:test";
import { DOCUMENTOS, parseSoria } from "./soria.ts";

const texto = await Bun.file(new URL("../../../test/fixtures/BOP-Soria-2026-07-15-81-extracto.txt", import.meta.url)).text();
const entradas = parseSoria(texto, 2027, DOCUMENTOS[2027]!.entidadesEnMayusculas);
const de = (n: string) => entradas.find((e) => e.nombre === n);
const fechas = (n: string) => de(n)?.fiestas.map((f) => f.fecha);

test("municipios en mayúsculas y pedanías debajo", () => {
  expect(de("SORIA")).toMatchObject({ de: null, fiestas: [{ fecha: "2027-06-24", nombre: "Fiesta local" }, { fecha: "2027-10-02" }] });
  expect(fechas("SAN LEONARDO DE YAGÜE")).toEqual(["2027-02-02", "2027-02-03"]);
  expect(de("SANTA CRUZ DE YANGUAS")).toMatchObject({ de: null, fiestas: [{ fecha: "2027-09-03" }] });
  expect(de("Villartoso")).toMatchObject({ de: "SANTA CRUZ DE YANGUAS", fiestas: [{ fecha: "2027-07-12" }] });
  expect(de("Ontalvilla de Valcorba")).toMatchObject({ de: "ALCONABA" });
  // tras el salto de página la pedanía sigue colgando del municipio anterior
  expect(de("Zayas de Bascones")?.de).toBe("ALCUBILLA DE AVELLANEDA");
  expect(entradas.some((e) => /Boletín|Núm\./.test(e.nombre))).toBe(false);
});

test("filas irregulares", () => {
  // falta el ":"
  expect(de("Matute de Almazán")).toMatchObject({ de: "MATAMALA DE ALMAZÁN" });
  expect(fechas("Matute de Almazán")).toEqual(["2027-09-24", "2027-09-27"]);
  // pedanía escrita en mayúsculas, declarada en DOCUMENTOS
  expect(de("VERGUIZAS")).toMatchObject({ de: "VIZMANOS", fiestas: [{ fecha: "2027-09-15" }] });
  expect(parseSoria(texto, 2027).find((e) => e.nombre === "VERGUIZAS")?.de).toBeNull();
});

test("para si una fecha no se entiende", () => {
  expect(() => parseSoria(texto.replace("YELO: 26 de julio", "YELO: 26 de julo"), 2027)).toThrow(/no se entienden/);
  expect(() => parseSoria(texto.replace("YELO: 26 de julio", "YELO: fiestas patronales"), 2027)).toThrow(/no se entiende/);
  expect(() => parseSoria(texto.replace("YELO: 26 de julio", "YELO: 31 de junio"), 2027)).toThrow(/inexistente/);
  expect(() => parseSoria("sin anexo", 2027)).toThrow(/anexo/);
});
