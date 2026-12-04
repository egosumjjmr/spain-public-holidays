import { expect, test } from "bun:test";
import { parseBoe, parseBoeFiestas } from "./boe-fiestas.ts";

const fixture = Bun.file(new URL("../../test/fixtures/BOE-A-2025-21667.xml", import.meta.url));

test("parsea la resolución de fiestas 2026", async () => {
  const f = parseBoeFiestas(await fixture.text(), 2026);
  const de = (ccaa: string) => f.filter((x) => x.ccaaCode === ccaa);

  // Año Nuevo es nacional no sustituible en las 19 CCAA/ciudades
  expect(f.filter((x) => x.fecha === "2026-01-01" && x.tipo === "nacional")).toHaveLength(19);
  // Día de Andalucía solo en Andalucía
  expect(f.filter((x) => x.fecha === "2026-02-28")).toEqual([
    { fecha: "2026-02-28", nombre: "Día de Andalucía", tipo: "autonomico", subtipo: null, ccaaCode: "01" },
  ]);
  // San José: nacional no sustituida donde se mantiene (Galicia), ausente en Andalucía
  expect(f.find((x) => x.fecha === "2026-03-19" && x.ccaaCode === "12")).toMatchObject({ tipo: "nacional", subtipo: "no_sustituida" });
  expect(f.find((x) => x.fecha === "2026-03-19" && x.ccaaCode === "01")).toBeUndefined();
  // Todas las CCAA tienen 12 festivos regionales/nacionales (los 2 locales van aparte)
  for (const code of ["01", "09", "13", "16"]) expect(de(code).length).toBe(12);
});

test("parsea la resolución de 2027 (maquetación sin ids en cabecera)", async () => {
  const xml = await Bun.file(new URL("../../test/fixtures/BOE-A-2026-21254.xml", import.meta.url)).text();
  const f = parseBoeFiestas(xml, 2027);
  expect(f.filter((x) => x.fecha === "2027-01-01" && x.tipo === "nacional")).toHaveLength(19);
  const ccaa = new Set(f.map((x) => x.ccaaCode));
  expect(ccaa.size).toBe(19);
});

test("las notas dan los festivos insulares y la sustitución de Arán, con la norma citada", async () => {
  const xml = await Bun.file(new URL("../../test/fixtures/BOE-A-2026-21254.xml", import.meta.url)).text();
  const { meta, notas } = parseBoe(xml, 2027);
  expect(meta).toEqual({
    id: "BOE-A-2026-21254",
    titulo: expect.stringContaining("fiestas laborales para el año 2027"),
    departamento: "Ministerio de Trabajo y Economía Social",
    fechaPublicacion: "2026-10-13",
  });
  const canarias = notas.filter((n) => n.ccaaCode === "05");
  expect(canarias).toHaveLength(7);
  expect(canarias.find((n) => n.ambitos.includes("Tenerife"))).toMatchObject({
    fecha: "2027-02-02",
    nombre: "Virgen de la Candelaria",
    cita: "Decreto 115/2026, de 29 de junio (BOC de 3 de julio de 2026)",
  });
  expect(canarias.find((n) => n.ambitos.includes("Lanzarote"))?.ambitos).toEqual(["Lanzarote", "La Graciosa"]);
  // Arán cambia cada año el festivo que sustituye: 2027 → Pasqua Florida, no Sant Esteve
  expect(notas.find((n) => n.ccaaCode === "09")).toMatchObject({
    fecha: "2027-06-17",
    sustituye: "2027-03-29",
    sustituyeNombre: "Pasqua Florida",
    cita: "Orden EMT/52/2026, de 25 de marzo (DOGC de 1 de abril de 2026)",
  });
});
