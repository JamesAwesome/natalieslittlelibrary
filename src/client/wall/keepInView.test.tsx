import { fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi, type MockInstance } from "vitest";
import type { ShelfItem } from "../../shared/types";
import { item } from "../screens/shelfFixtures";
import { ALL, type WallFilter } from "./model";

// keepInView asks CSS.supports once per page, so each test loads the wall afresh, after its own CSS stub.
let CoverWall: typeof import("./CoverWall").CoverWall;
let memory: typeof import("./memory");
const load = async () => {
  vi.resetModules();
  ({ CoverWall } = await import("./CoverWall"));
  memory = await import("./memory");
};
const supported = (yes: boolean) => vi.stubGlobal("CSS", { supports: (p: string, v: string) => yes && p === "overflow-anchor" && v === "auto" });

const scrollYOwn = Object.getOwnPropertyDescriptor(window, "scrollY");
const setScrollY = (y: number) => Object.defineProperty(window, "scrollY", { value: y, configurable: true });

// The page as the tests lay it out, in page coordinates: where the anchor sits and where each tile starts.
// Every rect is that less window.scrollY; the chips row is stuck at the top, 56px tall.
let anchor = 0;
let tops: Record<string, number> = {};
let tileWidth = 106;
// A browser's own anchoring, applied by the next layout a tile's rect forces.
let adjust = 0;
const TILE_H = 150;
let scrollBy: MockInstance;

beforeEach(async () => {
  supported(false);
  tileWidth = 106;
  adjust = 0;
  scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const id = this.getAttribute("data-copy-id");
    if (id !== null && adjust !== 0) {
      setScrollY(window.scrollY + adjust);
      adjust = 0;
    }
    const y = window.scrollY;
    if (id !== null && id in tops) return { top: tops[id] - y, bottom: tops[id] + TILE_H - y, width: tileWidth } as DOMRect;
    if (this.hasAttribute("data-wall-anchor")) return { top: anchor - y, bottom: anchor - y } as DOMRect;
    if (this.classList.contains("wall-chips")) return { top: 0, bottom: 56 } as DOMRect;
    return { top: 0, bottom: 0 } as DOMRect;
  });
  await load();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (scrollYOwn) Object.defineProperty(window, "scrollY", scrollYOwn);
  else Reflect.deleteProperty(window, "scrollY");
});

// Ten books, B0 to B9, one per row, 200px apart from 360 (just under the anchor at 300).
const books = Array.from({ length: 10 }, (_, i) => item({ copyId: `c${i}`, book: { isbn: null, title: `B${i}`, authors: [], coverUrl: null } }));
const added = Array.from({ length: 3 }, (_, i) => item({ copyId: `n${i}`, book: { isbn: null, title: `Aa ${i}`, authors: [], coverUrl: null } }));
const between = item({ copyId: "n9", book: { isbn: null, title: "B8a", authors: [], coverUrl: null } });
const grown = [...books, ...added];
const layout = (top: number, items: ShelfItem[]) => {
  anchor = top;
  tops = Object.fromEntries(items.map((it, i) => [it.copyId, top + 60 + i * 200]));
};
// Three new covers sort first, and each takes a row: every old cover lands 600px lower.
const grow = () => layout(300, [...added, ...books]);

const wall = (items: ShelfItem[], filter: WallFilter = ALL, top?: ReactNode, loading?: boolean) => (
  <CoverWall kind="mine" title="My books" items={items} collections={[]} filter={filter} onFilter={() => {}} empty={<p>None.</p>} top={top} loading={loading} />
);

// Deep in the wall: at 2000 the first cover reaching below the chips is c8 (page 1960, its top at -40 on screen).
function deep() {
  setScrollY(2000);
  layout(300, books);
  const view = render(wall(books));
  fireEvent.scroll(window);
  return view;
}

test("deep in the wall, new covers above the visible one scroll by the difference", () => {
  const { rerender } = deep();
  grow();
  rerender(wall(grown));
  expect(scrollBy).toHaveBeenCalledTimes(1);
  expect(scrollBy).toHaveBeenCalledWith(0, 600);
});

test("a taller top block above the chips, with the same items, is also kept", () => {
  const { rerender } = deep();
  layout(420, books);
  rerender(wall(books, ALL, <p>1 request</p>));
  expect(scrollBy).toHaveBeenCalledTimes(1);
  expect(scrollBy).toHaveBeenCalledWith(0, 120);
});

test("the place the screen restores on arrival is measured, even when its scroll event comes at once", () => {
  memory.savePlace("wall:test", { filter: ALL, scrollY: 2000 });
  setScrollY(0);
  layout(300, books);
  // The restore's scroll event, fired straight away: before passive effects have run.
  vi.spyOn(window, "scrollTo").mockImplementation(((_x: number, y: number) => {
    setScrollY(y);
    window.dispatchEvent(new Event("scroll"));
  }) as typeof window.scrollTo);
  function Screen({ items }: { items: ShelfItem[] }) {
    const [filter, setFilter] = memory.useWallPlace("wall:test", true, []);
    return <CoverWall kind="mine" title="My books" items={items} collections={[]} filter={filter} onFilter={setFilter} empty={<p>None.</p>} />;
  }
  const { rerender } = render(<Screen items={books} />);
  expect(window.scrollY).toBe(2000);
  grow();
  rerender(<Screen items={grown} />);
  expect(scrollBy).toHaveBeenCalledWith(0, 600);
});

