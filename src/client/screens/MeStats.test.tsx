import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import type { MyStats } from "../../shared/types";
import { OUT_PEEK_HREF } from "../wall/memory";
import { MeStats } from "./MeStats";

const sam = { id: "3", name: "Sam", pictureUrl: null };
const priya = { id: "4", name: "Priya", pictureUrl: null };

const full: MyStats = {
  owned: 247,
  collections: [{ id: "k1", name: "Home", count: 201 }, { id: "k2", name: "Work", count: 30 }, { id: "k3", name: "Cabin", count: 16 }],
  outNow: 6,
  holdingNow: 2,
  lentAllTime: 31,
  borrowedAllTime: 14,
  addedByYear: [{ year: 2023, count: 40 }, { year: 2024, count: 0 }, { year: 2025, count: 160 }, { year: 2026, count: 47 }],
  addedByMonth: [{ year: 2023, month: 2, count: 40 }, { year: 2025, month: 1, count: 100 }, { year: 2025, month: 9, count: 60 }, { year: 2026, month: 3, count: 47 }],
  topAuthors: [{ name: "Le Guin", books: 5 }, { name: "Pratchett", books: 4 }, { name: "Jemisin", books: 4 }],
  lentTo: 9,
  topBorrower: { who: { kind: "member", person: sam }, loans: 8 },
  topLender: { who: priya, loans: 5 },
  mostTravelled: { copyId: "c9", book: { isbn: null, title: "The Dispossessed", authors: ["Le Guin"], coverUrl: null }, loans: 5 },
  labelled: 189,
};
// Just imported 200 books into one collection, and never lent or borrowed.
const imported: MyStats = {
  ...full, owned: 200, collections: [{ id: "k1", name: "Home", count: 200 }],
  outNow: 0, holdingNow: 0, lentAllTime: 0, borrowedAllTime: 0, lentTo: 0, topBorrower: null, topLender: null, mostTravelled: null, labelled: 0,
};
const empty: MyStats = {
  owned: 0, collections: [{ id: "k1", name: "Home", count: 0 }], outNow: 0, holdingNow: 0, lentAllTime: 0, borrowedAllTime: 0,
  addedByYear: [], addedByMonth: [], topAuthors: [], lentTo: 0, topBorrower: null, topLender: null, mostTravelled: null, labelled: 0,
};
const borrower: MyStats = { ...empty, holdingNow: 1, borrowedAllTime: 3, topLender: { who: priya, loans: 3 } };

// A name sits in a <bdi>, and a tile's number in a span of its own, so match on an element's whole text.
const text = (tag: string, t: string) => (_: string, el: Element | null) => el?.tagName === tag && el.textContent === t;
// The tiles are the list items that read "{n} {label}", all in one list.
const TILE = /^\d+ (lent out now|you're holding|lent, all time|borrowed, all time)$/;
const tileItems = () => screen.queryAllByRole("listitem").filter((li) => TILE.test(li.textContent ?? ""));
const tiles = () => tileItems().map((li) => li.textContent);
const tile = (t: string) => tileItems().find((li) => li.textContent === t)!;

test("the full screen", () => {
  render(<MeStats stats={full} />);
  expect(screen.getByText(text("P", "247 books across 3 collections"))).toBeInTheDocument();
  const split = screen.getByText(text("P", "Home\u00a0201 · Work\u00a030 · Cabin\u00a016"));
  expect(within(split).getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
    ["Home", "/collections/k1"], ["Work", "/collections/k2"], ["Cabin", "/collections/k3"],
  ]);

  // A plain space could let a count wrap away from its name, so each count follows its name after a non-breaking one.
  expect(split.textContent).toMatch(/Home\u00a0201/);

  expect(tiles()).toEqual(["6 lent out now", "2 you're holding", "31 lent, all time", "14 borrowed, all time"]);
  expect(new Set(tileItems().map((li) => li.parentElement)).size).toBe(1);
  expect(within(tile("6 lent out now")).getByRole("link", { name: "6 lent out now" })).toHaveAttribute("href", OUT_PEEK_HREF);
  expect(within(tile("2 you're holding")).getByRole("link", { name: "2 you're holding" })).toHaveAttribute("href", "/holding");
  expect(within(tile("31 lent, all time")).queryByRole("link")).not.toBeInTheDocument();
  expect(within(tile("14 borrowed, all time")).queryByRole("link")).not.toBeInTheDocument();

  expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
    "Added each year", "Top authors", "Friends", "Most travelled", "Labels",
  ]);
  expect(screen.getByText(text("LI", "Le Guin 5 books"))).toBeInTheDocument();
  expect(screen.getByText(text("LI", "Lent to 9 friends"))).toBeInTheDocument();
  expect(screen.getByText(text("LI", "Sam borrows most (8)"))).toBeInTheDocument();
  expect(screen.getByText(text("LI", "You borrow most from Priya (5)"))).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "The Dispossessed lent 5 times" })).toHaveAttribute("href", "/copies/c9");
  expect(screen.getByText("189 of 247 labelled")).toBeInTheDocument();
});

