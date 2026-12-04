# spain-public-holidays

Scraper de municipios de España (INE) y sus festividades (BOE + boletines autonómicos). Ver README.md para fuentes y roadmap.

## Convenciones
- Rellenar de mayor a menor nivel (territorio → nacional → autonómico → insular → local → entidad local).
- Todo dato importado apunta a una fila de `fuentes` (registrada con `registrarFuente`). Si la fuente cita otra norma, va en `festivos.cita`. Las fuentes de terceros llevan `oficial = 0` y no pueden determinar festivos.
- Clave de municipio: código INE de 5 dígitos (`ine_code`, TEXT con ceros a la izquierda). Nunca IDs inventados.
- El INE es la fuente de verdad de qué municipios existen; otras fuentes solo enriquecen por `ine_code`.
- Cada fuente va en `src/sources/` y expone `parseX` (puro, testeado con fixture en `test/fixtures/`) + `importX(db)`. Los textos del BOE traen espacios duros (U+00A0): normalizar `\s+` antes de aplicar regex.
- Toda descarga pasa por `src/http.ts` (caché en `data/cache/`, 1 req/s, User-Agent identificable). No saltarse la caché en bucles.
- Los parsers validan estructura y lanzan error si el formato cambia — preferible a importar datos erróneos en silencio.
- Fiestas locales: un lector por boletín en `src/sources/locales/`, dado de alta en `registro.ts` (de ahí salen `todo`, el comando y la ayuda de la CLI). Usar las piezas de `comun.ts` (`emparejador`, fechas, `capitalizar`, `insertarLocales`) y, para relaciones por provincia, `provincial.ts`. Las correcciones hechas a mano (erratas, alias, filas a omitir) van en una `TablaRevisada`, que falla si alguna deja de aparecer en el boletín.
- PDF sin texto legible (fuentes sin ToUnicode, anexos escaneados): `src/ocr.ts` (`ocrFilas` por filas/celdas según el PDF, `ocrPaginas` como segunda lectura para contrastar). Al cambiar cómo recorta o lee, subir `VERSION` en ese fichero (la caché del OCR no depende del código). Nunca corregir una lectura sin mirar la imagen.
- Servidores que no envían su certificado intermedio (`www.ine.es`, algunos ayuntamientos): añadir el intermedio a `certs/` y el host a `INTERMEDIOS` en `src/http.ts`. No desactivar la verificación TLS.
- Publicación: repo público `egosumjjmr/spain-public-holidays`. Commit y push solo cuando el usuario lo pida, a nombre de `egosumjjmr` (config local) y sin trailer de co-autoría. Antes de cada commit con datos nuevos, `bun run cli exportar 2027` para regenerar `datos/2027/`. Cada versión: entrada en `CHANGELOG.md`, etiqueta `vX.Y` y release en GitHub con los tres ficheros de `datos/<año>/` adjuntos.

Default to using Bun instead of Node.js.

- Use `bun <file>` instead of `node <file>` or `ts-node <file>`
- Use `bun test` instead of `jest` or `vitest`
- Use `bun check` instead of `tsc --noEmit`
- Use `bun build <file.html|file.ts|file.css>` instead of `webpack` or `esbuild`
- Use `bun install` instead of `npm install` or `yarn install` or `pnpm install`
- Use `bun run <script>` instead of `npm run <script>` or `yarn run <script>` or `pnpm run <script>`
- Use `bunx <package> <command>` instead of `npx <package> <command>`
- Bun automatically loads .env, so don't use dotenv.

## APIs

- `Bun.serve()` supports WebSockets, HTTPS, and routes. Don't use `express`.
- `bun:sqlite` for SQLite. Don't use `better-sqlite3`.
- `Bun.redis` for Redis. Don't use `ioredis`.
- `Bun.sql` for Postgres. Don't use `pg` or `postgres.js`.
- `WebSocket` is built-in. Don't use `ws`.
- Prefer `Bun.file` over `node:fs`'s readFile/writeFile
- Bun.$`ls` instead of execa.

## Testing

Use `bun test` to run tests.

```ts#index.test.ts
import { test, expect } from "bun:test";

test("hello world", () => {
  expect(1).toBe(1);
});
```

## Type checking

Use `bun check` to type check the project. It reads `tsconfig.json` and reports the same errors as `tsc`.

- `bun check src/index.ts` checks one file and what it imports
- `bun --check src/index.ts`, `bun test --check` and `bun build --check` type check first, and do nothing else if there is an error

## Frontend

Use HTML imports with `Bun.serve()`. Don't use `vite`. HTML imports fully support React, CSS, Tailwind.

Server:

```ts#index.ts
import index from "./index.html"

Bun.serve({
  routes: {
    "/": index,
    "/api/users/:id": {
      GET: (req) => {
        return new Response(JSON.stringify({ id: req.params.id }));
      },
    },
  },
  // optional websocket support
  websocket: {
    open: (ws) => {
      ws.send("Hello, world!");
    },
    message: (ws, message) => {
      ws.send(message);
    },
    close: (ws) => {
      // handle close
    }
  },
  development: {
    hmr: true,
    console: true,
  }
})
```

HTML files can import .tsx, .jsx or .js files directly and Bun's bundler will transpile & bundle automatically. `<link>` tags can point to stylesheets and Bun's CSS bundler will bundle.

```html#index.html
<html>
  <body>
    <h1>Hello, world!</h1>
    <script type="module" src="./frontend.tsx"></script>
  </body>
</html>
```

With the following `frontend.tsx`:

```tsx#frontend.tsx
import React from "react";
import { createRoot } from "react-dom/client";

// import .css files directly and it works
import './index.css';

const root = createRoot(document.body);

export default function Frontend() {
  return <h1>Hello, world!</h1>;
}

root.render(<Frontend />);
```

Then, run index.ts

```sh
bun --hot ./index.ts
```

For more information, read the Bun API docs in `node_modules/bun-types/docs/**.mdx`.
