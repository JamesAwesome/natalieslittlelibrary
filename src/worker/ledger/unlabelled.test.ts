import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { BookInfo, ImportRow } from "../../shared/types";
import { LookupUnavailable } from "../booklookup";
import { resetDatabase } from "../../../test/reset";
import { invariantViolations } from "../../../test/invariant";
import { gated, racing, run } from "../../../test/racing";
import { DUNE, EMMA, asCopy, count, homeCopy, insertMembers, make, mint, natalie, ok, sam } from "../../../test/ledger-fixtures";

beforeEach(async () => {
  await resetDatabase(env.DB);
  await insertMembers();
});

afterEach(async () => {
  expect(await invariantViolations(env.DB)).toEqual([]);
});

const row = (title: string, isbn: string | null = null, authors: string[] = ["A. Author"]): ImportRow => ({ title, authors, isbn, addedOn: null });
const MISSED = "9780306406157"; // a valid ISBN-13 the lookup does not know

const found = (...books: BookInfo[]) => async () => new Map(books.map((b) => [b.isbn!, b]));

async function copiesOf(ownerId: string) {
  const { results } = await env.DB.prepare(
    `select c.id, c.owner_id, c.holder_member_id, c.collection_id, c.import_isbn, b.isbn, b.title, b.cover_url,
       (select count(*) from labels l where l.copy_id = c.id) as labels
     from copies c join books b on b.id = c.book_id where c.owner_id = ? order by b.title`,
  ).bind(ownerId).all<{ id: string; owner_id: string; holder_member_id: string; collection_id: string; import_isbn: string | null; isbn: string | null; title: string; cover_url: string | null; labels: number }>();
  return results;
}

test("an import adds unlabelled copies owned and held by the importer, in the chosen collection, each with one added event", async () => {
  const { ledger } = make();
  const beach = ok(await ledger.createCollection(natalie, "Beach house"));
  const r = ok(await ledger.importCopies(natalie, { collectionId: beach.id, rows: [row("Alpha"), row("Beta")] }));
  expect(r).toEqual({ added: 2, skipped: 0, dated: 0, filled: 0 });
  const copies = await copiesOf(natalie.id);
  expect(copies.map((c) => [c.title, c.holder_member_id, c.collection_id, c.labels])).toEqual([
    ["Alpha", natalie.id, beach.id, 0],
    ["Beta", natalie.id, beach.id, 0],
  ]);
  const { results } = await env.DB.prepare("select copy_id, type, actor_id from events").all<{ copy_id: string; type: string; actor_id: string }>();
  expect(results.map((e) => [e.type, e.actor_id]).sort()).toEqual([["added", natalie.id], ["added", natalie.id]]);
  expect(new Set(results.map((e) => e.copy_id)).size).toBe(2);
});

test("an import with no collection goes into the default, creating Home library", async () => {
  const { ledger } = make();
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Alpha")] }));
  const k = await env.DB.prepare("select id, name, is_default from collections where owner_id = ?").bind(natalie.id).all<{ id: string; name: string; is_default: number }>();
  expect(k.results.map((c) => [c.name, c.is_default])).toEqual([["Home library", 1]]);
  expect((await copiesOf(natalie.id))[0].collection_id).toBe(k.results[0].id);
});

test("a found ISBN uses the lookup's facts and cover; a missed one keeps the CSV title on a book with no ISBN and the ISBN on the copy", async () => {
  const { ledger, lookupMany } = make();
  lookupMany.mockImplementation(found(DUNE));
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("dune (csv)", DUNE.isbn), row("Left Behind", MISSED, ["T. L."])] }));
  const copies = await copiesOf(natalie.id);
  const dune = copies.find((c) => c.import_isbn === DUNE.isbn)!;
  expect([dune.isbn, dune.title, dune.cover_url]).toEqual([DUNE.isbn, "Dune", DUNE.coverUrl]);
  const missed = copies.find((c) => c.import_isbn === MISSED)!;
  expect([missed.isbn, missed.title]).toEqual([null, "Left Behind"]);
  expect(await env.DB.prepare("select count(*) as n from books where isbn = ?").bind(MISSED).first<{ n: number }>()).toEqual({ n: 0 });
});

test("an ISBN already in books is not looked up", async () => {
  const { ledger, lookupMany } = make();
  const [code] = await mint(ledger);
  ok(await ledger.add(sam, { code, book: { isbn: DUNE.isbn! } }));
  lookupMany.mockImplementation(found(EMMA));
  const r = ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Dune", DUNE.isbn), row("Emma", EMMA.isbn)] }));
  expect(r).toEqual({ added: 2, skipped: 0, dated: 0, filled: 0 });
  expect(lookupMany).toHaveBeenCalledTimes(1);
  expect(lookupMany.mock.calls[0][0]).toEqual([EMMA.isbn]);
  expect((await copiesOf(natalie.id)).map((c) => c.isbn)).toEqual([DUNE.isbn, EMMA.isbn]);
});

test("lookupMany is called once per chunk", async () => {
  const { ledger, lookupMany } = make();
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("A", DUNE.isbn), row("B", EMMA.isbn), row("C", MISSED), row("D")] }));
  expect(lookupMany).toHaveBeenCalledTimes(1);
  expect([...lookupMany.mock.calls[0][0]].sort()).toEqual([DUNE.isbn, EMMA.isbn, MISSED].sort());
});

test("a cover from lookupMany that is not https on covers.openlibrary.org is stored as null", async () => {
  const { ledger, lookupMany } = make();
  lookupMany.mockImplementation(found({ ...DUNE, coverUrl: "http://evil.test/c.jpg" }));
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Dune", DUNE.isbn)] }));
  expect((await copiesOf(natalie.id))[0].cover_url).toBeNull();
});

test("importing the same rows again adds nothing and reports them skipped", async () => {
  const { ledger, lookupMany } = make();
  lookupMany.mockImplementation(found(DUNE));
  const rows = [row("Dune", DUNE.isbn), row("Left Behind", MISSED), row("No Isbn Book", null, ["X", "Y"])];
  expect(ok(await ledger.importCopies(natalie, { collectionId: null, rows }))).toEqual({ added: 3, skipped: 0, dated: 0, filled: 0 });
  expect(ok(await ledger.importCopies(natalie, { collectionId: null, rows }))).toEqual({ added: 0, skipped: 3, dated: 0, filled: 0 });
  expect(await count("copies")).toBe(3);
  expect(await count("events")).toBe(3);
  expect(await count("books")).toBe(3); // no orphan title-only book from the skipped rows
});