test("zero tiles are hidden", () => {
  render(<MeStats stats={imported} />);
  expect(tiles()).toHaveLength(0);
  expect(screen.queryByText(/lent out now|you're holding|all time/)).not.toBeInTheDocument();
  expect(screen.getByText(text("P", "200 books across 1 collection"))).toBeInTheDocument();
  expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Added each year", "Top authors", "Labels"]);
  expect(screen.getByRole("table", { name: "Books added each year" })).toBeInTheDocument();
  expect(screen.getByText("0 of 200 labelled")).toBeInTheDocument();
});

test("one tile at zero is hidden and the others stay", () => {
  render(<MeStats stats={{ ...full, holdingNow: 0 }} />);
  expect(tiles()).toEqual(["6 lent out now", "31 lent, all time", "14 borrowed, all time"]);
});

test("one collection has no split", () => {
  render(<MeStats stats={imported} />);
  expect(screen.queryByRole("link", { name: "Home" })).not.toBeInTheDocument();
  expect(screen.queryByText(/·/)).not.toBeInTheDocument();
});

test("the chart has a text equivalent", () => {
  render(<MeStats stats={full} />);
  const table = screen.getByRole("table", { name: "Books added each year" });
  expect(within(table).getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["Year", "Books"]);
  const rows = within(table).getAllByRole("row").slice(1);
  expect(rows.map((r) => within(r).getAllByRole("cell").map((c) => c.textContent))).toEqual([
    ["2023", "40"], ["2024", "0"], ["2025", "160"], ["2026", "47"],
  ]);
  const bars = document.querySelector(".me-bars")!;
  expect(bars).toHaveAttribute("aria-hidden", "true");
  const drawn = [...bars.querySelectorAll<HTMLElement>(".me-bar")];
  expect(drawn.map((b) => b.style.height)).toEqual(["25%", "0%", "100%", "29.375%"]);
  // A small year still shows above the baseline; a zero year does not.
  expect(drawn.map((b) => b.style.minHeight)).toEqual(["2px", "", "2px", "2px"]);
});

test("singular counts", () => {
  render(<MeStats stats={{
    ...full, owned: 1, collections: [{ id: "k1", name: "Home", count: 1 }], labelled: 1, addedByYear: [{ year: 2026, count: 1 }],
    lentTo: 1, mostTravelled: { ...full.mostTravelled!, loans: 1 }, topAuthors: [],
  }} />);
  expect(screen.getByText(text("P", "1 book across 1 collection"))).toBeInTheDocument();
  expect(screen.getByText(text("LI", "Lent to 1 friend"))).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "The Dispossessed lent 1 time" })).toBeInTheDocument();
  expect(screen.getByText("1 of 1 labelled")).toBeInTheDocument();
});

test("friend lines show only when they have something to say", () => {
  render(<MeStats stats={{ ...full, lentTo: 0, topBorrower: null }} />);
  expect(screen.queryByText(/Lent to|borrows most/)).not.toBeInTheDocument();
  expect(screen.getByText(text("LI", "You borrow most from Priya (5)"))).toBeInTheDocument();
});

test("with no friend lines there is no Friends section", () => {
  render(<MeStats stats={{ ...full, lentTo: 0, topBorrower: null, topLender: null }} />);
  expect(screen.queryByRole("heading", { name: "Friends" })).not.toBeInTheDocument();
});

test("an empty member sees one line and Pair", () => {
  render(<MeStats stats={empty} />);
  expect(screen.getByText("Your shelves are empty so far.")).toBeInTheDocument();
  expect(screen.getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual([["Pair your first book", "/pair"]]);
  expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  expect(screen.queryByText(/books across/)).not.toBeInTheDocument();
  expect(tiles()).toHaveLength(0);
});

test("a borrower only sees no total", () => {
  render(<MeStats stats={borrower} />);
  expect(screen.getByText("You don't own any books here yet.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Pair a book" })).toHaveAttribute("href", "/pair");
  expect(screen.queryByText(/books across/)).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "1 you're holding" })).toHaveAttribute("href", "/holding");
  expect(tiles()).toEqual(["1 you're holding", "3 borrowed, all time"]);
  expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Friends"]);
  expect(screen.getByText(text("LI", "You borrow most from Priya (3)"))).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.queryByText(/labelled/)).not.toBeInTheDocument();
});

