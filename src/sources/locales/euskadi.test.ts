import { expect, test } from "bun:test";
import { mismoMunicipio, parseEuskadi } from "./euskadi.ts";

const json = await Bun.file(new URL("../../../test/fixtures/euskadi-calendario-laboral-2027.json", import.meta.url)).json();
const { cae, festivos } = parseEuskadi(json, 2027);

test("separa festivos de toda la CAE, de territorio y de municipio", () => {
  expect(cae.some((f) => f.fecha === "2027-10-07")).toBe(true); // Aniversario del Primer Gobierno Vasco
  const territorio = festivos.filter((f) => !f.cmun).map((f) => `${f.provincia} ${f.fecha}`);
  expect(territorio.sort()).toEqual(["01 2027-04-28", "20 2027-07-31", "48 2027-07-31"]);
  const bilbao = festivos.find((f) => f.provincia === "48" && f.cmun === "020");
  expect(bilbao).toMatchObject({ fecha: "2027-08-27", nombre: "Viernes de la Semana Grande", entidad: null });
});

test("entidades locales: 'Municipio - Entidad', salvo un único núcleo sin fila propia", () => {
  const ayala = festivos.filter((f) => f.provincia === "01" && f.cmun === "010");
  expect(ayala.every((f) => f.entidad)).toBe(true);
  expect(ayala.find((f) => f.entidad === "Respaldiza")?.fecha).toBe("2027-05-15");
  const bidania = festivos.filter((f) => f.provincia === "20" && f.cmun === "024");
  expect(new Set(bidania.map((f) => f.entidad))).toEqual(new Set(["Bidania", "Goiatz"]));
  // "Iruña de Oca - Nanclares de la Oca" es el propio municipio
  const iruna = festivos.find((f) => f.provincia === "01" && f.cmun === "901");
  expect(iruna).toMatchObject({ entidad: null, municipio: "Iruña de Oca", fecha: "2027-07-02" });
});

test("nombres del JSON frente al INE", () => {
  expect(mismoMunicipio("Donostia-San Sebastian", "Donostia/San Sebastián")).toBe(true);
  expect(mismoMunicipio("Belaunza", "Belauntza")).toBe(true);
  expect(mismoMunicipio("Bilbao", "Barakaldo")).toBe(false);
});

test("rechaza formatos inesperados", () => {
  expect(() => parseEuskadi({}, 2027)).toThrow();
  expect(() => parseEuskadi([{ ...json[0], date: "1/1/2027" }, ...json], 2027)).toThrow(/formato/);
  expect(() => parseEuskadi(json, 2026)).toThrow(/fuera del año/);
});
