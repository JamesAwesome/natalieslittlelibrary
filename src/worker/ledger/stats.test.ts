import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test } from "vitest";
import { resetDatabase } from "../../../test/reset";
import { invariantViolations } from "../../../test/invariant";
import { DUNE, EMMA, homeCopy, insertMembers, kim, make, mint, natalie, ok, sam } from "../../../test/ledger-fixtures";
import type { ImportRow, Member } from "../../shared/types";

beforeEach(async () => {
  await resetDatabase(env.DB);
  await insertMembers();
});
afterEach(async () => {
  expect(await invariantViolations(env.DB)).toEqual([]);
});

type Ledger = ReturnType<typeof make>["ledger"];

// The import drops a date after tomorrow, so every test that imports dates sets the clock first.
function clocked(at: number) {
  const clock = { at };
  return { clock, ...make({ now: () => clock.at }) };
}

const row = (title: string, addedOn: string | null = null, authors = ["A. Writer"]): ImportRow => ({ title, authors, isbn: null, addedOn });

async function copyIdOf(title: string): Promise<string> {
  return (await env.DB.prepare("select c.id from copies c join books b on b.id = c.book_id where b.title = ?").bind(title).first<{ id: string }>())!.id;
}

async function addIsbn(ledger: Ledger, owner: Member, isbn: string): Promise<string> {
  const [code] = await mint(ledger);
  return ok(await ledger.add(owner, { code, book: { isbn } })).copyId;
}

const lend = async (ledger: Ledger, by: Member, copyId: string, to: { member: string } | { name: string }) =>
  ok(await ledger.act(by, { type: "lend", copyId, to }));

test("the now counts match the screens they open", async () => {
  const { ledger } = make();
  await homeCopy(ledger);
  const emma = await addIsbn(ledger, natalie, EMMA.isbn!);
  await lend(ledger, natalie, emma, { member: sam.id });
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Unlabelled")] }));
  await lend(ledger, natalie, await copyIdOf("Unlabelled"), { name: "Ann" });

  const mine = await ledger.stats(natalie);
  const { collections } = ok(await ledger.collectionsOf(natalie.id));
  const items = (await Promise.all(collections.map(async (k) => ok(await ledger.shelf(k.id, null)).items))).flat();
  expect(mine.owned).toBe(3);
  expect(mine.outNow).toBe(2);
  expect(mine.outNow).toBe(items.filter((i) => !i.home).length);
  expect(mine.labelled).toBe(2);
  expect(mine.labelled).toBe(items.filter((i) => i.labelled).length);
  expect((await ledger.holding(sam)).length).toBe(1);
  expect((await ledger.stats(sam)).holdingNow).toBe(1);
});

test("collections include empty ones, with counts", async () => {
  const { ledger } = make();
  await homeCopy(ledger);
  await addIsbn(ledger, natalie, EMMA.isbn!);
  const cabin = ok(await ledger.createCollection(natalie, "Cabin"));

  const mine = await ledger.stats(natalie);
  const { collections } = ok(await ledger.collectionsOf(natalie.id));
  expect(mine.collections.map((k) => k.id)).toEqual(collections.map((k) => k.id));
  expect(mine.collections).toContainEqual({ id: cabin.id, name: "Cabin", count: 0 });
  expect(mine.collections.reduce((n, k) => n + k.count, 0)).toBe(mine.owned);
  expect(mine.owned).toBe(2);
});

test("a copy with no collection_id counts in its owner's default", async () => {
  const { ledger } = make();
  const { copyId } = await homeCopy(ledger);
  await addIsbn(ledger, natalie, EMMA.isbn!);
  ok(await ledger.createCollection(natalie, "Cabin"));
  const { collection_id: home } = (await env.DB.prepare("select collection_id from copies where id = ?").bind(copyId).first<{ collection_id: string }>())!;
  // The rollout-era state old code left behind; put back after, so the invariant check holds.
  await env.DB.prepare("update copies set collection_id = null where id = ?").bind(copyId).run();
  const mine = await ledger.stats(natalie);
  await env.DB.prepare("update copies set collection_id = ? where id = ?").bind(home, copyId).run();

  expect(mine.collections.find((k) => k.id === home)).toMatchObject({ count: 2 });
  expect(mine.collections.reduce((n, k) => n + k.count, 0)).toBe(mine.owned);
  expect(mine.owned).toBe(2);
});