test("a repeated row within one chunk is added once", async () => {
  const { ledger } = make();
  const r = ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Same"), row("Same"), row("Other", MISSED), row("Other", MISSED)] }));
  expect(r).toEqual({ added: 2, skipped: 2, dated: 0, filled: 0 });
  expect(await count("books")).toBe(2);
});

test("a row matching a copy Natalie paired by scanning is skipped", async () => {
  const { ledger } = make();
  const [code, code2] = await mint(ledger, 2);
  ok(await ledger.add(natalie, { code, book: { isbn: DUNE.isbn! } }));
  ok(await ledger.add(natalie, { code: code2, book: { title: "Typed", authors: ["Z"] } }));
  const r = ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Dune (edition)", DUNE.isbn), row("Typed", null, ["Z"]), row("Typed", null, ["Other"])] }));
  expect(r).toEqual({ added: 1, skipped: 2, dated: 0, filled: 0 });
});

test("two identical chunks at once add each book once", async () => {
  const db = gated(2);
  const a = make({ db }).ledger;
  const b = make({ db }).ledger;
  const rows = [row("One"), row("Two", MISSED)];
  const [x, y] = await Promise.all([a.importCopies(natalie, { collectionId: null, rows }), b.importCopies(natalie, { collectionId: null, rows })]);
  const added = [ok(x).added, ok(y).added].sort();
  expect(added).toEqual([0, 2]);
  expect(await count("copies")).toBe(2);
  expect(await count("books")).toBe(2);
});

test("a chunk of 21 rows, or a row with a 301-character title or an ISBN that isn't one, is invalid and writes nothing", async () => {
  const { ledger, lookupMany } = make();
  const bad: ImportRow[][] = [
    Array.from({ length: 21 }, (_, i) => row("T" + i)),
    [],
    [row("ok"), row("x".repeat(301))],
    [row("ok"), row("t", "9780306406158")],
    [row("ok"), { title: "t", authors: Array.from({ length: 11 }, () => "a"), isbn: null, addedOn: null }],
    [row("ok"), { title: "t", authors: ["a".repeat(201)], isbn: null, addedOn: null }],
    [row("ok"), { title: "t", authors: [""], isbn: null, addedOn: null }],
    [row("ok"), { title: "t", authors: ["a"] } as unknown as ImportRow],
  ];
  for (const rows of bad) {
    expect(await ledger.importCopies(natalie, { collectionId: null, rows })).toEqual({ rejected: "invalid" });
  }
  expect(await ledger.importCopies(natalie, { collectionId: null, rows: "nope" as unknown as ImportRow[] })).toEqual({ rejected: "invalid" });
  expect(await count("copies")).toBe(0);
  expect(await count("books")).toBe(0);
  expect(await count("collections")).toBe(0);
  expect(lookupMany).not.toHaveBeenCalled();
});

test("a chunk of 20 rows is accepted", async () => {
  const { ledger } = make();
  const rows = Array.from({ length: 20 }, (_, i) => row("T" + i));
  expect(ok(await ledger.importCopies(natalie, { collectionId: null, rows }))).toEqual({ added: 20, skipped: 0, dated: 0, filled: 0 });
  expect(await count("copies")).toBe(20);
});

test("an import into Sam's collection is not-found and writes nothing", async () => {
  const { ledger } = make();
  const sams = ok(await ledger.createCollection(sam, "Sam's"));
  expect(await ledger.importCopies(natalie, { collectionId: sams.id, rows: [row("A")] })).toEqual({ rejected: "not-found" });
  expect(await ledger.importCopies(natalie, { collectionId: "nope", rows: [row("A")] })).toEqual({ rejected: "not-found" });
  expect(await count("copies")).toBe(0);
  expect(await count("books")).toBe(0);
});

test("an import into a collection deleted after the read adds nothing and is not-found", async () => {
  const setup = make();
  const beach = ok(await setup.ledger.createCollection(natalie, "Beach house"));
  const { ledger } = make({ db: racing(run("delete from collections where id = ?", beach.id)) });
  expect(await ledger.importCopies(natalie, { collectionId: beach.id, rows: [row("A"), row("B", MISSED)] })).toEqual({ rejected: "not-found" });
  expect(await count("copies")).toBe(0);
  expect(await count("books")).toBe(0);
});

test("a removed importer adds nothing and is not-allowed", async () => {
  const { ledger } = make({ db: racing(run("update members set removed_at = 5 where id = ?", natalie.id)) });
  expect(await ledger.importCopies(natalie, { collectionId: null, rows: [row("A")] })).toEqual({ rejected: "not-allowed" });
  expect(await count("copies")).toBe(0);
});

test("Sam's import of the same ISBN does not skip because Natalie owns it", async () => {
  const { ledger, lookupMany } = make();
  lookupMany.mockImplementation(found(DUNE));
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Dune", DUNE.isbn), row("Left", MISSED), row("Plain")] }));
  const r = ok(await ledger.importCopies(sam, { collectionId: null, rows: [row("Dune", DUNE.isbn), row("Left", MISSED), row("Plain")] }));
  expect(r).toEqual({ added: 3, skipped: 0, dated: 0, filled: 0 });
  expect((await copiesOf(sam.id)).length).toBe(3);
});

test("scanning an imported ISBN binds the label to the imported copy: no lookup, no new copy, history added then labelled", async () => {
  const { ledger, lookup, lookupMany } = make();
  lookupMany.mockImplementation(found(DUNE));
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Dune", DUNE.isbn)] }));
  const [code] = await mint(ledger);
  const copy = ok(await ledger.add(natalie, { code, book: { isbn: DUNE.isbn! } }));
  expect(lookup).not.toHaveBeenCalled();
  expect(await count("copies")).toBe(1);
  expect(copy.code).toBe(code);
  expect(copy.history.map((h) => h.type)).toEqual(["labelled", "added"]);
  expect((await copiesOf(natalie.id))[0].labels).toBe(1);
});

test("scanning an ISBN known only as import_isbn, which the lookup still misses, binds the title-only copy", async () => {
  const { ledger, lookup } = make();
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Left Behind", MISSED)] }));
  const [code] = await mint(ledger);
  const copy = ok(await ledger.add(natalie, { code, book: { isbn: MISSED } }));
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(await count("copies")).toBe(1);
  expect([copy.book.isbn, copy.book.title, copy.code]).toEqual([null, "Left Behind", code]);
});

