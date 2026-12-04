import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { ENTIDADES, parseAlbacete } from "./albacete.ts";
import { importarCLM, type DocumentoCLM } from "./delegaciones-clm.ts";

const texto = await Bun.file(new URL("../../../test/fixtures/BOP-Albacete-2026-11-25-137-extracto.txt", import.meta.url)).text();
const entradas = parseAlbacete(texto, 2027);
const fechas = (n: string) => entradas.find((e) => e.nombre === n)?.fechas;

test("lee la relación, con las variantes de fecha del boletín", () => {
  expect(entradas).toHaveLength(96); // 87 municipios + 9 pedanías
  expect(fechas("Albacete")).toEqual(["2027-06-24", "2027-09-08"]);
  expect(fechas("Abengibre")).toEqual(["2027-05-07", "2027-09-29"]);
  expect(fechas("Alborea")).toEqual(["2027-09-06", "2027-09-08"]); // "6 y 8 septiembre"
  expect(fechas("Higueruela")).toEqual(["2027-05-21", "2027-05-24"]); // "21 y 24 de mayo"
  expect(fechas("Minaya")).toEqual(["2027-02-12", "2027-09-07"]); // "12 febrero y 7 de septiembre"
  expect(fechas("Villavaliente")).toEqual(["2027-01-22", "2027-05-14"]); // "22 enero y el 14 mayo"
  expect(fechas("Montealegre del Castillo")).toEqual(["2027-04-26", "2027-03-19"]);
  // salta los pies de página y acaba antes de la firma
  expect(entradas.at(-1)?.nombre).toBe("Yeste");
  expect(entradas.some((e) => /Miércoles|Página|Delegado/.test(e.nombre))).toBe(false);
});

test("para si el formato cambia", () => {
  expect(() => parseAlbacete(texto.replace("Abengibre 7 mayo y 29 septiembre", "Abengibre 7 mayo, 29 septiembre"), 2027)).toThrow(/no se entiende/);
  expect(() => parseAlbacete(texto.replace("Abengibre 7 mayo", "Abengibre 31 junio"), 2027)).toThrow(/inexistente/);
  expect(() => parseAlbacete(texto.replace("Abengibre 7 mayo y 29 septiembre", "Abengibre 7 mayo y 7 mayo"), 2027)).toThrow(/repetida/);
  expect(() => parseAlbacete(texto, 2028)).toThrow(/no se encuentra/);
  expect(() => parseAlbacete(texto, 2027, [["Abengibre 7 mayo y 9 septiembre", "x"]])).toThrow(/ya no aparecen/);
});

test("ubica las pedanías sueltas con ENTIDADES y decide municipio por coincidencia exacta con el INE", () => {
  const db = new Database(":memory:");
  db.run("CREATE TABLE municipios (ine_code TEXT, nombre_oficial TEXT, nombre TEXT, provincia_code TEXT, ccaa_code TEXT)");
  db.run("CREATE TABLE festivos (fecha TEXT, year INTEGER, nombre TEXT, tipo TEXT, ccaa_code TEXT, ine_code TEXT, entidad TEXT, fuente TEXT, evidencia TEXT)");
  for (const [ine, n] of [["02003", "Albacete"], ["02034", "Fuentealbilla"], ["02070", "Salobre"], ["02999", "Sin Fiestas"]] as const)
    db.run("INSERT INTO municipios VALUES (?, ?, ?, '02', '08')", [ine, n, n]);
  const doc: DocumentoCLM = { id: "prueba", titulo: "", fecha: "", url: "", urlDatos: "", tipo: "principal" };
  const sub = entradas.filter((e) => ["Albacete", "Aguas Nuevas", "Fuentealbilla", "Bormate", "Salobre", "Reolid"].includes(e.nombre));
  const r = importarCLM(db, { lector: "Albacete", year: 2027, provincia: "02", entidades: ENTIDADES, documentos: [{ doc, entradas: sub }] });
  expect(r.municipios).toBe(3);
  expect(r.faltan).toEqual(["Sin Fiestas"]);
  expect(r.entidades).toEqual(["Aguas Nuevas (Albacete, 02003)", "Bormate (Fuentealbilla, 02034)", "Reolid (Salobre, 02070)"]);
  expect(r.insertados).toBe(12);
  expect(db.query("SELECT count(*) AS n FROM festivos WHERE tipo = 'entidad_local' AND entidad = 'Aguas Nuevas' AND ine_code = '02003'").get()).toEqual({ n: 2 });
  // una población que ni casa con el INE ni está en ENTIDADES hace parar
  expect(() => importarCLM(db, { lector: "Albacete", year: 2027, provincia: "02", entidades: {}, documentos: [{ doc, entradas: sub }] })).toThrow(/Aguas Nuevas/);
  for (const e of Object.values(ENTIDADES)) expect(e.unidad.startsWith(e.ine)).toBe(true);
});