test("a loan survives a give, and the new owner doesn't inherit it", async () => {
  const { ledger } = make();
  const { copyId } = await homeCopy(ledger);
  await lend(ledger, natalie, copyId, { member: sam.id });
  ok(await ledger.act(natalie, { type: "return", copyId }));
  ok(await ledger.act(natalie, { type: "give", copyId, to: kim.id }));

  const n = await ledger.stats(natalie);
  expect(n).toMatchObject({ lentAllTime: 1, owned: 0, mostTravelled: null });
  expect(await ledger.stats(kim)).toMatchObject({ lentAllTime: 0, owned: 1, mostTravelled: null, topBorrower: null });
});

test("a friend's own claim is a loan", async () => {
  const { ledger } = make();
  const { code, copyId } = await homeCopy(ledger);
  ok(await ledger.act(sam, { type: "claim", code }));

  const n = await ledger.stats(natalie);
  expect(n.lentAllTime).toBe(1);
  expect(n.topBorrower).toEqual({ who: { kind: "member", person: { id: sam.id, name: "Sam", pictureUrl: null } }, loans: 1 });
  expect(n.mostTravelled).toEqual({ copyId, book: DUNE, loans: 1 });
  const s = await ledger.stats(sam);
  expect(s.borrowedAllTime).toBe(1);
  expect(s.topLender).toEqual({ who: { id: natalie.id, name: "Natalie", pictureUrl: natalie.pictureUrl }, loans: 1 });
});

test("a placeholder later linked counts as that member borrowing", async () => {
  const { ledger } = make();
  const { copyId } = await homeCopy(ledger);
  await lend(ledger, natalie, copyId, { name: "Sammy" });
  const [sammy] = await ledger.people(natalie);
  ok(await ledger.linkPerson(natalie, sammy.id, sam.id));
  expect((await ledger.stats(sam)).borrowedAllTime).toBe(1);

  // linkPerson hands Dune to Sam, so the direct lend is of a second copy.
  await lend(ledger, natalie, await addIsbn(ledger, natalie, EMMA.isbn!), { member: sam.id });
  expect(await ledger.stats(natalie)).toMatchObject({ lentAllTime: 2, lentTo: 1, topBorrower: { who: { kind: "member", person: { id: sam.id } }, loans: 2 } });
  expect((await ledger.stats(sam)).borrowedAllTime).toBe(2);
});

test("an unlinked placeholder is shown by its name", async () => {
  const { ledger } = make();
  const { copyId } = await homeCopy(ledger);
  await lend(ledger, natalie, copyId, { name: "Ann" });
  const [ann] = await ledger.people(natalie);
  expect((await ledger.stats(natalie)).topBorrower).toEqual({ who: { kind: "person", id: ann.id, name: "Ann" }, loans: 1 });
});

test("the owner at the time comes from the whole history", async () => {
  const { ledger } = make();
  const { copyId } = await homeCopy(ledger);
  ok(await ledger.act(natalie, { type: "give", copyId, to: kim.id }));
  await lend(ledger, kim, copyId, { member: sam.id });

  const s = await ledger.stats(sam);
  expect(s.borrowedAllTime).toBe(1);
  expect(s.topLender).toEqual({ who: { id: kim.id, name: "Kim", pictureUrl: null }, loans: 1 });
  expect((await ledger.stats(natalie)).lentAllTime).toBe(0);
});

// Also the lender side, and a borrower reached through a placeholder linked to the removed member (Review Focus 4).
test("a removed top borrower shows as removed", async () => {
  const { ledger } = make();
  const { copyId } = await homeCopy(ledger);
  await lend(ledger, natalie, copyId, { name: "Sammy" });
  const [sammy] = await ledger.people(natalie);
  ok(await ledger.linkPerson(natalie, sammy.id, sam.id));
  await lend(ledger, natalie, await addIsbn(ledger, natalie, EMMA.isbn!), { member: sam.id });
  const samsDune = await addIsbn(ledger, sam, DUNE.isbn!);
  await lend(ledger, sam, samsDune, { member: natalie.id });
  await env.DB.prepare("update members set removed_at = 5 where id = ?").bind(sam.id).run();

  const n = await ledger.stats(natalie);
  const removedSam = { id: sam.id, name: "Sam", pictureUrl: null, removed: true };
  expect(n.topBorrower).toEqual({ who: { kind: "member", person: removedSam }, loans: 2 });
  expect(n.topLender).toEqual({ who: removedSam, loans: 1 });
});

