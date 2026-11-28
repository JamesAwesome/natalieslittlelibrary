import { fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi, type MockInstance } from "vitest";
import type { ShelfItem } from "../../shared/types";
import { item } from "../screens/shelfFixtures";
import { CoverWall } from "./CoverWall";
import { ALL, type WallFilter } from "./model";

const scrollYOwn = Object.getOwnPropertyDescriptor(window, "scrollY");
const setScrollY = (y: number) => Object.defineProperty(window, "scrollY", { value: y, configurable: true });

// The page as the tests lay it out, in page coordinates: where the anchor sits and where each tile starts.
// Every rect is that less window.scrollY; the chips row is stuck at the top, 56px tall.
let anchor = 0;
let tops: Record<string, number> = {};
const TILE_H = 150;
let scrollBy: MockInstance;

beforeEach(() => {
  vi.stubGlobal("CSS", { supports: () => false });
  scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const y = window.scrollY;
    const id = this.getAttribute("data-copy-id");
    if (id !== null && id in tops) return { top: tops[id] - y, bottom: tops[id] + TILE_H - y } as DOMRect;
    if (this.hasAttribute("data-wall-anchor")) return { top: anchor - y, bottom: anchor - y } as DOMRect;
    if (this.classList.contains("wall-chips")) return { top: 0, bottom: 56 } as DOMRect;
    return { top: 0, bottom: 0 } as DOMRect;
  });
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
const layout = (top: number, items: ShelfItem[]) => {
  anchor = top;
  tops = Object.fromEntries(items.map((it, i) => [it.copyId, top + 60 + i * 200]));
};

const wall = (items: ShelfItem[], filter: WallFilter = ALL, top?: ReactNode) => (
  <CoverWall kind="mine" title="My books" items={items} collections={[]} filter={filter} onFilter={() => {}} empty={<p>None.</p>} top={top} />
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
  // Three new covers sort first, and each takes a row: every old cover lands 600px lower.
  layout(300, [...added, ...books]);
  rerender(wall([...books, ...added]));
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

test("a scroll the event reported is measured from where it stopped", () => {
  const { rerender } = deep();
  setScrollY(2100);
  fireEvent.scroll(window);
  // c9 is still the first below the chips (on screen at 60); the new covers put it at 660.
  layout(300, [...added, ...books]);
  rerender(wall([...books, ...added]));
  expect(scrollBy).toHaveBeenCalledWith(0, 600);
});

test("a cover wholly under the pinned row isn't the one kept", () => {
  setScrollY(2060);
  layout(300, books);
  const { rerender } = render(wall(books));
  // c8 ends at 50 on screen, under the 56px chips row; c9, at 100, is the first in view. A new book sorts between.
  const between = item({ copyId: "n9", book: { isbn: null, title: "B8a", authors: [], coverUrl: null } });
  layout(300, [...books.slice(0, 9), between, books[9]]);
  rerender(wall([...books, between]));
  expect(scrollBy).toHaveBeenCalledWith(0, 200);
});

test("the same items in the same place never scroll", () => {
  const { rerender } = deep();
  rerender(wall([...books]));
  expect(scrollBy).not.toHaveBeenCalled();
});

test("where overflow-anchor is supported, nothing scrolls", () => {
  const supports = vi.fn((p: string, v: string) => p === "overflow-anchor" && v === "auto");
  vi.stubGlobal("CSS", { supports });
  const { rerender } = deep();
  layout(300, [...added, ...books]);
  rerender(wall([...books, ...added]));
  expect(supports).toHaveBeenCalledWith("overflow-anchor", "auto");
  expect(scrollBy).not.toHaveBeenCalled();
});

test("above the anchor (at the top), nothing scrolls", () => {
  setScrollY(300);
  layout(300, books);
  const { rerender } = render(wall(books));
  fireEvent.scroll(window);
  layout(300, [...added, ...books]);
  rerender(wall([...books, ...added]));
  expect(scrollBy).not.toHaveBeenCalled();
});

test("a filter change never scrolls", () => {
  const { rerender } = deep();
  // Every book is at home, so the same tiles show, moved as in the first test.
  layout(300, [...added, ...books]);
  rerender(wall([...books, ...added], { ...ALL, status: "home" }));
  expect(scrollBy).not.toHaveBeenCalled();
});

test("a scroll whose event hasn't fired yet is not fought", () => {
  const { rerender } = deep();
  setScrollY(2100);
  layout(300, [...added, ...books]);
  rerender(wall([...books, ...added]));
  expect(scrollBy).not.toHaveBeenCalled();
});
