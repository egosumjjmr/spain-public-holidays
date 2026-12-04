import { expect, test } from "bun:test";
import { capitalizar } from "./comun.ts";
import { parseAvila } from "./avila.ts";

// Tabla reconstruida por `tablaAvila` con las posiciones del PDF: "LOCALIDAD\tFIESTAS" por fila.
const tabla = await Bun.file(new URL("../../../test/fixtures/BOP-Avila-2026-07-08-tabla-extracto.txt", import.meta.url)).text();
const filas = parseAvila(tabla, 2027);
const de = (municipio: string, entidad: string | null = null) => filas.find((f) => f.municipio === municipio && f.entidad === entidad);

test("fechas y nombres: el primer nombre va con la primera fecha; la 'y' minúscula los separa", () => {
  expect(de("ÁVILA")?.fiestas).toEqual([
    { fecha: "2027-05-03", nombre: "San Segundo" },
    { fecha: "2027-10-15", nombre: "Santa Teresa de Jesús" },
  ]);
  expect(de("ARÉVALO")?.fiestas.map((f) => f.nombre)).toEqual(["Ntra. Sra. Virgen de las Angustias", "San Victorino Mártir"]);
  expect(de("BERNUY-ZAPARDIEL")?.fiestas[1]?.nombre).toBe("San Cosme y San Damián");
  expect(de("HORCAJO DE LAS TORRES")?.fiestas[0]?.nombre).toBe("San Julián y Santa Basilisa");
  expect(de("CARDEÑOSA")?.fiestas[1]?.nombre).toBe("Exaltación de la Santa Cruz y Cristo de San Marcelo");
  expect(de("MADRIGAL DE LAS ALTAS TORRES")?.fiestas.map((f) => f.fecha)).toEqual(["2027-09-14", "2027-12-07"]);
  expect(de("ALDEHUELA, (LA)")?.entidad).toBeNull();
  expect(de("SAN ESTEBAN DE LOS PATOS")?.fiestas.map((f) => f.nombre)).toEqual(["Fiesta local", "Fiesta local"]);
});

test("un solo nombre para dos fechas: ambas si son días seguidos; si no, ninguna", () => {
  expect(de("NAVALPERAL DE PINARES")?.fiestas.map((f) => f.nombre)).toEqual(["Cristo de la Indulgencia", "Cristo de la Indulgencia"]);
  expect(de("CEBREROS")).toMatchObject({ nombreAmbiguo: "Lunes de Carnaval", fiestas: [{ nombre: "Fiesta local" }, { nombre: "Fiesta local" }] });
  expect(de("SOLOSANCHO", "Baterna")).toMatchObject({ nombreAmbiguo: "San Blas", fiestas: [{ fecha: "2027-05-06" }, { fecha: "2027-02-03" }] });
});

test("anejos y núcleos con fiestas propias", () => {
  expect(de("NAVA DE ARÉVALO", "Magazos")?.fiestas.map((f) => f.fecha)).toEqual(["2027-05-15", "2027-08-14"]);
  expect(de("ZAPARDIEL DE LA RIBERA", "Angostura de Tormes")).toBeDefined();
  expect(de("SAN JUAN DE GREDOS", "La Herguijuela")).toBeDefined();
  expect(de("GRANDES Y SAN MARTÍN", "San Martín")?.fiestas.map((f) => f.fecha)).toEqual(["2027-05-14", "2027-11-11"]);
  // una sola fecha
  expect(de("NARRILLOS DEL ÁLAMO")?.fiestas).toEqual([{ fecha: "2027-08-16", nombre: "Fiesta local" }]);
  expect(de("NARRILLOS DEL ÁLAMO", "Mercadillo")?.fiestas).toEqual([{ fecha: "2027-09-29", nombre: "Fiesta local" }]);
  expect(de("SAN LORENZO DE TORMES")?.fiestas).toEqual([{ fecha: "2027-08-10", nombre: "San Lorenzo" }]);
});

test("para si una fecha no se entiende", () => {
  expect(() => parseAvila("ÁVILA\t3 de mayo, 15 de octubre", 2027)).toThrow(/no se entienden/);
  expect(() => parseAvila("ÁVILA\t31 de junio y 15 de octubre", 2027)).toThrow(/inexistente/);
  expect(() => parseAvila("ÁVILA", 2027)).toThrow(/sin fechas/);
  expect(capitalizar("VIRGEN DE LA FONS-GRIEGA")).toBe("Virgen de la Fons-Griega");
});
