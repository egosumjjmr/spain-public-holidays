// OCR de PDFs cuyo texto no se puede extraer: fuentes incrustadas sin tabla de caracteres (ToUnicode), de
// modo que pdf.js devuelve códigos de glifo sin sentido (")('$#\"!" por "BAÑUELOS"), o anexos que son una
// imagen escaneada.
//
// En vez de pasar la página entera por tesseract (que se salta filas sin avisar), se recorta cada fila, y
// en una tabla cada celda, y se lee por separado. Las filas salen del propio documento:
//   "pdf"      líneas base de los trozos de texto del PDF (texto corrido: una fila por línea)
//   "rejilla"  líneas horizontales de la tabla dibujada (una fila por celda, aunque su texto ocupe dos líneas)
// Así el número de filas no depende del OCR: una celda que no se lea sale vacía en vez de desaparecer, y el
// lector que la use puede parar.
//
// Requiere `pdftoppm` (poppler) y `tesseract` en el PATH. El modelo de español (tessdata_best) se descarga
// una vez a data/tessdata/. El resultado se guarda en data/cache/ (depende del PDF, de las opciones, de la
// versión de tesseract y del modelo).
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDocumentProxy } from "unpdf";
import { sha256 } from "./fuentes.ts";
import { fetchBytes } from "./http.ts";

const DATA = join(import.meta.dir, "..", "data");
const MODELO = "https://github.com/tesseract-ocr/tessdata_best/raw/main/spa.traineddata";
/** Subir al cambiar cómo se recorta o se lee: invalida lo guardado en la caché. */
const VERSION = 4;

export interface Columna {
  /** límites en puntos del PDF (x desde la izquierda) */
  x0: number;
  x1: number;
  /** caracteres permitidos (p.ej. "0123456789/" para una columna de fechas) */
  permitidos?: string;
}

export interface OpcionesOcr {
  /** páginas (desde 1) */
  paginas: number[];
  /** franja vertical con las filas, en puntos del PDF (y desde abajo): excluye cabecera y pie de página */
  banda: [number, number];
  /** columnas de la tabla; una sola para texto corrido */
  columnas: Columna[];
  /** de dónde salen las filas (ver el comentario del fichero) */
  filas: "pdf" | "rejilla";
  dpi?: number;
}

export interface FilaOcr {
  pagina: number;
  /** parte superior de la fila, en puntos del PDF (y desde abajo) */
  y: number;
  /** texto de cada columna, en el orden de `columnas` ("" si el OCR no lee nada) */
  celdas: string[];
}

/** Fila en píxeles de la página renderizada (y desde arriba). */
interface Franja {
  arriba: number;
  abajo: number;
  /** extensión horizontal del texto, si se conoce (modo "pdf"): se recorta a ella */
  izquierda?: number;
  derecha?: number;
}

interface Imagen {
  ancho: number;
  alto: number;
  px: Uint8Array;
}

/** Filas según el texto del PDF: una por línea base dentro de la banda. */
async function franjasDelPdf(buf: ArrayBuffer, o: OpcionesOcr, escala: number): Promise<Map<number, Franja[]>> {
  const pdf = await getDocumentProxy(new Uint8Array(buf.slice(0)), { verbosity: 0 });
  const out = new Map<number, Franja[]>();
  for (const n of o.paginas) {
    const pagina = await pdf.getPage(n);
    const alto = (pagina.view as number[])[3]!;
    const { items } = await pagina.getTextContent();
    const lineas: { y: number; sube: number; baja: number; x0: number; x1: number }[] = [];
    for (const it of items as { str: string; transform: number[]; width: number }[]) {
      if (!it.str.trim()) continue;
      const y = it.transform[5]!;
      const cuerpo = Math.abs(it.transform[3]!) || 8;
      if (y < o.banda[0] || y > o.banda[1]) continue;
      // solo lo que cae dentro de las columnas (fuera quedan, p.ej., textos girados en el margen)
      if (it.transform[4]! < o.columnas[0]!.x0 - 2 || it.transform[4]! > o.columnas.at(-1)!.x1) continue;
      const [x0, x1] = [it.transform[4]!, it.transform[4]! + it.width];
      const l = lineas.find((l) => Math.abs(l.y - y) < cuerpo * 0.4);
      if (l) {
        l.sube = Math.max(l.sube, y + cuerpo * 0.95);
        l.baja = Math.min(l.baja, y - cuerpo * 0.3);
        l.x0 = Math.min(l.x0, x0);
        l.x1 = Math.max(l.x1, x1);
      } else lineas.push({ y, sube: y + cuerpo * 0.95, baja: y - cuerpo * 0.3, x0, x1 });
    }
    lineas.sort((a, b) => b.y - a.y);
    out.set(
      n,
      lineas.map((l) => ({ arriba: (alto - l.sube) * escala, abajo: (alto - l.baja) * escala, izquierda: (l.x0 - 8) * escala, derecha: (l.x1 + 8) * escala })),
    );
  }
  return out;
}

