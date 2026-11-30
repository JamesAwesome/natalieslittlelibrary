import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import * as api from "../api";
import { clearCount, remember } from "../readMemory";
import { wallKey } from "../wall/memory";
import { Holding } from "./Holding";
import { ann, item, me, natalie, shelfOf, summary } from "./shelfFixtures";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, getHolding: vi.fn(), myCollections: vi.fn(), getShelf: vi.fn() };
});
const home = summary({ id: "k1", name: "Home library", count: 3 });
const sarah = { kind: "person" as const, id: "p1", name: "Sarah" };
// Natalie's own wall: two out with Sarah, one with Ann, one at home.
const mine = [
  item({ copyId: "m1", home: false, holder: sarah }),
  item({ copyId: "m2", home: false, holder: sarah }),
  item({ copyId: "m3", home: false, holder: { kind: "member", person: ann } }),
  item({ copyId: "m4" }),
];
beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  history.replaceState(null, "", "/holding");
  vi.mocked(api.myCollections).mockResolvedValue({ owner: natalie, collections: [home] });
  vi.mocked(api.getShelf).mockResolvedValue(shelfOf(home, mine));
});

// A note line holds a <bdi> name, so match on the paragraph's whole text.
const line = (t: string) => (_: string, el: Element | null) => el?.tagName === "P" && el.textContent === t;
const removed = { id: "3", name: "Sam", pictureUrl: null, removed: true as const };

const tile = (name: RegExp) => screen.getByRole("button", { name });

test("Loans opens on what I hold, each cover saying whose it is, under a summary of both sides", async () => {
  vi.mocked(api.getHolding).mockResolvedValue({ items: [
    item({ copyId: "c1", owner: ann, home: false, holder: { kind: "member", person: { id: "1", name: "Natalie", pictureUrl: null } } }),
    item({ copyId: "c2", owner: removed, home: false }),
  ] });
  render(<Holding member={me} returnTo="/holding" />);
  expect(await screen.findByRole("link", { name: "Book c1, An Author" })).toHaveAttribute("href", "/copies/c1");
  expect(screen.getByRole("heading", { level: 1, name: "Loans" })).toBeInTheDocument();
  expect(screen.getByText(line("From Ann"))).toBeInTheDocument();
  expect(screen.getByText(line("From Sam (no longer a member)"))).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: /^Loaned/ })).toHaveAccessibleName("Loaned 3 books with 2 people");
  expect(tile(/^Holding/)).toHaveAccessibleName("Holding 2 books from 2 people");
  expect(tile(/^Holding/)).toHaveAttribute("aria-pressed", "true");
  expect(tile(/^Loaned/)).toHaveAttribute("aria-pressed", "false");
  expect(screen.queryByRole("link", { name: "Book m1, An Author" })).not.toBeInTheDocument();
});

test("Loaned shows my books that are out, each saying who has it, and the address keeps the side", async () => {
  vi.mocked(api.getHolding).mockResolvedValue({ items: [] });
  render(<Holding member={me} returnTo="/holding" />);
  await userEvent.click(await screen.findByRole("button", { name: /^Loaned/ }));
  expect(tile(/^Loaned/)).toHaveAttribute("aria-pressed", "true");
  expect(tile(/^Loaned/)).toHaveFocus();
  expect(location.pathname + location.search).toBe("/holding?loaned");
  expect(screen.getByRole("link", { name: "Book m1, An Author" })).toHaveAttribute("href", "/copies/m1");
  expect(screen.getAllByText(line("With Sarah"))).toHaveLength(2);
  expect(screen.getByText(line("With Ann"))).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Book m4, An Author" })).not.toBeInTheDocument();
  await userEvent.click(tile(/^Holding/));
  expect(location.pathname + location.search).toBe("/holding");
  expect(screen.getByText("You aren’t holding anyone’s books.")).toBeInTheDocument();
});

test("/holding?loaned opens on Loaned", async () => {
  history.replaceState(null, "", "/holding?loaned");
  vi.mocked(api.getHolding).mockResolvedValue({ items: [] });
  render(<Holding member={me} returnTo="/holding?loaned" />);
  expect(await screen.findByRole("link", { name: "Book m3, An Author" })).toBeInTheDocument();
  expect(tile(/^Loaned/)).toHaveAttribute("aria-pressed", "true");
});