test("scanning an imported miss that the lookup now finds re-points the copy at the ISBN's book", async () => {
  const { ledger, lookup } = make();
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("dune (csv)", DUNE.isbn)] })); // lookupMany missed
  expect((await copiesOf(natalie.id))[0].isbn).toBeNull();
  const [code] = await mint(ledger);
  const copy = ok(await ledger.add(natalie, { code, book: { isbn: DUNE.isbn! } }));
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(copy.book).toEqual(DUNE);
  expect(copy.history.map((h) => h.type)).toEqual(["labelled", "added"]);
  expect(await count("copies")).toBe(1);
  expect(await count("books")).toBe(1); // the title-only book is gone, not orphaned
  const c = (await copiesOf(natalie.id))[0];
  expect([c.isbn, c.import_isbn, c.labels]).toEqual([DUNE.isbn, DUNE.isbn, 1]);
});

test("scanning an imported miss reuses an ISBN book that already exists, and survives a lookup that throws", async () => {
  const { ledger, lookup } = make();
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("dune (csv)", DUNE.isbn), row("emma (csv)", EMMA.isbn)] }));
  const [c1, c2, c3] = await mint(ledger, 3);
  ok(await ledger.add(sam, { code: c3, book: { isbn: DUNE.isbn! } })); // the ISBN book now exists
  lookup.mockClear();
  expect(ok(await ledger.add(natalie, { code: c1, book: { isbn: DUNE.isbn! } })).book).toEqual(DUNE);
  expect(await env.DB.prepare("select count(*) as n from books where isbn = ?").bind(DUNE.isbn).first<{ n: number }>()).toEqual({ n: 1 });
  lookup.mockImplementation(async () => { throw new Error("down"); });
  const emma = ok(await ledger.add(natalie, { code: c2, book: { isbn: EMMA.isbn! } }));
  expect([emma.book.isbn, emma.book.title]).toEqual([null, "emma (csv)"]);
});

test("enriching a scanned copy leaves the title-only book alone while another copy still uses it", async () => {
  const { ledger } = make();
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("dune (csv)", DUNE.isbn)] })); // lookupMany missed
  const [mine] = await copiesOf(natalie.id);
  const book = (await env.DB.prepare("select book_id from copies where id = ?").bind(mine.id).first<{ book_id: string }>())!.book_id;
  // No supported path makes two copies of one title-only book, so the second copy is inserted directly, a little newer.
  await env.DB.prepare("insert into copies (id, book_id, owner_id, holder_member_id, collection_id, created_at) values ('c-other', ?, ?, ?, ?, 5000)")
    .bind(book, natalie.id, natalie.id, mine.collection_id)
    .run();
  const [code] = await mint(ledger);
  expect(ok(await ledger.add(natalie, { code, book: { isbn: DUNE.isbn! } })).copyId).toBe(mine.id);
  expect(await env.DB.prepare("select title, isbn from books where id = ?").bind(book).first()).toEqual({ title: "dune (csv)", isbn: null });
  const other = await env.DB.prepare("select book_id, owner_id from copies where id = 'c-other'").first();
  expect(other).toEqual({ book_id: book, owner_id: natalie.id });
  expect((await env.DB.prepare("select b.isbn from copies c join books b on b.id = c.book_id where c.id = ?").bind(mine.id).first<{ isbn: string }>())!.isbn).toBe(DUNE.isbn);
});

test("an import whose lookup is unavailable is refused and writes nothing; the retry stores the facts", async () => {
  const { ledger, lookupMany } = make();
  lookupMany.mockImplementation(async () => { throw new LookupUnavailable(); });
  const rows = [row("Dune", DUNE.isbn), row("Plain")];
  expect(await ledger.importCopies(natalie, { collectionId: null, rows })).toEqual({ rejected: "unavailable" });
  expect(await count("copies")).toBe(0);
  expect(await count("books")).toBe(0);
  expect(await count("events")).toBe(0);
  lookupMany.mockImplementation(found(DUNE));
  expect(ok(await ledger.importCopies(natalie, { collectionId: null, rows }))).toEqual({ added: 2, skipped: 0, dated: 0, filled: 0 });
  const dune = (await copiesOf(natalie.id)).find((c) => c.import_isbn === DUNE.isbn)!;
  expect([dune.isbn, dune.title, dune.cover_url]).toEqual([DUNE.isbn, "Dune", DUNE.coverUrl]);
});

