import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { COMUNIDADES, PROVINCIAS } from "./catalog.ts";

export const DB_PATH = join(import.meta.dir, "..", "data", "spain.db");

const SCHEMA = `
-- Cada documento o conjunto de datos consultado. Todo dato importado apunta a una fila de aquí.
CREATE TABLE IF NOT EXISTS fuentes (
  id                TEXT PRIMARY KEY,         -- p.ej. 'BOE-A-2025-21667', 'INE-codmun-2026'
  organismo         TEXT NOT NULL,            -- p.ej. 'Ministerio de Trabajo y Economía Social'
  publicacion       TEXT,                     -- boletín o portal: 'Boletín Oficial del Estado'
  titulo            TEXT NOT NULL,
  fecha_publicacion TEXT,                     -- YYYY-MM-DD
  url               TEXT NOT NULL,            -- página legible por una persona
  url_datos         TEXT NOT NULL,            -- lo que se ha descargado y procesado
  oficial           INTEGER NOT NULL CHECK (oficial IN (0, 1)), -- 0 = dataset de terceros
  consultado_at     TEXT NOT NULL,            -- cuándo se descargó
  sha256            TEXT NOT NULL             -- huella del contenido descargado
);

CREATE TABLE IF NOT EXISTS comunidades (
  code   TEXT PRIMARY KEY,
  nombre TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS provincias (
  code      TEXT PRIMARY KEY,
  ccaa_code TEXT NOT NULL REFERENCES comunidades(code),
  nombre    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS municipios (
  ine_code       TEXT PRIMARY KEY,          -- CPRO + CMUN (5 dígitos)
  dc             TEXT NOT NULL,             -- dígito de control INE
  ccaa_code      TEXT NOT NULL REFERENCES comunidades(code),
  provincia_code TEXT NOT NULL REFERENCES provincias(code),
  nombre_oficial TEXT NOT NULL,             -- tal cual en el INE ("Coruña, A")
  nombre         TEXT NOT NULL,             -- legible ("A Coruña")
  nombre_norm    TEXT NOT NULL,             -- sin tildes/minúsculas, para hacer matching
  fuente         TEXT NOT NULL REFERENCES fuentes(id),
  -- Enriquecimiento no oficial (softlinegeodb, INE/CNIG 2023). NULL si el municipio es posterior.
  latitud        REAL,
  longitud       REAL,
  poblacion      INTEGER,
  superficie_ha  REAL,
  altitud        INTEGER,
  geo_fuente     TEXT REFERENCES fuentes(id)
);
CREATE INDEX IF NOT EXISTS idx_municipios_norm ON municipios(nombre_norm);

-- Ámbitos supramunicipales con festivos propios: islas, comarcas/territorios.
CREATE TABLE IF NOT EXISTS ambitos (
  code      TEXT PRIMARY KEY,               -- 'nuts3:ES709' (Tenerife), 'comarca-cat:39' (Aran)
  tipo      TEXT NOT NULL CHECK (tipo IN ('isla', 'comarca')),
  nombre    TEXT NOT NULL,
  ccaa_code TEXT NOT NULL REFERENCES comunidades(code),
  fuente    TEXT NOT NULL REFERENCES fuentes(id)
);

CREATE TABLE IF NOT EXISTS municipio_ambitos (
  ine_code    TEXT NOT NULL REFERENCES municipios(ine_code),
  ambito_code TEXT NOT NULL REFERENCES ambitos(code),
  fuente      TEXT NOT NULL REFERENCES fuentes(id),
  PRIMARY KEY (ine_code, ambito_code)
);
CREATE INDEX IF NOT EXISTS idx_mamb_ambito ON municipio_ambitos(ambito_code);

CREATE TABLE IF NOT EXISTS codigos_postales (
  cp       TEXT NOT NULL,                   -- 5 dígitos
  ine_code TEXT NOT NULL REFERENCES municipios(ine_code),
  fuente   TEXT NOT NULL REFERENCES fuentes(id),
  PRIMARY KEY (cp, ine_code)
);
CREATE INDEX IF NOT EXISTS idx_cp_muni ON codigos_postales(ine_code);

-- Niveles de festivo (de más general a más concreto). El calendario de un municipio es:
--   nacional + autonomico de su CCAA + insular de sus ámbitos + local de su ine_code
-- y en una entidad local con fiestas propias, 'entidad_local' sustituye a 'local'.
CREATE TABLE IF NOT EXISTS festivos (
  id         INTEGER PRIMARY KEY,
  fecha      TEXT NOT NULL,                 -- YYYY-MM-DD
  year       INTEGER NOT NULL,
  nombre     TEXT NOT NULL,
  tipo       TEXT NOT NULL CHECK (tipo IN ('nacional', 'autonomico', 'insular', 'local', 'entidad_local')),
  -- Solo para 'nacional', según el BOE: (*) 'no_sustituible' / (**) 'no_sustituida'
  -- (fiesta nacional que la CCAA podía sustituir y ha mantenido).
  subtipo    TEXT CHECK (subtipo IN ('no_sustituible', 'no_sustituida')),
  ccaa_code  TEXT NOT NULL REFERENCES comunidades(code), -- los nacionales se guardan por CCAA
  ambito     TEXT REFERENCES ambitos(code), -- 'insular'
  ine_code   TEXT REFERENCES municipios(ine_code), -- 'local' y 'entidad_local'
  entidad    TEXT,                          -- 'entidad_local': nombre de la pedanía/núcleo
  sustituye  TEXT,                          -- fecha (YYYY-MM-DD) de un festivo de nivel superior que
                                            -- este anula en su ámbito (Arán 2027: 17-jun por 29-mar)
  fuente     TEXT NOT NULL REFERENCES fuentes(id), -- documento consultado
  cita       TEXT,                          -- norma original que la fuente cita, si es otra
                                            -- (p.ej. 'Decreto 115/2026, de 29 de junio (BOC de 3 de julio de 2026)')
  evidencia  TEXT,                          -- fragmento literal del documento que respalda el dato
  scraped_at TEXT NOT NULL DEFAULT (datetime('now')),
  -- Cada nivel lleva exactamente las columnas de ámbito que le corresponden.
  CHECK ((tipo = 'nacional') = (subtipo IS NOT NULL)),
  CHECK (CASE tipo
    WHEN 'nacional'      THEN ambito IS NULL AND ine_code IS NULL AND entidad IS NULL
    WHEN 'autonomico'    THEN ambito IS NULL AND ine_code IS NULL AND entidad IS NULL
    WHEN 'insular'       THEN ambito IS NOT NULL AND ine_code IS NULL AND entidad IS NULL
    WHEN 'local'         THEN ambito IS NULL AND ine_code IS NOT NULL AND entidad IS NULL
    WHEN 'entidad_local' THEN ambito IS NULL AND ine_code IS NOT NULL AND entidad IS NOT NULL
  END)
);
-- IFNULL porque en SQLite los NULL no colisionan en UNIQUE.
CREATE UNIQUE INDEX IF NOT EXISTS uq_festivos ON festivos
  (fecha, tipo, ccaa_code, IFNULL(ambito, ''), IFNULL(ine_code, ''), IFNULL(entidad, ''));
CREATE INDEX IF NOT EXISTS idx_festivos_ccaa ON festivos(ccaa_code, year);
CREATE INDEX IF NOT EXISTS idx_festivos_muni ON festivos(ine_code, year);
`;

export function openDb(path = DB_PATH): Database {
  if (path !== ":memory:") mkdirSync(join(path, ".."), { recursive: true });
  const db = new Database(path, { create: true, strict: true });
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  seedCatalog(db);
  return db;
}

function seedCatalog(db: Database) {
  const insC = db.prepare("INSERT OR REPLACE INTO comunidades (code, nombre) VALUES (?, ?)");
  db.transaction(() => {
    for (const c of COMUNIDADES) insC.run(c.code, c.nombre);
  })();
}

export function upsertProvincia(db: Database, code: string, ccaaCode: string) {
  db.prepare("INSERT OR REPLACE INTO provincias (code, ccaa_code, nombre) VALUES (?, ?, ?)").run(
    code,
    ccaaCode,
    PROVINCIAS[code] ?? code,
  );
}
