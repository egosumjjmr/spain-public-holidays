import { expect, test } from "bun:test";
import { parseAsturias, repartir } from "./asturias.ts";

const html = await Bun.file(new URL("../../../test/fixtures/BOPA-2026-04656-anexo-extracto.html", import.meta.url)).text();

test("lee la tabla del BOPA con celdas combinadas", () => {
  const fs = parseAsturias(html, 2027);
  const de = (c: string) => fs.filter((f) => f.concejo === c).map((f) => [f.fecha, f.descripcion]);
  expect(de("OVIEDO")).toEqual([
    ["2027-05-18", "Martes de Campo"],
    ["2027-09-21", "San Mateo"],
  ]);
  // descripción vacía y combinada en dos filas
  expect(de("ALLANDE")).toEqual([
    ["2027-09-09", ""],
    ["2027-09-10", ""],
  ]);
  // "2 agosto", sin "de"
  expect(de("CARAVIA")[0]).toEqual(["2027-08-02", "Santiago Apóstol"]);
  expect(de("LLANES")).toHaveLength(6);
});

test("reparte las fiestas de parte del concejo según AMBITOS", () => {
  const cs = repartir(parseAsturias(html, 2027), 2027);
  const de = (c: string) => cs.find((x) => x.concejo === c)!;
  const fechas = (xs: { fecha: string }[]) => xs.map((x) => x.fecha);
  expect(fechas(de("OVIEDO").municipio)).toEqual(["2027-05-18", "2027-09-21"]);
  expect(de("ALLANDE").municipio.map((f) => f.nombre)).toEqual(["Fiesta local", "Fiesta local"]);
  expect(fechas(de("LLANES").municipio)).toEqual(["2027-07-22", "2027-07-26"]);
  expect(fechas(de("LLANES").entidades["Posada y su parroquia"]!)).toEqual(["2027-03-19", "2027-12-13"]);
  expect(fechas(de("MIERES").municipio)).toEqual(["2027-06-24", "2027-09-27"]);
  expect(fechas(de("MIERES").entidades["Valle de Turón"]!)).toEqual(["2027-09-14", "2027-09-27"]);
  expect(fechas(de("SIERO").entidades["Lugones/Llugones"]!)).toEqual(["2027-03-30", "2027-08-30"]);
  expect(de("RIBADEDEVA").municipio).toEqual([expect.objectContaining({ fecha: "2027-03-19", nombre: "San José" })]);
  expect(de("YERNES Y TAMEZA").municipio).toEqual([]);
  expect(fechas(de("YERNES Y TAMEZA").entidades["Yernes"]!)).toEqual(["2027-06-21"]);
});

test("para si el boletín cambia", () => {
  // una fecha de un concejo de AMBITOS distinta de la revisada
  expect(() => repartir(parseAsturias(html.replace("<p>14 de septiembre</p></td><td colspan=\"1\" rowspan=\"1\"><p>Festividad del Santísimo Cristo de la Paz", "<p>15 de septiembre</p></td><td colspan=\"1\" rowspan=\"1\"><p>Festividad del Santísimo Cristo de la Paz"), 2027), 2027)).toThrow(/AMBITOS de MIERES/);
  // un concejo nuevo que limita una fiesta a una parroquia
  expect(() => repartir(parseAsturias(html.replace("Martes de Campo", "Martes de Campo, solamente en la parroquia de Naranco"), 2027), 2027)).toThrow(/OVIEDO limita/);
  expect(() => parseAsturias(html.replace("<p>18 de mayo</p>", "<p>31 de junio</p>"), 2027)).toThrow(/inexistente/);
  expect(() => parseAsturias(html.replace("<p>18 de mayo</p>", "<p>mayo</p>"), 2027)).toThrow(/no se entiende/);
  expect(() => parseAsturias(html, 2028)).toThrow(/no es de 2028/);
});
