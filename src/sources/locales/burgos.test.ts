import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { agrupar, contrastar, entidadConMunicipio, ERRATAS, filasDeCeldas, filasDeTexto, limpiarNombre, NOMBRES } from "./burgos.ts";
import { emparejador, TablaRevisada } from "./comun.ts";

const fx = (f: string) => Bun.file(new URL(`../../../test/fixtures/${f}`, import.meta.url));
// celdas tal como las devuelve el OCR (src/ocr.ts) para algunas filas del anexo principal
const celdas = (await fx("BOP-Burgos-2026-08-04-145-celdas-ocr-extracto.json").json()) as string[][];
// OCR de la página del anexo de la complementaria (una imagen)
const complementaria = await fx("BOP-Burgos-2026-10-23-202-anexo-ocr.txt").text();

const erratas = () => new TablaRevisada<string>("erratas", ERRATAS[2027]);
const nombres = () => new TablaRevisada<string>("nombres", NOMBRES[2027]);

test("lee las celdas del anexo y corrige lo que el OCR confunde en los nombres", () => {
  const fs = filasDeCeldas(celdas, 2027, erratas());
  expect(fs.some((f) => f.nombre === "ENTIDAD LOCAL")).toBe(false);
  expect(fs.filter((f) => f.nombre === "BOZOO").map((f) => f.fecha)).toEqual(["2027-05-15", "2027-01-09"]); // "B0ZOO"
  expect(limpiarNombre("YUDEGO (SASAMÓN )")).toBe("YUDEGO (SASAMÓN)");
  // fila sin festividad: queda vacía y luego es "Fiesta local"
  expect(fs.find((f) => f.nombre === "RIOCEREZO (VALLE DE LAS NAVAS)" && f.fecha === "2027-08-20")?.festividad).toBe("");
});

test("errata del boletín: una fecha de 2026 en el anexo de 2027, solo si está en la tabla", () => {
  const t = erratas();
  const fs = filasDeCeldas(celdas, 2027, t);
  expect(fs.filter((f) => f.nombre === "HONTORIA DE VALDEARADOS").map((f) => f.fecha)).toEqual(["2027-01-20", "2027-06-11"]);
  t.comprobar();
  expect(() => filasDeCeldas(celdas, 2027, new TablaRevisada("vacía"))).toThrow(/otro año/);
});

test("agrupa las dos fechas de cada entidad, con los nombres mal escritos del boletín unificados", () => {
  const es = agrupar(filasDeCeldas(celdas, 2027, erratas()), nombres());
  const de = (n: string) => es.find((e) => e.nombre === n);
  expect(de("CILLAPERLATA")?.fiestas.map((f) => f.fecha)).toEqual(["2027-09-14", "2027-09-24"]);
  expect(de("IGLESIAS")?.fiestas.map((f) => f.fecha)).toEqual(["2027-05-15", "2027-11-11"]);
  expect(de("CASTRILLO DE MURCIA (SASAMÓN)")?.fiestas).toEqual([
    { fecha: "2027-05-27", nombre: "Corpus Cristi" },
    { fecha: "2027-12-03", nombre: "Santa Barbara" },
  ]);
  expect(de("RIOCEREZO (VALLE DE LAS NAVAS)")?.fiestas.at(-1)?.nombre).toBe("Fiesta local");
  expect(de("BOZOO")?.texto).toStartWith("[OCR] ");
  expect(() => agrupar(filasDeCeldas(celdas, 2027, erratas()))).not.toThrow(); // sin unificar: entradas separadas
});

test("para si una fila no tiene fecha o la fecha no existe", () => {
  expect(() => filasDeCeldas([["BOZOO", "", "SAN ISIDRO"]], 2027, erratas())).toThrow(/incompleta/);
  expect(() => filasDeCeldas([["BOZOO", "31/06/2027", "SAN ISIDRO"]], 2027, erratas())).toThrow(/imposible/);
  expect(() => filasDeCeldas([["BOZOO", "15/O5/2027", "SAN ISIDRO"]], 2027, erratas())).toThrow(/no se entiende/);
  expect(() => agrupar(filasDeCeldas([["A", "01/05/2027", ""], ["A", "02/05/2027", ""], ["A", "03/05/2027", ""]], 2027, erratas()))).toThrow(/3 fechas/);
});

test("lee la complementaria (página entera por OCR)", () => {
  const fs = filasDeTexto(complementaria, 2027, erratas());
  expect(fs).toHaveLength(16);
  expect(fs.filter((f) => f.nombre === "BURGOS").map((f) => [f.fecha, f.festividad])).toEqual([
    ["2027-06-04", "CURPILLOS"],
    ["2027-06-29", "SAN PEDRO Y SAN PABLO"],
  ]);
});

test("entidades con su municipio entre paréntesis; un artículo no es un municipio", () => {
  const db = new Database(":memory:");
  db.run("CREATE TABLE municipios (ine_code TEXT, nombre_oficial TEXT, nombre TEXT, provincia_code TEXT, ccaa_code TEXT)");
  for (const [ine, n] of [["09363", "Sasamón"], ["09904", "Valle de las Navas"], ["09035", "Ausines, Los"]] as const)
    db.run("INSERT INTO municipios VALUES (?, ?, ?, '09', '07')", [ine, n, n]);
  const buscar = emparejador(db, "07", "09");
  expect(entidadConMunicipio(buscar, "CASTRILLO DE MURCIA (SASAMÓN)")).toEqual({ ine: "09363", nombre: "Castrillo de Murcia" });
  expect(entidadConMunicipio(buscar, "TOBES Y RAHEDO (VALLE DE LAS NAVAS)")).toEqual({ ine: "09904", nombre: "Tobes y Rahedo" });
  expect(entidadConMunicipio(buscar, "AUSINES (LOS)")).toBeUndefined();
  expect(buscar("AUSINES (LOS)", { soloExacto: true })).toBe("09035");
});

test("contraste: solo cuenta una entidad si la segunda lectura trae todas sus fechas", () => {
  const p = filasDeCeldas([["BOZOO", "15/05/2027", ""], ["BOZOO", "09/01/2027", ""], ["BUNIEL", "15/05/2027", ""]], 2027, erratas());
  const s = filasDeTexto("BOZOO 15/05/2027 | X\nBOZOO 09/01/2027 | X\nBUNIEL 16/05/2027 | X", 2027, erratas());
  expect(contrastar(p, s)).toEqual({ confirmadas: 2, dudosas: [expect.stringContaining("BUNIEL")] });
  // la segunda lectura se saltó una fila: no es una duda
  expect(contrastar(p, s.slice(1)).dudosas.filter((d) => d.includes("BOZOO"))).toEqual([]);
});
