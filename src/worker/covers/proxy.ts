import { coverTarget, type CoverSource } from "../../shared/coverShape";
import { USER_AGENT } from "../userAgent";

// The cover route: fetches only cover-shaped URLs from their fixed hosts, through an edge cache, and only ever
// answers with an image, a missing-cover 404, or an error. No upstream header, body or URL reaches the reply or the log.

export const COVER_USER_AGENT = USER_AGENT;

export type CoverCache = { match(key: Request): Promise<Response | undefined>; put(key: Request, res: Response): Promise<void> };
export type CoverProxyDeps = {
  fetch: typeof fetch;
  cache: CoverCache;
  timeoutMs?: number; // the whole redirect chain and the body read; default 8000
  log?: (line: string) => void; // default console.log
};

const MAX_BYTES = 2 * 1024 * 1024; // an image must be under this, so exactly 2 MB is refused
const MAX_HOPS = 3;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const IMAGE_CACHE: Record<CoverSource, string> = { ol: "public, max-age=31536000, immutable", gb: "public, max-age=86400" };
const MISSING_CACHE = "public, max-age=86400";
const NO_STORE = "no-store";

// The hosts a redirect from each source may lead to. `hostname` is already lowercased and has no port.
const HOSTS: Record<CoverSource, (hostname: string) => boolean> = {
  ol: (h) => h === "covers.openlibrary.org" || h === "archive.org" || h.endsWith(".archive.org"),
  gb: (h) => h === "books.google.com",
};

type Answer = { class: "image"; type: string; body: Uint8Array } | { class: "missing" | "error" };
type Outcome = Answer & { status: number; hops: number };

// Every reply carries exactly these headers and nothing else.
function reply(status: number, cacheControl: string, image?: { type: string; body: Uint8Array }): Response {
  const headers = new Headers({
    "Cache-Control": cacheControl,
    "Content-Length": String(image?.body.byteLength ?? 0),
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'",
  });
  if (image) headers.set("Content-Type", image.type);
  return new Response(image?.body ?? null, { status, headers });
}

function forMethod(request: Request, res: Response): Response {
  if (request.method !== "HEAD") return res;
  void res.body?.cancel().catch(() => {});
  return new Response(null, { status: res.status, headers: res.headers });
}

function discard(res: Response): void {
  void res.body?.cancel().catch(() => {});
}

function nextHop(source: CoverSource, current: URL, location: string | null): URL | null {
  if (location === null) return null;
  let next: URL;
  try {
    next = new URL(location, current);
  } catch {
    return null;
  }
  if (next.protocol !== "https:" || next.username || next.password || next.port) return null;
  return HOSTS[source](next.hostname) ? next : null;
}

function imageType(contentType: string | null): string | null {
  const type = contentType?.split(";")[0]!.trim().toLowerCase() ?? "";
  return IMAGE_TYPES.has(type) ? type : null;
}

// The upstream max-age in seconds, or Infinity when it sends none.
function maxAge(cacheControl: string | null): number {
  const m = /(?:^|[,\s])max-age=(\d+)/i.exec(cacheControl ?? "");
  return m ? Number(m[1]) : Infinity;
}

// Reads a body under MAX_BYTES, counting as it goes; at the limit it cancels the stream and answers null.
// The cancel is not awaited, so a stream whose cancel never settles cannot outlast the timeout.
async function readCapped(body: ReadableStream<Uint8Array> | null, timedOut: Promise<never>): Promise<Uint8Array | null> {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), timedOut]);
      if (done) break;
      size += value.byteLength;
      if (size >= MAX_BYTES) {
        void reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value);
    }
  } catch (err) {
    void reader.cancel().catch(() => {});
    throw err;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}

async function classify(source: CoverSource, res: Response, timedOut: Promise<never>): Promise<Answer> {
  if (source === "ol" && res.status === 404) {
    discard(res);
    return { class: "missing" };
  }
  const type = imageType(res.headers.get("content-type"));
  // Content-Length is only an early reject; the counting read below is what holds the limit.
  if (res.status !== 200 || type === null || Number(res.headers.get("content-length")) >= MAX_BYTES) {
    discard(res);
    return { class: "error" };
  }
  const body = await readCapped(res.body, timedOut);
  if (body === null || body.byteLength === 0) return { class: "error" };
  // Google answers an unknown id with a real image, its "image not available" picture, kept only seconds.
  if (source === "gb" && maxAge(res.headers.get("cache-control")) < 3600) return { class: "missing" };
  return { class: "image", type, body };
}

// Follows the cover host's redirects by hand, under one timeout that also covers reading the body.
async function fetchCover(
  target: { source: CoverSource; upstream: string },
  fetch: typeof globalThis.fetch,
  timeoutMs: number,
): Promise<Outcome> {
  const signal = AbortSignal.timeout(timeoutMs);
  // Raced against every await, so an upstream or a body that ignores the signal still can't outlast it.
  const timedOut = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
  timedOut.catch(() => {});
  let url = new URL(target.upstream);
  let status = 0; // 0 until an upstream answers at all
  let hops = 0;
  try {
    for (;;) {
      const res = await Promise.race([fetch(url.href, { redirect: "manual", headers: { "User-Agent": COVER_USER_AGENT }, signal }), timedOut]);
      status = res.status;
      if (!REDIRECTS.has(res.status)) return { ...(await classify(target.source, res, timedOut)), status, hops };
      discard(res);
      const next = hops < MAX_HOPS ? nextHop(target.source, url, res.headers.get("location")) : null;
      if (next === null) return { class: "error", status, hops };
      url = next;
      hops++;
    }
  } catch {
    // A network error or the timeout. Its message can carry the URL, so it is not logged.
    return { class: "error", status, hops };
  }
}

export function createCoverProxy(deps: CoverProxyDeps): { handle(request: Request, waitUntil: (p: Promise<unknown>) => void): Promise<Response> } {
  const timeoutMs = deps.timeoutMs ?? 8000;
  const log = deps.log ?? ((line: string) => console.log(line));
  return {
    async handle(request, waitUntil) {
      if (request.method !== "GET" && request.method !== "HEAD") return reply(405, NO_STORE);
      const site = request.headers.get("sec-fetch-site");
      if (site === "cross-site" || site === "same-site") return reply(403, NO_STORE);
      const { pathname, search } = new URL(request.url);
      const target = coverTarget(pathname, search);
      if (target === null) return reply(404, NO_STORE);

      // The canonical route on our own origin, as a GET: the cache accepts only GET keys, so a HEAD shares the entry.
      const key = new Request(new URL(target.route, request.url), { method: "GET" });
      const hit = await deps.cache.match(key);
      if (hit) return forMethod(request, hit);

      const outcome = await fetchCover(target, deps.fetch, timeoutMs);
      log(JSON.stringify({ cover: target.source, class: outcome.class, status: outcome.status, hops: outcome.hops }));
      const res =
        outcome.class === "image"
          ? reply(200, IMAGE_CACHE[target.source], outcome)
          : outcome.class === "missing"
            ? reply(404, MISSING_CACHE)
            : reply(502, NO_STORE);
      // The reply is the stored response; the edge cache keeps it as long as its Cache-Control says.
      if (outcome.class !== "error") {
        // A refused put only means the next request fetches again.
        waitUntil(deps.cache.put(key, res.clone()).catch(() => log(JSON.stringify({ cover: target.source, cache: "put failed" }))));
      }
      return forMethod(request, res);
    },
  };
}
