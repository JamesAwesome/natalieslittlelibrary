import { createRef } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { ShelfItem } from "../../shared/types";
import { ann, item } from "../screens/shelfFixtures";
import { CoverWall, type WallKind } from "./CoverWall";
import { ALL, type WallFilter } from "./model";

// A note line holds a <bdi> name, so match on the paragraph's whole text.
const line = (t: string) => (_: string, el: Element | null) => el?.tagName === "P" && el.textContent === t;

const sam = { id: "3", name: "Sam", pictureUrl: null, removed: true as const };
const home = { id: "k1", name: "Home library" };
const kids = { id: "k2", name: "Kids" };

const wall = (over: Partial<Parameters<typeof CoverWall>[0]> & { kind?: WallKind } = {}) => {
  const props = {
    kind: "mine" as WallKind, title: "My books", items: [item({ copyId: "c1" })], collections: [home, kids],
    filter: ALL, onFilter: vi.fn(), empty: <p>Nothing here yet.</p>, ...over,
  };
  return { ...render(<CoverWall {...props} />), props };
};

// n books, spread over the alphabet unless one letter is asked for.
const many = (n: number, letter?: string): ShelfItem[] =>
  Array.from({ length: n }, (_, i) => item({ copyId: `c${i}`, book: { isbn: null, title: `${letter ?? String.fromCharCode(65 + (i % 26))}ook ${i}`, authors: [], coverUrl: null } }));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

// A failed expectation must not leave a layout spy behind for the next test.
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("shows the title as the h1 and the count line, and hides the count line when incomplete", () => {
  const items = [item({ copyId: "c1" }), item({ copyId: "c2", home: false, holder: { kind: "member", person: ann } })];
  const { unmount } = wall({ items });
  expect(screen.getByRole("heading", { level: 1, name: "My books" })).toBeInTheDocument();
  expect(screen.getByText("2 books · 1 lent out")).toBeInTheDocument();
  unmount();
  wall({ items, incomplete: true });
  expect(screen.getByRole("heading", { level: 1, name: "My books" })).toBeInTheDocument();
  expect(screen.queryByText(/\d+ books/)).toBeNull();
});

test("the title sits in bdi, and a heading ref makes the h1 focusable for the screen to move focus to", () => {
  const ref = createRef<HTMLHeadingElement>();
  const { unmount } = wall({ title: "Beach house" });
  expect(screen.getByText("Beach house").tagName).toBe("BDI");
  expect(screen.getByRole("heading", { level: 1 })).not.toHaveAttribute("tabindex");
  unmount();
  wall({ title: "Beach house", headingRef: ref });
  expect(ref.current).toBe(screen.getByRole("heading", { level: 1, name: "Beach house" }));
  expect(ref.current).toHaveAttribute("tabindex", "-1");
});

test("a friend's wall counts books without the lent-out part", () => {
  wall({ kind: "friend", title: "Ann", items: [item({ copyId: "c1", home: false })] });
  expect(screen.getByText("1 book")).toBeInTheDocument();
});