test("a re-import does not ask the lookup about ISBNs the importer already holds", async () => {
  const { ledger, lookupMany } = make();
  lookupMany.mockImplementation(found(DUNE));
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Dune", DUNE.isbn), row("Left", MISSED)] }));
  expect(lookupMany).toHaveBeenCalledTimes(1);
  lookupMany.mockClear();
  // the held Dune is not asked; Left, still title-only under its import_isbn, is asked again
  expect(ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Dune", DUNE.isbn), row("Left", MISSED)] }))).toEqual({ added: 0, skipped: 2, dated: 0, filled: 0 });
  expect(lookupMany.mock.calls.map((c) => c[0])).toEqual([[MISSED]]);
  lookupMany.mockClear();
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Dune", DUNE.isbn), row("Emma", EMMA.isbn)] }));
  expect(lookupMany.mock.calls.map((c) => c[0])).toEqual([[EMMA.isbn]]);
});

test("re-importing skips a book the importer gave away, had approved away, or released", async () => {
  const { ledger, lookupMany } = make();
  const rows = [row("Given"), row("Approved"), row("Released", MISSED)];
  ok(await ledger.importCopies(natalie, { collectionId: null, rows }));
  const idOf = async (title: string) =>
    (await env.DB.prepare("select c.id from copies c join books b on b.id = c.book_id where b.title = ?").bind(title).first<{ id: string }>())!.id;
  const [given, approved, released] = [await idOf("Given"), await idOf("Approved"), await idOf("Released")];
  ok(await ledger.act(natalie, { type: "give", copyId: given, to: sam.id }));
  ok(await ledger.act(natalie, { type: "lend", copyId: approved, to: { member: sam.id } }));
  ok(await ledger.act(sam, { type: "request", copyId: approved }));
  ok(await ledger.act(natalie, { type: "approve", copyId: approved }));
  const [code] = await mint(ledger);
  ok(await ledger.labelCopy(natalie, released, code));
  ok(await ledger.act(natalie, { type: "release", copyId: released }));
  lookupMany.mockClear();
  const before = await count("copies");
  expect(ok(await ledger.importCopies(natalie, { collectionId: null, rows }))).toEqual({ added: 0, skipped: 3, dated: 0, filled: 0 });
  expect(await count("copies")).toBe(before);
  // The released row's ISBN is held by a copy Natalie gave up, so the lookup is not asked about it.
  expect(lookupMany).not.toHaveBeenCalled();
  // Sam, who owns two of them now, is not stopped from importing the one he never had.
  expect(ok(await ledger.importCopies(sam, { collectionId: null, rows }))).toEqual({ added: 1, skipped: 2, dated: 0, filled: 0 });
});

test("re-importing skips an ISBN row the importer gave away or had approved away", async () => {
  const { ledger, lookupMany } = make();
  lookupMany.mockImplementation(found(DUNE, EMMA));
  const rows = [row("Dune", DUNE.isbn), row("Emma", EMMA.isbn)];
  ok(await ledger.importCopies(natalie, { collectionId: null, rows }));
  const idOf = async (isbn: string) =>
    (await env.DB.prepare("select c.id from copies c join books b on b.id = c.book_id where b.isbn = ?").bind(isbn).first<{ id: string }>())!.id;
  const [dune, emma] = [await idOf(DUNE.isbn!), await idOf(EMMA.isbn!)];
  ok(await ledger.act(natalie, { type: "give", copyId: dune, to: sam.id }));
  ok(await ledger.act(natalie, { type: "lend", copyId: emma, to: { member: sam.id } }));
  ok(await ledger.act(sam, { type: "request", copyId: emma }));
  ok(await ledger.act(natalie, { type: "approve", copyId: emma }));
  expect(ok(await ledger.importCopies(natalie, { collectionId: null, rows }))).toEqual({ added: 0, skipped: 2, dated: 0, filled: 0 });
  expect(await count("copies")).toBe(2);
});

test("an import that lands between add's read and its write: the label goes on the imported copy, not a second one", async () => {
  const setup = make();
  const [code] = await mint(setup.ledger);
  const importer = make();
  importer.lookupMany.mockImplementation(found(DUNE));
  const { ledger } = make({ db: racing(() => importer.ledger.importCopies(natalie, { collectionId: null, rows: [row("Dune", DUNE.isbn)] })) });
  const v = ok(await ledger.add(natalie, { code, book: { isbn: DUNE.isbn! } }));
  expect(await count("copies")).toBe(1);
  expect(v.code).toBe(code);
  expect(v.history.map((h) => h.type)).toEqual(["labelled", "added"]);
  expect((await copiesOf(natalie.id))[0].labels).toBe(1);
});

test("an import by a member who already has a default, removed in a race, is not-allowed and writes no copy", async () => {
  ok(await make().ledger.importCopies(natalie, { collectionId: null, rows: [row("First")] }));
  const { ledger } = make({ db: racing(run("update members set removed_at = 5 where id = ?", natalie.id)) });
  expect(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Second"), row("Third", MISSED)] })).toEqual({ rejected: "not-allowed" });
  expect(await count("copies")).toBe(1);
  expect(await count("books")).toBe(1);
});

test("scanning binds the oldest unlabelled copy and ignores the picked collection", async () => {
  const { ledger, lookupMany } = make();
  lookupMany.mockImplementation(found(DUNE));
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Dune", DUNE.isbn)] }));
  const beach = ok(await ledger.createCollection(natalie, "Beach house"));
  const [c1, c2] = await mint(ledger, 2);
  const first = ok(await ledger.add(natalie, { code: c1, book: { isbn: DUNE.isbn! }, collectionId: beach.id }));
  expect(first.collection?.name).toBe("Home library");
  expect(await count("copies")).toBe(1);
  // now the only copy is labelled, so the next scan makes a new copy
  const second = ok(await ledger.add(natalie, { code: c2, book: { isbn: DUNE.isbn! } }));
  expect(second.copyId).not.toBe(first.copyId);
  expect(await count("copies")).toBe(2);
});

test("a scan does not bind Sam's imported copy, and two scans race for one copy", async () => {
  const setup = make();
  ok(await setup.ledger.importCopies(sam, { collectionId: null, rows: [row("Left", MISSED)] }));
  const [c1, c2] = await mint(setup.ledger, 2);
  const mine = await setup.ledger.add(natalie, { code: c1, book: { isbn: MISSED } });
  expect(mine).toEqual({ rejected: "book-not-found" });
  ok(await setup.ledger.importCopies(natalie, { collectionId: null, rows: [row("Left", MISSED)] }));
  const db = gated(2);
  const a = make({ db }).ledger;
  const b = make({ db }).ledger;
  const [x, y] = await Promise.all([a.add(natalie, { code: c1, book: { isbn: MISSED } }), b.add(natalie, { code: c2, book: { isbn: MISSED } })]);
  const out = [x, y].map((r) => ("rejected" in r ? r.rejected : "ok")).sort();
  expect(out).toEqual(["not-allowed", "ok"]);
  expect(await count("copies")).toBe(2);
});

async function importedUnlabelled(ledger: ReturnType<typeof make>["ledger"], title = "Left Behind") {
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row(title)] }));
  return (await copiesOf(natalie.id)).find((c) => c.title === title)!.id;
}

test("labelCopy binds a label to an unlabelled copy the owner picked", async () => {
  const { ledger } = make();
  const id = await importedUnlabelled(ledger);
  const [code] = await mint(ledger);
  const v = ok(await ledger.labelCopy(natalie, id, code));
  expect(v.code).toBe(code);
  expect(v.copyId).toBe(id);
  expect(v.history.map((h) => h.type)).toEqual(["labelled", "added"]);
  const again = await ledger.view(code, natalie);
  expect(asCopy(again).copyId).toBe(id);
});

test("labelCopy re-points an imported title-only copy at the book the lookup finds", async () => {
  const { ledger, lookup } = make();
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("dune (csv)", DUNE.isbn)] })); // lookupMany missed
  const [mine] = await copiesOf(natalie.id);
  const [code] = await mint(ledger);
  const v = ok(await ledger.labelCopy(natalie, mine.id, code));
  expect(lookup).toHaveBeenCalledWith(DUNE.isbn);
  expect(v.book).toEqual(DUNE);
  expect(await count("books")).toBe(1);
  expect((await copiesOf(natalie.id))[0].labels).toBe(1);
});

