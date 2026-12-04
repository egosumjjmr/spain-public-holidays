import { expect, test } from "bun:test";
import { openDb } from "../../db.ts";
import { aplicarErratas, articuloDelante, capitalizar, emparejador, fechaDe, fechasDe, numeroMes, TablaRevisada } from "./comun.ts";

test("meses y fechas", () => {
  expect(numeroMes("Septiembre")).toBe(9);
  expect(numeroMes("xuño")).toBe(6);
  expect(() => numeroMes("Brumario")).toThrow();
  expect(fechaDe(2027, "7", "Enero")).toBe("2027-01-07");
  expect(() => fechaDe(2027, 29, 2)).toThrow(/inexistente/);
});

test("empareja nombres del boletín con el INE", () => {
  const db = openDb(":memory:");
  db.run("INSERT INTO fuentes VALUES ('t','t',NULL,'t',NULL,'u','u',1,'now','x')");
  db.run("INSERT INTO provincias VALUES ('30','14','Murcia')");
  const m = db.prepare("INSERT INTO municipios (ine_code, dc, ccaa_code, provincia_code, nombre_oficial, nombre, nombre_norm, fuente) VALUES (?, '0', '14', '30', ?, ?, '', 't')");
  m.run("30902", "Alcázares, Los", "Los Alcázares");
  m.run("30021", "Fuente Álamo de Murcia", "Fuente Álamo de Murcia");
  m.run("30030", "Murcia", "Murcia");
  m.run("30041", "Unión, La", "La Unión");
  m.run("18910", "Pinar, El", "El Pinar");
  m.run("18159", "Píñar", "Píñar");
  m.run("18099", "Huétor de Santillán", "Huétor de Santillán");
  m.run("36009", "Cañiza, A", "A Cañiza");
  m.run("36054", "Tomiño", "Tomiño");
  const buscar = emparejador(db, "14");
  expect(buscar("ALCAZARES (LOS)")).toBe("30902");
  expect(buscar("Los Alcázares")).toBe("30902");
  expect(buscar("UNION (LA)")).toBe("30041");
  expect(buscar("MURCIA")).toBe("30030");
  expect(buscar("FUENTE ALAMO")).toBe("30021");
  expect(buscar.aproximados).toEqual(['"FUENTE ALAMO" → Fuente Álamo de Murcia (30021)']);
  expect(buscar("Cartagena")).toBeNull();
  expect(buscar("PINAR, EL")).toBe("18910"); // la ñ no se confunde con la n
  expect(buscar("PÍÑAR")).toBe("18159");
  expect(buscar("HUÉTOR SANTILLÁN")).toBe("18099"); // sin "de"
  expect(buscar("Caniza, A")).toBe("36009"); // ñ escrita como n
  expect(buscar("Tomillo")).toBe("36054"); // errata: 2 letras de diferencia
  expect(buscar("Cartagenas")).toBeNull();
});

test("TablaRevisada: anota lo usado y para si sobra alguna entrada", () => {
  const t = new TablaRevisada("Prueba: erratas", [["SEPTEIMBRE", "SEPTIEMBRE"], ["MAYOR", "MAYO"]]);
  expect(t.get("SEPTEIMBRE")).toBe("SEPTIEMBRE");
  expect(t.get("JUNIO")).toBeUndefined();
  expect(t.usadas).toEqual(["SEPTEIMBRE"]);
  expect(() => t.comprobar()).toThrow(/Prueba: erratas que ya no aparecen: "MAYOR"/);
  const omitir = TablaRevisada.conjunto("Prueba: filas a omitir", ["TEJARES"]);
  expect(omitir.has("TEJARES")).toBe(true);
  expect(() => omitir.comprobar()).not.toThrow();
  expect(aplicarErratas("Prueba", ["a", "15 de mayor", "b"], [["15 de mayor", "15 de mayo"]])).toEqual(["a", "15 de mayo", "b"]);
  expect(() => aplicarErratas("Prueba", ["a"], [["15 de mayor", "15 de mayo"]])).toThrow(/ya no aparecen/);
});

test("mayúsculas: castellano, catalán y artículo pospuesto", () => {
  expect(capitalizar("NTRA. SRA. DE LAS AGUAS")).toBe("Ntra. Sra. de las Aguas");
  expect(capitalizar("BARRACA D’AIGÜES VIVES, LA", { catalan: true })).toBe("Barraca d’Aigües Vives, La");
  expect(capitalizar(articuloDelante("BAZANA (LA)"))).toBe("La Bazana");
  expect(articuloDelante("Isábena (La Puebla de Roda)")).toBe("Isábena (La Puebla de Roda)");
});

test("fechasDe: formas sin nombre de fiesta", () => {
  expect(fechasDe("2 y 3 de febrero", 2027)).toEqual(["2027-02-02", "2027-02-03"]);
  expect(fechasDe("15 de mayo y 17 de agosto", 2027)).toEqual(["2027-05-15", "2027-08-17"]);
  expect(fechasDe("14 junio", 2027)).toEqual(["2027-06-14"]);
  expect(() => fechasDe("14", 2027)).toThrow(/sin mes/);
  expect(() => fechasDe("2 y 2 de febrero", 2027)).toThrow(/repetida/);
});
