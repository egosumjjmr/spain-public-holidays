import { expect, test } from "bun:test";
import { normalizar } from "../../names.ts";
import { ENTIDADES, parseGuadalajara } from "./guadalajara.ts";

const texto = await Bun.file(new URL("../../../test/fixtures/BOP-Guadalajara-2026-11-18-221-extracto.txt", import.meta.url)).text();
const entradas = parseGuadalajara(texto, 2027);
const fechas = (n: string) => entradas.find((e) => e.nombre === n)?.fiestas.map((f) => f.fecha);

test("relación alfabética de localidades con sus fechas", () => {
  expect(entradas[0]?.nombre).toBe("Abánades");
  expect(entradas.at(-1)?.nombre).toBe("Zorita de los Canes");
  expect(fechas("Guadalajara")).toEqual(["2027-09-08", "2027-09-17"]);
  expect(fechas("Adobes")).toEqual(["2027-04-25", "2027-08-07"]);
  // tras el salto de página
  expect(fechas("Alaminos")).toEqual(["2027-05-15", "2027-09-14"]);
  expect(entradas.some((e) => /BOP|B\.O\.P\.|Sede|Cod\./.test(e.nombre))).toBe(false);
});

test("formas de las fechas", () => {
  expect(fechas("Albares")).toEqual(["2027-06-14", "2027-06-18"]);
  expect(fechas("Cañizar")).toEqual(["2027-05-17", "2027-05-24"]);
  expect(fechas("Córcoles")).toEqual(["2027-06-01", "2027-06-02"]);
  expect(fechas("Peñalén")).toEqual(["2027-08-06", "2027-09-15"]);
  // una sola fecha
  expect(fechas("Concha")).toEqual(["2027-08-12"]);
  expect(fechas("Zarzuela de Galve")).toEqual(["2027-08-15"]);
});

test("las entidades de la tabla tienen municipio y unidad poblacional del INE coherentes", () => {
  for (const [n, e] of Object.entries(ENTIDADES)) {
    expect(e.unidad.slice(0, 5)).toBe(e.ine);
    expect(e.unidad).toMatch(/^19\d{9}$/);
    expect(normalizar(n)).not.toBe(normalizar(e.municipio));
  }
  expect(ENTIDADES["Aragosa"]?.municipio).toBe("Mandayona");
});

test("para si una fila no se entiende", () => {
  const fila = "Mandayona 25 enero y 8 septiembre";
  expect(() => parseGuadalajara(texto.replace(fila, "Mandayona 25 enero y 8 septiembe"), 2027)).toThrow(/no se entienden/);
  expect(() => parseGuadalajara(texto.replace(fila, "Mandayona 25 y 26"), 2027)).toThrow(/no se entienden|sin mes/);
  expect(() => parseGuadalajara(texto.replace(fila, "Mandayona"), 2027)).toThrow(/no se entiende/);
  expect(() => parseGuadalajara(texto.replace(fila, "Mandayona 30 febrero y 8 septiembre"), 2027)).toThrow(/fecha inexistente/);
  expect(() => parseGuadalajara(texto.replace(fila, "Mandayona 8 septiembre y 8 septiembre"), 2027)).toThrow(/repetida/);
  expect(() => parseGuadalajara(texto, 2028)).toThrow(/año 2028/);
  expect(() => parseGuadalajara("sin relación", 2027)).toThrow(/relación/);
});
