// @vitest-environment node
import { expect, test } from "vitest";
import { fontPreloadTags } from "./fontPreload.ts";

const bundle = ["assets/index-abc.js", "assets/fraunces-latin-wght-normal-Ab12.woff2", "assets/fraunces-latin-ext-wght-normal-Zz.woff2",
  "assets/geist-latin-wght-normal-Cd34.woff2", "assets/geist-cyrillic-wght-normal-Q.woff2"];

test("one preload per font, the latin wght normal file only, crossorigin, in the head", () => {
  expect(fontPreloadTags(bundle)).toEqual([
    { tag: "link", injectTo: "head", attrs: { rel: "preload", as: "font", type: "font/woff2", crossorigin: true, href: "/assets/fraunces-latin-wght-normal-Ab12.woff2" } },
    { tag: "link", injectTo: "head", attrs: { rel: "preload", as: "font", type: "font/woff2", crossorigin: true, href: "/assets/geist-latin-wght-normal-Cd34.woff2" } },
  ]);
});

test.each(["fraunces", "geist"])("the build fails when the %s file is missing", (font) => {
  expect(() => fontPreloadTags(bundle.filter((f) => !f.includes(`${font}-latin-wght`)))).toThrow(font);
});