/** Filas según la tabla dibujada: entre cada dos líneas horizontales que cruzan las columnas. */
function franjasDeRejilla(img: Imagen, o: OpcionesOcr, escala: number, alto: number): Franja[] {
  const x0 = Math.round(o.columnas[0]!.x0 * escala);
  const x1 = Math.round(o.columnas.at(-1)!.x1 * escala);
  const [ya, yb] = [Math.round((alto - o.banda[1]) * escala), Math.round((alto - o.banda[0]) * escala)];
  const reglas: number[] = [];
  for (let y = Math.max(0, ya); y < Math.min(img.alto, yb); y++) {
    let oscuros = 0;
    for (let x = x0; x < x1; x++) if (img.px[y * img.ancho + x]! < 128) oscuros++;
    if (oscuros > (x1 - x0) * 0.9) {
      if (reglas.length && y - reglas.at(-1)! <= 2) reglas[reglas.length - 1] = y; // la misma línea, más gruesa
      else reglas.push(y);
    }
  }
  const out: Franja[] = [];
  for (let i = 1; i < reglas.length; i++) if (reglas[i]! - reglas[i - 1]! > escala * 4) out.push({ arriba: reglas[i - 1]! + 3, abajo: reglas[i]! - 2 });
  return out;
}

async function modelo(): Promise<string> {
  const dir = join(DATA, "tessdata");
  const ruta = join(dir, "spa.traineddata");
  if (!(await Bun.file(ruta).exists())) {
    await mkdir(dir, { recursive: true });
    await Bun.write(ruta, await fetchBytes(MODELO));
  }
  return dir;
}

/** Página en escala de grises (PGM de pdftoppm por la salida estándar). */
async function renderizar(pdf: string, pagina: number, dpi: number): Promise<Imagen> {
  const r = await Bun.$`pdftoppm -f ${pagina} -l ${pagina} -r ${dpi} -gray ${pdf}`.quiet();
  const b = new Uint8Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.byteLength);
  // cabecera "P5\n<ancho> <alto>\n255\n"
  let i = 0;
  const campos: string[] = [];
  while (campos.length < 4) {
    while (b[i] === 0x20 || b[i] === 0x0a) i++;
    let s = "";
    while (b[i] !== 0x20 && b[i] !== 0x0a) s += String.fromCharCode(b[i++]!);
    campos.push(s);
  }
  i++;
  if (campos[0] !== "P5") throw new Error(`pdftoppm: se esperaba PGM y llegó "${campos[0]}"`);
  return { ancho: Number(campos[1]), alto: Number(campos[2]), px: b.subarray(i) };
}

/** Recorte en PGM, con margen blanco alrededor (tesseract lee mejor). */
function recorte(img: Imagen, x0: number, y0: number, x1: number, y1: number): Uint8Array {
  const [a, b] = [Math.max(0, Math.floor(x0)), Math.min(img.ancho, Math.ceil(x1))];
  const [c, d] = [Math.max(0, Math.floor(y0)), Math.min(img.alto, Math.ceil(y1))];
  const [w, h, margen] = [b - a, d - c, 20];
  const W = w + 2 * margen;
  const cabecera = new TextEncoder().encode(`P5\n${W} ${h + 2 * margen}\n255\n`);
  const out = new Uint8Array(cabecera.length + W * (h + 2 * margen)).fill(255);
  out.set(cabecera);
  for (let y = 0; y < h; y++) out.set(img.px.subarray((c + y) * img.ancho + a, (c + y) * img.ancho + b), cabecera.length + (y + margen) * W + margen);
  return out;
}

/** Lee una lista de recortes con una sola llamada a tesseract; devuelve el texto de cada uno. */
async function leer(tmp: string, nombre: string, recortes: Uint8Array[], tessdata: string, psm: number, permitidos?: string): Promise<string[]> {
  if (!recortes.length) return [];
  const rutas = await Promise.all(
    recortes.map(async (r, i) => {
      const ruta = join(tmp, `${nombre}-${i}.pgm`);
      await Bun.write(ruta, r);
      return ruta;
    }),
  );
  const lista = join(tmp, `${nombre}.txt`);
  await Bun.write(lista, rutas.join("\n") + "\n");
  const extra = permitidos ? ["-c", `tessedit_char_whitelist=${permitidos}`] : [];
  // TSV: cada palabra dice de qué imagen es ("page_num", desde 1); una imagen sin texto no da ninguna
  const tsv = await Bun.$`tesseract ${lista} stdout --tessdata-dir ${tessdata} -l spa --psm ${psm} -c tessedit_create_tsv=1 ${extra}`.quiet().text();
  const palabras = recortes.map(() => [] as string[]);
  for (const l of tsv.split("\n").slice(1)) {
    const c = l.split("\t");
    if (c[0] !== "5" || !c[11]?.trim()) continue; // nivel 5 = palabra
    const i = Number(c[1]) - 1;
    if (!palabras[i]) throw new Error(`OCR ${nombre}: resultado para el recorte ${i + 1} de ${recortes.length}`);
    palabras[i].push(c[11].trim());
  }
  return palabras.map((p) => p.join(" "));
}