test("labelCopy on an imported copy the lookup still misses, or whose lookup throws, binds it title-only", async () => {
  const { ledger, lookup } = make();
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Left Behind", MISSED), row("dune (csv)", DUNE.isbn)] }));
  const copies = await copiesOf(natalie.id);
  const [c1, c2] = await mint(ledger, 2);
  const miss = ok(await ledger.labelCopy(natalie, copies.find((c) => c.import_isbn === MISSED)!.id, c1));
  expect([miss.book.isbn, miss.book.title, miss.code]).toEqual([null, "Left Behind", c1]);
  lookup.mockImplementation(async () => { throw new Error("down"); });
  const down = ok(await ledger.labelCopy(natalie, copies.find((c) => c.import_isbn === DUNE.isbn)!.id, c2));
  expect([down.book.isbn, down.book.title, down.code]).toEqual([null, "dune (csv)", c2]);
});

test("an ISBN row also matches a copy of a book with no ISBN by exact title and authors", async () => {
  const { ledger, lookupMany } = make();
  const [code] = await mint(ledger);
  ok(await ledger.add(natalie, { code, book: { title: "Dune", authors: ["Frank Herbert"] } })); // paired by typing
  lookupMany.mockImplementation(found(DUNE));
  expect(ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Dune", DUNE.isbn, ["Frank Herbert"])] }))).toEqual({ added: 0, skipped: 1, dated: 0, filled: 1 });
  expect(await count("copies")).toBe(1);
  expect(ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Dune", MISSED, ["Someone Else"])] }))).toEqual({ added: 1, skipped: 0, dated: 0, filled: 0 });
});

test("labelCopy accepts a pasted link", async () => {
  const { ledger } = make();
  const id = await importedUnlabelled(ledger);
  const [code] = await mint(ledger);
  expect(ok(await ledger.labelCopy(natalie, id, `https://books.test/b/${code}`)).code).toBe(code);
});

test("labelCopy refuses an unminted code, a bound code, and bad input", async () => {
  const { ledger } = make();
  const id = await importedUnlabelled(ledger);
  const [code, other] = await mint(ledger, 2);
  expect(await ledger.labelCopy(natalie, id, "ZZZZZZZZZZ")).toEqual({ rejected: "label-unknown" });
  expect(await ledger.labelCopy(natalie, id, "x")).toEqual({ rejected: "label-unknown" });
  ok(await ledger.add(natalie, { code: other, book: { title: "Typed", authors: [] } }));
  expect(await ledger.labelCopy(natalie, id, other)).toEqual({ rejected: "label-in-use" });
  expect(await ledger.labelCopy(natalie, 5 as unknown as string, code)).toEqual({ rejected: "invalid" });
  expect(await count("events")).toBe(3); // the import's added, plus the typed add's added and labelled
});

test("labelCopy on a copy that already has a label is not-allowed; on someone else's copy, not-allowed; on a missing one, not-found", async () => {
  const { ledger } = make();
  const id = await importedUnlabelled(ledger);
  const [c1, c2, c3] = await mint(ledger, 3);
  ok(await ledger.labelCopy(natalie, id, c1));
  expect(await ledger.labelCopy(natalie, id, c2)).toEqual({ rejected: "not-allowed" });
  expect(await ledger.labelCopy(sam, id, c2)).toEqual({ rejected: "not-allowed" });
  const id2 = await importedUnlabelled(ledger, "Second");
  expect(await ledger.labelCopy(sam, id2, c3)).toEqual({ rejected: "not-allowed" });
  expect(await ledger.labelCopy(natalie, "no-such-copy", c3)).toEqual({ rejected: "not-found" });
  const blank = await env.DB.prepare("select copy_id from labels where code in (?, ?)").bind(c2, c3).all<{ copy_id: string | null }>();
  expect(blank.results.map((r) => r.copy_id)).toEqual([null, null]);
});

test("labelCopy by a removed member is not-allowed and changes nothing", async () => {
  const { ledger } = make({ db: racing(run("update members set removed_at = 5 where id = ?", natalie.id)) });
  const id = await importedUnlabelled(make().ledger);
  const [code] = await mint(make().ledger);
  expect(await ledger.labelCopy(natalie, id, code)).toEqual({ rejected: "not-allowed" });
  expect((await env.DB.prepare("select copy_id from labels where code = ?").bind(code).first<{ copy_id: string | null }>())!.copy_id).toBeNull();
});

test("two labels for one copy at once: one binds, one is refused, the other label stays blank", async () => {
  const setup = make();
  const id = await importedUnlabelled(setup.ledger);
  const [c1, c2] = await mint(setup.ledger, 2);
  const db = gated(2);
  const [x, y] = await Promise.all([make({ db }).ledger.labelCopy(natalie, id, c1), make({ db }).ledger.labelCopy(natalie, id, c2)]);
  const out = [x, y].map((r) => ("rejected" in r ? r.rejected : "ok")).sort();
  expect(out).toEqual(["not-allowed", "ok"]);
  const bound = await env.DB.prepare("select count(*) as n from labels where copy_id = ?").bind(id).first<{ n: number }>();
  expect(bound!.n).toBe(1);
  expect(await count("events")).toBe(2); // added, labelled
});

test("one label for two copies at once: one binds, one is label-in-use", async () => {
  const setup = make();
  const id1 = await importedUnlabelled(setup.ledger, "First");
  const id2 = await importedUnlabelled(setup.ledger, "Second");
  const [code] = await mint(setup.ledger);
  const db = gated(2);
  const [x, y] = await Promise.all([make({ db }).ledger.labelCopy(natalie, id1, code), make({ db }).ledger.labelCopy(natalie, id2, code)]);
  const out = [x, y].map((r) => ("rejected" in r ? r.rejected : "ok")).sort();
  expect(out).toEqual(["label-in-use", "ok"]);
  expect(await count("events")).toBe(3);
});

test("candidates finds the same-ISBN copy and title matches across editions", async () => {
  const { ledger, lookupMany } = make();
  lookupMany.mockImplementation(found(DUNE));
  const rows = [
    row("Dune: Deluxe Edition"),
    row("DUNE", DUNE.isbn),
    row("The Left Hand of Darkness"),
    row("Dune Messiah"),
    row("Other"),
  ];
  ok(await ledger.importCopies(natalie, { collectionId: null, rows }));
  const c = ok(await ledger.candidates(natalie, { isbn: DUNE.isbn!, title: "Dune" }));
  expect(c.sameIsbn?.book.isbn).toBe(DUNE.isbn);
  expect(c.sameIsbn?.labelled).toBe(false);
  expect(c.similar.map((s) => s.book.title)).toEqual(["Dune: Deluxe Edition"]);
  const d = ok(await ledger.candidates(natalie, { title: "the left-hand of darkness" }));
  expect(d.sameIsbn).toBeNull();
  expect(d.similar.map((s) => s.book.title)).toEqual(["The Left Hand of Darkness"]);
  // a copy known only by import_isbn is the same-ISBN copy
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Left Behind", MISSED)] }));
  expect(ok(await ledger.candidates(natalie, { isbn: MISSED })).sameIsbn?.book.title).toBe("Left Behind");
});

test("candidates never offers labelled copies, Sam's copies, or more than 10, oldest first", async () => {
  let t = 1;
  const { ledger } = make({ now: () => t++ });
  const rows = Array.from({ length: 12 }, (_, i) => row("Dune: x", null, [`A${i}`]));
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: rows.slice(0, 12) }));
  ok(await ledger.importCopies(sam, { collectionId: null, rows: [row("Dune", null, ["S"])] }));
  const { results } = await env.DB.prepare("select c.id, b.authors from copies c join books b on b.id = c.book_id where c.owner_id = ? order by b.authors").bind(natalie.id).all<{ id: string; authors: string }>();
  // age the copies in author order so "oldest first" is checkable, then label the oldest
  for (const [i, r] of results.entries()) await env.DB.prepare("update copies set created_at = ? where id = ?").bind(100 + i, r.id).run();
  const [code] = await mint(ledger);
  ok(await ledger.labelCopy(natalie, results[0].id, code));
  const c = ok(await ledger.candidates(natalie, { title: "dune" }));
  expect(c.similar.length).toBe(10);
  expect(c.similar.map((s) => s.copyId)).toEqual(results.slice(1, 11).map((r) => r.id));
  expect(c.similar.every((s) => s.owner?.id === natalie.id && !s.labelled)).toBe(true);
});