test("one of each reads in the singular, and none says so plainly", async () => {
  vi.mocked(api.getHolding).mockResolvedValue({ items: [item({ copyId: "c1", owner: ann, home: false })] });
  vi.mocked(api.getShelf).mockResolvedValue(shelfOf(home, [item({ copyId: "m4" })]));
  render(<Holding member={me} returnTo="/holding" />);
  expect(await screen.findByRole("button", { name: /^Loaned/ })).toHaveAccessibleName("Loaned 0 books all at home");
  expect(tile(/^Holding/)).toHaveAccessibleName("Holding 1 book from 1 person");
  await userEvent.click(tile(/^Loaned/));
  expect(screen.getByText("None of your books are out.")).toBeInTheDocument();
});

test("my wall failing leaves Holding working, and Loaned says it couldn't load with a retry", async () => {
  vi.mocked(api.getHolding).mockResolvedValue({ items: [item({ copyId: "c1", owner: ann, home: false })] });
  vi.mocked(api.myCollections).mockRejectedValue(new api.ApiError(500, null));
  render(<Holding member={me} returnTo="/holding" />);
  expect(await screen.findByRole("link", { name: "Book c1, An Author" })).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: /^Loaned/ })).toHaveAccessibleName("Loaned couldn’t load");
  await userEvent.click(tile(/^Loaned/));
  expect(within(screen.getByRole("alert")).getByText(/./)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
});

test("a return visit draws both sides from memory at once", () => {
  remember("read:holding", me.id, [item({ copyId: "c1", owner: ann, home: false })], clearCount());
  remember("read:mine:wall", me.id, { collections: [home], items: mine, failed: 0 }, clearCount());
  vi.mocked(api.getHolding).mockReturnValue(new Promise(() => {}));
  vi.mocked(api.myCollections).mockReturnValue(new Promise(() => {}));
  render(<Holding member={me} returnTo="/holding" />);
  expect(screen.getByRole("link", { name: "Book c1, An Author" })).toBeInTheDocument();
  expect(tile(/^Loaned/)).toHaveAccessibleName("Loaned 3 books with 2 people");
});

test("coming back restores the scroll only once the covers are there", async () => {
  sessionStorage.setItem(wallKey(me), JSON.stringify({ filter: { status: "all", collectionId: null }, scrollY: 500 }));
  const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  let answer: (v: { items: ReturnType<typeof item>[] }) => void = () => {};
  vi.mocked(api.getHolding).mockReturnValue(new Promise((r) => { answer = r; }));
  render(<Holding member={me} returnTo="/holding" />);
  await act(async () => {});
  expect(scrollTo).not.toHaveBeenCalled();
  await act(async () => answer({ items: [item({ copyId: "c1", owner: ann })] }));
  expect(screen.getByRole("link", { name: "Book c1, An Author" })).toBeInTheDocument();
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 500);
  scrollTo.mockRestore();
});

test("empty", async () => {
  vi.mocked(api.getHolding).mockResolvedValue({ items: [] });
  render(<Holding member={me} returnTo="/holding" />);
  expect(await screen.findByText("You aren’t holding anyone’s books.")).toBeInTheDocument();
});

test("signed out: only the sign-in link back to the page, and nothing is fetched", () => {
  render(<Holding member={null} returnTo="/holding" />);
  expect(screen.getByRole("link", { name: "Sign in with Google" })).toHaveAttribute("href", "/auth/login?returnTo=%2Fholding");
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(api.getHolding).not.toHaveBeenCalled();
  expect(api.myCollections).not.toHaveBeenCalled();
});

test("a 401 on load shows sign-in", async () => {
  vi.mocked(api.getHolding).mockRejectedValue(new api.ApiError(401, null));
  render(<Holding member={me} returnTo="/holding" />);
  expect(await screen.findByRole("link", { name: "Sign in with Google" })).toBeInTheDocument();
});

test("a failure shows trouble with a retry", async () => {
  vi.mocked(api.getHolding).mockRejectedValue(new api.ApiError(500, null));
  render(<Holding member={me} returnTo="/holding" />);
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
});

test("an ownerless copy says No owner", async () => {
  vi.mocked(api.getHolding).mockResolvedValue({ items: [item({ copyId: "c9", owner: null, collection: null })] });
  render(<Holding member={me} returnTo="/holding" />);
  expect(await screen.findByText(line("No owner"))).toBeInTheDocument();
});