test("a borrower known only through a placeholder linked to a removed member shows as removed", async () => {
  const { ledger } = make();
  const { copyId } = await homeCopy(ledger);
  await lend(ledger, natalie, copyId, { name: "Sammy" });
  const [sammy] = await ledger.people(natalie);
  ok(await ledger.linkPerson(natalie, sammy.id, sam.id));
  await env.DB.prepare("update members set removed_at = 5 where id = ?").bind(sam.id).run();

  // No event names Sam but through the placeholder, so his name can only come from its link.
  expect((await ledger.stats(natalie)).topBorrower).toEqual({
    who: { kind: "member", person: { id: sam.id, name: "Sam", pictureUrl: null, removed: true } },
    loans: 1,
  });
});

test("the years run on to now with no copy added this year", async () => {
  const { ledger } = clocked(Date.UTC(2026, 5, 1));
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Old", "2019-03-01"), row("Middle", "2021-06-01")] }));
  expect((await ledger.stats(natalie)).addedByYear).toEqual(
    Array.from({ length: 8 }, (_, i) => ({ year: 2019 + i, count: i === 0 || i === 2 ? 1 : 0 })),
  );
});

test("added each year runs from the first year to now, zeros included", async () => {
  const { ledger, clock } = clocked(Date.UTC(2026, 5, 1));
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Old", "2019-03-01"), row("Middle", "2021-06-01")] }));
  await homeCopy(ledger);
  const years = (counts: Record<number, number>) =>
    Array.from({ length: 8 }, (_, i) => ({ year: 2019 + i, count: counts[2019 + i] ?? 0 }));
  expect((await ledger.stats(natalie)).addedByYear).toEqual(years({ 2019: 1, 2021: 1, 2026: 1 }));

  // A copy given to Natalie counts in the year she was given it, not the year Kim added it.
  ok(await ledger.importCopies(kim, { collectionId: null, rows: [row("Kim's", "2020-04-01")] }));
  clock.at = Date.UTC(2026, 6, 1);
  ok(await ledger.act(kim, { type: "give", copyId: await copyIdOf("Kim's"), to: natalie.id }));
  expect((await ledger.stats(natalie)).addedByYear).toEqual(years({ 2019: 1, 2021: 1, 2026: 2 }));
  expect((await ledger.stats(kim)).addedByYear).toEqual([]);
});

test("added each month lists the months with books, oldest first", async () => {
  const { ledger } = clocked(Date.UTC(2026, 5, 1));
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("A", "2019-03-01"), row("B", "2019-03-20"), row("C", "2021-06-01")] }));
  await homeCopy(ledger);
  expect((await ledger.stats(natalie)).addedByMonth).toEqual([
    { year: 2019, month: 3, count: 2 },
    { year: 2021, month: 6, count: 1 },
    { year: 2026, month: 6, count: 1 },
  ]);
});

test("a month at the edge of the year falls where its year does", async () => {
  const { ledger } = clocked(Date.UTC(2025, 11, 31, 23, 30));
  await homeCopy(ledger);
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Last", "2025-12-31"), row("First", "2025-01-01")] }));
  const { addedByMonth, addedByYear } = await ledger.stats(natalie);
  expect(addedByMonth).toEqual([{ year: 2025, month: 1, count: 1 }, { year: 2025, month: 12, count: 2 }]);
  for (const { year, count } of addedByYear) {
    expect(addedByMonth.filter((m) => m.year === year).reduce((n, m) => n + m.count, 0)).toBe(count);
  }
});

test("the months come out oldest first however the copies arrived", async () => {
  const { ledger, clock } = clocked(Date.UTC(2026, 5, 1));
  await homeCopy(ledger);
  ok(await ledger.importCopies(natalie, {
    collectionId: null,
    rows: [row("A", "2025-10-05"), row("B", "2025-02-05"), row("C", "2021-02-05"), row("D", "2019-11-05")],
  }));
  ok(await ledger.importCopies(kim, { collectionId: null, rows: [row("Kim's", "2010-04-01")] }));
  clock.at = Date.UTC(2026, 6, 15);
  ok(await ledger.act(kim, { type: "give", copyId: await copyIdOf("Kim's"), to: natalie.id }));
  expect((await ledger.stats(natalie)).addedByMonth).toEqual([
    { year: 2019, month: 11, count: 1 },
    { year: 2021, month: 2, count: 1 },
    { year: 2025, month: 2, count: 1 },
    { year: 2025, month: 10, count: 1 },
    { year: 2026, month: 6, count: 1 },
    { year: 2026, month: 7, count: 1 },
  ]);
});