test("candidates: an empty key matches nothing; bad or missing input is invalid", async () => {
  const { ledger } = make();
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("???"), row("!!!")] }));
  expect(ok(await ledger.candidates(natalie, { title: "???" })).similar).toEqual([]);
  expect(await ledger.candidates(natalie, {})).toEqual({ rejected: "invalid" });
  expect(await ledger.candidates(natalie, { isbn: "9780306406158" })).toEqual({ rejected: "invalid" });
  expect(await ledger.candidates(natalie, { title: "" })).toEqual({ rejected: "invalid" });
  expect(await ledger.candidates(natalie, { title: "x".repeat(301) })).toEqual({ rejected: "invalid" });
});

test("candidates contain no label code", async () => {
  const { ledger, lookupMany } = make();
  lookupMany.mockImplementation(found(DUNE));
  ok(await ledger.importCopies(natalie, { collectionId: null, rows: [row("Dune", DUNE.isbn), row("Dune: Again")] }));
  const codes = await mint(ledger, 3);
  const c = ok(await ledger.candidates(natalie, { isbn: DUNE.isbn!, title: "Dune" }));
  const json = JSON.stringify(c);
  for (const code of codes) expect(json).not.toContain(code);
  expect(json).not.toContain('"code"');
  // after labelling, the candidates still show no code
  const labelled = ok(await ledger.labelCopy(natalie, c.sameIsbn!.copyId, codes[0]));
  expect(labelled.code).toBe(codes[0]);
  const after = JSON.stringify(ok(await ledger.candidates(natalie, { title: "dune" })));
  for (const code of codes) expect(after).not.toContain(code);
});

test("labelling a copy clears a removed asker's request", async () => {
  const { ledger } = make();
  const id = await importedUnlabelled(ledger);
  const [code] = await mint(ledger);
  await env.DB.prepare("update copies set holder_member_id = ?, requested_by = ?, requested_at = 7 where id = ?").bind(sam.id, sam.id, id).run();
  await env.DB.prepare("update members set removed_at = 5 where id = ?").bind(sam.id).run();
  ok(await ledger.labelCopy(natalie, id, code));
  expect(await env.DB.prepare("select requested_by, requested_at from copies where id = ?").bind(id).first()).toEqual({ requested_by: null, requested_at: null });
});

// Date Added: `addedOn` is a day, stored at noon UTC; a re-import fills a missing one and never overwrites.
const dated = (title: string, addedOn: string | null, isbn: string | null = null): ImportRow => ({ ...row(title, isbn), addedOn });
const NOW = () => Date.UTC(2026, 10, 28);
const addedAts = async () => (await env.DB.prepare("select added_at from copies order by created_at, id").all<{ added_at: number | null }>()).results.map((r) => r.added_at);
const importRows = (ledger: ReturnType<typeof make>["ledger"], ...rows: ImportRow[]) => ledger.importCopies(natalie, { collectionId: null, rows });

test("an imported row's Date Added is stored at noon UTC", async () => {
  const { ledger } = make({ now: NOW });
  expect(ok(await importRows(ledger, dated("Alpha", "2019-01-01")))).toEqual({ added: 1, skipped: 0, dated: 0, filled: 0 });
  expect(await addedAts()).toEqual([Date.UTC(2019, 0, 1, 12)]);
});

test("a re-import fills in a missing date on a copy the importer owns, once", async () => {
  const { ledger } = make({ now: NOW });
  ok(await importRows(ledger, dated("Alpha", null)));
  expect(ok(await importRows(ledger, dated("Alpha", "2019-01-01")))).toEqual({ added: 0, skipped: 1, dated: 1, filled: 0 });
  expect(await addedAts()).toEqual([Date.UTC(2019, 0, 1, 12)]);
  expect(ok(await importRows(ledger, dated("Alpha", "2019-01-01")))).toEqual({ added: 0, skipped: 1, dated: 0, filled: 0 });
});

test("a copy that already has a date keeps it", async () => {
  const { ledger } = make({ now: NOW });
  ok(await importRows(ledger, dated("Alpha", "2019-01-01")));
  expect(ok(await importRows(ledger, dated("Alpha", "2020-01-01")))).toEqual({ added: 0, skipped: 1, dated: 0, filled: 0 });
  expect(await addedAts()).toEqual([Date.UTC(2019, 0, 1, 12)]);
});

test("an undated row fills nothing and counts nothing", async () => {
  const { ledger } = make({ now: NOW });
  ok(await importRows(ledger, dated("Alpha", null)));
  expect(ok(await importRows(ledger, dated("Alpha", null)))).toEqual({ added: 0, skipped: 1, dated: 0, filled: 0 });
  expect(await addedAts()).toEqual([null]);
});

