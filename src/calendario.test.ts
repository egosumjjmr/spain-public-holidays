import { expect, test } from "bun:test";
import { calendario } from "./calendario.ts";
import { openDb } from "./db.ts";

function fixture() {
  const db = openDb(":memory:");
  db.exec(`
    INSERT INTO fuentes (id, organismo, titulo, url, url_datos, oficial, consultado_at, sha256)
      VALUES ('test', 'test', 'test', 'test', 'test', 1, 'now', 'x');
    INSERT INTO provincias VALUES ('38', '05', 'Santa Cruz de Tenerife'), ('25', '09', 'Lleida'), ('30', '14', 'Murcia');
    INSERT INTO municipios (ine_code, dc, ccaa_code, provincia_code, nombre_oficial, nombre, nombre_norm, fuente) VALUES
      ('38038', '0', '05', '38', 'Santa Cruz de Tenerife', 'Santa Cruz de Tenerife', 'santa cruz de tenerife', 'test'),
      ('25243', '0', '09', '25', 'Vielha e Mijaran', 'Vielha e Mijaran', 'vielha e mijaran', 'test'),
      ('25120', '0', '09', '25', 'Lleida', 'Lleida', 'lleida', 'test'),
      ('30030', '0', '14', '30', 'Murcia', 'Murcia', 'murcia', 'test');
    INSERT INTO ambitos VALUES
      ('nuts3:ES709', 'isla', 'Tenerife', '05', 'test'),
      ('nuts3:ES703', 'isla', 'El Hierro', '05', 'test'),
      ('comarca-cat:39', 'comarca', 'Aran', '09', 'test');
    INSERT INTO municipio_ambitos VALUES ('38038', 'nuts3:ES709', 'test'), ('25243', 'comarca-cat:39', 'test');
  `);
  const ins = db.prepare(
    `INSERT INTO festivos (fecha, year, nombre, tipo, subtipo, ccaa_code, ambito, ine_code, entidad, sustituye, fuente)
     VALUES (?, 2026, ?, ?, ?, ?, ?, ?, ?, ?, 'test')`,
  );
  const f = (fecha: string, nombre: string, tipo: string, ccaa: string, o: { subtipo?: string; ambito?: string; ine?: string; entidad?: string; sustituye?: string } = {}) =>
    ins.run(fecha, nombre, tipo, o.subtipo ?? null, ccaa, o.ambito ?? null, o.ine ?? null, o.entidad ?? null, o.sustituye ?? null);

  for (const ccaa of ["05", "09", "14"]) f("2026-01-01", "Año Nuevo", "nacional", ccaa, { subtipo: "no_sustituible" });
  f("2026-05-30", "Día de Canarias", "autonomico", "05");
  f("2026-02-02", "Candelaria", "insular", "05", { ambito: "nuts3:ES709" });
  f("2026-09-24", "N. S. de los Reyes", "insular", "05", { ambito: "nuts3:ES703" });
  f("2026-05-03", "Fiestas de Mayo", "local", "05", { ine: "38038" });
  f("2026-12-26", "Sant Esteve", "autonomico", "09");
  f("2026-06-17", "Fiesta de Arán", "insular", "09", { ambito: "comarca-cat:39", sustituye: "2026-12-26" });
  f("2026-04-07", "Bando de la Huerta", "local", "14", { ine: "30030" });
  f("2026-09-15", "Fiestas pedanía", "entidad_local", "14", { ine: "30030", entidad: "El Palmar" });
  return db;
}

const fechas = (fs: { fecha: string }[]) => fs.map((f) => f.fecha);

test("suma nacional + autonómico + insular de su isla + local", () => {
  expect(fechas(calendario(fixture(), "38038", 2026))).toEqual(["2026-01-01", "2026-02-02", "2026-05-03", "2026-05-30"]);
});

test("no aplica festivos insulares de otras islas ni de otras CCAA", () => {
  const cal = calendario(fixture(), "38038", 2026);
  expect(cal.find((f) => f.nombre === "N. S. de los Reyes")).toBeUndefined();
  expect(cal.find((f) => f.nombre === "Sant Esteve")).toBeUndefined();
});

test("Arán: su festivo sustituye al autonómico solo dentro de la comarca", () => {
  const db = fixture();
  expect(fechas(calendario(db, "25243", 2026))).toEqual(["2026-01-01", "2026-06-17"]);
  expect(fechas(calendario(db, "25120", 2026))).toEqual(["2026-01-01", "2026-12-26"]);
});

test("una entidad local con fiestas propias sustituye las locales del municipio", () => {
  const db = fixture();
  expect(fechas(calendario(db, "30030", 2026))).toEqual(["2026-01-01", "2026-04-07"]);
  expect(fechas(calendario(db, "30030", 2026, "El Palmar"))).toEqual(["2026-01-01", "2026-09-15"]);
  // entidad sin fiestas propias → hereda las del municipio
  expect(fechas(calendario(db, "30030", 2026, "Sangonera"))).toEqual(["2026-01-01", "2026-04-07"]);
});

test("cada festivo lleva su fuente", () => {
  expect(calendario(fixture(), "38038", 2026).every((f) => f.fuente === "test")).toBe(true);
});

test("el esquema rechaza filas incoherentes o sin fuente registrada", () => {
  const db = fixture();
  const insert = (sql: string) => () => db.exec(sql);
  const cols = "(fecha, year, nombre, tipo, subtipo, ccaa_code, fuente)";
  // local sin municipio
  expect(insert(`INSERT INTO festivos ${cols} VALUES ('2026-01-02', 2026, 'x', 'local', NULL, '05', 'test')`)).toThrow();
  // nacional sin subtipo
  expect(insert(`INSERT INTO festivos ${cols} VALUES ('2026-01-02', 2026, 'x', 'nacional', NULL, '05', 'test')`)).toThrow();
  // duplicado del mismo festivo
  expect(insert(`INSERT INTO festivos ${cols} VALUES ('2026-01-01', 2026, 'x', 'nacional', 'no_sustituible', '05', 'test')`)).toThrow();
  // fuente no registrada
  expect(insert(`INSERT INTO festivos ${cols} VALUES ('2026-01-02', 2026, 'x', 'autonomico', NULL, '05', 'desconocida')`)).toThrow();
});
