import { expect, test } from "bun:test";
import { parseAndalucia } from "./andalucia.ts";

const texto = await Bun.file(new URL("../../../test/fixtures/BOJA-2026-210-anexo-extracto.txt", import.meta.url)).text();

test("lee el anexo del BOJA por provincias", () => {
  const ls = parseAndalucia(texto, 2027);
  const de = (m: string) => ls.find((l) => l.municipio === m);
  expect(de("ABLA")).toMatchObject({ provincia: "04", fechas: ["2027-04-20", "2027-04-21"] });
  expect(de("SEVILLA")).toMatchObject({ provincia: "41", fechas: ["2027-04-14", "2027-05-27"] });
  expect(de("PÍÑAR")?.provincia).toBe("18");
  // "10 DEMAYO": el BOJA pega "DE" y el mes
  expect(de("LEPE")).toMatchObject({ provincia: "21", fechas: ["2027-05-10", "2027-08-17"] });
});

test("para si una línea con fechas no se entiende", () => {
  expect(() => parseAndalucia(texto.replace("ABLA 20 DE ABRIL 21 DE ABRIL", "ABLA 20 DE ABRIL Y 21 DE ABRIL"), 2027)).toThrow(/no se entiende/);
  expect(() => parseAndalucia("sin anexo", 2027)).toThrow(/anexo/);
});
