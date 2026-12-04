import { expect, test } from "bun:test";
import { parseSalamanca } from "./salamanca.ts";

const texto = await Bun.file(new URL("../../../test/fixtures/BOP-Salamanca-2026-07-08-anexo-extracto.txt", import.meta.url)).text();

test("lee el anexo, saltando cabeceras y pies de página", () => {
  const ls = parseSalamanca(texto, 2027);
  const de = (m: string) => ls.find((l) => l.municipio === m);
  expect(de("SALAMANCA")?.fechas).toEqual(["2027-06-12", "2027-09-08"]);
  expect(de("ARAPILES")?.fechas).toEqual(["2027-01-22", "2027-12-07"]);
  expect(de("BOUZA(LA)")?.fechas).toEqual(["2027-05-06", "2027-08-13"]);
  expect(ls.some((l) => /CVE|Pág|ENTIDAD/.test(l.municipio))).toBe(false);
  expect(ls).toHaveLength(16);
});

test("para si una línea no se entiende", () => {
  expect(() => parseSalamanca(texto.replace("ABUSEJO 23 de enero y 3 de mayo", "ABUSEJO 23 de enero, 3 de mayo"), 2027)).toThrow(/no se entiende/);
  expect(() => parseSalamanca(texto.replace("ABUSEJO 23 de enero y 3 de mayo", "ABUSEJO no comunicado"), 2027)).toThrow(/sin fechas/);
  expect(() => parseSalamanca(texto.replace("ABUSEJO 23 de enero", "ABUSEJO 30 de febrero"), 2027)).toThrow(/inexistente/);
  expect(() => parseSalamanca("sin anexo", 2027)).toThrow(/anexo/);
});