/** Texto de cada celda de cada fila (ver el comentario del fichero). */
export async function ocrFilas(buf: ArrayBuffer, o: OpcionesOcr): Promise<FilaOcr[]> {
  const dpi = o.dpi ?? 400;
  const escala = dpi / 72;
  const version = (await Bun.$`tesseract --version`.quiet().text()).split("\n")[0];
  const clave = sha256(`${sha256(buf)}|${JSON.stringify({ ...o, dpi })}|${version}|${MODELO}|${VERSION}`).slice(0, 16);
  const cache = Bun.file(join(DATA, "cache", `ocr-${clave}.json`));
  if (await cache.exists()) return (await cache.json()) as FilaOcr[];

  const tessdata = await modelo();
  const delPdf = o.filas === "pdf" ? await franjasDelPdf(buf, o, escala) : null;
  const tmp = await mkdtemp(join(tmpdir(), "ocr-"));
  try {
    const pdf = join(tmp, "doc.pdf");
    await Bun.write(pdf, buf);
    const out: FilaOcr[] = [];
    for (const n of o.paginas) {
      const img = await renderizar(pdf, n, dpi);
      const franjas = delPdf ? delPdf.get(n)! : franjasDeRejilla(img, o, escala, img.alto / escala);
      // una celda de rejilla puede tener el texto en dos líneas: psm 6 (bloque) en vez de 7 (una línea)
      const psm = o.filas === "rejilla" ? 6 : 7;
      const columnas = await Promise.all(
        o.columnas.map((col, k) =>
          leer(
            tmp,
            `p${n}-c${k}`,
            franjas.map((f) => recorte(img, Math.max(col.x0 * escala, f.izquierda ?? 0), f.arriba, Math.min(col.x1 * escala, f.derecha ?? Infinity), f.abajo)),
            tessdata,
            psm,
            col.permitidos,
          ),
        ),
      );
      franjas.forEach((f, i) =>
        out.push({ pagina: n, y: Math.round((img.alto - f.arriba) / escala * 10) / 10, celdas: columnas.map((c) => c[i]!) }),
      );
    }
    await Bun.write(cache, JSON.stringify(out));
    return out;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

export interface OpcionesPagina {
  paginas: number[];
  /** zona a leer, en puntos del PDF (y desde abajo); por defecto la página entera */
  zona?: { x0: number; x1: number; y0: number; y1: number };
  /** modo de segmentación de tesseract: 4 (columna de líneas) para tablas, 6 (bloque) para texto */
  psm?: number;
  dpi?: number;
}

/**
 * Texto de páginas enteras (o de una zona de cada una), con una sola pasada de tesseract por página. Sirve
 * de segunda lectura, independiente de `ocrFilas`, para contrastar, y para anexos que son una imagen.
 */
export async function ocrPaginas(buf: ArrayBuffer, o: OpcionesPagina): Promise<string[]> {
  const dpi = o.dpi ?? 300;
  const escala = dpi / 72;
  const version = (await Bun.$`tesseract --version`.quiet().text()).split("\n")[0];
  const clave = sha256(`paginas|${sha256(buf)}|${JSON.stringify({ ...o, dpi })}|${version}|${MODELO}|${VERSION}`).slice(0, 16);
  const cache = Bun.file(join(DATA, "cache", `ocr-${clave}.json`));
  if (await cache.exists()) return (await cache.json()) as string[];

  const tessdata = await modelo();
  const tmp = await mkdtemp(join(tmpdir(), "ocr-"));
  // alto de cada página en puntos, para pasar la zona (y desde abajo) a píxeles (y desde arriba)
  const doc = await getDocumentProxy(new Uint8Array(buf.slice(0)), { verbosity: 0 });
  try {
    const pdf = join(tmp, "doc.pdf");
    await Bun.write(pdf, buf);
    const out: string[] = [];
    for (const n of o.paginas) {
      // en color (PNG): para la página entera tesseract lee mejor que con el gris de `renderizar`
      const alto = ((await doc.getPage(n)).view as number[])[3]!;
      const z = o.zona;
      const zona = z ? ["-x", Math.round(z.x0 * escala), "-y", Math.round((alto - z.y1) * escala), "-W", Math.round((z.x1 - z.x0) * escala), "-H", Math.round((z.y1 - z.y0) * escala)].map(String) : [];
      const raiz = join(tmp, `p${n}`);
      await Bun.$`pdftoppm -f ${n} -l ${n} -r ${dpi} -png -singlefile ${zona} ${pdf} ${raiz}`.quiet();
      out.push(await Bun.$`tesseract ${raiz}.png stdout --tessdata-dir ${tessdata} -l spa --psm ${o.psm ?? 6}`.quiet().text());
    }
    await Bun.write(cache, JSON.stringify(out));
    return out;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
