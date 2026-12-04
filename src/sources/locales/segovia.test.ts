import { expect, test } from "bun:test";
import { parseSegovia, sinAbreviaturas } from "./segovia.ts";

const texto = await Bun.file(new URL("../../../test/fixtures/BOP-Segovia-2026-07-06-80-anexo-extracto.txt", import.meta.url)).text();
const filas = parseSegovia(texto, 2027);
const de = (l: string) => filas.find((f) => f.localidad === l);

test("municipios, entidades con '-' y nombres partidos en dos líneas", () => {
  expect(de("SEGOVIA")?.fiestas).toEqual([
    { fecha: "2027-06-29", nombre: "San Pedro" },
    { fecha: "2027-10-25", nombre: "San Frutos" },
  ]);
  expect(de("OLMILLO")).toMatchObject({ de: "ALDEONTE", fiestas: [{ fecha: "2027-05-24", nombre: "Pinalejo" }, { fecha: "2027-11-29" }] });
  expect(de("ÁNGELES DE SAN RAFAEL")).toMatchObject({ de: "ESPINAR (EL)", fiestas: [{ nombre: "Fiesta local" }, { nombre: "Fiesta local" }] });
  expect(de("BRIEVA")?.fiestas[1]).toEqual({ fecha: "2027-12-30", nombre: "Traslación restos Santiago Apóstol" });
  // el pie de página pegado a la última fila de la página no entra en el nombre
  expect(de("CASTILLEJO DE MESLEÓN")?.fiestas[1]?.nombre).toBe("San Roque");
  expect(de("CASTRO DE FUENTIDUEÑA")?.de).toBeNull();
});

test("'*': fiestas no comunicadas, el boletín repite las del año anterior", () => {
  expect(de("ALCONADA DE MADERUELO")).toMatchObject({ noComunicada: true, fiestas: [{ fecha: "2026-06-20" }, { fecha: "2026-11-14" }] });
  expect(de("LA SALCEDA")).toMatchObject({ noComunicada: true, de: "TORRE VAL DE SAN PEDRO" });
  expect(de("TORRE VAL DE SAN PEDRO")?.noComunicada).toBe(false);
  expect(() => parseSegovia(texto.replace(/^\* AL NO HABER[^]*$/m, ""), 2027)).toThrow(/nota/);
});

test("para si una fecha o un año no cuadran", () => {
  expect(() => parseSegovia(texto.replace("SEGOVIA 29.06.2027", "SEGOVIA 29.06.2026"), 2027)).toThrow(/año inesperado/);
  expect(() => parseSegovia(texto.replace("SEGOVIA 29.06.2027", "SEGOVIA 31.06.2027"), 2027)).toThrow(/inexistente/);
  expect(() => parseSegovia(texto.replace("SEGOVIA 29.06.2027", "SEGOVIA 29-06-2027"), 2027)).toThrow(/no se entiende/);
  expect(() => parseSegovia(texto, 2028)).toThrow(/anexo/);
});

test("abreviaturas del boletín", () => {
  expect(sinAbreviaturas("ALDEALENGUA DE STA. MARIA")).toBe("ALDEALENGUA DE SANTA MARIA");
  expect(sinAbreviaturas("FUENTE EL OLMO DE FDÑA.")).toBe("FUENTE EL OLMO DE FUENTIDUEÑA");
  expect(sinAbreviaturas("RIAGUAS DE S. BARTOLOMÉ")).toBe("RIAGUAS DE SAN BARTOLOMÉ");
  expect(sinAbreviaturas("SANTA M.ª LA REAL DE NIEVA")).toBe("SANTA MARÍA LA REAL DE NIEVA");
});