test("a scroll the event reported is measured from where it stopped", () => {
  const { rerender } = deep();
  setScrollY(2100);
  fireEvent.scroll(window);
  // c9 is now the first below the chips (on screen at 60); the new covers put it at 660.
  grow();
  rerender(wall(grown));
  expect(scrollBy).toHaveBeenCalledWith(0, 600);
});

test("a scroll after a filter change is measured against the new filter", () => {
  const home: WallFilter = { ...ALL, status: "home" };
  const { rerender } = deep();
  rerender(wall(books, home));
  setScrollY(2100);
  fireEvent.scroll(window);
  grow();
  rerender(wall(grown, home));
  expect(scrollBy).toHaveBeenCalledWith(0, 600);
});

test("a cover wholly under the pinned row isn't the one kept", () => {
  setScrollY(2060);
  layout(300, books);
  const { rerender } = render(wall(books));
  // c8 ends at 50 on screen, under the 56px chips row; c9, at 100, is the first in view. A new book sorts between.
  layout(300, [...books.slice(0, 9), between, books[9]]);
  rerender(wall([...books, between]));
  expect(scrollBy).toHaveBeenCalledWith(0, 200);
});

test("a cover half under the pinned row is the one kept", () => {
  setScrollY(1930);
  layout(300, books);
  const { rerender } = render(wall(books));
  // c8 runs from 30 to 180 on screen, so it shows below the chips. A taller top block moves it 100px; a new book
  // sorted after it moves c9 300px.
  layout(400, [...books.slice(0, 9), between, books[9]]);
  rerender(wall([...books, between], ALL, <p>1 request</p>));
  expect(scrollBy).toHaveBeenCalledTimes(1);
  expect(scrollBy).toHaveBeenCalledWith(0, 100);
});

test("the same items in the same place never scroll", () => {
  const { rerender } = deep();
  rerender(wall([...books]));
  expect(scrollBy).not.toHaveBeenCalled();
});

test("where overflow-anchor is supported, nothing scrolls", async () => {
  const supports = vi.fn((p: string, v: string) => p === "overflow-anchor" && v === "auto");
  vi.stubGlobal("CSS", { supports });
  await load();
  const { rerender } = deep();
  grow();
  rerender(wall(grown));
  expect(supports).toHaveBeenCalledWith("overflow-anchor", "auto");
  expect(scrollBy).not.toHaveBeenCalled();
});

test("where overflow-anchor is supported, covers that change width (the rail's room) are still kept", async () => {
  supported(true);
  await load();
  const { rerender } = deep();
  // The rail's gutter appears: every cover narrows, and the browser's anchoring stands down.
  tileWidth = 97;
  grow();
  rerender(wall(grown));
  expect(scrollBy).toHaveBeenCalledTimes(1);
  expect(scrollBy).toHaveBeenCalledWith(0, 600);
});

test("a browser's own adjustment, applied as the cover is measured, is never added to", async () => {
  supported(true);
  await load();
  const { rerender } = deep();
  tileWidth = 97;
  grow();
  adjust = 400;
  rerender(wall(grown));
  expect(window.scrollY).toBe(2400);
  expect(scrollBy).not.toHaveBeenCalled();
});

test("above the anchor (at the top), nothing scrolls", () => {
  setScrollY(300);
  layout(300, books);
  const { rerender } = render(wall(books));
  fireEvent.scroll(window);
  grow();
  rerender(wall(grown));
  expect(scrollBy).not.toHaveBeenCalled();
});

test("a filter change never scrolls", () => {
  const { rerender } = deep();
  // Every book is at home, so the same tiles show, moved as in the first test.
  grow();
  rerender(wall(grown, { ...ALL, status: "home" }));
  expect(scrollBy).not.toHaveBeenCalled();
});

test("a scroll whose event hasn't fired yet is not fought", () => {
  const { rerender } = deep();
  setScrollY(2100);
  grow();
  rerender(wall(grown));
  expect(scrollBy).not.toHaveBeenCalled();
});

test("the scroll listener goes when the wall starts loading and when it unmounts", () => {
  const added = vi.spyOn(window, "addEventListener");
  const removed = vi.spyOn(window, "removeEventListener");
  const live = () => {
    const gone = new Set(removed.mock.calls.filter(([t]) => t === "scroll").map(([, h]) => h));
    return added.mock.calls.filter(([t, h]) => t === "scroll" && !gone.has(h)).length;
  };
  const { rerender, unmount } = deep();
  expect(live()).toBeGreaterThan(0);
  rerender(wall(books, ALL, undefined, true));
  expect(live()).toBe(0);
  rerender(wall(books));
  expect(live()).toBeGreaterThan(0);
  unmount();
  expect(live()).toBe(0);
});
