import { expect, test } from "bun:test";
import { DOCUMENTOS, ENTIDADES, parseCuenca } from "./cuenca.ts";

const texto = await Bun.file(new URL("../../../test/fixtures/BOP-Cuenca-2026-11-13-130-2719-extracto.txt", import.meta.url)).text();
const erratas = DOCUMENTOS[2027]![0]!.erratas;
// Municipios del INE que aparecen justo después de un grupo de pedanías (en el importador, coincidencia
// exacta con el INE de la provincia). Comprobado contra la columna PEDANÍA del PDF: los 53 que quedan bajo
// un municipio son exactamente los de esa columna.
const CIERRAN = new Set(["Alcantud", "Arandilla del Arroyo", "Canalejas del Arroyo", "Casasimarro", "Chumillas", "Cueva del Hierro", "Fuentes", "Pozorrubio de Santiago", "Talayuelas", "Torrubia del Campo", "Valsalobre", "Villar de Cañas", "Villar de la Encina", "Villar del Humo", "Villarejo de Fuentes", "Villaverde y Pasaconsol"]);
const esMunicipio = (n: string) => CIERRAN.has(n);
const entradas = parseCuenca(texto, 2027, esMunicipio, erratas);
const de = (n: string) => entradas.find((e) => e.nombre === n);

test("municipios, municipios con pedanías y EATIM sueltas", () => {
  expect(de("Abia de la Obispalía")).toMatchObject({ de: null, fechas: ["2027-05-24", "2027-09-30"] });
  // la capital: cabecera sin fechas y, debajo, su propio núcleo con las fechas y sus pedanías
  expect(de("Cuenca")).toMatchObject({ de: null, fechas: ["2027-06-01", "2027-09-21"] });
  expect(de("Nohales")).toMatchObject({ de: "Cuenca", fechas: ["2027-04-17", "2027-09-14"] });
  expect(de("Villanueva de Los Escuderos")?.de).toBe("Cuenca");
  // municipio sin núcleo propio en la tabla: solo pedanías
  expect(de("Campos del Paraiso")).toMatchObject({ de: null, fechas: [] });
  expect(de("Valparaíso de Arriba")).toMatchObject({ de: "Campos del Paraiso", fechas: ["2027-05-15", "2027-09-29"] });
  // el grupo acaba en el siguiente municipio del INE, aunque haya un salto de página en medio
  expect(de("Villar del Horno")?.de).toBe("Torrejoncillo del Rey");
  expect(de("Torrubia del Campo")?.de).toBeNull();
  expect(de("Villarejo Seco")?.de).toBe("Villar de Olalla");
  expect(de("Villar del Humo")?.de).toBeNull();
  // "(Eatim)" y "Huérguina, (La)"
  expect(de("Castillejo del Romeral")).toMatchObject({ de: null, fechas: ["2027-05-14", "2027-08-24"] });
  expect(de("Huérguina (La)")?.fechas).toEqual(["2027-05-28", "2027-08-09"]);
  expect(entradas.filter((e) => e.de)).toHaveLength(53);
  expect(entradas.at(-1)?.nombre).toBe("Zarzuela");
  for (const e of Object.values(ENTIDADES)) expect(e.unidad.startsWith(e.ine)).toBe(true);
});

test("errata del año, corregida por tabla explícita", () => {
  expect(de("Pinarejo")?.fechas).toEqual(["2027-02-05", "2027-08-27"]);
  expect(() => parseCuenca(texto, 2027, esMunicipio)).toThrow(/otro año/);
  expect(() => parseCuenca(texto.replace("Pinarejo 05/02/2026 27/08/2026", "Pinarejo 05/02/2027 27/08/2027"), 2027, esMunicipio, erratas)).toThrow(/ya no aparecen/);
});

test("sin el INE, un grupo de pedanías se tragaría al municipio siguiente", () => {
  const todo = parseCuenca(texto, 2027, () => false, erratas);
  expect(todo.find((e) => e.nombre === "Alcantud")?.de).toBe("Alcala de la Vega");
});

test("para si el formato cambia", () => {
  expect(() => parseCuenca(texto.replace("Arcas 14/05/2027 14/09/2027", "Arcas 14/05/2027"), 2027, esMunicipio, erratas)).toThrow(/no se entiende/);
  expect(() => parseCuenca(texto.replace("Arcas 14/05/2027", "Arcas 31/06/2027"), 2027, esMunicipio, erratas)).toThrow(/inexistente/);
  expect(() => parseCuenca(texto, 2028, esMunicipio)).toThrow(/2027, no de 2028/);
  expect(() => parseCuenca("nada", 2027, esMunicipio)).toThrow(/no se encuentra/);
  // una cabecera sin nada debajo
  expect(() => parseCuenca(texto.replace("Alcala de la Vega 10/06/2027 11/06/2027\nEl Cubillo 14/01/2027 15/01/2027\n", ""), 2027, esMunicipio, erratas)).toThrow(/no tiene fechas ni pedanías/);
});