test("a paired copy that a re-import matches takes the row's date", async () => {
  const { ledger } = make({ now: NOW });
  await homeCopy(ledger);
  expect(ok(await importRows(ledger, dated("Dune", "2021-05-06", DUNE.isbn)))).toEqual({ added: 0, skipped: 1, dated: 1, filled: 0 });
  expect(await addedAts()).toEqual([Date.UTC(2021, 4, 6, 12)]);
});

test("a copy the importer gave away is not touched", async () => {
  const { ledger } = make({ now: NOW });
  ok(await importRows(ledger, dated("Alpha", null)));
  const { id } = (await env.DB.prepare("select id from copies").first<{ id: string }>())!;
  ok(await ledger.act(natalie, { type: "give", copyId: id, to: sam.id }));
  expect(ok(await importRows(ledger, dated("Alpha", "2019-01-01")))).toEqual({ added: 0, skipped: 1, dated: 0, filled: 0 });
  expect(await addedAts()).toEqual([null]);
});

test("a book listed twice in one chunk, undated then dated, is added once and not counted as already had", async () => {
  const { ledger } = make({ now: NOW });
  expect(ok(await importRows(ledger, dated("Alpha", null), dated("Alpha", "2019-01-01")))).toMatchObject({ added: 1, dated: 0, filled: 0 });
  expect(await count("copies")).toBe(1);
});

test("a row from an older client, with no addedOn key, imports", async () => {
  const { ledger } = make({ now: NOW });
  const old = { title: "Alpha", authors: ["A. Author"], isbn: null } as unknown as ImportRow;
  expect(ok(await importRows(ledger, old))).toEqual({ added: 1, skipped: 0, dated: 0, filled: 0 });
  expect(await addedAts()).toEqual([null]);
});

test("a junk addedOn is dropped and the row imports", async () => {
  const { ledger } = make({ now: NOW });
  const junk = { ...row("Beta"), addedOn: 42 } as unknown as ImportRow;
  expect(ok(await importRows(ledger, dated("Alpha", "2024-02-30"), junk))).toMatchObject({ added: 2 });
  expect(await addedAts()).toEqual([null, null]);
});

test("a removed importer's dated re-import fills nothing and is refused", async () => {
  const { ledger } = make({ now: NOW });
  ok(await importRows(ledger, dated("Alpha", null)));
  await env.DB.prepare("update members set removed_at = 5 where id = ?").bind(natalie.id).run();
  expect(await importRows(ledger, dated("Alpha", "2019-01-01"))).toEqual({ rejected: "not-allowed" });
  expect(await addedAts()).toEqual([null]);
});

test("a re-import fills a copy whose ISBN only the copy holds, even under a changed title", async () => {
  const { ledger } = make({ now: NOW });
  ok(await importRows(ledger, dated("Left Behind", null, MISSED)));
  expect(ok(await importRows(ledger, dated("Left Behind (2nd ed.)", "2019-01-01", MISSED)))).toEqual({ added: 0, skipped: 1, dated: 1, filled: 0 });
  expect(await addedAts()).toEqual([Date.UTC(2019, 0, 1, 12)]);
});

test("a re-import with an ISBN fills a copy paired by typing, by exact title and authors", async () => {
  const { ledger } = make({ now: NOW });
  const [code] = await mint(ledger);
  ok(await ledger.add(natalie, { code, book: { title: "Typed", authors: ["A. Author"] } }));
  expect(ok(await importRows(ledger, dated("Typed", "2019-01-01", MISSED)))).toEqual({ added: 0, skipped: 1, dated: 1, filled: 0 });
  expect(await addedAts()).toEqual([Date.UTC(2019, 0, 1, 12)]);
});

// A file whose ISBNs never arrived left title-only copies; a re-import of a good file fills them in.
const bookRows = async () => (await env.DB.prepare("select isbn, title from books order by title, isbn").all<{ isbn: string | null; title: string }>()).results;

test("a re-import with ISBNs fills in a title-only copy matched by exact title and authors: the ISBN's book and cover, the old book gone", async () => {
  const { ledger, lookupMany } = make();
  ok(await importRows(ledger, row("Dune", null, ["Frank Herbert"]), row("Dune", null, ["Someone Else"])));
  const herbert = (await copiesOf(natalie.id)).find((c) => c.title === "Dune" && c.import_isbn === null)!;
  lookupMany.mockImplementation(found(DUNE));
  expect(ok(await importRows(ledger, row("Dune", DUNE.isbn, ["Frank Herbert"])))).toEqual({ added: 0, skipped: 1, dated: 0, filled: 1 });
  const copies = await copiesOf(natalie.id);
  const after = copies.find((c) => c.id === herbert.id)!;
  expect([after.isbn, after.title, after.cover_url, after.import_isbn]).toEqual([DUNE.isbn, "Dune", DUNE.coverUrl, DUNE.isbn]);
  // The other author's title-only copy is untouched, and no title-only book is left without a copy.
  expect(copies.length).toBe(2);
  expect(await bookRows()).toEqual([{ isbn: null, title: "Dune" }, { isbn: DUNE.isbn, title: "Dune" }]);
});

test("a title that differs at all is not a match: the row adds a new copy and fills nothing", async () => {
  const { ledger, lookupMany } = make();
  ok(await importRows(ledger, row("Dune", null, ["Frank Herbert"])));
  lookupMany.mockImplementation(found(DUNE));
  expect(ok(await importRows(ledger, row("Dune: Book One", DUNE.isbn, ["Frank Herbert"])))).toEqual({ added: 1, skipped: 0, dated: 0, filled: 0 });
  expect((await copiesOf(natalie.id)).map((c) => c.isbn).sort()).toEqual([DUNE.isbn, null]);
});

test("a filled copy is not filled or looked up again", async () => {
  const { ledger, lookupMany } = make();
  ok(await importRows(ledger, row("Dune", null, ["Frank Herbert"])));
  lookupMany.mockImplementation(found(DUNE));
  ok(await importRows(ledger, row("Dune", DUNE.isbn, ["Frank Herbert"])));
  lookupMany.mockClear();
  expect(ok(await importRows(ledger, row("Dune", DUNE.isbn, ["Frank Herbert"])))).toEqual({ added: 0, skipped: 1, dated: 0, filled: 0 });
  expect(lookupMany).not.toHaveBeenCalled();
});

