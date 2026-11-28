// The cover URLs the Worker will proxy at /covers/*, and how a stored cover URL maps onto them.
// Everything here matches raw, still percent-encoded text with anchored regexes and never decodes it,
// so a crafted path or query cannot steer the proxy to another host. Anything else is refused.

export type CoverSource = "ol" | "gb";

const OL_HOST = "covers.openlibrary.org";
const GB_HOST = "books.google.com";

const OL_PATH = /^\/b\/(?:id\/[1-9]\d*|olid\/OL[1-9]\d*M)-[SML]\.jpg$/;
const GB_PATH = "/books/content";

// Canonical order; each key is allowed once, with a value of this shape.
const GB_PARAMS: [string, RegExp][] = [
  ["id", /^[A-Za-z0-9_-]+$/],
  ["printsec", /^frontcover$/],
  ["img", /^1$/],
  ["zoom", /^\d$/],
  ["source", /^[A-Za-z_]+$/],
];

// The canonical query (no leading "?") for a Google Books search string, or null when it isn't an accepted shape.
function gbQuery(search: string): string | null {
  if (!search.startsWith("?") || search.includes("%")) return null;
  const seen = new Map<string, string>();
  for (const pair of search.slice(1).split("&")) {
    const eq = pair.indexOf("=");
    if (eq < 0) return null;
    const key = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    const rule = GB_PARAMS.find(([k]) => k === key);
    if (!rule || seen.has(key) || !rule[1].test(value)) return null;
    seen.set(key, value);
  }
  if (!seen.has("id")) return null;
  return GB_PARAMS.filter(([k]) => seen.has(k)).map(([k]) => `${k}=${seen.get(k)}`).join("&");
}

export function coverTarget(
  rawPathname: string,
  rawSearch: string,
): { source: CoverSource; route: string; upstream: string } | null {
  if (rawPathname.startsWith("/covers/ol/")) {
    const path = rawPathname.slice("/covers/ol".length);
    if (!OL_PATH.test(path) || (rawSearch !== "" && rawSearch !== "?default=false")) return null;
    return { source: "ol", route: `/covers/ol${path}${rawSearch}`, upstream: `https://${OL_HOST}${path}?default=false` };
  }
  if (rawPathname === `/covers/gb${GB_PATH}`) {
    const query = gbQuery(rawSearch);
    if (query === null) return null;
    return { source: "gb", route: `/covers/gb${GB_PATH}?${query}`, upstream: `https://${GB_HOST}${GB_PATH}?${query}` };
  }
  return null;
}

// A stored cover URL's canonical /covers/... path, or null when it is not one of the proxied shapes.
export function coverRoute(stored: string): string | null {
  let u: URL;
  try {
    u = new URL(stored);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port || u.hash) return null;
  if (u.hostname === OL_HOST) return coverTarget(`/covers/ol${u.pathname}`, u.search)?.route ?? null;
  if (u.hostname === GB_HOST) return coverTarget(`/covers/gb${u.pathname}`, u.search)?.route ?? null;
  return null;
}
