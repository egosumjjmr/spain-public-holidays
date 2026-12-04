import { expect, test } from "bun:test";
import { fechasDe, parseRioja } from "./rioja.ts";

const texto = await Bun.file(new URL("../../../test/fixtures/BOR-2026-08-21-160-III-3259-extracto.txt", import.meta.url)).text();
const entradas = parseRioja(texto, 2027);
const de = (n: string) => entradas.find((e) => e.nombre === n);

test("municipios, entidades tras ';' y entradas partidas en varias líneas", () => {
  expect(de("Ajamil de Cameros")?.fiestas.map((f) => f.fecha)).toEqual(["2027-07-08", "2027-08-17"]);
  expect(de("Torremuña")).toMatchObject({ de: "Ajamil de Cameros", fiestas: [{ fecha: "2027-08-05", nombre: "La Virgen Blanca" }] });
  expect(de("Ventas del Baño")).toMatchObject({ de: "Cervera del Río Alhama", fiestas: [{ fecha: "2027-06-29" }, { fecha: "2027-09-01" }] });
  expect(de("Villaseca de Rioja")?.fiestas.map((f) => f.fecha)).toEqual(["2027-05-15", "2027-11-18"]);
  expect(de("Logroño")?.fiestas).toEqual([
    { fecha: "2027-06-11", nombre: "San Bernabé" },
    { fecha: "2027-09-21", nombre: "San Mateo" },
  ]);
  expect(entradas.some((e) => e.nombre.startsWith("Restantes"))).toBe(false);
});

test("formas de escribir las fechas y a qué fecha se aplica cada nombre", () => {
  expect(fechasDe("26 y 27 de julio (Fiestas Locales)", 2027)).toEqual([
    { fecha: "2027-07-26", nombre: "Fiesta local" },
    { fecha: "2027-07-27", nombre: "Fiesta local" },
  ]);
  // el paréntesis final no nombra al 25 de junio
  expect(fechasDe("25 junio y 8 septiembre (Ntra. Sra. Virgen de la Vega)", 2027)).toEqual([
    { fecha: "2027-06-25", nombre: "Fiesta local" },
    { fecha: "2027-09-08", nombre: "Ntra. Sra. Virgen de la Vega" },
  ]);
  expect(fechasDe("24 y 25 de junio (San Juan)", 2027).map((f) => f.nombre)).toEqual(["San Juan", "San Juan"]);
  expect(fechasDe("14 y 16 agosto (Fiestas Locales)", 2027).map((f) => f.fecha)).toEqual(["2027-08-14", "2027-08-16"]);
  expect(fechasDe("20 de enero (San Sebastián) 15 de mayo (San Isidro Labrador)", 2027).map((f) => f.fecha)).toEqual(["2027-01-20", "2027-05-15"]);
  expect(() => fechasDe("31 de junio", 2027)).toThrow(/inexistente/);
});
