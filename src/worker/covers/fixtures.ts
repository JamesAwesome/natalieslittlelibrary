// Upstream answers shaped like the ones curl saw on 2026-11-28 (the design's "How the cover hosts answer"),
// with tiny stand-in bodies. Each is a function, because a Response body can be read only once.

export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Open Library or archive.org pointing on: a 302 with no cache headers. A test can give it a body to see it discarded.
export const redirect = (location: string, body: BodyInit | null = null) => () => new Response(body, { status: 302, headers: { location } });

// The ia<n>.us.archive.org host at the end of the chain.
export const archiveImage = () =>
  new Response(JPEG, {
    status: 200,
    headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=10800", "set-cookie": "tracker=1", "x-upstream": "ia800100" },
  });

// A cover Open Library answers itself, with `expires` a century out.
export const olDirectImage = () =>
  new Response(JPEG, { status: 200, headers: { "content-type": "image/jpeg", expires: "Fri, 28 Nov 2126 00:00:00 GMT" } });

// A cover Open Library doesn't have, asked with default=false: an empty 404.
export const olMissing = () => new Response(null, { status: 404 });

// A real Google Books cover.
export const gbImage = () =>
  new Response(JPEG, { status: 200, headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400" } });

// Google's "image not available" picture for an unknown id.
export const gbPlaceholder = () =>
  new Response(PNG, { status: 200, headers: { "content-type": "image/png", "cache-control": "private, max-age=30" } });