test("a given copy counts in the month it was given", async () => {
  const { ledger, clock } = clocked(Date.UTC(2026, 5, 1));
  ok(await ledger.importCopies(kim, { collectionId: null, rows: [row("Kim's", "2020-04-01")] }));
  clock.at = Date.UTC(2026, 6, 15);
  ok(await ledger.act(kim, { type: "give", copyId: await copyIdOf("Kim's"), to: natalie.id }));
  expect((await ledger.stats(natalie)).addedByMonth).toEqual([{ year: 2026, month: 7, count: 1 }]);
  expect((await ledger.stats(kim)).addedByMonth).toEqual([]);
});

test("a date ahead of now extends the chart to it", async () => {
  const { ledger } = clocked(Date.UTC(2026, 11, 31, 23));
  await homeCopy(ledger);
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("New Year", "2027-01-01")] }));
  expect((await ledger.stats(natalie)).addedByYear).toEqual([{ year: 2026, count: 1 }, { year: 2027, count: 1 }]);
});

test("top authors count distinct books, need two, keep three, break ties by name", async () => {
  const { ledger } = make();
  await addIsbn(ledger, natalie, DUNE.isbn!);
  await addIsbn(ledger, natalie, DUNE.isbn!); // two copies of one book count once
  await addIsbn(ledger, natalie, EMMA.isbn!);
  ok(await ledger.importCopies(natalie, {
    collectionId: null,
    rows: [
      row("Children of Dune", null, ["Frank Herbert"]),
      row("Persuasion", null, ["Jane Austen"]),
      row("Mansfield Park", null, ["Jane Austen"]),
      row("Ancillary Justice", null, ["Ann Leckie"]),
      row("Ancillary Sword", null, ["Ann Leckie"]),
      row("A Wizard of Earthsea", null, ["Ursula K. Le Guin"]),
      row("The Left Hand of Darkness", null, ["Ursula K. Le Guin"]),
      row("Only One", null, ["Solo Writer", "Solo Writer"]), // named twice on one book, still one book
    ],
  }));
  const mine = await ledger.stats(natalie);
  expect(mine.owned).toBe(11);
  expect(mine.topAuthors).toEqual([
    { name: "Jane Austen", books: 3 },
    { name: "Ann Leckie", books: 2 },
    { name: "Frank Herbert", books: 2 },
  ]);
});

test("two typed copies of one book with no ISBN count as one book", async () => {
  const { ledger } = make();
  for (const title of ["The Dispossessed", "The Dispossessed", "The Lathe of Heaven"]) {
    const [code] = await mint(ledger);
    ok(await ledger.add(natalie, { code, book: { title, authors: ["Ursula K. Le Guin"] } }));
  }
  const mine = await ledger.stats(natalie);
  expect(mine.owned).toBe(3);
  expect(mine.topAuthors).toEqual([{ name: "Ursula K. Le Guin", books: 2 }]);
});

test("a member with nothing gets zeros, empty lists and nulls", async () => {
  const { ledger } = make();
  expect(await ledger.stats(kim)).toEqual({
    owned: 0, collections: [], outNow: 0, holdingNow: 0, lentAllTime: 0, borrowedAllTime: 0, addedByYear: [], addedByMonth: [],
    topAuthors: [], lentTo: 0, topBorrower: null, topLender: null, mostTravelled: null, labelled: 0,
  });
});

test("a member with 120 copies gets their stats", async () => {
  const { ledger } = make();
  const titles = Array.from({ length: 120 }, (_, i) => `Book ${String(i + 1).padStart(3, "0")}`);
  for (let i = 0; i < titles.length; i += 20) {
    ok(await ledger.importCopies(natalie, { collectionId: null, rows: titles.slice(i, i + 20).map((t) => row(t)) }));
  }
  await lend(ledger, natalie, await copyIdOf("Book 042"), { member: sam.id });
  expect(await ledger.stats(natalie)).toMatchObject({ owned: 120, lentAllTime: 1, outNow: 1 });
  expect((await ledger.stats(sam)).borrowedAllTime).toBe(1);
});
