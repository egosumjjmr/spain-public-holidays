import { expect, test } from "bun:test";
import { canonico, textoDe } from "./texto.ts";

test("extraer el texto de un PDF no vacía el buffer (se usa después para el sha256 de la fuente)", async () => {
  // PDF mínimo válido con el texto "Hola"
  const pdf = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 35>>stream
BT /F1 12 Tf 20 100 Td (Hola) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF`;
  const buf = new TextEncoder().encode(pdf).buffer as ArrayBuffer;
  const antes = buf.byteLength;
  expect(canonico(await textoDe(buf, "pdf"))).toContain("hola");
  expect(buf.byteLength).toBe(antes);
});
