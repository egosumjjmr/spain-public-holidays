import { expect, test } from "bun:test";
import { TablaRevisada } from "./comun.ts";
import { contrastar, CORRECCIONES, entradasLeon, fiestasDe, parseLeon } from "./leon.ts";

// líneas tal como las devuelve el OCR (src/ocr.ts), una por línea del PDF; algunos trozos del anexo
const lineas = (await Bun.file(new URL("../../../test/fixtures/BOP-Leon-2026-07-31-144-lineas-ocr-extracto.txt", import.meta.url)).text()).split("\n");
const correcciones = () => new TablaRevisada<string>("correcciones", CORRECCIONES[2027]);
const leer = () => parseLeon(lineas, 2027, correcciones());

test("fechas y nombres de una línea", () => {
  expect(fiestasDe("24 de junio, San Juan y 5 de octubre, San Froilán", 2027)).toEqual([
    { fecha: "2027-06-24", nombre: "San Juan" },
    { fecha: "2027-10-05", nombre: "San Froilán" },
  ]);
  expect(fiestasDe("27 y 28 de mayo", 2027).map((f) => f.fecha)).toEqual(["2027-05-27", "2027-05-28"]);
  // lo que va entre paréntesis no es una fecha; un nombre puede llevar "y"
  expect(fiestasDe("18 de enero, San Antonio (por traslado del 17 de enero) y 15 de mayo, San Isidro", 2027)).toEqual([
    { fecha: "2027-01-18", nombre: "San Antonio (por traslado del 17 de enero)" },
    { fecha: "2027-05-15", nombre: "San Isidro" },
  ]);
  expect(fiestasDe("15 de mayo, San Isidro y 17 de mayo, Lunes de Pentecostés y La Virgen del Árbol", 2027)[1]?.nombre).toBe("Lunes de Pentecostés y La Virgen del Árbol");
  // "Se traslada al": vale la fecha a la que se traslada
  expect(fiestasDe("16 de agosto, San Roque. Se traslada al 17 de agosto", 2027)).toEqual([{ fecha: "2027-08-17", nombre: "San Roque (se traslada del 16 de agosto)" }]);
  expect(fiestasDe("4 de junio, 8ª del Corpus Christi", 2027)[0]?.nombre).toBe("8ª del Corpus Christi");
});

test("para si el OCR deja una cifra suelta o no hay fecha", () => {
  expect(() => fiestasDe("2? de enero, San Vicente", 2027)).toThrow(/cifras/);
  expect(() => fiestasDe("5 y 6 de de abril", 2027)).toThrow(/cifras/);
  expect(() => fiestasDe("primer lunes después del primer domingo de octubre", 2027)).toThrow(/sin fechas/);
});

test("municipios, entidades, continuaciones y 'para todo el municipio'", () => {
  const ms = leer();
  const de = (n: string) => ms.find((m) => m.nombre === n)!;
  expect(de("LEÓN")).toMatchObject({ fiestas: [], paraTodo: [{ fecha: "2027-06-24" }, { fecha: "2027-10-05" }], entidades: [] });
  expect(de("ACEBEDO").fiestas.map((f) => f.fecha)).toEqual(["2027-12-07"]);
  expect(de("ACEBEDO").paraTodo.map((f) => f.fecha)).toEqual(["2027-07-26"]);
  expect(de("ACEBEDO").entidades.map((e) => e.nombre)).toEqual(["La Uña", "Liegos"]);
  // nombre que sigue en la línea siguiente
  expect(de("ALGADEFE").fiestas.at(-1)?.nombre).toBe("San Isidro");
  expect(de("OSEJA DE SAJAMBRE").paraTodo).toHaveLength(2); // "Para todo del Municipio"
  // los separadores entre municipios ("- - -") no son entradas
  expect(ms.some((m) => !/\p{L}/u.test(m.nombre))).toBe(false);
});

test("correcciones revisadas a mano", () => {
  const t = correcciones();
  const ms = parseLeon(lineas, 2027, t);
  t.comprobar(); // todas se han usado
  const de = (n: string) => ms.find((m) => m.nombre === n)!;
  expect(de("PAJARES DE LOS OTEROS").fiestas[0]?.fecha).toBe("2027-01-22");
  expect(de("SAN JUSTO DE LA VEGA").fiestas.map((f) => f.fecha)).toEqual(["2027-04-05", "2027-04-06"]);
  expect(de("SANTA MARÍA DEL MONTE DE CEA").fiestas[0]?.fecha).toBe("2027-10-04");
  expect(de("SOTO Y AMÍO").fiestas[0]?.fecha).toBe("2027-12-09");
  expect(() => parseLeon(lineas, 2027)).toThrow(/cifras/);
});

test("entradas: el municipio y cada entidad suman las fechas 'para todo el municipio'", () => {
  const es = entradasLeon(leer());
  const de = (n: string, m: string | null = null) => es.find((e) => e.nombre === n && e.de === m)!;
  expect(de("ACEBEDO").fiestas.map((f) => f.fecha)).toEqual(["2027-07-26", "2027-12-07"]);
  expect(de("La Uña", "ACEBEDO").fiestas.map((f) => f.fecha)).toEqual(["2027-07-09", "2027-07-26"]);
  expect(de("Villayuste", "SOTO Y AMÍO").fiestas.map((f) => f.fecha)).toEqual(["2027-05-28", "2027-08-17"]);
  expect(de("LEÓN").texto).toStartWith("[OCR] ");
  // más de dos fechas: algo se ha leído mal
  const ms = leer();
  ms.find((m) => m.nombre === "ACEBEDO")!.paraTodo.push({ fecha: "2027-01-01", nombre: "x" });
  expect(() => entradasLeon(ms)).toThrow(/3 fechas/);
});

test("contraste con la segunda lectura", () => {
  const p = entradasLeon(leer());
  const s = structuredClone(p);
  const acebedo = s.find((e) => e.nombre === "ACEBEDO")!;
  acebedo.fiestas = [{ ...acebedo.fiestas[0]!, fecha: "2027-07-27" }, ...acebedo.fiestas.slice(1)]; // la fecha "para todo" es compartida: no tocarla
  s.splice(s.findIndex((e) => e.nombre === "LEÓN"), 1); // la segunda lectura no lo tiene: no cuenta
  const r = contrastar(p, s);
  expect(r.dudosas).toEqual([expect.stringContaining("ACEBEDO")]);
  expect(r.confirmadas).toBe(p.length - 2);
});

test("para si el anexo es de otro año o no está", () => {
  expect(() => parseLeon(lineas, 2028, correcciones())).toThrow(/otro año/);
  expect(() => parseLeon(["nada"], 2027)).toThrow(/título/);
});
