import { expect, test } from "bun:test";
import { lineas, type Trozo } from "./pdf-tabla.ts";

test("une los trozos de cada altura, de arriba abajo, con espacio solo si hay hueco", () => {
  const t = (x: number, y: number, str: string, ancho = str.length * 5): Trozo => ({ x, y, ancho, str });
  const ls = lineas([t(10, 100, "SAN"), t(25, 100.5, "TA"), t(40, 100, "TERESA"), t(10, 120, "ÁVILA"), t(10, 80, "DE JESÚS")]);
  expect(ls.map((l) => l.texto)).toEqual(["ÁVILA", "SANTA TERESA", "DE JESÚS"]);
  expect(ls[1]).toMatchObject({ x: 10, y: 100.5 }); // la altura del trozo más alto de la línea
});
