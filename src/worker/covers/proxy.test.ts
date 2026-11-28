import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { archiveImage, gbImage, gbPlaceholder, JPEG, olDirectImage, olMissing, redirect } from "./fixtures";
import { COVER_USER_AGENT, createCoverProxy, type CoverCache } from "./index";

const ORIGIN = "https://books.test";
const OL_ROUTE = `${ORIGIN}/covers/ol/b/id/12645114-M.jpg`;
const OL_UPSTREAM = "https://covers.openlibrary.org/b/id/12645114-M.jpg?default=false";
const ARCHIVE = "https://archive.org/download/m_covers_0012/m_covers_0012_64.zip/0012645114-M.jpg";
const IA = "https://ia800100.us.archive.org/view_archive.php?archive=/1/items/m_covers_0012/m_covers_0012_64.zip&file=0012645114-M.jpg";
const GB_ROUTE = `${ORIGIN}/covers/gb/books/content?id=abc_D-1&printsec=frontcover&img=1&zoom=1`;
const GB_UPSTREAM = "https://books.google.com/books/content?id=abc_D-1&printsec=frontcover&img=1&zoom=1";
const MB2 = 2 * 1024 * 1024;
const CHUNK = 512 * 1024;
const FIVE_HEADERS = ["cache-control", "content-length", "content-security-policy", "content-type", "x-content-type-options"];

beforeEach(() => {
  // Any fetch that is not passed in explicitly is a bug: fail loudly rather than reach the network.
  vi.stubGlobal("fetch", () => {
    throw new Error("a test made a real network request");
  });
});
afterEach(() => vi.unstubAllGlobals());

type Route = (init: RequestInit) => Response | Promise<Response>;

// A scripted upstream: records every URL and init, then answers from `routes` or throws for an unlisted URL.
function upstream(routes: Record<string, Route>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    const route = routes[url];
    if (!route) throw new Error(`unlisted upstream ${url}`);
    return route(init ?? {});
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

// An in-memory edge cache that, like caches.default, refuses anything but a GET key.
function memoryCache() {
  const store = new Map<string, Response>();
  const puts: Request[] = [];
  const cache: CoverCache = {
    async match(key) {
      if (key.method !== "GET") throw new Error(`match with ${key.method}`);
      return store.get(key.url)?.clone();
    },
    async put(key, res) {
      if (key.method !== "GET") throw new Error(`put with ${key.method}`);
      puts.push(key);
      store.set(key.url, new Response(await res.arrayBuffer(), res));
    },
  };
  return { cache, store, puts };
}

function setup(routes: Record<string, Route>, timeoutMs?: number) {
  const up = upstream(routes);
  const mem = memoryCache();
  const logs: string[] = [];
  const waited = { count: 0 }; // promises handed to waitUntil, across every send
  const proxy = createCoverProxy({ fetch: up.fetch, cache: mem.cache, timeoutMs, log: (line) => logs.push(line) });
  async function send(url: string, init?: RequestInit): Promise<Response> {
    const pending: Promise<unknown>[] = [];
    const res = await proxy.handle(new Request(url, init), (p) => pending.push(p));
    waited.count += pending.length;
    await Promise.all(pending);
    return res;
  }
  return { send, calls: up.calls, ...mem, logs, waited };
}

const headerNames = (res: Response) => [...res.headers.keys()].sort();
const bytes = async (res: Response) => new Uint8Array(await res.arrayBuffer());

// A body that yields 512 KB chunks, `limit` times (forever by default), and notes how far it got.
function chunks(limit = Infinity) {
  const seen = { pulls: 0, cancelled: false };
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (seen.pulls >= limit) return controller.close();
        seen.pulls++;
        controller.enqueue(new Uint8Array(CHUNK));
      },
      cancel() {
        seen.cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, seen };
}

// Resolves only when the request's signal aborts, and then rejects with its reason.
const hangs: Route = (init) =>
  new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true }));

