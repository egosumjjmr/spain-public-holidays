// Registro de las fuentes consultadas. Todo importador registra la fuente antes de insertar datos.
import type { Database } from "bun:sqlite";

export interface Fuente {
  id: string;
  organismo: string;
  publicacion?: string;
  titulo: string;
  fechaPublicacion?: string; // YYYY-MM-DD
  url: string;
  urlDatos: string;
  oficial: boolean;
}

export function sha256(contenido: ArrayBuffer | string): string {
  return new Bun.CryptoHasher("sha256").update(contenido).digest("hex");
}

/** Registra (o actualiza) una fuente con la huella del contenido que se ha procesado. */
export function registrarFuente(db: Database, f: Fuente, contenido: ArrayBuffer | string): string {
  db.prepare(
    `INSERT INTO fuentes (id, organismo, publicacion, titulo, fecha_publicacion, url, url_datos, oficial, consultado_at, sha256)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)
     ON CONFLICT(id) DO UPDATE SET
       organismo = excluded.organismo, publicacion = excluded.publicacion, titulo = excluded.titulo,
       fecha_publicacion = excluded.fecha_publicacion, url = excluded.url, url_datos = excluded.url_datos,
       oficial = excluded.oficial, consultado_at = excluded.consultado_at, sha256 = excluded.sha256`,
  ).run(f.id, f.organismo, f.publicacion ?? null, f.titulo, f.fechaPublicacion ?? null, f.url, f.urlDatos, f.oficial ? 1 : 0, sha256(contenido));
  return f.id;
}