test("a removed friend is labelled as removed", () => {
  const gone = { ...sam, removed: true as const };
  render(<MeStats stats={{ ...full, topBorrower: { who: { kind: "member", person: gone }, loans: 8 }, topLender: { who: { ...priya, removed: true }, loans: 5 } }} />);
  expect(screen.getByText(text("LI", "Sam (no longer a member) borrows most (8)"))).toBeInTheDocument();
  expect(screen.getByText(text("LI", "You borrow most from Priya (no longer a member) (5)"))).toBeInTheDocument();
});

test("a placeholder borrower shows by name", () => {
  render(<MeStats stats={{ ...full, topBorrower: { who: { kind: "person", id: "p1", name: "Grandad" }, loans: 4 } }} />);
  expect(screen.getByText(text("LI", "Grandad borrows most (4)"))).toBeInTheDocument();
});

// The switch and the monthly chart.
const bars = () => [...document.querySelectorAll<HTMLElement>(".me-bars .me-bar")];
const monthRows = (year: number) =>
  within(screen.getByRole("table", { name: `Books added each month in ${year}` })).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent));
const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");

test("the chart opens on Yearly and switches to Monthly", async () => {
  const user = userEvent.setup();
  render(<MeStats stats={full} />);
  expect(pressed("Yearly")).toBe("true");
  expect(pressed("Monthly")).toBe("false");
  expect(screen.getByRole("heading", { level: 2, name: "Added each year" })).toBeInTheDocument();
  expect(screen.getByRole("table", { name: "Books added each year" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Monthly" }));
  expect(pressed("Monthly")).toBe("true");
  expect(pressed("Yearly")).toBe("false");
  expect(screen.getByRole("heading", { level: 2, name: "Added in 2026" })).toBeInTheDocument();
  expect(screen.getByText("47 books")).toBeInTheDocument();
  const rows = monthRows(2026);
  expect(rows).toHaveLength(12);
  expect(rows[0]).toEqual(["January", "0"]);
  expect(rows[2]).toEqual(["March", "47"]);
  expect(bars()).toHaveLength(12);
  // Each year is drawn to its own busiest month, not the busiest of all years.
  expect(bars()[2].style.height).toBe("100%");
});

test("Monthly steps through the years and stops at each end", async () => {
  const user = userEvent.setup();
  render(<MeStats stats={full} />);
  await user.click(screen.getByRole("button", { name: "Monthly" }));
  expect(screen.getByRole("button", { name: "Next year" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Previous year" }));
  expect(screen.getByRole("heading", { level: 2, name: "Added in 2025" })).toBeInTheDocument();
  expect(screen.getByText("160 books")).toBeInTheDocument();
  expect(monthRows(2025)[8]).toEqual(["September", "60"]);
  await user.click(screen.getByRole("button", { name: "Previous year" }));
  expect(screen.getByRole("heading", { level: 2, name: "Added in 2024" })).toBeInTheDocument();
  expect(screen.getByText("No books added in 2024.")).toBeInTheDocument();
  expect(bars()).toHaveLength(0);
  expect(document.querySelector(".me-year-total")).toBeEmptyDOMElement();
  await user.click(screen.getByRole("button", { name: "Previous year" }));
  expect(screen.getByRole("heading", { level: 2, name: "Added in 2023" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Previous year" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Next year" })).toBeEnabled();
});

test("the busiest month fills the chart; an empty month is the baseline", async () => {
  const user = userEvent.setup();
  const { unmount } = render(<MeStats stats={full} />);
  await user.click(screen.getByRole("button", { name: "Monthly" }));
  await user.click(screen.getByRole("button", { name: "Previous year" }));
  expect(bars().map((b) => b.style.height)).toEqual(["100%", "0%", "0%", "0%", "0%", "0%", "0%", "0%", "60%", "0%", "0%", "0%"]);
  expect(bars()[0].style.minHeight).toBe("2px");
  expect(bars()[1].style.minHeight).toBe("");
  unmount();

  render(<MeStats stats={{ ...full, addedByMonth: [{ year: 2026, month: 5, count: 200 }, { year: 2026, month: 6, count: 1 }] }} />);
  await user.click(screen.getByRole("button", { name: "Monthly" }));
  expect(bars()[5].style.height).toBe("0.5%");
  expect(bars()[5].style.minHeight).toBe("2px");
  expect(bars()[0].style.minHeight).toBe("");
  expect(document.querySelector(".me-chart-months .me-bars")).toHaveAttribute("aria-hidden", "true");
  expect(document.querySelector(".me-months")).toHaveAttribute("aria-hidden", "true");
  expect([...document.querySelectorAll(".me-months > *")].map((e) => e.textContent)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]);
});

test("one year of books: both arrows disabled", async () => {
  const user = userEvent.setup();
  render(<MeStats stats={{ ...full, addedByYear: [{ year: 2026, count: 3 }], addedByMonth: [{ year: 2026, month: 11, count: 3 }] }} />);
  await user.click(screen.getByRole("button", { name: "Monthly" }));
  expect(screen.getByRole("button", { name: "Previous year" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Next year" })).toBeDisabled();
  expect(screen.getByText("3 books")).toBeInTheDocument();
  expect(bars()).toHaveLength(12);
});

test("back to Yearly shows the yearly chart", async () => {
  const user = userEvent.setup();
  render(<MeStats stats={full} />);
  await user.click(screen.getByRole("button", { name: "Monthly" }));
  await user.click(screen.getByRole("button", { name: "Yearly" }));
  expect(screen.getByRole("heading", { level: 2, name: "Added each year" })).toBeInTheDocument();
  expect(screen.getByRole("table", { name: "Books added each year" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Next year" })).not.toBeInTheDocument();
  expect(bars()).toHaveLength(4);
});

test("a member with no books has no switch", () => {
  render(<MeStats stats={borrower} />);
  expect(screen.queryByRole("button", { name: "Monthly" })).not.toBeInTheDocument();
});

test("Yearly and back to Monthly keeps the year you stepped to", async () => {
  const user = userEvent.setup();
  render(<MeStats stats={full} />);
  await user.click(screen.getByRole("button", { name: "Monthly" }));
  await user.click(screen.getByRole("button", { name: "Previous year" }));
  await user.click(screen.getByRole("button", { name: "Yearly" }));
  await user.click(screen.getByRole("button", { name: "Monthly" }));
  expect(screen.getByRole("heading", { level: 2, name: "Added in 2025" })).toBeInTheDocument();
});

test("the year stays put when the stats change under it", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<MeStats stats={full} />);
  await user.click(screen.getByRole("button", { name: "Monthly" }));
  await user.click(screen.getByRole("button", { name: "Previous year" }));
  rerender(<MeStats stats={{ ...full, addedByYear: [{ year: 2022, count: 0 }, ...full.addedByYear] }} />);
  expect(screen.getByRole("heading", { level: 2, name: "Added in 2025" })).toBeInTheDocument();
});

test("reaching an end of the years moves focus to the other arrow", async () => {
  const user = userEvent.setup();
  render(<MeStats stats={full} />);
  await user.click(screen.getByRole("button", { name: "Monthly" }));
  const prev = screen.getByRole("button", { name: "Previous year" });
  prev.focus();
  await user.keyboard("{Enter}{Enter}{Enter}");
  expect(prev).toBeDisabled();
  expect(screen.getByRole("button", { name: "Next year" })).toHaveFocus();
  await user.keyboard("{Enter}{Enter}{Enter}");
  expect(screen.getByRole("button", { name: "Next year" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Previous year" })).toHaveFocus();
});

test("stepping is announced, and the first render is not", async () => {
  const user = userEvent.setup();
  render(<MeStats stats={full} />);
  await user.click(screen.getByRole("button", { name: "Monthly" }));
  const live = document.querySelector("[aria-live='polite']")!;
  expect(live).toBeInTheDocument();
  expect(live.textContent).toBe("");
  await user.click(screen.getByRole("button", { name: "Previous year" }));
  expect(live.textContent).toBe("2025, 160 books");
  await user.click(screen.getByRole("button", { name: "Previous year" }));
  expect(live.textContent).toBe("No books added in 2024");
});

test("the hidden tables sit in a hidden wrapper, so they can't widen the page", async () => {
  const user = userEvent.setup();
  render(<MeStats stats={full} />);
  const wrapped = () => screen.getAllByRole("table", { hidden: true }).every((t) => t.parentElement?.classList.contains("visually-hidden") && !t.classList.contains("visually-hidden"));
  expect(wrapped()).toBe(true);
  await user.click(screen.getByRole("button", { name: "Monthly" }));
  expect(wrapped()).toBe(true);
  expect(screen.getByRole("table", { name: "Books added each month in 2026" })).toBeInTheDocument();
});

test("with two years, focus still lands on the other arrow", async () => {
  const user = userEvent.setup();
  render(<MeStats stats={{ ...full, addedByYear: [{ year: 2025, count: 160 }, { year: 2026, count: 47 }] }} />);
  await user.click(screen.getByRole("button", { name: "Monthly" }));
  screen.getByRole("button", { name: "Previous year" }).focus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("button", { name: "Next year" })).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("button", { name: "Previous year" })).toHaveFocus();
});

test("a tap that doesn't focus the arrow doesn't move focus to the other one", () => {
  render(<MeStats stats={{ ...full, addedByYear: [{ year: 2025, count: 160 }, { year: 2026, count: 47 }] }} />);
  fireEvent.click(screen.getByRole("button", { name: "Monthly" }));
  fireEvent.click(screen.getByRole("button", { name: "Previous year" }));
  expect(screen.getByRole("button", { name: "Previous year" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Next year" })).not.toHaveFocus();
});
