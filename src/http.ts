// Descargas educadas: caché en disco, User-Agent identificable y pausa entre peticiones.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { rootCertificates } from "node:tls";

const CACHE_DIR = join(import.meta.dir, "..", "data", "cache");
const USER_AGENT = "spain-public-holidays/0.1 (open-data research scraper)";
const MIN_DELAY_MS = 1000;

let lastRequest = 0;

export class HttpError extends Error {
  constructor(public url: string, public status: number, statusText: string) {
    super(`GET ${url} → ${status} ${statusText}`);
  }
}

// Algunos servidores públicos no envían su certificado intermedio. Para esos hosts añadimos el
// intermedio (en certs/, descargado de la URL "CA Issuers" del propio certificado) a las raíces de
// Mozilla; la cadena se sigue validando contra una raíz de confianza, no se desactiva ninguna comprobación.
const FNMT = ["fnmt-ac-componentes-informaticos.pem", "fnmt-ac-servidores-seguros-tipo2-g2r.pem", "fnmt-ac-raiz-servidores-seguros-g2r-cruzado.pem"];
const INTERMEDIOS: Record<string, string[]> = {
  // FNMT "AC Componentes Informáticos"
  "www.ine.es": FNMT,
  "ine.es": FNMT,
  // FNMT "AC Servidores Seguros Tipo2 G2R" (http://www.cert.fnmt.es/certs/ACSS2G2R.crt) y la G2R en su
  // versión firmada por "AC RAIZ FNMT-RCM" (la que envía el propio servidor)
  "www.ayto-alcaladehenares.es": FNMT,
  // "GlobalSign GCC R46 AlphaSSL CA 2025" (http://secure.globalsign.com/cacert/gsgccr46alphasslca2025.crt)
  "torrelodones.es": ["globalsign-gcc-r46-alphassl-ca-2025.pem"],
  // "Sectigo Public Server Authentication CA DV R36" (http://crt.sectigo.com/SectigoPublicServerAuthenticationCADVR36.crt)
  "www.esplugues.cat": ["sectigo-public-server-authentication-ca-dv-r36.pem"],
};
const cas = new Map<string, string[]>();

async function tlsFor(url: string) {
  const ficheros = INTERMEDIOS[new URL(url).hostname];
  if (!ficheros) return undefined;
  const clave = ficheros.join();
  if (!cas.has(clave)) cas.set(clave, [...rootCertificates, ...(await Promise.all(ficheros.map((f) => Bun.file(join(import.meta.dir, "..", "certs", f)).text())))]);
  return { ca: cas.get(clave)! };
}

export interface FetchOptions {
  /** Ignora la caché y vuelve a descargar */
  refresh?: boolean;
  /** Cabecera Accept (p.ej. APIs que negocian JSON/XML) */
  accept?: string;
  /** Tipo de contenido esperado: si llega otra cosa (p.ej. una página captcha), error y no se cachea */
  esperado?: "pdf";
}

async function cachePath(url: string): Promise<string> {
  await mkdir(CACHE_DIR, { recursive: true });
  const hash = new Bun.CryptoHasher("sha256").update(url).digest("hex").slice(0, 16);
  const ext = new URL(url).pathname.match(/\.(\w{2,5})$/)?.[1] ?? "bin";
  return join(CACHE_DIR, `${hash}.${ext}`);
}

export async function fetchBytes(url: string, opts: FetchOptions = {}): Promise<ArrayBuffer> {
  const path = await cachePath(url);
  const cached = Bun.file(path);
  if (!opts.refresh && (await cached.exists())) {
    const buf = await cached.arrayBuffer();
    if (!opts.esperado || esDelTipo(buf, opts.esperado)) return buf;
  }

  const wait = lastRequest + MIN_DELAY_MS - Date.now();
  if (wait > 0) await Bun.sleep(wait);
  lastRequest = Date.now();

  let buf: ArrayBuffer;
  try {
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, ...(opts.accept ? { Accept: opts.accept } : {}) }, tls: await tlsFor(url) });
    if (!res.ok) throw new HttpError(url, res.status, res.statusText);
    buf = await res.arrayBuffer();
  } catch (e) {
    // Algunos servidores públicos solo ofrecen cifrados antiguos (p.ej. DHE-RSA-AES256-SHA en el BOP
    // de Burgos) que la pila TLS de Bun no soporta. curl (con la pila del sistema) sí, y sigue
    // verificando el certificado: no se desactiva ninguna comprobación.
    if ((e as { code?: string }).code !== "EPROTO") throw e;
    buf = await fetchConCurl(url, opts);
  }
  if (opts.esperado && !esDelTipo(buf, opts.esperado)) {
    const inicio = new TextDecoder("latin1").decode(buf.slice(0, 200)).replace(/\s+/g, " ");
    throw new Error(`GET ${url}: se esperaba ${opts.esperado} y llegó otra cosa (¿captcha/bloqueo?): "${inicio.slice(0, 120)}…"`);
  }
  await Bun.write(path, buf);
  return buf;
}

export async function fetchText(url: string, opts: FetchOptions = {}): Promise<string> {
  return new TextDecoder("utf-8").decode(await fetchBytes(url, opts));
}

function esDelTipo(buf: ArrayBuffer, tipo: "pdf"): boolean {
  return tipo === "pdf" && new TextDecoder("latin1").decode(buf.slice(0, 1024)).includes("%PDF-");
}

async function fetchConCurl(url: string, opts: FetchOptions): Promise<ArrayBuffer> {
  const args = ["curl", "--silent", "--show-error", "--location", "--fail", "--max-time", "120", "-A", USER_AGENT];
  if (opts.accept) args.push("-H", `Accept: ${opts.accept}`);
  args.push("--", url);
  const p = Bun.spawn(args, { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).arrayBuffer(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0) throw new Error(`curl ${url} → código ${code}: ${err.trim()}`);
  return out;
}
