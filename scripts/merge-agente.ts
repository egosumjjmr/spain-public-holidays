// Añade al fichero curado el resultado de una investigación (formato: {documentos, capitales}).
// Uso: bun scripts/merge-agente.ts <informe.json> [provincia→capital ya resuelta por nombre]
// Cada capital se resuelve a su código INE con el catálogo CAPITALES + el nombre del INE.
import { Database } from "bun:sqlite";
import { CAPITALES } from "../src/catalog.ts";
import { DB_PATH } from "../src/db.ts";
import { normalizar } from "../src/names.ts";
import { CURATED_PATH, type Curado } from "../src/sources/locales-curadas.ts";

const informe = await Bun.file(Bun.argv[2]!).json();
const curado = (await Bun.file(CURATED_PATH).json()) as Curado;
const db = new Database(DB_PATH, { readonly: true });

const capitales = Object.values(CAPITALES).map((ine) => ({
  ine,
  ...db.query<{ nombre: string }, [string]>("SELECT nombre FROM municipios WHERE ine_code = ?").get(ine)!,
}));
const resolver = (nombre: string) => {
  // Compara cada parte de los nombres bilingües ("Alicante/Alacant" ↔ "Alacant/Alicante").
  const partes = (s: string) => [normalizar(s), ...s.split("/").map(normalizar)];
  const buscadas = new Set(partes(nombre));
  const hits = capitales.filter((c) => partes(c.nombre).some((p) => buscadas.has(p)));
  if (hits.length !== 1) throw new Error(`Capital no resuelta: ${nombre} (${hits.length})`);
  return hits[0]!;
};

for (const d of informe.documentos) {
  const { year, cubre, lista_todos_los_municipios, ...doc } = d;
  curado.documentos = curado.documentos.filter((x) => x.id !== doc.id);
  curado.documentos.push(doc);
}
for (const c of informe.capitales) {
  const cap = resolver(c.municipio);
  curado.festivos = curado.festivos.filter((f) => !(f.ine_code === cap.ine && f.fecha.startsWith(String(c.year))));
  for (const f of c.festivos) {
    curado.festivos.push({
      ine_code: cap.ine,
      municipio: cap.nombre,
      fecha: f.fecha,
      nombre: f.nombre || "Fiesta local",
      documento: c.documento,
      cita_textual: c.cita_textual,
      ...(c.verificacion ? { verificacion: c.verificacion } : {}),
    });
  }
}
curado.documentos.sort((a, b) => a.id.localeCompare(b.id));
curado.festivos.sort((a, b) => a.ine_code.localeCompare(b.ine_code) || a.fecha.localeCompare(b.fecha));
await Bun.write(CURATED_PATH, JSON.stringify(curado, null, 2) + "\n");
console.log(`curado: ${curado.documentos.length} documentos, ${curado.festivos.length} festivos`);
