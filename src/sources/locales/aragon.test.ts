import { expect, test } from "bun:test";
import { articuloDelante } from "./comun.ts";
import { nombresDe, parseAragon } from "./aragon.ts";

const texto = await Bun.file(new URL("../../../test/fixtures/BOA-2026-11-27-230-anexo-extracto.txt", import.meta.url)).text();

test("lee el anexo del BOA: municipios, entidades y provincias", () => {
  const es = parseAragon(texto, 2027);
  const de = (n: string) => es.find((e) => e.nombre === n);
  expect(de("Huesca")).toMatchObject({
    provincia: "22",
    de: null,
    fiestas: [
      { fecha: "2027-01-22", nombre: "San Vicente" },
      { fecha: "2027-08-10", nombre: "San Lorenzo" },
    ],
    nombresAmbiguos: null,
  });
  expect(de("Teruel")).toMatchObject({ provincia: "44", fiestas: [{ fecha: "2027-03-30", nombre: "Fiesta local" }, { fecha: "2027-07-12", nombre: "Fiesta local" }] });
  expect(de("Zaragoza")?.fiestas).toEqual([
    { fecha: "2027-01-29", nombre: "San Valero" },
    { fecha: "2027-03-05", nombre: "Cincomarzada" },
  ]);
  // entidades con viñeta, colgando del municipio anterior (también tras un salto de página)
  expect(de("Pueyo de Fañanás")).toMatchObject({ de: "Alcalá del Obispo", fiestas: [{ fecha: "2027-04-29" }, { fecha: "2027-10-15" }] });
  expect(de("Valsalada")).toMatchObject({ de: "Almudévar", fiestas: [{ fecha: "2027-09-23", nombre: "San Lino" }] });
  expect(de("Artasona del Llano")?.fiestas).toEqual([{ fecha: "2027-06-14", nombre: "San Antonio de Padua" }]);
  expect(de("Aneto")?.de).toBe("Montanuy");
  expect(de("Cuevas de Cañart (Las)")).toMatchObject({ provincia: "44", de: "Castellote" });
  // las de La Sotonera van con guion: el lector no lo sabe, lo resuelve ENTIDADES al importar
  expect(de("Aniés")?.de).toBeNull();
});

test("formatos de fecha del anexo", () => {
  const es = parseAragon(texto, 2027);
  const fechas = (n: string) => es.find((e) => e.nombre === n)?.fiestas.map((f) => f.fecha);
  expect(fechas("Ibieca")).toEqual(["2027-09-08", "2027-11-23"]); // "8 de septiembre / 23 de noviembre"
  expect(fechas("Villafranca del Campo")).toEqual(["2027-09-08", "2027-09-09"]); // "8 y 9 de septiembre"
  expect(fechas("Cuevas Labradas")).toEqual(["2027-06-24", "2027-09-06"]); // "6 septiembre"
  expect(fechas("Albentosa")).toEqual(["2027-08-02", "2027-08-03"]); // sin punto final
  expect(fechas("Tramaced")).toEqual(["2027-02-10", "2027-09-08"]); // "Tramaced.10 de febrero"
  expect(fechas("Monflorite-Lascasas (Monflorite)")).toEqual(["2027-08-31"]); // una sola fecha
});

test("nombres: por orden si hay tantos como fechas; si no, Fiesta local y se anota", () => {
  const es = parseAragon(texto, 2027);
  const de = (n: string) => es.find((e) => e.nombre === n)!;
  expect(de("Antillón").fiestas.map((f) => f.nombre)).toEqual(["Virgen del Pueyo", "San Cosme y San Damián"]);
  expect(de("Naval").fiestas.map((f) => f.nombre)).toEqual(["San Fabián y San Sebastián", "Nuestra Señora de la Virgen de los Dolores"]);
  expect(de("Moros").fiestas.map((f) => f.nombre)).toEqual(["Virgen de la Vega y del Rosario", "Santa Eulalia Emeritense"]);
  expect(de("Abiego")).toMatchObject({ fiestas: [{ nombre: "Fiesta local" }, { nombre: "Fiesta local" }], nombresAmbiguos: "San Fabián y San Sebastián" });
  expect(de("Adahuesca").nombresAmbiguos).toBe("Santas Nunilo y Alodia");
  expect(de("Villanova").nombresAmbiguos).toBe("San Pedro Mártir");
  expect(de("Sariñena").fiestas.map((f) => f.nombre)).toEqual(["S. Isidro", "S. Antolín"]);
});

test("nombresDe y articuloDelante", () => {
  expect(nombresDe("Pentecostés, Virgen del Socorro y Natividad de la Virgen")).toHaveLength(3);
  expect(nombresDe("")).toEqual([]);
  expect(articuloDelante("Temple (El)")).toBe("El Temple");
  expect(articuloDelante("Cuevas de Cañart (Las)")).toBe("Las Cuevas de Cañart");
  expect(articuloDelante("Azanuy")).toBe("Azanuy");
});

test("para si el formato cambia", () => {
  expect(() => parseAragon("nada", 2027)).toThrow(/anexo/);
  expect(() => parseAragon(texto, 2028)).toThrow(/2027/);
  expect(() => parseAragon(texto.replace("- Huesca. 22 de enero", "- Huesca. 32 de enero"), 2027)).toThrow(/inexistente/);
  expect(() => parseAragon(texto.replace("- Alerre. 20 de enero y 26 de julio.", "- Alerre. 20 de enero y 26 de julio. 3 de mayo."), 2027)).toThrow();
  expect(() => parseAragon(texto.replace("- Alerre. 20 de enero y 26 de julio.", "- Alerre. el 20 de enero"), 2027)).toThrow(/no se entiende/);
  expect(() => parseAragon(texto.replace(/Relación[^\n]*\n[^\n]*Teruel[^\n]*\n/, ""), 2027)).toThrow(/Huesca, Teruel y Zaragoza/);
});

test("fila sin fechas: se omite y se marca", () => {
  const es = parseAragon(texto.replace("- Alerre. 20 de enero y 26 de julio.", "- Alerre. No comunicado."), 2027);
  expect(es.find((e) => e.nombre === "Alerre")).toMatchObject({ sinFecha: true, fiestas: [] });
});
