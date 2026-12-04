import { expect, test } from "bun:test";
import { parseGalicia } from "./galicia.ts";

const html = await Bun.file(new URL("../../../test/fixtures/DOG-2026-10-26-anexos-extracto.html", import.meta.url)).text();

test("lee los anexos del DOG por provincia", () => {
  const es = parseGalicia(html, 2027);
  const de = (n: string) => es.find((e) => e.municipio === n);
  expect(de("Abegondo")).toMatchObject({
    provincia: "15",
    fiestas: [
      { fecha: "2027-02-09", nombre: "Martes de Carnaval" },
      { fecha: "2027-06-24", nombre: "San Juan" },
    ],
  });
  expect(de("Coruña, A")?.fiestas.map((f) => f.fecha)).toEqual(["2027-02-09", "2027-06-24"]);
  expect(de("Lugo")?.provincia).toBe("27");
  expect(de("Tomillo")?.provincia).toBe("36");
});

test("para si un ayuntamiento no trae dos fechas", () => {
  expect(() => parseGalicia(html.replace(/(\d+\. Abegondo: )9 de febrero, Martes de Carnaval; /, "$1"), 2027)).toThrow(/2 fechas/);
  expect(() => parseGalicia("<p>nada</p>", 2027)).toThrow(/anexo I/);
});