test("a re-import fills every title-only copy of the book, labelled ones included, keeping their labels", async () => {
  const { ledger, lookupMany } = make();
  const [one, two] = await mint(ledger, 2);
  ok(await ledger.add(natalie, { code: one, book: { title: "Dune", authors: ["Frank Herbert"] } })); // paired by typing, twice
  ok(await ledger.add(natalie, { code: two, book: { title: "Dune", authors: ["Frank Herbert"] } }));
  lookupMany.mockImplementation(found(DUNE));
  expect(ok(await importRows(ledger, row("Dune", DUNE.isbn, ["Frank Herbert"])))).toEqual({ added: 0, skipped: 1, dated: 0, filled: 2 });
  expect((await copiesOf(natalie.id)).map((c) => [c.isbn, c.labels])).toEqual([[DUNE.isbn, 1], [DUNE.isbn, 1]]);
  expect(await bookRows()).toEqual([{ isbn: DUNE.isbn, title: "Dune" }]);
});

test("a re-import fills from an ISBN book that already exists, without asking the lookup", async () => {
  const { ledger, lookupMany } = make();
  const [code] = await mint(ledger);
  ok(await ledger.add(sam, { code, book: { isbn: DUNE.isbn! } }));
  ok(await importRows(ledger, row("Dune", null, ["Frank Herbert"])));
  lookupMany.mockClear();
  expect(ok(await importRows(ledger, row("Dune", DUNE.isbn, ["Frank Herbert"])))).toMatchObject({ added: 0, filled: 1 });
  expect(lookupMany).not.toHaveBeenCalled();
  expect((await copiesOf(natalie.id)).map((c) => [c.isbn, c.cover_url])).toEqual([[DUNE.isbn, DUNE.coverUrl]]);
});

test("a lookup miss leaves the title-only copy as it is but notes the ISBN on it, so labelling it later fills it", async () => {
  const { ledger, lookup } = make();
  ok(await importRows(ledger, row("Left Behind", null, ["T. L."])));
  expect(ok(await importRows(ledger, row("Left Behind", MISSED, ["T. L."])))).toEqual({ added: 0, skipped: 1, dated: 0, filled: 0 });
  const [copy] = await copiesOf(natalie.id);
  expect([copy.isbn, copy.import_isbn]).toEqual([null, MISSED]);
  lookup.mockImplementation(async (isbn) => (isbn === MISSED ? { isbn: MISSED, title: "Left Behind", authors: ["T. L."], coverUrl: null } : null));
  const [code] = await mint(ledger);
  expect(ok(await ledger.labelCopy(natalie, copy.id, code)).book.isbn).toBe(MISSED);
});

test("a re-import does not fill a copy noted with another ISBN, Sam's title-only copy, or one the importer gave away", async () => {
  const { ledger, lookupMany } = make();
  ok(await importRows(ledger, row("Dune", MISSED, ["Frank Herbert"]))); // a miss: title-only, noted with MISSED
  ok(await ledger.importCopies(sam, { collectionId: null, rows: [row("Dune", null, ["Frank Herbert"])] }));
  ok(await importRows(ledger, row("Emma", null, ["Jane Austen"])));
  const emma = (await copiesOf(natalie.id)).find((c) => c.title === "Emma")!;
  ok(await ledger.act(natalie, { type: "give", copyId: emma.id, to: sam.id }));
  lookupMany.mockImplementation(found(DUNE, EMMA));
  expect(ok(await importRows(ledger, row("Dune", DUNE.isbn, ["Frank Herbert"]), row("Emma", EMMA.isbn, ["Jane Austen"])))).toMatchObject({ filled: 0 });
  expect((await copiesOf(natalie.id)).map((c) => [c.title, c.isbn, c.import_isbn])).toEqual([["Dune", null, MISSED]]);
  expect((await copiesOf(sam.id)).map((c) => [c.title, c.isbn])).toEqual([["Dune", null], ["Emma", null]]);
});

test("a removed importer's re-import fills nothing", async () => {
  const { ledger, lookupMany } = make();
  ok(await importRows(ledger, row("Dune", null, ["Frank Herbert"])));
  await env.DB.prepare("update members set removed_at = 5 where id = ?").bind(natalie.id).run();
  lookupMany.mockImplementation(found(DUNE));
  expect(await importRows(ledger, row("Dune", DUNE.isbn, ["Frank Herbert"]))).toEqual({ rejected: "not-allowed" });
  expect((await copiesOf(natalie.id)).map((c) => [c.isbn, c.import_isbn])).toEqual([[null, null]]);
  expect(await bookRows()).toEqual([{ isbn: null, title: "Dune" }]); // no ISBN book written for a copy that did not move
});

test("a noted copy is asked about again by the next re-import, and filled once the lookup finds it", async () => {
  const { ledger, lookupMany } = make();
  ok(await importRows(ledger, row("Dune", null, ["Frank Herbert"])));
  ok(await importRows(ledger, row("Dune", DUNE.isbn, ["Frank Herbert"]))); // a miss: noted with the ISBN only
  expect((await copiesOf(natalie.id)).map((c) => [c.isbn, c.import_isbn])).toEqual([[null, DUNE.isbn]]);
  lookupMany.mockClear();
  lookupMany.mockImplementation(found(DUNE));
  expect(ok(await importRows(ledger, row("Dune", DUNE.isbn, ["Frank Herbert"])))).toEqual({ added: 0, skipped: 1, dated: 0, filled: 1 });
  expect(lookupMany.mock.calls.map((c) => c[0])).toEqual([[DUNE.isbn]]);
  expect((await copiesOf(natalie.id)).map((c) => [c.isbn, c.cover_url])).toEqual([[DUNE.isbn, DUNE.coverUrl]]);
});

test("a copy matching two rows takes the first row's ISBN, and is counted once", async () => {
  const { ledger, lookupMany } = make();
  ok(await importRows(ledger, row("Dune", null, ["Frank Herbert"])));
  const [{ id }] = await copiesOf(natalie.id);
  const other: BookInfo = { ...DUNE, isbn: MISSED, title: "Dune (another edition)" };
  lookupMany.mockImplementation(found(DUNE, other));
  const r = ok(await importRows(ledger, row("Dune", MISSED, ["Frank Herbert"]), row("Dune", DUNE.isbn, ["Frank Herbert"])));
  expect(r.filled).toBe(1);
  // The second edition's row no longer finds a title-only copy, so it adds one of its own.
  expect((await copiesOf(natalie.id)).find((c) => c.id === id)?.isbn).toBe(MISSED);
});
