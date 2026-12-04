import { expect, test } from "bun:test";
import { parsePalencia } from "./palencia.ts";

const texto = await Bun.file(new URL("../../../test/fixtures/BOP-Palencia-2026-07-13-83-extracto.txt", import.meta.url)).text();
const entradas = parsePalencia(texto, 2027);
const de = (n: string) => entradas.find((e) => e.nombre === n);
const fechas = (n: string) => de(n)?.fiestas.map((f) => f.fecha);

test("municipios en mayúsculas y entidades locales menores debajo", () => {
  expect(fechas("PALENCIA")).toEqual(["2027-02-02", "2027-09-02"]);
  expect(fechas("LA SERNA")).toEqual(["2027-05-14", "2027-08-18"]);
  expect(de("Gañinas de la Vega")).toMatchObject({ de: "PEDROSA DE LA VEGA", fiestas: [{ fecha: "2027-11-30" }, { fecha: "2027-12-01" }] });
  expect(de("Villarrodrigo de la Vega")?.de).toBe("PEDROSA DE LA VEGA");
  // en minúsculas: el parser la cuelga de Nogal de las Huertas; el import comprueba que no es municipio del INE
  expect(de("Población de Soto")).toMatchObject({ de: "NOGAL DE LAS HUERTAS", fiestas: [{ fecha: "2027-06-24" }, { fecha: "2027-06-25" }] });
  expect(entradas.some((e) => /Firmado|Código|BOP de Palencia|^\d+$/.test(e.nombre))).toBe(false);
  expect(entradas.at(-1)?.nombre).toBe("VILLOVIECO");
});

test("no comunicado y municipios sin fechas propias", () => {
  expect(de("LOMA DE UCIEZA")).toMatchObject({ fiestas: [], noComunicadas: 2 });
  expect(de("Lagunilla de la Vega")).toMatchObject({ de: "BUSTILLO DE LA VEGA", fiestas: [], noComunicadas: 2 });
  expect(de("CASTRILLO DE ONIELO")).toMatchObject({ fiestas: [{ fecha: "2027-05-22" }], noComunicadas: 1 });
  expect(de("FRESNO DEL RÍO")).toMatchObject({ fiestas: [{ fecha: "2027-06-24" }], noComunicadas: 1 });
  expect(de("VALDE-UCIEZA")).toMatchObject({ de: null, fiestas: [], noComunicadas: 0 });
  expect(de("Villamorco")).toMatchObject({ de: "VALDE-UCIEZA", fiestas: [{ fecha: "2027-05-15" }, { fecha: "2027-12-27" }] });
});

test("para si una fila no se entiende", () => {
  expect(() => parsePalencia(texto.replace("LA SERNA 14 mayo 18 agosto", "LA SERNA 14 mayo 18 agsto"), 2027)).toThrow(/mes desconocido/);
  expect(() => parsePalencia(texto.replace("LA SERNA 14 mayo 18 agosto", "LA SERNA 14 mayo"), 2027)).toThrow(/no se entiende/);
  expect(() => parsePalencia(texto.replace("LA SERNA 14 mayo 18 agosto", "LA SERNA 14 mayo 14 mayo"), 2027)).toThrow(/repetida/);
  expect(() => parsePalencia("sin tabla", 2027)).toThrow(/tabla/);
});
