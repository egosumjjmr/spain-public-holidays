import { expect, test } from "bun:test";
import { nombreLegible, normalizar } from "./names.ts";

test("antepone artículos pospuestos del INE", () => {
  expect(nombreLegible("Coruña, A")).toBe("A Coruña");
  expect(nombreLegible("Palmas de Gran Canaria, Las")).toBe("Las Palmas de Gran Canaria");
  expect(nombreLegible("Rozas de Madrid, Las")).toBe("Las Rozas de Madrid");
  expect(nombreLegible("Alqueria d'Asnar, l'")).toBe("l'Alqueria d'Asnar");
  expect(nombreLegible("Agurain/Salvatierra")).toBe("Agurain/Salvatierra");
  expect(nombreLegible("Madrid")).toBe("Madrid");
});

test("normaliza para matching", () => {
  expect(normalizar("Ávila")).toBe("avila");
  expect(normalizar("A Coruña")).toBe("a coruna");
  expect(normalizar("l'Alqueria d'Asnar")).toBe("l alqueria d asnar");
});
