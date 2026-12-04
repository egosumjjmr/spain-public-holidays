// Reconstrucción de tablas de PDF a partir de la posición de cada trozo de texto.
// Hace falta cuando las columnas de una tabla se parten en líneas por separado y el texto plano
// (`textoDe`) las mezcla: "SANTANDER VIRGEN DEL MAR … 17 30 MAYO AGOSTO". Lo usan avila.ts y cantabria.ts.
import { getDocumentProxy } from "unpdf";

/** Un trozo de texto del PDF con su posición (x, y desde abajo) y su ancho. */
export interface Trozo {
  x: number;
  y: number;
  ancho: number;
  str: string;
}

/**
 * Trozos de texto de cada página, en el orden en que el PDF los dibuja (hay lectores que dependen de
 * ese orden: Cantabria detecta el comienzo de cada fila así). Se omiten los trozos en blanco.
 */
export async function trozosPorPagina(buf: ArrayBuffer): Promise<Trozo[][]> {
  // copia: pdf.js se queda con el buffer que recibe (ver texto.ts)
  const pdf = await getDocumentProxy(new Uint8Array(buf.slice(0)), { verbosity: 0 });
  const paginas: Trozo[][] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const contenido = await (await pdf.getPage(p)).getTextContent();
    paginas.push(
      (contenido.items as { str: string; transform: number[]; width: number }[])
        .filter((it) => it.str.trim())
        .map((it) => ({ x: it.transform[4]!, y: it.transform[5]!, ancho: it.width, str: it.str })),
    );
  }
  return paginas;
}

/**
 * Une en líneas los trozos de una columna (misma altura, con 2 puntos de tolerancia), de arriba abajo,
 * con espacio solo si hay hueco entre trozos. `x` es la del primer trozo de la línea.
 */
export function lineas(trozos: Trozo[]): { x: number; y: number; texto: string }[] {
  const out: { y: number; ts: Trozo[] }[] = [];
  for (const t of [...trozos].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const l = out.at(-1);
    if (l && Math.abs(l.y - t.y) < 2) l.ts.push(t);
    else out.push({ y: t.y, ts: [t] });
  }
  return out.map((l) => {
    const ts = l.ts.sort((a, b) => a.x - b.x);
    let texto = "";
    ts.forEach((t, i) => {
      const prev = ts[i - 1];
      texto += prev && t.x - (prev.x + prev.ancho) > 1 ? ` ${t.str}` : t.str;
    });
    return { x: ts[0]!.x, y: l.y, texto: texto.replace(/\s+/g, " ").trim() };
  });
}
