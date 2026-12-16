import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

// jsdom does no layout, so these pin the declarations the fit depends on. The fit itself was measured in a browser
// at each iPhone portrait width (375 to 440px): with nothing picked, the chips row fits without scrolling. Change a
// value pinned here only after measuring again.
const css = readFileSync("src/client/styles/wall.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

// The declarations of the first rule whose selector list is exactly `selector`, at or after `from`.
function decls(selector: string, from = 0): Record<string, string> {
  const re = new RegExp(`(^|[}\\s])${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`, "g");
  re.lastIndex = from;
  const m = re.exec(css);
  expect(m, `${selector} in wall.css`).not.toBeNull();
  return Object.fromEntries(
    m![2].split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
      const i = d.indexOf(":");
      return [d.slice(0, i).trim(), d.slice(i + 1).trim()];
    }),
  );
}

test("the row's spacing stays as tight as the measured fit needs", () => {
  expect(decls(".wall-chips").gap).toBe("var(--space-1)");
  expect(decls(".wall-status").gap).toBe("2px");
  expect(decls(".chip-pill").padding).toBe("0 6px");
});

test("the status strip, when it must scroll, moves only sideways and never drags the page", () => {
  const strip = decls(".wall-status");
  expect(strip["overflow-x"]).toBe("auto");
  expect(strip["overflow-y"]).toBe("hidden");
  expect(strip["overscroll-behavior-x"]).toBe("contain");
});

test("the status chips stay whole and a picked collection's name gives way instead", () => {
  expect(decls(".wall-status").flex).toBe("none");
  expect(decls(".wall-status")["max-width"]).toBe("calc(100% + var(--space-1) - 44px)");
  expect(decls(".wall-collection")).toMatchObject({ flex: "0 1 auto", "min-width": "0" });
  expect(decls(".wall-collection > .chip").flex).toBe("0 1 auto");
  expect(decls(".wall-collection .chip-label")["min-width"]).toBe("0");
});

test("below 400px the Collection chip swaps its word for the icon", () => {
  expect(decls(".chip-icon").display).toBe("none");
  const narrow = css.indexOf("@media (max-width: 399px)");
  expect(narrow).toBeGreaterThanOrEqual(0);
  expect(decls(".chip-icon", narrow).display).toBe("block");
  expect(decls(".chip-word", narrow)).toMatchObject({ position: "absolute", "clip-path": "inset(50%)" });
});

test("on a phone Sort and the find box take a line of their own, and the row (and all that clears it) grows to fit", () => {
  const narrow = css.indexOf("@media (width < 35.5rem)");
  expect(narrow).toBeGreaterThanOrEqual(0);
  expect(decls("html:has(.wall[data-find])", narrow)["--wall-chips-full"]).toBe("calc(2 * 44px + var(--space-1) + var(--space-3))");
  expect(decls(".wall[data-find] .wall-chips", narrow)).toMatchObject({ "flex-wrap": "wrap", "align-content": "center" });
  // A zero base, so a long picked name shortens on the chips' line instead of wrapping to one of its own.
  expect(decls(".wall[data-find] .wall-collection", narrow).flex).toBe("1 1 0");
  expect(decls(".wall[data-find] .wall-menu", narrow).top).toBe("calc(50% - var(--space-1) / 2)");
});

// 35.5rem is 568px, the smallest phone on its side: every upright phone gets two lines, every landscape one, so a
// landscape rail keeps its height. Range syntax, so no width falls between the two queries.
test("from 35.5rem Sort and the find box join the chips' line, and the box grows without squeezing Collection", () => {
  const wide = css.indexOf("@media (width >= 35.5rem)");
  expect(wide).toBeGreaterThanOrEqual(0);
  expect(decls(".wall-tools", wide).display).toBe("contents");
  expect(decls(".wall-find", wide)).toMatchObject({ flex: "1 1 9rem", "min-width": "9rem", "max-width": "16rem" });
  expect(decls(".wall[data-find] .wall-menu", wide)).toMatchObject({ right: "0", "max-width": "20rem" });
  // The menu hangs from Collection, not from the row's right edge, where the box now is.
  expect(decls(".wall[data-find] .wall-collection", wide).position).toBe("relative");
  // Where hanging from its right edge would cross the left gutter, ChipMenu flips it to hang from the left.
  expect(decls('.wall[data-find] .wall-menu[data-align="start"]', wide)).toMatchObject({ right: "auto", left: "0" });
});

test("under 35.5rem Sort comes first on the box's line and never gives way; the box takes the rest", () => {
  expect(decls(".wall-tools")).toMatchObject({ display: "flex", flex: "1 0 100%" });
  expect(decls(".wall-find")).toMatchObject({ flex: "1 1 0", "min-width": "0" });
  expect(decls(".wall-sort").flex).toBe("none");
  expect(decls(".wall-sort .chip-label")["max-width"]).toBe("none");
});

test("under 360px Sort's \"Sort:\" is hidden but kept for its name, so the find box beside it keeps its room", () => {
  const narrow = css.indexOf("@media (max-width: 359px)");
  expect(narrow).toBeGreaterThanOrEqual(0);
  expect(decls(".chip-prefix", narrow)).toMatchObject({ position: "absolute", "clip-path": "inset(50%)" });
});

// Measured with the rail beside it: from 568px your wall's row fits on one line only with Collection's icon and, under
// 640px, Sort's; a friend's (two toggles) fits with every word, so only your wall is made compact.
test("on a phone on its side your wall's row goes compact: Collection's icon, Sort's name, and under 40rem Sort's icon", () => {
  const mid = css.indexOf("@media (35.5rem <= width < 45rem)");
  expect(mid).toBeGreaterThanOrEqual(0);
  expect(decls('.wall[data-kind="mine"] .wall-collection .chip-icon', mid).display).toBe("block");
  expect(decls('.wall[data-kind="mine"] .chip-word,\n  .wall[data-kind="mine"] .chip-prefix', mid)).toMatchObject({ position: "absolute", "clip-path": "inset(50%)" });
  const tight = css.indexOf("@media (35.5rem <= width < 40rem)");
  expect(tight).toBeGreaterThanOrEqual(0);
  expect(decls('.wall[data-kind="mine"] .wall-sort .chip-icon', tight).display).toBe("block");
  expect(decls('.wall[data-kind="mine"] .wall-sort .chip-label', tight)).toMatchObject({ position: "absolute", "clip-path": "inset(50%)" });
  // Elsewhere Sort keeps its words, even under 400px where Collection's icon shows.
  expect(decls(".wall-sort .chip-icon").display).toBe("none");
});

test("the find box's text is 16px, so iOS does not zoom when it is tapped", () => {
  expect(decls('.wall-find input[type="search"]')["font-size"]).toBe("var(--text-base)");
});
