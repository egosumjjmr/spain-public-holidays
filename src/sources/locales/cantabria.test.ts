import { expect, test } from "bun:test";
import { erratasDe, parseCantabria } from "./cantabria.ts";

// Tabla reconstruida por `tablaCantabria` con las posiciones del PDF:
// "AYUNTAMIENTO\tDÍA\tMES\tFESTIVIDAD\tDÍA\tMES\tFESTIVIDAD" por fila.
const tabla = await Bun.file(new URL("../../../test/fixtures/BOC-Cantabria-2026-11-20-tabla-extracto.txt", import.meta.url)).text();

test("fechas y festividades por ayuntamiento", () => {
  const erratas = erratasDe(2027);
  const es = parseCantabria(tabla, 2027, erratas);
  const de = (n: string) => es.find((e) => e.municipio === n)?.fiestas;
  expect(de("SANTANDER")).toEqual([
    { fecha: "2027-05-17", nombre: "Virgen del Mar" },
    { fecha: "2027-08-30", nombre: "Santos Mártires Emeterio y Celedonio" },
  ]);
  // festividad partida en dos líneas, y nombre de ayuntamiento partido en dos líneas
  expect(de("AMPUERO")?.[0]).toEqual({ fecha: "2027-09-08", nombre: "Natividad de Ntra Sra, Virgen Niña de Ampuero" });
  expect(de("BARCENA DE PIE DE CONCHA")?.map((f) => f.fecha)).toEqual(["2027-06-29", "2027-08-10"]);
  expect(de("SAN VICENTE DE LA BARQUERA")?.map((f) => f.nombre)).toEqual(["Sn Vicente Mártir", "La Barquera"]);
  // "-": sin nombre
  expect(de("CABEZÓN DE LIÉBANA")).toEqual([
    { fecha: "2027-09-08", nombre: "Fiesta local" },
    { fecha: "2027-11-02", nombre: "Fiesta local" },
  ]);
  // erratas del mes, corregidas por tabla
  expect(de("UDÍAS")?.[1]?.fecha).toBe("2027-09-08");
  expect(de("LAMASÓN")?.[1]?.fecha).toBe("2027-09-29");
  expect(erratas.usadas.sort()).toEqual(["SEPTEIMBRE", "SSEPTIEMBRE"]);
  expect(() => erratas.comprobar()).not.toThrow();
  expect(() => erratasDe(2027).comprobar()).toThrow(/ya no aparecen/);
});

test("para si una fecha no se entiende", () => {
  expect(() => parseCantabria("SANTANDER\t17\tMAYOO\tVIRGEN DEL MAR", 2027)).toThrow(/mes desconocido/);
  expect(() => parseCantabria("SANTANDER\t31\tJUNIO\tX", 2027)).toThrow(/inexistente/);
  expect(() => parseCantabria("SANTANDER\t17\tMAYO", 2027)).toThrow(/incompleta/);
  expect(() => parseCantabria("SANTANDER\t17\tMAYO\tA\t17\tMAYO\tB", 2027)).toThrow(/repetida/);
});