test("the archive.org chain is followed to the image, which is kept a year and stored", async () => {
  const [hop1, hop2] = [chunks(), chunks()];
  const t = setup({ [OL_UPSTREAM]: redirect(ARCHIVE, hop1.stream), [ARCHIVE]: redirect(IA, hop2.stream), [IA]: archiveImage });
  const res = await t.send(OL_ROUTE);
  // The redirects' bodies are discarded, not left open.
  expect([hop1.seen.cancelled, hop2.seen.cancelled]).toEqual([true, true]);
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  expect(res.headers.get("content-type")).toBe("image/jpeg");
  expect(res.headers.get("content-length")).toBe(String(JPEG.byteLength));
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.headers.get("content-security-policy")).toBe("default-src 'none'");
  expect(headerNames(res)).toEqual(FIVE_HEADERS);
  expect(await bytes(res)).toEqual(JPEG);

  expect(t.calls.map((c) => c.url)).toEqual([OL_UPSTREAM, ARCHIVE, IA]);
  for (const { init } of t.calls) {
    expect(init.redirect).toBe("manual");
    const headers = new Headers(init.headers);
    expect(headers.get("user-agent")).toBe(COVER_USER_AGENT);
    expect(headers.has("cookie")).toBe(false);
    expect(headers.has("referer")).toBe(false);
  }
  // One signal for the whole chain.
  expect(t.calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
  expect(new Set(t.calls.map((c) => c.init.signal)).size).toBe(1);

  expect(t.puts.map((k) => k.url)).toEqual([OL_ROUTE]);
  expect(t.waited.count).toBe(1);
  expect(t.logs).toEqual(['{"cover":"ol","class":"image","status":200,"hops":2}']);
});

test("the cover User-Agent is the one the book lookup sends", () => {
  expect(COVER_USER_AGENT).toBe("NataliesLittleLibrary/1 (+https://github.com/JamesAwesome/natalieslittlelibrary)");
});

test("a direct 200 is served the same way", async () => {
  const t = setup({ [OL_UPSTREAM]: olDirectImage });
  const res = await t.send(OL_ROUTE);
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  expect(headerNames(res)).toEqual(FIVE_HEADERS);
  expect(await bytes(res)).toEqual(JPEG);
  expect(t.puts.map((k) => k.url)).toEqual([OL_ROUTE]);
  expect(t.waited.count).toBe(1);
  expect(t.logs).toEqual(['{"cover":"ol","class":"image","status":200,"hops":0}']);
});

test("ol asks upstream with default=false even when the request had none", async () => {
  const t = setup({ [OL_UPSTREAM]: olDirectImage });
  await t.send(OL_ROUTE);
  await t.send(`${OL_ROUTE}?default=false`);
  expect(t.calls.map((c) => c.url)).toEqual([OL_UPSTREAM, OL_UPSTREAM]);
});

test("a missing ol cover (empty 404) is a 404 kept a day, and stored", async () => {
  const t = setup({ [OL_UPSTREAM]: olMissing });
  const res = await t.send(OL_ROUTE);
  expect(res.status).toBe(404);
  expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
  expect(headerNames(res).every((h) => FIVE_HEADERS.includes(h))).toBe(true);
  expect(t.puts.map((k) => k.url)).toEqual([OL_ROUTE]);
  expect(t.store.get(OL_ROUTE)?.status).toBe(404);
  expect(t.waited.count).toBe(1);
  expect(t.logs).toEqual(['{"cover":"ol","class":"missing","status":404,"hops":0}']);
});

test("Google's real cover is kept a day; its placeholder (200 image/png, private, max-age=30) is a 404 kept a day", async () => {
  const real = setup({ [GB_UPSTREAM]: gbImage });
  const res = await real.send(GB_ROUTE);
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
  expect(headerNames(res)).toEqual(FIVE_HEADERS);
  expect(await bytes(res)).toEqual(JPEG);
  expect(real.puts.map((k) => k.url)).toEqual([GB_ROUTE]);
  expect(real.waited.count).toBe(1);
  expect(real.logs).toEqual(['{"cover":"gb","class":"image","status":200,"hops":0}']);

  const placeholder = setup({ [GB_UPSTREAM]: gbPlaceholder });
  const missing = await placeholder.send(GB_ROUTE);
  expect(missing.status).toBe(404);
  expect(missing.headers.get("cache-control")).toBe("public, max-age=86400");
  expect(missing.headers.get("content-type")).toBeNull();
  expect(await bytes(missing)).toEqual(new Uint8Array(0));
  expect(placeholder.store.get(GB_ROUTE)?.status).toBe(404);
  expect(placeholder.waited.count).toBe(1);
  expect(placeholder.logs).toEqual(['{"cover":"gb","class":"missing","status":200,"hops":0}']);
});

test("a cache hit is returned as is, with no upstream fetch", async () => {
  const t = setup({});
  const stored = new Response(JPEG, { status: 200, headers: { "content-type": "image/jpeg", "x-stored": "yes" } });
  t.store.set(OL_ROUTE, stored);
  const res = await t.send(OL_ROUTE);
  expect(res.status).toBe(200);
  expect(res.headers.get("x-stored")).toBe("yes");
  expect(await bytes(res)).toEqual(JPEG);
  expect(t.calls).toEqual([]);
  expect(t.puts).toEqual([]);
  expect(t.waited.count).toBe(0);
  expect(t.logs).toEqual([]);
});

