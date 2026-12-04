import { expect, test } from "bun:test";
import { parseMurcia } from "./murcia.ts";

const texto = await Bun.file(new URL("../../../test/fixtures/BORM-2026-11-02-253-5339-anexos.txt", import.meta.url)).text();

test("lee los anexos I (regionales) y II (locales) del BORM", () => {
  const { regionales, locales } = parseMurcia(texto, 2027);
  expect(regionales).toHaveLength(12);
  expect(regionales.find((r) => r.fecha === "2027-06-09")?.nombre).toBe("Día de la Región de Murcia");
  expect(locales).toHaveLength(45);
  expect(locales.find((l) => l.municipio === "MURCIA")?.fechas).toEqual(["2027-03-30", "2027-09-14"]);
  expect(locales.find((l) => l.municipio === "ALCAZARES (LOS)")?.fechas).toEqual(["2027-03-29", "2027-10-13"]);
});

test("falla ante líneas o fechas imposibles", () => {
  expect(() => parseMurcia(texto.replace("MURCIA 30 Marzo", "MURCIA 31 Febrero"), 2027)).toThrow(/inexistente/);
  expect(() => parseMurcia(texto.replace("YECLA 13 Septiembre 7 Diciembre", "YECLA 13 Septiembre"), 2027)).toThrow(/línea inesperada/);
  expect(() => parseMurcia("nada", 2027)).toThrow(/anexos/);
});
