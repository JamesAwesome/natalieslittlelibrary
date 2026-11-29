import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

// jsdom does no layout, so this pins the declarations the hero's fixed box depends on. Measured in WebKit and Chrome:
// with only aspect-ratio giving the box its height, WebKit treats that height as indefinite, so the loaded image's
// max-height: 100% does nothing and the box grows to the image (240 to about 246px, moving the title below).
const css = readFileSync("src/client/styles/covers.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

function decls(selector: string): Record<string, string> {
  const re = new RegExp(`(^|[}\\s])${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`);
  const m = re.exec(css);
  expect(m, `${selector} in covers.css`).not.toBeNull();
  return Object.fromEntries(
    m![2].split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
      const i = d.indexOf(":");
      return [d.slice(0, i).trim(), d.slice(i + 1).trim()];
    }),
  );
}

test("the hero's box has a definite 160 by 240 size, so a loaded cover's max-height holds it in every engine", () => {
  const box = decls(".cover-hero");
  expect(box.width).toBe("160px");
  expect(box.height).toBe("240px");
  expect(decls(".cover-hero[data-ready] .cover")["max-height"]).toBe("100%");
});
