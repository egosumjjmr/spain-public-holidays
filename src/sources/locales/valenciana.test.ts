import { expect, test } from "bun:test";
import { fechasConNombre, parseAlicante, parseRegistros } from "./valenciana.ts";

const leer = (f: string) => Bun.file(new URL(`../../../test/fixtures/${f}`, import.meta.url)).text();

test("Alicante: nombre en una línea, una fecha por línea, EATIM y nombres partidos", async () => {
  const es = parseAlicante(await leer("BOP-Alicante-2026-224-extracto.txt"), 2027);
  const de = (n: string) => es.find((e) => e.nombre === n);
  expect(de("ALICANTE")?.fiestas.map((f) => f.fecha)).toEqual(["2027-04-08", "2027-06-24"]);
  expect(de("ATZÚBIA, L")?.fiestas[0]).toEqual({ fecha: "2027-04-05", nombre: "Festividad de San Vicente Ferrer" });
  expect(de("La XARA")).toMatchObject({ de: "Dénia", fiestas: [{ fecha: "2027-09-03" }, { fecha: "2027-09-21" }] });
  expect(de("ORXETA")?.fiestas[0]?.nombre).toBe("Fiestas patronales en honor a Santo Tomás de Villanueva y San Nazario");
  expect(de("MONÓVAR")?.fiestas[0]?.nombre).toBe("Lunes de San Vicente");
});

test("Castellón: 'NOMBRE: fecha y fecha', guiones de fin de línea y pies de página", async () => {
  const es = parseRegistros(await leer("BOP-Castellon-2026-136-extracto.txt"), 2027, /^RELACIÓN DE FIESTAS LOCALES EN LA PROVINCIA DE CASTELLÓN/);
  const de = (n: string) => es.find((e) => e.nombre === n);
  expect(de("AÍN")?.fiestas).toEqual([
    { fecha: "2027-08-16", nombre: "El Cristo" },
    { fecha: "2027-12-07", nombre: "San Ambrosio" },
  ]);
  expect(de("ALCUDIA DE VEO")?.fiestas[1]?.nombre).toBe("Festividad de San Miguel");
  expect(de("CASTELLÓN DE LA PLANA")?.fiestas[0]?.nombre).toBe("Lunes de la Magdalena");
  expect(de("ESPADILLA")?.fiestas.map((f) => f.fecha)).toEqual(["2027-08-16", "2027-08-25"]);
  expect(es).toHaveLength(6);
});

test("Valencia: ';' entre fechas, EATIM dependientes, año en la fecha y erratas", async () => {
  const es = parseRegistros(await leer("BOP-Valencia-2026-14547-extracto.txt"), 2027, /^RELACIÓN DE FIESTAS LOCALES EN LA PROVINCIA DE VALENCIA/);
  const de = (n: string) => es.find((e) => e.nombre === n);
  expect(de("ALBERIC")?.fiestas[1]).toEqual({ fecha: "2027-06-24", nombre: "San Juan Bautista" });
  expect(de("BARRACA D’AIGÜES VIVES, LA")?.de).toBe("Alzira");
  expect(de("VALÈNCIA")?.fiestas.map((f) => f.fecha)).toEqual(["2027-01-22", "2027-04-05"]);
  expect(de("SIMAT DE LA VALLDIGNA")).toMatchObject({ repetidas: ["2027-07-26"] });
  expect(de("PALMERA")?.fiestas).toHaveLength(1);
});

test("fechas: día sin mes, mes en catalán y fechas imposibles", () => {
  expect(fechasConNombre("3 y 4 de mayo, fiestas patronales.", 2027).fiestas).toEqual([
    { fecha: "2027-05-03", nombre: "Fiestas patronales" },
    { fecha: "2027-05-04", nombre: "Fiestas patronales" },
  ]);
  expect(fechasConNombre("30 de març, Mare de Déu del Roser; 5 de abril", 2027).fiestas[0]?.fecha).toBe("2027-03-30");
  expect(fechasConNombre("5 de abril y 22 de mayo.", 2027).fiestas.map((f) => f.nombre)).toEqual(["Fiesta local", "Fiesta local"]);
  expect(() => fechasConNombre("31 de abril", 2027)).toThrow(/inexistente/);
  expect(() => fechasConNombre("12 y fiestas", 2027)).toThrow(/sin mes/);
});