test("HEAD before any GET fetches, stores the GET-keyed entry, and answers headers with no body; the GET after is a hit", async () => {
  const t = setup({ [OL_UPSTREAM]: olDirectImage });
  const head = await t.send(OL_ROUTE, { method: "HEAD" });
  expect(head.status).toBe(200);
  expect(head.body).toBeNull();
  expect(head.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  expect(head.headers.get("content-length")).toBe(String(JPEG.byteLength));
  expect(headerNames(head)).toEqual(FIVE_HEADERS);
  expect(t.calls).toHaveLength(1);
  expect(t.puts.map((k) => [k.method, k.url])).toEqual([["GET", OL_ROUTE]]);
  expect(t.waited.count).toBe(1);

  const get = await t.send(OL_ROUTE);
  expect(get.status).toBe(200);
  expect(await bytes(get)).toEqual(JPEG);
  expect(t.calls).toHaveLength(1);

  const headHit = await t.send(OL_ROUTE, { method: "HEAD" });
  expect(headHit.status).toBe(200);
  expect(headHit.body).toBeNull();
  expect(t.calls).toHaveLength(1);
  expect(t.waited.count).toBe(1);
});

const image = (body: BodyInit | null, headers: Record<string, string> = {}) => () =>
  new Response(body, { status: 200, headers: { "content-type": "image/jpeg", ...headers } });

type ErrorRow = {
  routes: Record<string, Route>;
  source?: "ol" | "gb"; // default ol
  fetches?: number; // default 1
  timeoutMs?: number; // only the timeout rows shorten it, so the 2 MB rows can't pass by timing out
  log?: string; // the exact log line, when the row pins it
  check?: () => void;
};

// Each row is built inside its own test, so no stream is shared between rows.
test.each<[string, () => ErrorRow]>([
  [
    "a 5xx",
    () => {
      const body = chunks();
      return { routes: { [OL_UPSTREAM]: () => new Response(body.stream, { status: 503 }) }, check: () => expect(body.seen.cancelled).toBe(true) };
    },
  ],
  [
    "a 403",
    () => {
      const body = chunks();
      return { routes: { [OL_UPSTREAM]: () => new Response(body.stream, { status: 403 }) }, check: () => expect(body.seen.cancelled).toBe(true) };
    },
  ],
  [
    "a timeout before the answer",
    () => ({ routes: { [OL_UPSTREAM]: hangs }, timeoutMs: 5, log: '{"cover":"ol","class":"error","status":0,"hops":0}' }),
  ],
  [
    "a timeout while the body is read",
    () => ({
      routes: { [OL_UPSTREAM]: image(new ReadableStream({ pull: () => new Promise(() => {}) }, { highWaterMark: 0 })) },
      timeoutMs: 5,
      log: '{"cover":"ol","class":"error","status":200,"hops":0}',
    }),
  ],
  [
    "a network error",
    () => ({
      routes: {
        [OL_UPSTREAM]: () => {
          throw new TypeError("fetch failed");
        },
      },
      log: '{"cover":"ol","class":"error","status":0,"hops":0}',
    }),
  ],
  ["text/html", () => ({ routes: { [OL_UPSTREAM]: () => new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }) } })],
  [
    "a Google 200 text/html kept only seconds",
    () => ({
      source: "gb",
      routes: { [GB_UPSTREAM]: () => new Response("<html></html>", { status: 200, headers: { "content-type": "text/html", "cache-control": "private, max-age=30" } }) },
      log: '{"cover":"gb","class":"error","status":200,"hops":0}',
    }),
  ],
  ["an empty image", () => ({ routes: { [OL_UPSTREAM]: image(null) } })],
  [
    "a content-length of exactly 2 MB",
    () => {
      const body = chunks();
      return { routes: { [OL_UPSTREAM]: image(body.stream, { "content-length": String(MB2) }) }, check: () => expect(body.seen).toEqual({ pulls: 0, cancelled: true }) };
    },
  ],
  [
    "a body of exactly 2 MB with no content-length",
    () => {
      const body = chunks(4);
      return { routes: { [OL_UPSTREAM]: image(body.stream) }, check: () => expect(body.seen).toEqual({ pulls: 4, cancelled: true }) };
    },
  ],
  [
    "a body over 2 MB with no content-length",
    () => {
      const body = chunks();
      return {
        routes: { [OL_UPSTREAM]: image(body.stream) },
        check: () => {
          expect(body.seen.cancelled).toBe(true);
          expect(body.seen.pulls).toBeLessThanOrEqual(5);
        },
      };
    },
  ],
  [
    "a body over 2 MB whose cancel never settles",
    () => ({
      routes: {
        [OL_UPSTREAM]: image(
          new ReadableStream<Uint8Array>({ pull: (c) => c.enqueue(new Uint8Array(CHUNK)), cancel: () => new Promise(() => {}) }, { highWaterMark: 0 }),
        ),
      },
    }),
  ],
  [
    "a content-length of 10 that sends 3 MB",
    () => {
      const body = chunks(6);
      return {
        routes: { [OL_UPSTREAM]: image(body.stream, { "content-length": "10" }) },
        check: () => {
          expect(body.seen.cancelled).toBe(true);
          expect(body.seen.pulls).toBeLessThanOrEqual(5);
        },
      };
    },
  ],
  [
    "more than three hops",
    () => ({
      routes: {
        [OL_UPSTREAM]: redirect("https://archive.org/1"),
        "https://archive.org/1": redirect("https://archive.org/2"),
        "https://archive.org/2": redirect("https://archive.org/3"),
        "https://archive.org/3": redirect("https://archive.org/4"),
        "https://archive.org/4": olDirectImage,
      },
      fetches: 4,
      log: '{"cover":"ol","class":"error","status":302,"hops":3}',
    }),
  ],
  [
    "a bad redirect",
    () => {
      const body = chunks();
      return { routes: { [OL_UPSTREAM]: redirect("https://evil.test/x", body.stream) }, check: () => expect(body.seen.cancelled).toBe(true) };
    },
  ],
  ["a redirect with no location", () => ({ routes: { [OL_UPSTREAM]: () => new Response(null, { status: 302 }) } })],
  ["a gb 404", () => ({ source: "gb", routes: { [GB_UPSTREAM]: () => new Response(null, { status: 404 }) } })],
])("%s is a 502, no-store, and not stored", async (_name, make) => {
  const row = make();
  const source = row.source ?? "ol";
  const t = setup(row.routes, row.timeoutMs);
  const res = await t.send(source === "ol" ? OL_ROUTE : GB_ROUTE);
  expect(res.status).toBe(502);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(headerNames(res).every((h) => FIVE_HEADERS.includes(h))).toBe(true);
  expect(t.calls).toHaveLength(row.fetches ?? 1);
  expect(t.puts).toEqual([]);
  expect(t.waited.count).toBe(0);
  if (row.timeoutMs) expect(t.calls[0]!.init.signal?.aborted).toBe(true);
  expect(t.logs).toHaveLength(1);
  expect(JSON.parse(t.logs[0]!)).toMatchObject({ cover: source, class: "error" });
  if (row.log) expect(t.logs[0]).toBe(row.log);
  row.check?.();
});

