import type { HtmlTagDescriptor, Plugin } from "vite";

const FONTS = ["fraunces", "geist"];

export function fontPreloadTags(fileNames: string[]): HtmlTagDescriptor[] {
  return FONTS.map((font) => {
    const pattern = new RegExp(`^assets/${font}-latin-wght-normal-[\\w-]+\\.woff2$`);
    const file = fileNames.find((name) => pattern.test(name));
    if (!file) throw new Error(`fontPreload: no latin wght normal woff2 for ${font} in the bundle`);
    return {
      tag: "link",
      injectTo: "head",
      attrs: { rel: "preload", as: "font", type: "font/woff2", crossorigin: true, href: `/${file}` },
    };
  });
}

export function fontPreload(): Plugin {
  return {
    name: "font-preload",
    apply: "build",
    transformIndexHtml(_html, ctx) {
      return fontPreloadTags(Object.keys(ctx.bundle ?? {}));
    },
  };
}
