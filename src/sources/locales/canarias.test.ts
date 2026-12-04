import { expect, test } from "bun:test";
import { parseCanarias } from "./canarias.ts";

const html = await Bun.file(new URL("../../../test/fixtures/BOC-2026-168-3035-anexo-extracto.html", import.meta.url)).text();

test("lee el anexo del BOC: nombre y dos fechas con su festividad", () => {
  const es = parseCanarias(html, 2027);
  const de = (n: string) => es.find((e) => e.municipio === n);
  expect(de("ADEJE")?.fiestas).toEqual([
    { fecha: "2027-01-20", nombre: "Festividad de San Sebastián" },
    { fecha: "2027-10-11", nombre: "Festividad de Santa Úrsula" },
  ]);
  expect(de("SANTA CRUZ DE TENERIFE")?.fiestas.map((f) => f.fecha)).toEqual(["2027-02-23", "2027-05-03"]);
  expect(es.some((e) => e.fiestas.some((f) => f.nombre === "Festividad de Santa Ana"))).toBe(true); // sin ":"
});

test("para si un municipio no tiene dos fechas o el formato cambia", () => {
  expect(() => parseCanarias(html.replace(/20 de enero: Festividad de San Sebastián\./, "20 enero San Sebastián"), 2027)).toThrow();
  expect(() => parseCanarias("<p>nada</p>", 2027)).toThrow(/anexo/);
});