test("a body just under 2 MB is served", async () => {
  const big = new Uint8Array(MB2 - 1);
  const t = setup({ [OL_UPSTREAM]: image(big, { "content-length": String(big.byteLength) }) });
  const res = await t.send(OL_ROUTE);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-length")).toBe(String(MB2 - 1));
  expect((await bytes(res)).byteLength).toBe(MB2 - 1);
});

test.each(["image/jpeg; charset=utf-8", "IMAGE/JPEG", " image/jpeg "])("an upstream content-type of %j is served as exactly image/jpeg", async (type) => {
  const t = setup({ [OL_UPSTREAM]: image(JPEG, { "content-type": type }) });
  const res = await t.send(OL_ROUTE);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("image/jpeg");
});

test("a reordered Google query is fetched and stored under the canonical form", async () => {
  const canonical = `${GB_ROUTE}&source=gbs_api`;
  const upstreamUrl = `${GB_UPSTREAM}&source=gbs_api`;
  const t = setup({ [upstreamUrl]: gbImage });
  const res = await t.send(`${ORIGIN}/covers/gb/books/content?zoom=1&img=1&printsec=frontcover&id=abc_D-1&source=gbs_api`);
  expect(res.status).toBe(200);
  expect(t.calls.map((c) => c.url)).toEqual([upstreamUrl]);
  expect(t.puts.map((k) => k.url)).toEqual([canonical]);
});

