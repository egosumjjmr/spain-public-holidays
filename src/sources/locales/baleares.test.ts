import { expect, test } from "bun:test";
import { aplicarCorrecciones, negritasDe, parseBaleares, parseCorreccionBaleares } from "./baleares.ts";

const html = await Bun.file(new URL("../../../test/fixtures/BOIB-2026-122-1229309-anexo-extracto.html", import.meta.url)).text();
const correccion = await Bun.file(new URL("../../../test/fixtures/BOIB-2026-142-1232329-correccion-extracto.html", import.meta.url)).text();

test("municipios (en negrita) y núcleos con fiestas propias", () => {
  const negritas = negritasDe(2027);
  const es = parseBaleares(html, 2027, negritas);
  const de = (municipio: string, nucleo: string | null = null) => es.find((e) => e.municipio === municipio && e.nucleo === nucleo)?.fiestas;
  expect(de("Palma")).toEqual([
    { fecha: "2027-01-20", nombre: "Sant Sebastià" },
    { fecha: "2027-06-24", nombre: "Sant Joan" },
  ]);
  expect(de("Alaró")?.map((f) => f.fecha)).toEqual(["2027-06-29", "2027-08-16"]);
  // municipio sin fechas propias: solo sus núcleos
  expect(de("Algaida")).toBeUndefined();
  expect(de("Algaida", "Pina")?.map((f) => f.fecha)).toEqual(["2027-01-18", "2027-09-27"]);
  // núcleo con el nombre del municipio; fecha sin festividad
  expect(de("Andratx", "Andratx")).toEqual([
    { fecha: "2027-06-29", nombre: "Fiesta local" },
    { fecha: "2027-08-02", nombre: "Fiesta local" },
  ]);
  // municipio con núcleos en una celda que ocupa toda la fila
  expect(de("Sant Llorenç des Cardassar", "Son Carrió")?.map((f) => f.fecha)).toEqual(["2027-05-07", "2027-09-29"]);
  // núcleo en negrita dentro de su municipio (errata de formato anotada)
  expect(de("Santanyí", "Santanyí")?.map((f) => f.fecha)).toEqual(["2027-03-02", "2027-11-30"]);
  expect(de("Santanyí")).toBeUndefined();
  expect(negritas.usadas).toEqual(["Santanyí"]);
  // tras un grupo, el siguiente municipio en negrita lo cierra
  expect(de("Selva", "Moscari")).toBeDefined();
  expect(de("Sant Josep de sa Talaia", "Parròquies de Sant Josep de sa Talaia, es Cubells i Sant Agustí des Vedrà")?.[0]?.fecha).toBe("2027-03-19");
  expect(de("es Mercadal", "Fornells")?.[1]).toEqual({ fecha: "2027-07-16", nombre: "Mare de Déu del Carme" });
  expect(de("Ciutadella")?.map((f) => f.nombre)).toEqual(["Sant Joan", "Sant Joanet"]);
});

test("corrección de errores: comprueba lo que ponía y sustituye la fila", () => {
  const es = parseBaleares(html, 2027);
  const cs = parseCorreccionBaleares(correccion, 2027);
  expect(cs).toHaveLength(1);
  const [s] = aplicarCorrecciones(es, cs);
  expect(s!.descripcion).toBe("Formentera: 2027-07-25, 2027-12-03 → 2027-08-05, 2027-12-03");
  expect(es.find((e) => e.municipio === "Formentera")?.fiestas).toEqual([
    { fecha: "2027-08-05", nombre: "Festivitat de Santa Maria" },
    { fecha: "2027-12-03", nombre: "Sant Francesc Xavier" },
  ]);
  // aplicada otra vez, lo que "ponía" ya no coincide
  expect(() => aplicarCorrecciones(es, cs)).toThrow(/tenía/);
});

test("para si el formato cambia", () => {
  expect(() => parseBaleares(html.replace("29 de juny", "29 juny"), 2027)).toThrow(/no se entiende/);
  expect(() => parseBaleares(html.replace("16 d'agost", "31 de juny"), 2027)).toThrow(/inexistente/);
  expect(() => parseBaleares("<p>nada</p>", 2027)).toThrow(/apartado de fiestas locales/);
  // núcleo (sin negrita) sin un municipio con núcleos encima
  expect(() => parseBaleares(html.replace("<strong>Alaró</strong>", "Alaró"), 2027)).toThrow(/núcleo fuera/);
});
