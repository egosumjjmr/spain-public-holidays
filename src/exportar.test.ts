import { expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "./db.ts";
import { aCsv, calendarios, exportar, filasFestivos } from "./exportar.ts";

function fixture() {
  const db = openDb(":memory:");
  db.exec(`
    INSERT INTO fuentes (id, organismo, titulo, url, url_datos, oficial, consultado_at, sha256) VALUES
      ('boe', 'BOE', 'Fiestas', 'u', 'u', 1, 'now', 'x'), ('bop', 'BOP', 'Locales', 'u', 'u', 1, 'now', 'y'),
      ('otra', 'X', 'No citada', 'u', 'u', 1, 'now', 'z');
    INSERT INTO provincias VALUES ('30', '14', 'Murcia');
    INSERT INTO municipios (ine_code, dc, ccaa_code, provincia_code, nombre_oficial, nombre, nombre_norm, fuente) VALUES
      ('30030', '0', '14', '30', 'Murcia', 'Murcia', 'murcia', 'boe'),
      ('30001', '0', '14', '30', 'Abanilla', 'Abanilla', 'abanilla', 'boe');
  `);
  const ins = db.prepare(
    `INSERT INTO festivos (fecha, year, nombre, tipo, subtipo, ccaa_code, ine_code, entidad, fuente, evidencia)
     VALUES (?, 2027, ?, ?, ?, '14', ?, ?, ?, ?)`,
  );
  ins.run("2027-01-01", "Año Nuevo", "nacional", "no_sustituible", null, null, "boe", null);
  ins.run("2027-04-06", "Bando de la Huerta", "local", null, "30030", null, "bop", '[Fuente municipal, pendiente de la orden autonómica] "Bando", 6 de abril');
  ins.run("2027-09-15", "Fiestas de la pedanía", "entidad_local", null, "30030", "El Palmar", "bop", "[OCR] EL PALMAR 15/09");
  return db;
}

test("CSV: comillas solo cuando hacen falta", () => {
  expect(aCsv([{ a: 'dice "hola", y ya', b: null, c: 2 }], ["a", "b", "c"])).toBe('a,b,c\r\n"dice ""hola"", y ya",,2\r\n');
});

test("festivos con nombres y marcas de provisional y OCR", () => {
  const fs = filasFestivos(fixture(), 2027);
  expect(fs.map((f) => f.fecha)).toEqual(["2027-01-01", "2027-04-06", "2027-09-15"]);
  expect(fs[1]).toMatchObject({ municipio: "Murcia", provincia: "Murcia", ccaa: "Región de Murcia", provisional: 1, ocr: 0 });
  expect(fs[2]).toMatchObject({ entidad: "El Palmar", provisional: 0, ocr: 1 });
});

test("calendario de cada municipio y de sus entidades", () => {
  const cs = calendarios(fixture(), 2027);
  expect(cs.map((c) => c.ine_code)).toEqual(["30001", "30030"]);
  expect(cs[0]).toMatchObject({ locales: 0, entidades: {} });
  expect(cs[1]!.festivos.map((f) => f.fecha)).toEqual(["2027-01-01", "2027-04-06"]);
  expect(cs[1]!.entidades["El Palmar"]!.map((f) => f.fecha)).toEqual(["2027-01-01", "2027-09-15"]);
});

test("escribe los tres ficheros; solo las fuentes citadas", async () => {
  const dir = await mkdtemp(join(tmpdir(), "exportar-"));
  const r = await exportar(fixture(), 2027, dir);
  expect(r).toMatchObject({ festivos: 3, fuentes: 2, municipios: 2, conAlguna: 1, conLasDos: 0 });
  expect((await Bun.file(join(dir, "2027", "fuentes.csv")).text()).includes("otra")).toBe(false);
  expect(JSON.parse(await Bun.file(join(dir, "2027", "calendarios.json")).text())).toHaveLength(2);
  await expect(exportar(fixture(), 2030, dir)).rejects.toThrow(/2030/);
});