test("a Google image with no Cache-Control at all is an image, kept a day", async () => {
  const t = setup({ [GB_UPSTREAM]: image(JPEG) });
  const res = await t.send(GB_ROUTE);
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
  expect(t.logs).toEqual(['{"cover":"gb","class":"image","status":200,"hops":0}']);
});

test("a refused cache put still answers, settles its waitUntil, and logs no URL", async () => {
  const logs: string[] = [];
  const up = upstream({ [OL_UPSTREAM]: olDirectImage });
  const cache: CoverCache = { match: async () => undefined, put: async () => Promise.reject(new Error(`refused ${OL_ROUTE}`)) };
  const proxy = createCoverProxy({ fetch: up.fetch, cache, log: (line) => logs.push(line) });
  const pending: Promise<unknown>[] = [];
  const res = await proxy.handle(new Request(OL_ROUTE), (p) => pending.push(p));
  expect(res.status).toBe(200);
  await expect(Promise.all(pending)).resolves.toBeDefined();
  expect(logs).toEqual(['{"cover":"ol","class":"image","status":200,"hops":0}', '{"cover":"ol","cache":"put failed"}']);
});

test.each<[string, string]>([
  ["ol", "//evil.test/x"],
  ["ol", "http://archive.org/x"],
  ["ol", "https://u@archive.org/x"],
  ["ol", "https://:p@archive.org/x"],
  ["ol", "https://archive.org:8443/x"],
  ["ol", "https://archive.org.evil.test/x"],
  ["ol", "https://evilarchive.org/x"],
  ["ol", "https://books.google.com/x"],
  ["ol", "https://[::1/x"],
  ["gb", "https://archive.org/x"],
  ["gb", "https://covers.openlibrary.org/b/id/1-M.jpg"],
])("redirects are resolved, then held to the host list: from %s, %s is a 502", async (source, location) => {
  const [route, first] = source === "ol" ? [OL_ROUTE, OL_UPSTREAM] : [GB_ROUTE, GB_UPSTREAM];
  const t = setup({ [first]: redirect(location) });
  const res = await t.send(route);
  expect(res.status).toBe(502);
  expect(t.calls.map((c) => c.url)).toEqual([first]);
  expect(t.puts).toEqual([]);
});

test("redirects are resolved, then held to the host list: a relative /download/x is followed on the cover host", async () => {
  const t = setup({ [OL_UPSTREAM]: redirect("/download/x"), "https://covers.openlibrary.org/download/x": olDirectImage });
  const res = await t.send(OL_ROUTE);
  expect(res.status).toBe(200);
  expect(t.calls.map((c) => c.url)).toEqual([OL_UPSTREAM, "https://covers.openlibrary.org/download/x"]);
  expect(t.logs).toEqual(['{"cover":"ol","class":"image","status":200,"hops":1}']);
});

test("POST is 405; cross-site and same-site are 403; a bad shape is 404; none of them fetch", async () => {
  const t = setup({ [OL_UPSTREAM]: olDirectImage });
  const cases: [string, RequestInit, number][] = [
    [OL_ROUTE, { method: "POST" }, 405],
    [OL_ROUTE, { method: "PUT" }, 405],
    [OL_ROUTE, { headers: { "sec-fetch-site": "cross-site" } }, 403],
    [OL_ROUTE, { headers: { "sec-fetch-site": "same-site" } }, 403],
    [`${ORIGIN}/covers/xx/b/id/1-M.jpg`, {}, 404],
    [`${ORIGIN}/covers/ol/b/isbn/9780141439518-M.jpg`, {}, 404],
    [`${ORIGIN}/covers/ol/b/id/0012645114-M.jpg`, {}, 404],
    [`${ORIGIN}/covers/ol/b/id/12645114-M.jpg?default=true`, {}, 404],
    [`${ORIGIN}/covers/ol/b/id/12645114%2DM.jpg`, {}, 404],
    [`${ORIGIN}/covers/gb/books?id=x`, {}, 404],
  ];
  for (const [url, init, status] of cases) {
    const res = await t.send(url, init);
    expect([url, res.status]).toEqual([url, status]);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-type") ?? "").not.toMatch(/^text\/html/);
    expect(headerNames(res).every((h) => FIVE_HEADERS.includes(h))).toBe(true);
  }
  expect(t.calls).toEqual([]);
  expect(t.puts).toEqual([]);
  expect(t.waited.count).toBe(0);
  expect(t.logs).toEqual([]);

  // Our own pages' <img> requests are same-origin or carry no Sec-Fetch-Site at all.
  expect((await t.send(OL_ROUTE, { headers: { "sec-fetch-site": "same-origin" } })).status).toBe(200);
});
