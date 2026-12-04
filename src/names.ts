// Normalización de nombres de municipio.

// El INE pospone el artículo: "Coruña, A", "Palmas de Gran Canaria, Las", "Alqueria d'Asnar, l'".
const ARTICULOS = new Set([
  "el", "la", "los", "las", // castellano
  "a", "o", "as", "os", // gallego
  "l'", "els", "les", "es", "sa", "ses", "s'", "lo", // catalán / balear / aranés
  "al", // árabe (p.ej. ninguno hoy, pero inocuo)
]);

function fixArticle(part: string): string {
  const m = part.match(/^(.*),\s*([^,]+)$/);
  if (!m) return part;
  const [, base, art] = m as unknown as [string, string, string];
  if (!ARTICULOS.has(art.toLowerCase())) return part;
  return art.endsWith("'") ? `${art}${base}` : `${art} ${base}`;
}

/** "Coruña, A" → "A Coruña". Respeta los nombres bilingües separados por "/". */
export function nombreLegible(oficial: string): string {
  return oficial
    .split("/")
    .map((p) => fixArticle(p.trim()))
    .join("/");
}

/**
 * Clave de matching: minúsculas, sin tildes ni puntuación. OJO: la ñ se queda en n ("Píñar" → "pinar"):
 * NFD separa la virgulilla y se borra con las demás tildes, así que la `ñ` de la última clase nunca llega a
 * aparecer. Se guarda así en `municipios.nombre_norm` y lo usa `calendario`; no cambiarlo sin migrar ese
 * campo. Para emparejar nombres de boletines (donde Píñar ≠ Pinar importa) está `clave()` en
 * src/sources/locales/comun.ts, que sí distingue la ñ.
 */
export function normalizar(nombre: string): string {
  return nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
