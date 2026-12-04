import { expect, test } from "bun:test";
import { CAPITALES } from "../catalog.ts";
import { type Curado, CURATED_PATH, validarCurado } from "./locales-curadas.ts";

const doc = {
  id: "DOC-1",
  boletin: "BOX",
  organismo: "Consejería",
  titulo: "Fiestas locales",
  fecha_publicacion: "2025-11-01",
  url: "https://example.org",
  url_datos: "https://example.org/doc.pdf",
  formato: "pdf" as const,
};
const fiesta = (fecha: string, cita: string) => ({
  ine_code: "41091",
  municipio: "Sevilla",
  fecha,
  nombre: "x",
  documento: "DOC-1",
  cita_textual: cita,
});

test("el fichero curado del repo es coherente", async () => {
  const c = (await Bun.file(CURATED_PATH).json()) as Curado;
  expect(validarCurado(c)).toEqual([]);
});

test("detecta día mal transcrito, documento desconocido y más de 2 fiestas", () => {
  const c: Curado = {
    documentos: [doc],
    festivos: [
      fiesta("2026-05-30", "Sevilla: 30 de mayo y 4 de junio"),
      fiesta("2026-06-05", "Sevilla: 30 de mayo y 4 de junio"), // 5 ≠ 4
      { ...fiesta("2026-01-02", "2 de enero"), documento: "OTRO" },
    ],
  };
  const e = validarCurado(c);
  expect(e.some((x) => x.includes("el día 5 no aparece"))).toBe(true);
  expect(e.some((x) => x.includes("documento desconocido OTRO"))).toBe(true);
  expect(e.some((x) => x.includes("3 fiestas locales"))).toBe(true);
});

test("hay una capital por provincia y todos los códigos son de su provincia", () => {
  expect(Object.keys(CAPITALES)).toHaveLength(52);
  for (const [prov, ine] of Object.entries(CAPITALES)) expect(ine.slice(0, 2)).toBe(prov);
});

test("detecta el mes mal transcrito y acepta meses en otras lenguas o numéricos", () => {
  const una = (fecha: string, cita: string) => validarCurado({ documentos: [doc], festivos: [fiesta(fecha, cita)] });
  expect(una("2026-07-24", "SEVILLA 24 DE JUNIO").some((e) => e.includes('"24/7"'))).toBe(true);
  // día y mes presentes pero de fechas distintas
  expect(una("2026-08-08", "HUELVA 3 DE AGOSTO 8 DE SEPTIEMBRE").some((e) => e.includes('"8/8"'))).toBe(true);
  expect(una("2026-09-08", "HUELVA 3 DE AGOSTO 8 DE SEPTIEMBRE")).toEqual([]);
  expect(una("2026-08-15", "Girona 15 d'agost")).toEqual([]);
  expect(una("2026-08-22", "36 CIUDAD REAL 25/may 22/ago")).toEqual([]);
  expect(una("2026-09-08", "GUADALAJARA 8 Y 18 SEPTIEMBRE")).toEqual([]);
  expect(una("2026-09-18", "GUADALAJARA 8 Y 18 SEPTIEMBRE")).toEqual([]);
  expect(una("2026-08-08", "GUADALAJARA 8 Y 18 SEPTIEMBRE").length).toBe(1);
  expect(una("2026-06-24", "Barcelona 24 de juny")).toEqual([]);
  expect(una("2026-06-24", "Ourense: 24 de xuño")).toEqual([]);
  expect(una("2026-07-25", "Bilbao: uztailaren 25")).toEqual([]);
  expect(una("2026-06-24", "Palma 24/06/2026")).toEqual([]);
  // día de la semana delante del segundo día (Rivas-Vaciamadrid 2027)
  expect(una("2027-05-13", "los días jueves 13 y viernes 14 de mayo")).toEqual([]);
  expect(una("2027-05-14", "los días jueves 13 y viernes 14 de mayo")).toEqual([]);
  expect(una("2027-06-13", "los días jueves 13 y viernes 14 de mayo").length).toBe(1);
});
