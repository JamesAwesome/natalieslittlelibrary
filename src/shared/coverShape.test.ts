import { expect, test } from "vitest";
import { coverRoute, coverTarget } from "./coverShape";

const OL = "https://covers.openlibrary.org/b/id/12645114-M.jpg";
const GB = "https://books.google.com/books/content?id=abc_D-1&printsec=frontcover&img=1&zoom=1&source=gbs_api";

test("stored covers map to their route; the stored Google form keeps its parameters in canonical order", () => {
  expect(coverRoute(OL)).toBe("/covers/ol/b/id/12645114-M.jpg");
  expect(coverRoute(`${OL.replace("-M", "-L")}?default=false`)).toBe("/covers/ol/b/id/12645114-L.jpg?default=false");
  expect(coverRoute("https://covers.openlibrary.org/b/olid/OL7353617M-M.jpg")).toBe("/covers/ol/b/olid/OL7353617M-M.jpg");
  expect(coverRoute(GB)).toBe("/covers/gb/books/content?id=abc_D-1&printsec=frontcover&img=1&zoom=1&source=gbs_api");
  expect(coverRoute("https://books.google.com/books/content?zoom=1&id=x")).toBe("/covers/gb/books/content?id=x&zoom=1");
});

test.each([
  "http://covers.openlibrary.org/b/id/1-M.jpg", "https://covers.openlibrary.org/b/isbn/9780141439518-M.jpg",
  "https://covers.openlibrary.org/b/id/1-M.jpg?default=true", "https://covers.openlibrary.org:444/b/id/1-M.jpg",
  "https://u@covers.openlibrary.org/b/id/1-M.jpg", "https://books.google.com/books?id=x", "https://books.google.com/books/content?id=x&x=1",
  "https://books.google.com/books/content?id=x&id=y", "https://books.google.com/books/content?printsec=frontcover",
  "https://covers.invalid/b/id/1-M.jpg", "not a url",
  "https://covers.openlibrary.org/b/id/0012645114-M.jpg", "https://covers.openlibrary.org/b/olid/OL0123M-M.jpg",
  "https://evilopenlibrary.org/b/id/1-M.jpg", "https://covers.openlibrary.org.evil.test/b/id/1-M.jpg",
  "https://evil.covers.openlibrary.org/b/id/1-M.jpg", "https://:p@covers.openlibrary.org/b/id/1-M.jpg",
  "https://covers.openlibrary.org/b/id/1-M.jpg#x",
])("%s stays direct", (url) => expect(coverRoute(url)).toBeNull());

test("the upstream is rebuilt on the fixed host; ol always asks with default=false", () => {
  expect(coverTarget("/covers/ol/b/id/1-M.jpg", "")).toEqual({ source: "ol", route: "/covers/ol/b/id/1-M.jpg", upstream: "https://covers.openlibrary.org/b/id/1-M.jpg?default=false" });
  expect(coverTarget("/covers/gb/books/content", "?img=1&id=x")).toEqual({ source: "gb", route: "/covers/gb/books/content?id=x&img=1", upstream: "https://books.google.com/books/content?id=x&img=1" });
});

test.each([
  ["/covers/xx/b/id/1-M.jpg", ""], ["/covers/ol/b/id/../1-M.jpg", ""], ["/covers/ol/b/id/1-M.jpg%2F..%2F", ""],
  ["/covers/ol/b/id%2F1-M.jpg", ""], ["/covers/ol/b/isbn/9780141439518-M.jpg", ""], ["/covers/ol//evil.test/b/id/1-M.jpg", ""],
  ["/covers/ol/b/id/1-M.jpg", "?default=false&x=1"], ["/covers/ol/b/id/1-M.jpg\\", ""], ["/covers/gb/books", "?id=x"],
  ["/covers/gb/books/content", "?id=x@evil.test"], ["/covers/gb/books/content", "?id=x%26host%3Devil"], ["/covers/gb/books/content", ""],
  ["/covers/ol/b/id/0012645114-M.jpg", ""], ["/covers/ol/b/olid/OL0123M-M.jpg", ""],
  ["/covers/ol/b/id/x-M.jpg", ""], ["/covers/ol/b/id/1-X.jpg", ""],
  ["/covers/gb/books/content", "?id=x&zoom=12"], ["/covers/gb/books/content", "?id=x&source=a/b"],
])("hostile %s%s is refused", (path, search) => expect(coverTarget(path, search)).toBeNull());

test("every accepted target fetches only its own host", () => {
  for (const [p, s] of [["/covers/ol/b/id/9-S.jpg", "?default=false"], ["/covers/gb/books/content", "?id=a&zoom=5"]] as const) {
    const t = coverTarget(p, s)!;
    expect(new URL(t.upstream).host).toBe(t.source === "ol" ? "covers.openlibrary.org" : "books.google.com");
  }
});

test("a stored URL's route is itself an accepted target, with the same route back", () => {
  for (const url of [OL, GB]) {
    const route = new URL(coverRoute(url)!, "https://x.test");
    expect(coverTarget(route.pathname, route.search)?.route).toBe(coverRoute(url));
  }
});