test("renders top between the count line and the chips", () => {
  wall({ top: <p>2 requests</p> });
  const top = screen.getByText("2 requests");
  const count = screen.getByText("1 book");
  const chip = screen.getByRole("button", { name: "All" });
  expect(count.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(top.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("each letter group is an h2 with a letter id, # as letter-hash", () => {
  wall({ items: [
    item({ copyId: "c1", book: { isbn: null, title: "Beowulf", authors: [], coverUrl: null } }),
    item({ copyId: "c2", book: { isbn: null, title: "The Aeneid", authors: [], coverUrl: null } }),
    item({ copyId: "c3", book: { isbn: null, title: "1984", authors: [], coverUrl: null } }),
  ] });
  const headings = screen.getAllByRole("heading", { level: 2 });
  expect(headings.map((h) => [h.textContent, h.id])).toEqual([["A", "letter-A"], ["B", "letter-B"], ["#", "letter-hash"]]);
});

test("each book links to its page, named by title then authors through hidden text", () => {
  wall({ items: [
    item({ copyId: "c 1", book: { isbn: null, title: "Good Omens", authors: ["Terry Pratchett", "Neil Gaiman"], coverUrl: null } }),
    item({ copyId: "c2", book: { isbn: null, title: "Beowulf", authors: [], coverUrl: null } }),
  ] });
  const omens = screen.getByRole("link", { name: "Good Omens, Terry Pratchett, Neil Gaiman" });
  expect(omens).toHaveAttribute("href", "/copies/c%201");
  expect(within(omens).getByText("Good Omens, Terry Pratchett, Neil Gaiman")).toHaveClass("visually-hidden");
  expect(screen.getByRole("link", { name: "Beowulf" })).toHaveAttribute("href", "/copies/c2");
});

test("on your own wall a lent book reads 'With Ann' and a book at home has no note", () => {
  wall({ items: [
    item({ copyId: "c1", book: { isbn: null, title: "Away", authors: [], coverUrl: null }, home: false, holder: { kind: "member", person: ann } }),
    item({ copyId: "c2", book: { isbn: null, title: "Here", authors: [], coverUrl: null } }),
  ] });
  expect(screen.getByText(line("With Ann"))).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Away" })).toHaveAccessibleDescription("With Ann");
  expect(screen.getByRole("link", { name: "Here" })).not.toHaveAccessibleDescription();
});

test("a removed holder reads 'With Sam (no longer a member)'", () => {
  wall({ items: [item({ copyId: "c1", home: false, holder: { kind: "member", person: sam } })] });
  expect(screen.getByText(line("With Sam (no longer a member)"))).toBeInTheDocument();
});

test("Holding reads 'From Ann', or 'No owner' when there is none", () => {
  wall({ kind: "holding", title: "Holding", items: [
    item({ copyId: "c1", owner: ann, home: false }),
    item({ copyId: "c2", owner: null, home: false }),
  ] });
  expect(screen.getByText(line("From Ann"))).toBeInTheDocument();
  expect(screen.getByText(line("No owner"))).toBeInTheDocument();
});

test("Holding names a removed owner as such", () => {
  wall({ kind: "holding", title: "Holding", items: [item({ copyId: "c1", owner: sam, home: false })] });
  expect(screen.getByText(line("From Sam (no longer a member)"))).toBeInTheDocument();
});

test("a placeholder person holding your book reads 'With Grandad'", () => {
  wall({ items: [item({ copyId: "c1", home: false, holder: { kind: "person", id: "p1", name: "Grandad" } })] });
  expect(screen.getByText(line("With Grandad"))).toBeInTheDocument();
});

test("your own collection reads like your wall: 'With Ann' and the lent-out count", () => {
  wall({ kind: "my-collection", title: "Kids", items: [item({ copyId: "c1", home: false, holder: { kind: "member", person: ann } })] });
  expect(screen.getByText(line("With Ann"))).toBeInTheDocument();
  expect(screen.getByText("1 book · 1 lent out")).toBeInTheDocument();
});

test("a friend's collection reads 'Out' and counts books only", () => {
  wall({ kind: "friend-collection", title: "Ann’s shelf", items: [item({ copyId: "c1", home: false, holder: { kind: "member", person: ann } })] });
  expect(screen.getByText(line("Out"))).toBeInTheDocument();
  expect(screen.getByText("1 book")).toBeInTheDocument();
});

test("a friend's wall reads 'Out' when a book is not at home, and nothing when it is", () => {
  wall({ kind: "friend", title: "Ann", items: [
    item({ copyId: "c1", home: false, holder: { kind: "member", person: ann } }),
    item({ copyId: "c2" }),
  ] });
  expect(screen.getAllByText(line("Out"))).toHaveLength(1);
  expect(screen.queryByText(/With/)).toBeNull();
});

// Every entry of a menu, plain and radio, in order.
const entriesOf = (menu: HTMLElement) => [...menu.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]')];

const pressed = () => screen.getAllByRole("button").filter((b) => b.hasAttribute("aria-pressed"));

test("your wall has All, At home, Lent out and No label toggles and a Collection menu button", () => {
  wall();
  expect(pressed().map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([
    ["All", "true"], ["At home", "false"], ["Lent out", "false"], ["No label", "false"],
  ]);
  const menu = screen.getByRole("button", { name: "Collection" });
  expect(menu).toHaveAttribute("aria-haspopup", "menu");
  expect(menu).toHaveAttribute("aria-expanded", "false");
});

test("a friend's wall has All and At home and the menu", () => {
  wall({ kind: "friend", title: "Ann" });
  expect(pressed().map((b) => b.textContent)).toEqual(["All", "At home"]);
  expect(screen.getByRole("button", { name: "Collection" })).toHaveAttribute("aria-haspopup", "menu");
});

test.each<WallKind>(["holding", "my-collection", "friend-collection"])("%s has no chips", (kind) => {
  wall({ kind, title: "T" });
  expect(screen.queryAllByRole("button")).toHaveLength(0);
});

test("the pressed chip follows the filter", () => {
  wall({ filter: { status: "out", collectionId: null } });
  expect(screen.getByRole("button", { name: "Lent out" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "false");
});

test("Lent out filters to out; All clears the status and keeps the collection", () => {
  const onFilter = vi.fn();
  const { unmount } = wall({ onFilter });
  fireEvent.click(screen.getByRole("button", { name: "Lent out" }));
  expect(onFilter).toHaveBeenLastCalledWith({ status: "out", collectionId: null });
  unmount();
  wall({ onFilter, filter: { status: "home", collectionId: "k2" } });
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  expect(onFilter).toHaveBeenLastCalledWith({ status: "all", collectionId: "k2" });
});

test("the wall shows only what the filter lets through", () => {
  wall({ filter: { status: "out", collectionId: null }, items: [
    item({ copyId: "c1", book: { isbn: null, title: "Away", authors: [], coverUrl: null }, home: false }),
    item({ copyId: "c2", book: { isbn: null, title: "Here", authors: [], coverUrl: null } }),
  ] });
  expect(screen.getByRole("link", { name: "Away" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Here" })).toBeNull();
});

test("the Collection menu lists All collections, then each collection, and picking one keeps the status", () => {
  const onFilter = vi.fn();
  wall({ onFilter, filter: { status: "home", collectionId: null } });
  const button = screen.getByRole("button", { name: "Collection" });
  fireEvent.click(button);
  expect(button).toHaveAttribute("aria-expanded", "true");
  const menu = screen.getByRole("menu");
  const entries = entriesOf(menu);
  expect(entries.map((e) => e.textContent)).toEqual(["All collections", "Home library", "Kids", "New collection…"]);
  expect(within(menu).getByRole("menuitemradio", { name: "All collections" })).toHaveAttribute("aria-checked", "true");
  expect(entries[0]).toHaveFocus();
  fireEvent.click(within(menu).getByRole("menuitemradio", { name: "Kids" }));
  expect(onFilter).toHaveBeenLastCalledWith({ status: "home", collectionId: "k2" });
  expect(screen.queryByRole("menu")).toBeNull();
  expect(button).toHaveFocus();
});

test("your Collection menu ends with New collection…, which calls onNewCollection", () => {
  const onNewCollection = vi.fn();
  wall({ onNewCollection });
  fireEvent.click(screen.getByRole("button", { name: "Collection" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "New collection…" }));
  expect(onNewCollection).toHaveBeenCalledOnce();
  expect(screen.queryByRole("menu")).toBeNull();
});

test("a friend's Collection menu has no New collection… and no Manage link", () => {
  wall({ kind: "friend", title: "Ann", filter: { status: "all", collectionId: "k1" } });
  fireEvent.click(screen.getByRole("button", { name: "Collection: Home library" }));
  const menu = screen.getByRole("menu");
  expect(entriesOf(menu).map((e) => e.textContent)).toEqual(["All collections", "Home library", "Kids"]);
});

test("with a collection picked, the button names it and your menu offers Manage {name}", () => {
  wall({ filter: { status: "all", collectionId: "k2" } });
  const button = screen.getByRole("button", { name: "Collection: Kids" });
  expect(within(button).getByText("Collection:")).toHaveClass("visually-hidden");
  expect(button).toHaveAttribute("aria-haspopup", "menu");
  fireEvent.click(button);
  expect(screen.getByRole("menuitemradio", { name: "Kids" })).toHaveAttribute("aria-checked", "true");
  expect(screen.getByRole("menuitem", { name: "Manage Kids" })).toHaveAttribute("href", "/collections/k2");
});

// On a narrow phone wall.css swaps the word for the icon; the word stays as the button's name either way.
test("with no collection picked, the button carries a hidden icon beside the word", () => {
  wall();
  const button = screen.getByRole("button", { name: "Collection" });
  expect(button.querySelector(".chip-icon")).toHaveAttribute("aria-hidden", "true");
  expect(within(button).getByText("Collection")).toHaveClass("chip-word");
});

test("with a collection picked, the button shows its name and no icon", () => {
  wall({ filter: { status: "all", collectionId: "k2" } });
  expect(screen.getByRole("button", { name: "Collection: Kids" }).querySelector(".chip-icon")).toBeNull();
});

test("an unknown collection id reads as Collection", () => {
  wall({ filter: { status: "all", collectionId: "gone" } });
  expect(screen.getByRole("button", { name: "Collection" })).toBeInTheDocument();
});

test("Escape and a click outside close the menu", () => {
  wall();
  const button = screen.getByRole("button", { name: "Collection" });
  fireEvent.click(button);
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  expect(screen.queryByRole("menu")).toBeNull();
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(button);
  fireEvent.pointerDown(screen.getByRole("heading", { level: 1 }));
  expect(screen.queryByRole("menu")).toBeNull();
});

test("a tap outside the open menu only closes it: the cover under the finger does not open", () => {
  const { props } = wall();
  fireEvent.click(screen.getByRole("button", { name: "Collection" }));
  const cover = screen.getByRole("link", { name: "Book c1, An Author" });
  fireEvent.pointerDown(cover);
  expect(screen.queryByRole("menu")).toBeNull();
  // fireEvent returns false when the default (following the link) was prevented.
  expect(fireEvent.click(cover)).toBe(false);
  // Swallowed once: the next tap works, here on a chip.
  const chip = screen.getByRole("button", { name: "At home" });
  fireEvent.pointerDown(chip);
  expect(fireEvent.click(chip)).toBe(true);
  expect(props.onFilter).toHaveBeenCalledExactlyOnceWith({ ...ALL, status: "home" });
});

test("a tap outside the open menu on a chip closes the menu without pressing the chip", () => {
  const { props } = wall();
  fireEvent.click(screen.getByRole("button", { name: "Collection" }));
  const chip = screen.getByRole("button", { name: "At home" });
  fireEvent.pointerDown(chip);
  fireEvent.click(chip);
  expect(screen.queryByRole("menu")).toBeNull();
  expect(props.onFilter).not.toHaveBeenCalled();
});

test("a gesture outside that ends without a click (a scroll) leaves the next tap alone", () => {
  const { props } = wall();
  fireEvent.click(screen.getByRole("button", { name: "Collection" }));
  fireEvent.pointerDown(screen.getByRole("link", { name: "Book c1, An Author" }));
  fireEvent.pointerCancel(screen.getByRole("link", { name: "Book c1, An Author" }));
  fireEvent.click(screen.getByRole("button", { name: "At home" }));
  expect(props.onFilter).toHaveBeenCalledExactlyOnceWith({ ...ALL, status: "home" });
});

test("a tap inside the open menu still picks", () => {
  const { props } = wall();
  fireEvent.click(screen.getByRole("button", { name: "Collection" }));
  const kidsItem = screen.getByRole("menuitemradio", { name: "Kids" });
  fireEvent.pointerDown(kidsItem);
  fireEvent.click(kidsItem);
  expect(props.onFilter).toHaveBeenCalledExactlyOnceWith({ ...ALL, collectionId: "k2" });
});

test("Tab closes the menu and leaves focus on the button", () => {
  wall();
  const button = screen.getByRole("button", { name: "Collection" });
  fireEvent.click(button);
  fireEvent.keyDown(entriesOf(screen.getByRole("menu"))[0], { key: "Tab" });
  expect(screen.queryByRole("menu")).toBeNull();
  expect(button).toHaveFocus();
});

test("arrow keys move through the menu", () => {
  wall();
  fireEvent.click(screen.getByRole("button", { name: "Collection" }));
  const entries = entriesOf(screen.getByRole("menu"));
  fireEvent.keyDown(entries[0], { key: "ArrowDown" });
  expect(entries[1]).toHaveFocus();
  fireEvent.keyDown(entries[1], { key: "ArrowUp" });
  fireEvent.keyDown(entries[0], { key: "ArrowUp" });
  expect(entries[entries.length - 1]).toHaveFocus();
});

test("a status chip stays pressed with a collection picked too", () => {
  wall({ filter: { status: "home", collectionId: "k2" } });
  expect(screen.getByRole("button", { name: "At home" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByRole("button", { name: "Collection: Kids" })).toBeInTheDocument();
});

test("the count line follows the filter", () => {
  wall({ filter: { status: "out", collectionId: null }, items: [
    item({ copyId: "c1", home: false, holder: { kind: "member", person: ann } }),
    item({ copyId: "c2" }), item({ copyId: "c3" }),
  ] });
  expect(screen.getByText("1 book · 1 lent out")).toBeInTheDocument();
});

test("a filter that matches nothing says so and offers Show all", () => {
  const onFilter = vi.fn();
  wall({ onFilter, filter: { status: "out", collectionId: null } });
  expect(screen.getByText("No books match.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "All" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Show all" }));
  // Show all clears what narrows the wall, not the order it is in: no sort was picked, so none is passed on.
  expect(onFilter).toHaveBeenLastCalledWith({ ...ALL, sort: undefined });
  expect(screen.queryByText("Nothing here yet.")).toBeNull();
});

test("Show all on Author stays on Author", () => {
  const onFilter = vi.fn();
  wall({ onFilter, filter: { status: "out", collectionId: "k1", q: "dune", sort: "author" } });
  fireEvent.click(screen.getByRole("button", { name: "Show all" }));
  expect(onFilter).toHaveBeenLastCalledWith({ ...ALL, sort: "author" });
});

test("Show all clears a collection too", () => {
  const onFilter = vi.fn();
  wall({ onFilter, filter: { status: "out", collectionId: "k1" } });
  fireEvent.click(screen.getByRole("button", { name: "Show all" }));
  expect(onFilter).toHaveBeenLastCalledWith(ALL);
});

test("focus moving out of the menu closes it; a tap's null target leaves it to the outside-tap listener", () => {
  wall();
  fireEvent.click(screen.getByRole("button", { name: "Collection" }));
  const first = entriesOf(screen.getByRole("menu"))[0];
  fireEvent.blur(first, { relatedTarget: null });
  expect(screen.getByRole("menu")).toBeInTheDocument();
  fireEvent.blur(first, { relatedTarget: screen.getByRole("button", { name: "All" }) });
  expect(screen.queryByRole("menu")).toBeNull();
});

// Rectangles by class, for the layout jsdom doesn't do.
const rects = (by: Record<string, Partial<DOMRect>>) =>
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const hit = Object.entries(by).find(([sel]) => this.matches(sel));
    return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {}, ...hit?.[1] } as DOMRect;
  });

test("the menu stops above the tab bar and scrolls inside itself", () => {
  const bar = document.body.appendChild(Object.assign(document.createElement("nav"), { className: "tab-bar" }));
  const spy = rects({ ".tab-bar": { top: 400 }, ".wall-menu": { top: 100 } });
  wall();
  fireEvent.click(screen.getByRole("button", { name: "Collection" }));
  expect(screen.getByRole("menu").style.maxHeight).toBe("292px");
  spy.mockRestore();
  bar.remove();
});

// On a phone on its side Collection can sit mid-row, so a wide menu hung from its right edge would cross the left gutter.
test("a menu that would run past the row's left edge hangs from its button's left edge, narrowed to fit", () => {
  const spy = rects({
    ".wall-chips": { left: 0, right: 568 },
    '.wall-menu[data-align="start"]': { left: 128, right: 448 },
    ".wall-menu": { left: -102, right: 216 },
  });
  const { unmount } = wall({ kind: "friend", title: "Ann" });
  fireEvent.click(screen.getByRole("button", { name: "Collection" }));
  expect(screen.getByRole("menu")).toHaveAttribute("data-align", "start");
  expect(screen.getByRole("menu").style.maxWidth).toBe("");
  unmount();
  spy.mockRestore();
  // Flipped, it would now run past the right edge: it narrows to the room left.
  rects({
    ".wall-chips": { left: 0, right: 568 },
    '.wall-menu[data-align="start"]': { left: 255, right: 575 },
    ".wall-menu": { left: -21, right: 299 },
  });
  wall();
  fireEvent.click(screen.getByRole("button", { name: "Collection" }));
  expect(screen.getByRole("menu")).toHaveAttribute("data-align", "start");
  expect(screen.getByRole("menu").style.maxWidth).toBe("313px");
});

test("a menu that fits hung from its button's right edge stays there", () => {
  rects({ ".wall-chips": { left: 0, right: 768 }, ".wall-menu": { left: 140, right: 460 } });
  wall();
  fireEvent.click(screen.getByRole("button", { name: "Collection" }));
  expect(screen.getByRole("menu")).not.toHaveAttribute("data-align");
  expect(screen.getByRole("menu").style.maxWidth).toBe("");
});

test("the pressed chip is scrolled into the strip, clear of its fade", () => {
  const spy = rects({ ".wall-status": { left: 0, right: 100 }, '[aria-pressed="true"]': { left: 150, right: 200 } });
  const { container } = wall({ filter: { status: "unlabelled", collectionId: null } });
  expect(container.querySelector<HTMLElement>(".wall-status")!.scrollLeft).toBe(124);
  spy.mockRestore();
});

test("the strip's trailing edge fades only while more chips lie past it", () => {
  const width = (v: number) => vi.spyOn(HTMLElement.prototype, v === 0 ? "clientWidth" : "scrollWidth", "get");
  const client = width(0).mockReturnValue(200);
  const scroll = width(1).mockReturnValue(300);
  const { container, unmount } = wall();
  expect(container.querySelector(".wall-status")).toHaveAttribute("data-more");
  unmount();
  scroll.mockReturnValue(200);
  const again = wall();
  expect(again.container.querySelector(".wall-status")).not.toHaveAttribute("data-more");
  client.mockRestore();
  scroll.mockRestore();
});

test("your own empty wall keeps its chips, so Collection ▾ can still create and manage, with empty below", () => {
  const onNewCollection = vi.fn();
  const { container } = wall({ items: [], onNewCollection });
  expect(container.querySelector(".wall")).toHaveAttribute("data-chips");
  const chip = screen.getByRole("button", { name: "Collection" });
  expect(chip.compareDocumentPosition(screen.getByText("Nothing here yet.")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByText("No books match.")).toBeNull();
  expect(screen.queryByText(/\d+ book/)).toBeNull();
  expect(container.querySelector(".alpha-rail")).toBeNull();
  fireEvent.click(chip);
  fireEvent.click(screen.getByRole("menuitem", { name: "New collection…" }));
  expect(onNewCollection).toHaveBeenCalledTimes(1);
});

test("collection names in the menu and the picked chip sit in bdi", () => {
  const long = { id: "k9", name: "W".repeat(70) };
  wall({ collections: [home, long], filter: { status: "all", collectionId: "k9" } });
  expect(within(screen.getByRole("button", { name: `Collection: ${long.name}` })).getByText(long.name).tagName).toBe("BDI");
  fireEvent.click(screen.getByRole("button", { name: `Collection: ${long.name}` }));
  expect(within(screen.getByRole("menuitemradio", { name: long.name })).getByText(long.name).tagName).toBe("BDI");
});

test("an empty wall that isn't yours shows empty, with no chips, count or rail", () => {
  const { container } = wall({ kind: "friend", items: [] });
  expect(screen.getByText("Nothing here yet.")).toBeInTheDocument();
  expect(screen.queryAllByRole("button")).toHaveLength(0);
  expect(screen.queryByText(/\d+ book/)).toBeNull();
  expect(screen.queryByText("No books match.")).toBeNull();
  expect(container.querySelector(".alpha-rail")).toBeNull();
});

test.each<[string, ShelfItem[], boolean]>([
  ["24 books", many(24), false],
  ["25 books", many(25), true],
  ["25 books under one letter", many(25, "M"), false],
])("the rail shows only past 24 books and two letters: %s", (_name, items, shown) => {
  const { container } = wall({ items });
  expect(container.querySelector(".alpha-rail") !== null).toBe(shown);
});

test("the rail counts what the filter shows", () => {
  const items = many(30).map((it, i) => (i < 20 ? { ...it, home: false } : it));
  const { container } = wall({ items, filter: { status: "out", collectionId: null } satisfies WallFilter });
  expect(container.querySelector(".alpha-rail")).toBeNull();
});

// The rail's room (data-rail) follows the whole wall, not the filter: a filter tap that hides the rail must not
// slide the chips row and the grid 28px sideways.
test("the rail's room stays while a filter hides the rail, and is never kept for a wall too small for one", () => {
  const items = many(30).map((it, i) => (i < 20 ? { ...it, home: false } : it));
  const { container, unmount } = wall({ items, filter: { status: "home", collectionId: null } satisfies WallFilter });
  expect(container.querySelector(".alpha-rail")).toBeNull();
  expect(container.querySelector(".wall")).toHaveAttribute("data-rail");
  unmount();
  const small = wall({ items: many(24) });
  expect(small.container.querySelector(".wall")).not.toHaveAttribute("data-rail");
});

test("picking a letter on the rail scrolls its heading to the top instantly", () => {
  const { container } = wall({ items: many(26) });
  const rail = container.querySelector<HTMLElement>(".alpha-rail")!;
  rail.setPointerCapture = vi.fn();
  rail.getBoundingClientRect = () => ({ top: 0, height: 280, bottom: 280, left: 0, right: 44, width: 44, x: 0, y: 0, toJSON() {} });
  fireEvent.pointerDown(rail, { clientY: 35, pointerId: 1 }); // the fourth band, C
  expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "instant" });
  expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts[0]).toBe(document.getElementById("letter-C"));
});

test("picking # on the rail scrolls to the letter-hash heading", () => {
  const { container } = wall({ items: [...many(26), item({ copyId: "n", book: { isbn: null, title: "1984", authors: [], coverUrl: null } })] });
  const rail = container.querySelector<HTMLElement>(".alpha-rail")!;
  rail.setPointerCapture = vi.fn();
  rail.getBoundingClientRect = () => ({ top: 0, height: 280, bottom: 280, left: 0, right: 44, width: 44, x: 0, y: 0, toJSON() {} });
  fireEvent.pointerDown(rail, { clientY: 275, pointerId: 1 });
  expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts[0]).toBe(document.getElementById("letter-hash"));
});

test("the rail's top band scrolls the page to the top instantly", () => {
  const scrollTo = vi.fn();
  vi.stubGlobal("scrollTo", scrollTo);
  const { container } = wall({ items: many(26) });
  const rail = container.querySelector<HTMLElement>(".alpha-rail")!;
  rail.setPointerCapture = vi.fn();
  rail.getBoundingClientRect = () => ({ top: 0, height: 280, bottom: 280, left: 0, right: 44, width: 44, x: 0, y: 0, toJSON() {} });
  fireEvent.pointerDown(rail, { clientY: 5, pointerId: 1 });
  expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
});

test("while loading it shows nine tile-shaped blocks, hidden, with no images, chips or rail", () => {
  const { container } = wall({ loading: true, items: many(30) });
  expect(screen.getByRole("heading", { level: 1, name: "My books" })).toBeInTheDocument();
  const skeleton = container.querySelector(".wall-skeleton")!;
  expect(skeleton.closest('[aria-hidden="true"]')).not.toBeNull();
  expect(skeleton.children).toHaveLength(9);
  expect(container.querySelector("img")).toBeNull();
  expect(screen.queryAllByRole("button")).toHaveLength(0);
  expect(screen.queryAllByRole("link")).toHaveLength(0);
  expect(container.querySelector(".alpha-rail")).toBeNull();
  expect(screen.queryByText(/books ·|^\d+ books?$/)).toBeNull();
});

test("no wall draws a Pair a book link", () => {
  for (const kind of ["mine", "friend", "holding", "my-collection", "friend-collection"] as WallKind[]) {
    for (const over of [{}, { loading: true }]) {
      const { unmount } = wall({ kind, ...over });
      expect(screen.queryByRole("link", { name: "Pair a book" })).not.toBeInTheDocument();
      unmount();
    }
  }
});

describe("the find box", () => {
  const books = [
    item({ copyId: "h", book: { isbn: null, title: "The Hobbit", authors: ["J. R. R. Tolkien"], coverUrl: null } }),
    item({ copyId: "d", home: false, book: { isbn: null, title: "Dune", authors: ["Frank Herbert"], coverUrl: null } }),
  ];
  const box = () => screen.getByRole("searchbox", { name: "Find a book" });
  const covers = () => screen.queryAllByRole("link").map((a) => a.getAttribute("href"));

  test("sits in the pinned row on your own wall and a friend's, and on no other wall", () => {
    for (const kind of ["mine", "friend"] as WallKind[]) {
      const { container, unmount: u } = wall({ kind, title: "T", items: books });
      expect(container.querySelector(".wall-chips")).toContainElement(box());
      // What wall.css grows the pinned row by, for the rail and scroll-padding.
      expect(container.querySelector(".wall")).toHaveAttribute("data-find");
      u();
    }
    for (const kind of ["holding", "my-collection", "friend-collection"] as WallKind[]) {
      const { unmount: u } = wall({ kind, title: "T", items: books });
      expect(screen.queryByRole("searchbox")).toBeNull();
      u();
    }
  });

  test("is not there while loading or when your wall has no books", () => {
    wall({ loading: true, items: books }).unmount();
    expect(screen.queryByRole("searchbox")).toBeNull();
    const { container } = wall({ items: [] });
    expect(screen.getByRole("button", { name: "Collection" })).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(container.querySelector(".wall")).not.toHaveAttribute("data-find");
  });

  test("typing sets the query and keeps the chips' choice", () => {
    const filter: WallFilter = { status: "out", collectionId: "k2" };
    const { props } = wall({ items: books, filter });
    fireEvent.change(box(), { target: { value: "dun" } });
    expect(props.onFilter).toHaveBeenLastCalledWith({ status: "out", collectionId: "k2", q: "dun" });
  });

  test("a chip or a collection picked keeps what was typed", () => {
    const { props } = wall({ items: books, filter: { ...ALL, q: "dune" } });
    fireEvent.click(screen.getByRole("button", { name: "Lent out" }));
    expect(props.onFilter).toHaveBeenLastCalledWith({ status: "out", collectionId: null, q: "dune" });
    fireEvent.click(screen.getByRole("button", { name: "Collection" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Kids" }));
    expect(props.onFilter).toHaveBeenLastCalledWith({ status: "all", collectionId: "k2", q: "dune" });
  });

  test("shows only the books that match, and counts them", () => {
    wall({ items: books, filter: { ...ALL, q: "tolkien" } });
    expect(box()).toHaveValue("tolkien");
    expect(covers()).toEqual(["/copies/h"]);
    expect(screen.getByText("1 book", { selector: ".wall-count" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("1 book");
  });

  test("says nothing to a screen reader until something is typed", () => {
    wall({ items: books });
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  test("with no match it stays put, focused, above No books match, and Show all clears it too", () => {
    const { props, rerender } = wall({ items: books, filter: { ...ALL, q: "dun" } });
    box().focus();
    rerender(<CoverWall {...props} filter={{ ...ALL, q: "dunx" }} />);
    expect(screen.getByText("No books match.")).toBeInTheDocument();
    expect(box()).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(props.onFilter).toHaveBeenLastCalledWith(ALL);
  });

  test("Clear shows once something is typed, empties it and hands focus back to it", () => {
    const { props, rerender } = wall({ items: books });
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
    rerender(<CoverWall {...props} filter={{ status: "home", collectionId: null, q: "dune" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(props.onFilter).toHaveBeenLastCalledWith({ status: "home", collectionId: null, q: "" });
    expect(box()).toHaveFocus();
  });

  test("Escape empties it, and does nothing when it is empty; Enter puts the keyboard away, but not mid-word", () => {
    const { props, rerender } = wall({ items: books });
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(props.onFilter).not.toHaveBeenCalled();
    rerender(<CoverWall {...props} filter={{ ...ALL, q: "dune" }} />);
    box().focus();
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(props.onFilter).toHaveBeenLastCalledWith({ ...ALL, q: "" });
    box().focus();
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
    expect(box()).toHaveFocus();
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(box()).not.toHaveFocus();
  });

  test("typing while scrolled down the wall brings the first match up under the row; above it, the page stays", () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    rects({ "[data-wall-anchor]": { top: -900 } });
    vi.stubGlobal("scrollY", 1200);
    wall({ items: books });
    fireEvent.change(box(), { target: { value: "d" } });
    expect(scrollTo).toHaveBeenCalledWith({ top: 300, behavior: "instant" });
    vi.restoreAllMocks();
    scrollTo.mockClear();
    rects({ "[data-wall-anchor]": { top: 50 } });
    vi.stubGlobal("scrollY", 0);
    fireEvent.change(box(), { target: { value: "du" } });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  // Things in the pinned row sit inside the page's scroll-padding-top, so a plain focus() scrolls the page.
  test("focus moved to the box, the Collection button or a menu item never scrolls the page", () => {
    const calls: [string, FocusOptions | undefined][] = [];
    const real = HTMLElement.prototype.focus;
    vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement, o?: FocusOptions) {
      calls.push([this.getAttribute("aria-label") ?? this.textContent ?? "", o]);
      real.call(this, o);
    });
    const { props, rerender } = wall({ items: books, filter: { ...ALL, q: "dune" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    rerender(<CoverWall {...props} filter={ALL} />);
    fireEvent.click(screen.getByRole("button", { name: "Collection" }));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(calls.map(([who]) => who)).toEqual(["Find a book", "All collections", "Home library", "Collection"]);
    for (const [, o] of calls) expect(o).toEqual({ preventScroll: true });
  });
});

describe("the sort menu", () => {
  // Thirty books whose title letters (X, Y, Z) differ from their surname letters (A, B, C), half added in each of two
  // years: enough for the rail under either letter sort.
  const TITLES = ["Zebra", "Yak", "Xylo"];
  const AUTHORS = ["Ann Adams", "Bo Brown", "Cy Clark"];
  const books = Array.from({ length: 30 }, (_, i) => item({
    copyId: `s${String(i).padStart(2, "0")}`,
    book: { isbn: null, title: `${TITLES[i % 3]} ${i}`, authors: [AUTHORS[i % 3]], coverUrl: null },
    addedAt: Date.UTC(i < 15 ? 2026 : 2025, 5, 1 + (i % 15)),
  }));
  const sortButton = () => screen.getByRole("button", { name: /^Sort/ });
  const h2s = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
  const choices = () => within(screen.getByRole("menu", { name: "Sort" })).getAllByRole("menuitemradio");

  test("Sort ▾ offers Title, Author and Recently added on your wall, Title checked by default", () => {
    wall({ items: books });
    const button = sortButton();
    expect(button).toHaveAccessibleName("Sort");
    expect(button).toHaveAttribute("aria-haspopup", "menu");
    expect(button).not.toHaveAttribute("data-active");
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(choices().map((c) => [c.textContent, c.getAttribute("aria-checked")])).toEqual([
      ["Title", "true"], ["Author", "false"], ["Recently added", "false"],
    ]);
    expect(choices()[0]).toHaveFocus();
  });

  test("a friend's wall offers Title and Author only, and shows a saved Recently added as Title", () => {
    const { container } = wall({ kind: "friend", title: "Ann", items: books, filter: { ...ALL, sort: "added" } });
    expect(sortButton()).toHaveAccessibleName("Sort");
    fireEvent.click(sortButton());
    expect(choices().map((c) => [c.textContent, c.getAttribute("aria-checked")])).toEqual([["Title", "true"], ["Author", "false"]]);
    expect(h2s()).toEqual(["X", "Y", "Z"]);
    expect(container.querySelector(".alpha-rail")).not.toBeNull();
  });

  test.each<WallKind>(["holding", "loaned", "my-collection", "friend-collection"])("%s has no Sort ▾ and keeps title order whatever the filter says", (kind) => {
    wall({ kind, title: "T", items: books, filter: { ...ALL, sort: "author" } });
    expect(screen.queryByRole("button", { name: /^Sort/ })).toBeNull();
    expect(h2s()).toEqual(["X", "Y", "Z"]);
  });

  test("your empty wall has Collection ▾ but no Sort ▾: there is nothing to sort", () => {
    wall({ items: [] });
    expect(screen.getByRole("button", { name: "Collection" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Sort/ })).toBeNull();
  });

  test("picking Author regroups by surname and keeps the rail", () => {
    const filter: WallFilter = { status: "all", collectionId: "k1", q: "" };
    const { props, rerender, container } = wall({ items: books, filter });
    expect(h2s()).toEqual(["X", "Y", "Z"]);
    expect(container.querySelector(".alpha-rail")).not.toBeNull();
    fireEvent.click(sortButton());
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Author" }));
    expect(props.onFilter).toHaveBeenLastCalledWith({ ...filter, sort: "author" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(sortButton()).toHaveFocus();
    rerender(<CoverWall {...props} filter={{ ...filter, sort: "author" }} />);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => [h.textContent, h.id])).toEqual([
      ["A", "letter-A"], ["B", "letter-B"], ["C", "letter-C"],
    ]);
    expect(container.querySelector(".alpha-rail")).not.toBeNull();
  });

  // Title letters all X, surnames across two letters: the author rail needs its room even though the title rail never shows.
  test("the rail's room is kept for an author rail the title order would not have", () => {
    const oneLetter = books.map((b) => ({ ...b, book: { ...b.book, title: `Xylo ${b.copyId}` } }));
    const { container } = wall({ items: oneLetter, filter: { ...ALL, sort: "author" } });
    expect(container.querySelector(".alpha-rail")).not.toBeNull();
    expect(container.querySelector(".wall")).toHaveAttribute("data-rail");
  });

  test("Recently added shows year headings and no rail, and keeps the rail's room so the covers don't slide", () => {
    const { container } = wall({ items: books, filter: { ...ALL, sort: "added" } });
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => [h.textContent, h.id])).toEqual([["2026", "year-2026"], ["2025", "year-2025"]]);
    expect(container.querySelector(".alpha-rail")).toBeNull();
    expect(container.querySelector(".wall")).toHaveAttribute("data-rail");
  });

  test("the sort button names a non-default sort", () => {
    const { props, rerender } = wall({ items: books, filter: { ...ALL, sort: "author" } });
    expect(sortButton()).toHaveAccessibleName("Sort: Author");
    // What wall.css hides on the narrowest phones, leaving the order's name.
    expect(within(sortButton()).getByText("Sort:")).toHaveClass("chip-prefix");
    expect(sortButton()).toHaveAttribute("data-active");
    rerender(<CoverWall {...props} filter={{ ...ALL, sort: "added" }} />);
    expect(sortButton()).toHaveAccessibleName("Sort: Recently added");
    rerender(<CoverWall {...props} filter={{ ...ALL, sort: "title" }} />);
    expect(sortButton()).toHaveAccessibleName("Sort");
    expect(sortButton()).not.toHaveAttribute("data-active");
  });

  test("picking a sort while scrolled past the covers' top brings the top of the covers back; above it, the page stays", () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    rects({ "[data-wall-anchor]": { top: -900 } });
    vi.stubGlobal("scrollY", 1200);
    wall({ items: books });
    fireEvent.click(sortButton());
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Recently added" }));
    expect(scrollTo).toHaveBeenCalledWith({ top: 300, behavior: "instant" });
    vi.restoreAllMocks();
    scrollTo.mockClear();
    rects({ "[data-wall-anchor]": { top: 50 } });
    vi.stubGlobal("scrollY", 0);
    fireEvent.click(sortButton());
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Author" }));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  test("picking the sort already in force only closes the menu: no new filter, no scroll", () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    rects({ "[data-wall-anchor]": { top: -900 } });
    vi.stubGlobal("scrollY", 1200);
    const { props } = wall({ items: books, filter: { ...ALL, sort: "author" } });
    fireEvent.click(sortButton());
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Author" }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(sortButton()).toHaveFocus();
    expect(props.onFilter).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  // wall.css swaps words for icons where your wall's row is tight; the words stay as the buttons' names.
  test("the wall carries its kind, and Sort a hidden icon beside its words", () => {
    const { container } = wall({ items: books, filter: { ...ALL, sort: "added" } });
    expect(container.querySelector(".wall")).toHaveAttribute("data-kind", "mine");
    expect(sortButton().querySelector(".chip-icon")).toHaveAttribute("aria-hidden", "true");
    expect(sortButton()).toHaveAccessibleName("Sort: Recently added");
  });

  test("the sort menu moves with arrows, closes on Escape back to its button", () => {
    wall({ items: books });
    const button = sortButton();
    fireEvent.click(button);
    const entries = choices();
    fireEvent.keyDown(entries[0], { key: "ArrowDown" });
    expect(entries[1]).toHaveFocus();
    fireEvent.keyDown(entries[1], { key: "End" });
    expect(entries[2]).toHaveFocus();
    fireEvent.keyDown(entries[2], { key: "ArrowDown" });
    expect(entries[0]).toHaveFocus();
    fireEvent.keyDown(entries[0], { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  test("a tap outside the open sort menu only closes it", () => {
    const { props } = wall({ items: books });
    fireEvent.click(sortButton());
    const chip = screen.getByRole("button", { name: "At home" });
    fireEvent.pointerDown(chip);
    fireEvent.click(chip);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(props.onFilter).not.toHaveBeenCalled();
  });
});

test("the loading wall reserves the count line, the pinned row and a letter heading, all hidden, with nothing focusable", () => {
  const { container } = wall({ items: [], collections: [], loading: true });
  for (const sel of [".wall-count", ".wall-chips", ".wall-letter"]) {
    const el = container.querySelector(sel);
    expect(el, sel).not.toBeNull();
    expect(el!.closest('[aria-hidden="true"]'), sel).not.toBeNull();
  }
  // The no-break space is what gives each box its line's height.
  expect(container.querySelector(".wall-count")!.textContent).toBe("\u00a0");
  expect(container.querySelector(".wall-letter")!.textContent).toBe("\u00a0");
  expect(container.querySelectorAll("button, a, input")).toHaveLength(0);
  expect(container.querySelector("[data-wall-anchor]")).toBeNull();
  expect(container.querySelector(".wall-tile[data-copy-id]")).toBeNull();
});

test("Mine's skeleton reserves the rail gutter and the find row; a friend's reserves the find row only; Holding reserves neither", () => {
  const attrs = (kind: WallKind) => {
    const { container, unmount } = wall({ kind, items: [], collections: [], loading: true });
    const w = container.querySelector(".wall")!;
    const got = ["data-rail", "data-chips", "data-find"].filter((a) => w.hasAttribute(a));
    unmount();
    return got;
  };
  const chipsRow = (kind: WallKind) => {
    const { container, unmount } = wall({ kind, items: [], collections: [], loading: true });
    const has = container.querySelector(".wall-chips") !== null;
    unmount();
    return has;
  };
  expect(chipsRow("mine") && chipsRow("friend")).toBe(true);
  for (const kind of ["holding", "my-collection", "friend-collection"] as const) expect(chipsRow(kind)).toBe(false);
  expect(attrs("mine")).toEqual(["data-rail", "data-chips", "data-find"]);
  expect(attrs("friend")).toEqual(["data-chips", "data-find"]);
  for (const kind of ["holding", "my-collection", "friend-collection"] as const) expect(attrs(kind)).toEqual([]);
});
