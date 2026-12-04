import { expect, test } from "bun:test";
import { DOCUMENTOS, parseZamora } from "./zamora.ts";

const texto = await Bun.file(new URL("../../../test/fixtures/BOP-Zamora-2026-07-31-88-extracto.txt", import.meta.url)).text();
const entradas = parseZamora(texto, 2027, DOCUMENTOS[2027]!.erratas);
const de = (n: string) => entradas.find((e) => e.nombre === n);

test("municipio, segunda fecha en la línea siguiente y entidades con guion", () => {
  expect(de("ZAMORA")).toMatchObject({
    de: null,
    // el pie "Cód. Validación: …" pegado al final de la línea se descarta
    fiestas: [{ fecha: "2027-05-17", nombre: "La Hiniesta" }, { fecha: "2027-06-29", nombre: "San Pedro" }],
  });
  expect(de("RIBAS")).toMatchObject({ de: "VIÑAS", fiestas: [{ fecha: "2027-12-07", nombre: "Santa María Inmaculada" }, { fecha: "2027-12-09" }] });
  expect(de("SANTA ANA")).toMatchObject({ de: "ALCAÑICES", fiestas: [{ fecha: "2027-07-27" }, { fecha: "2027-07-28" }] });
  expect(de("VIVINERA")?.fiestas.map((f) => f.fecha)).toEqual(["2027-01-20", "2027-08-04"]);
  // tras el salto de página, la segunda fecha sigue siendo de Argañín
  expect(de("ARGAÑÍN")?.fiestas.map((f) => f.nombre)).toEqual(["San Pelayo", "San Bartolomé"]);
  expect(de("CUBO DE TIERRA DEL VINO (EL)")?.fiestas.map((f) => f.nombre)).toEqual(["Fiesta local", "Fiesta local"]);
  // los festivos nacionales y autonómicos del anexo no son fiestas locales
  expect(entradas.some((e) => e.fiestas.some((f) => f.nombre === "Año Nuevo"))).toBe(false);
});

test("filas irregulares", () => {
  expect(de("VILLANÁZAR")?.fiestas.map((f) => f.fecha)).toEqual(["2027-06-14", "2027-11-11"]); // "14 junio", sin "de"
  expect(de("ROBLEDA-CERVANTES")).toMatchObject({ de: null, fiestas: [] });
  expect(de("CERVANTES")?.de).toBe("ROBLEDA-CERVANTES");
  // "15 de mayor": errata corregida en DOCUMENTOS; sin la corrección, para
  expect(de("RIEGO DEL CAMINO")).toMatchObject({ de: "MANGANESES DE LA LAMPREANA", fiestas: [{ fecha: "2027-05-24" }, { fecha: "2027-05-15" }] });
  expect(() => parseZamora(texto, 2027)).toThrow(/mes que no se entiende/);
  expect(() => parseZamora(texto, 2027, [...DOCUMENTOS[2027]!.erratas, ["no está", "x"]])).toThrow(/ya no aparecen/);
});

test("para si una fila no se entiende", () => {
  const erratas = DOCUMENTOS[2027]!.erratas;
  expect(() => parseZamora(texto.replace("17 de mayo La Hiniesta", "17 de mayo La Hiniesta\n3 de marzo Otra"), 2027, erratas)).toThrow(/más de dos/);
  expect(() => parseZamora(texto.replace("VIÑAS 27 de diciembre", "Viñas 27 de diciembre"), 2027, erratas)).toThrow(/mayúsculas/);
  expect(() => parseZamora(texto.replace("VIÑAS 27 de diciembre", "VIÑAS 31 de junio"), 2027, erratas)).toThrow(/inexistente/);
  expect(() => parseZamora("sin tabla", 2027)).toThrow(/tabla/);
});