test("the h1 is Loans, with no What I'm holding heading", async () => {
  vi.mocked(api.getHolding).mockResolvedValue({ items: [] });
  render(<Holding member={me} returnTo="/holding" />);
  expect(screen.getByRole("heading", { level: 1, name: "Loans" })).toBeInTheDocument();
  await screen.findByText("You aren’t holding anyone’s books.");
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  expect(screen.queryByRole("heading", { name: "What I'm holding" })).not.toBeInTheDocument();
});

test("a failed load keeps the Loans title; signed out uses the app name", async () => {
  vi.mocked(api.getHolding).mockRejectedValue(new Error("boom"));
  const { unmount } = render(<Holding member={me} returnTo="/holding" />);
  await screen.findByRole("button", { name: /try again/i });
  expect(screen.getByRole("heading", { level: 1, name: "Loans" })).toBeInTheDocument();
  unmount();
  render(<Holding member={null} returnTo="/holding" />);
  expect(screen.getByRole("heading", { level: 1, name: "Natalie's Little Library" })).toBeInTheDocument();
});

test("a lost session turns the h1 into the app name", async () => {
  vi.mocked(api.getHolding).mockRejectedValue(new api.ApiError(401, null));
  render(<Holding member={me} returnTo="/holding" />);
  expect(await screen.findByRole("heading", { level: 1, name: "Natalie's Little Library" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Holding" })).not.toBeInTheDocument();
});

test("a return visit draws the remembered wall with no skeleton", () => {
  remember("read:holding", me.id, [item({ copyId: "c1", owner: ann })], clearCount());
  vi.mocked(api.getHolding).mockReturnValue(new Promise(() => {}));
  const { container } = render(<Holding member={me} returnTo="/holding" />);
  expect(container.querySelector(".wall-skeleton")).toBeNull();
  expect(screen.getByRole("link", { name: "Book c1, An Author" })).toBeInTheDocument();
});

test("each side keeps its own scroll place: Loaned's never lands on Holding", async () => {
  const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  history.replaceState(null, "", "/holding?loaned");
  vi.mocked(api.getHolding).mockResolvedValue({ items: [item({ copyId: "c1", owner: ann, home: false })] });
  const first = render(<Holding member={me} returnTo="/holding?loaned" />);
  await screen.findByRole("link", { name: "Book m1, An Author" });
  Object.defineProperty(window, "scrollY", { value: 900, configurable: true });
  window.dispatchEvent(new Event("scroll"));
  first.unmount(); // leaving Loaned saves its place
  expect(JSON.parse(sessionStorage.getItem(`${wallKey(me)}?loaned`) ?? "{}")).toMatchObject({ scrollY: 900 });
  expect(sessionStorage.getItem(wallKey(me))).toBeNull();
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  history.replaceState(null, "", "/holding");
  render(<Holding member={me} returnTo="/holding" />);
  await screen.findByRole("link", { name: "Book c1, An Author" });
  expect(scrollTo).not.toHaveBeenCalled();
  scrollTo.mockRestore();
});

test("with one of my shelves missing, Loaned gives no count rather than a short one", async () => {
  const kids = summary({ id: "k2", name: "Kids", count: 1 });
  vi.mocked(api.myCollections).mockResolvedValue({ owner: natalie, collections: [home, kids] });
  vi.mocked(api.getShelf).mockImplementation(async (id) => {
    if (id === "k2") throw new api.ApiError(500, null);
    return shelfOf(home, mine);
  });
  vi.mocked(api.getHolding).mockResolvedValue({ items: [] });
  render(<Holding member={me} returnTo="/holding" />);
  expect(await screen.findByRole("button", { name: /^Loaned/ })).toHaveAccessibleName("Loaned some couldn’t load");
});

test("a held copy its owner let go of isn't counted as a person", async () => {
  vi.mocked(api.getHolding).mockResolvedValue({ items: [item({ copyId: "c1", owner: null, home: false }), item({ copyId: "c2", owner: ann, home: false })] });
  render(<Holding member={me} returnTo="/holding" />);
  expect(await screen.findByRole("button", { name: /^Holding/ })).toHaveAccessibleName("Holding 2 books from 1 person");
});
