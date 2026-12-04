// Extracción de texto de documentos oficiales (HTML, XML o PDF) para verificar citas.
import * as cheerio from "cheerio";
import { extractText, getDocumentProxy } from "unpdf";

export type Formato = "html" | "xml" | "pdf" | "csv" | "txt" | "json";

export async function textoDe(buf: ArrayBuffer, formato: Formato): Promise<string> {
  if (formato === "pdf") {
    // Copia: pdf.js se queda con el buffer que recibe (lo "desconecta"), y el original se usa después
    // para calcular el sha256 de la fuente. Sin copia, la huella registrada sería la de un fichero vacío.
    const pdf = await getDocumentProxy(new Uint8Array(buf.slice(0)), { verbosity: 0 }); // sin avisos de fuentes
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  }
  const raw = new TextDecoder(detectarCharset(buf) as ConstructorParameters<typeof TextDecoder>[0]).decode(buf);
  if (formato === "csv" || formato === "txt" || formato === "json") return raw;
  // Espacio antes de cada etiqueta: si no, las celdas de una tabla salen pegadas ("Pamplona30 de noviembre").
  const $ = cheerio.load(raw.replace(/</g, " <"), { xml: formato === "xml" });
  $("script, style").remove();
  return $.root().text();
}

function detectarCharset(buf: ArrayBuffer): string {
  const head = new TextDecoder("latin1").decode(buf.slice(0, 2048));
  const m = head.match(/charset=["']?([\w-]+)/i) ?? head.match(/encoding=["']([\w-]+)/i);
  return m?.[1]?.toLowerCase() ?? "utf-8";
}

/** Forma canónica para comparar citas: sin tildes, minúsculas, sin puntuación ni saltos de línea. */
export function canonico(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñç]+/g, " ")
    .trim();
}
