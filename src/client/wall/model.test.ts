import { afterEach, describe, expect, test, vi } from "vitest";
import { item, ann } from "../screens/shelfFixtures";
import { ALL, WALL_SORTS, RAIL_MARKS, RAIL_STRIP, applyFilter, countLine, groupWall, letterOf, markAt, matchesQuery, railLetters, showRail, sortKey, targetLetter } from "./model";

const titled = (copyId: string, title: string) => item({ copyId, book: { isbn: null, title, authors: [], coverUrl: null } });

test("the sort menu's values are title, author and added", () => {
  expect([...WALL_SORTS]).toEqual(["title", "author", "added"]);
});

describe("sortKey and letterOf", () => {
  test("drops a leading article but never leaves an empty key", () => {
    expect(sortKey("The Call of the Wild")).toBe("Call of the Wild");
    expect(sortKey("an apple")).toBe("apple");
    expect(sortKey("A  Tale")).toBe("Tale");
    expect(sortKey("The")).toBe("The");
    expect(sortKey("Theory")).toBe("Theory");
  });
  test("awkward titles", () => {
    expect(letterOf("Émile")).toBe("E");
    expect(letterOf("'Salem's Lot")).toBe("#");
    expect(letterOf("1984")).toBe("#");
    expect(letterOf("¿Quién?")).toBe("#");
    expect(letterOf("an apple")).toBe("A");
    expect(letterOf("  The Hobbit")).toBe("H");
    expect(letterOf("")).toBe("#");
  });
});

describe("groupWall by title", () => {
  test("A to Z, then # last, empty groups omitted", () => {
    const g = groupWall([titled("1", "1984"), titled("2", "Zebra"), titled("3", "The Apple"), titled("4", "'Salem's Lot")], "title");
    expect(g.map((x) => x.heading)).toEqual(["A", "Z", "#"]);
    expect(g.map((x) => x.id)).toEqual(["letter-A", "letter-Z", "letter-hash"]);
  });
  test("numeric order within a group, ties by copyId", () => {
    const g = groupWall([titled("b", "Book 10"), titled("c", "Book 2"), titled("z", "Same"), titled("a", "Same")], "title");
    expect(g[0].items.map((i) => i.copyId)).toEqual(["c", "b"]);
    expect(g[1].items.map((i) => i.copyId)).toEqual(["a", "z"]);
  });
  test("the collator locale is pinned to en", async () => {
    const real = Intl.Collator;
    const seen: unknown[] = [];
    vi.spyOn(Intl, "Collator").mockImplementation(function (locale?: string | string[], opts?: Intl.CollatorOptions) {
      seen.push(locale);
      return new real(locale, opts);
    } as unknown as typeof Intl.Collator);
    vi.resetModules();
    await import("./model");
    expect(seen).toEqual(["en"]);
  });
  test("sorts by the article-free key, so The Call of the Wild precedes Cello", () => {
    const g = groupWall([titled("1", "Cello"), titled("2", "The Call of the Wild")], "title");
    expect(g[0].items.map((i) => i.copyId)).toEqual(["2", "1"]);
  });
  test("leading whitespace is ignored when sorting", () => {
    const g = groupWall([titled("1", "Ham"), titled("2", "  The Hobbit")], "title");
    expect(g[0].items.map((i) => i.copyId)).toEqual(["1", "2"]);
  });
  test("case does not split ties; copyId decides", () => {
    const g = groupWall([titled("b", "dune"), titled("a", "Dune")], "title");
    expect(g[0].items.map((i) => i.copyId)).toEqual(["a", "b"]);
  });
});

const by = (copyId: string, title: string, authors: string[], addedAt?: number | null) =>
  item({ copyId, book: { isbn: null, title, authors, coverUrl: null }, ...(addedAt === undefined ? {} : { addedAt }) });

describe("groupWall by author", () => {
  test("groups by surname letter and orders by surname, then given name, then title", () => {
    const g = groupWall([
      by("1", "Lessing book", ["Doris Lessing"]),
      by("2", "Left Hand", ["Ursula K. Le Guin"]),
      by("3", "Dune Messiah", ["Frank Herbert"]),
      by("4", "Children of Dune", ["Frank Herbert"]),
      by("5", "Anon", []),
    ], "author");
    expect(g.map((x) => x.heading)).toEqual(["H", "L", "#"]);
    expect(g[0].items.map((i) => i.copyId)).toEqual(["4", "3"]);
    expect(g[1].items.map((i) => i.copyId)).toEqual(["2", "1"]);
    expect(g[2].items.map((i) => i.copyId)).toEqual(["5"]);
  });
  test("two authors sharing a surname order by given name", () => {
    const g = groupWall([by("1", "Alpha", ["Emily Brontë"]), by("2", "Middle", ["Charlotte Brontë"]), by("3", "Zed", ["Anne Brontë"])], "author");
    expect(g[0].items.map((i) => i.copyId)).toEqual(["3", "2", "1"]);
  });
  test("a book is filed under its first author", () => {
    const g = groupWall([by("1", "Good Omens", ["Neil Gaiman", "Terry Pratchett"])], "author");
    expect(g.map((x) => x.heading)).toEqual(["G"]);
  });
  test("the letter comes from the surname as is, not with an article dropped", () => {
    const g = groupWall([by("1", "Book", ["An Lee, Jo"])], "author");
    expect(g.map((x) => x.heading)).toEqual(["A"]);
  });
  test("authorless books sit first in # by title, whatever the input order", () => {
    const books = [by("1", "Zed", []), by("2", "Ørn", ["Øystein Ørn"]), by("3", "Haruki", ["村上 春樹"]), by("4", "Alpha", [])];
    const perms = [[0, 1, 2, 3], [3, 2, 1, 0], [1, 3, 0, 2], [2, 0, 3, 1]];
    const outs = perms.map((p) => groupWall(p.map((i) => books[i]), "author")[0].items.map((i) => i.copyId));
    for (const o of outs) expect(o).toEqual(["4", "1", "2", "3"]);
  });
  test("folds accents in the letter", () => {
    const g = groupWall([by("1", "Love", ["Gabriel García Márquez"])], "author");
    expect(g.map((x) => x.heading)).toEqual(["M"]);
  });
});

describe("groupWall by added", () => {
  const at = (y: number) => Date.UTC(y, 5, 15);
  test("is newest first under year headings, undated last", () => {
    const g = groupWall([
      by("a", "A", [], at(2025)),
      by("b", "B", [], at(2026)),
      by("d", "D", [], null),
      by("c", "C", [], at(2026)),
      by("e", "E", [], at(2026) + 1000),
    ], "added");
    expect(g.map((x) => x.id)).toEqual(["year-2026", "year-2025", "year-undated"]);
    expect(g.map((x) => x.heading)).toEqual(["2026", "2025", "Undated"]);
    expect(g[0].items.map((i) => i.copyId)).toEqual(["e", "b", "c"]);
  });
  test("years are UTC, so a New Year's boundary does not depend on the time zone", () => {
    const before = process.env.TZ;
    try {
      // In Auckland the first is already 2026 locally; in New York the second is still 2025.
      for (const tz of ["Pacific/Auckland", "America/New_York"]) {
        process.env.TZ = tz;
        const g = groupWall([by("a", "A", [], Date.UTC(2025, 11, 31, 23, 30)), by("b", "B", [], Date.UTC(2026, 0, 1, 0, 30))], "added");
        expect(g.map((x) => x.id)).toEqual(["year-2026", "year-2025"]);
      }
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });
  test("railLetters is empty for year groups", () => {
    expect(railLetters(groupWall([by("a", "A", [], at(2026))], "added"))).toEqual([]);
    expect(railLetters(groupWall([titled("1", "Apple"), titled("2", "Zed")], "title"))).toEqual(["A", "Z"]);
  });
});

afterEach(() => vi.restoreAllMocks());

describe("applyFilter", () => {
  const items = [
    item({ copyId: "1" }),
    item({ copyId: "2", home: false, holder: { kind: "member", person: ann } }),
    item({ copyId: "3", labelled: false, collection: { id: "k2", name: "Other" } }),
    item({ copyId: "4", home: false, collection: { id: "k2", name: "Other" } }),
    item({ copyId: "5", collection: null }),
  ];
  const ids = (f: Parameters<typeof applyFilter>[1]) => applyFilter(items, f).map((i) => i.copyId);
  test("statuses", () => {
    expect(ids(ALL)).toEqual(["1", "2", "3", "4", "5"]);
    expect(ids({ status: "home", collectionId: null })).toEqual(["1", "3", "5"]);
    expect(ids({ status: "out", collectionId: null })).toEqual(["2", "4"]);
    expect(ids({ status: "unlabelled", collectionId: null })).toEqual(["3"]);
  });
  test("collection, alone and with out; null collection never matches", () => {
    expect(ids({ status: "all", collectionId: "k2" })).toEqual(["3", "4"]);
    expect(ids({ status: "out", collectionId: "k2" })).toEqual(["4"]);
    expect(ids({ status: "all", collectionId: "nope" })).toEqual([]);
    expect(ids({ status: "home", collectionId: "k2" })).toEqual(["3"]);
  });
  test("a query narrows whatever the chips show", () => {
    const books = [
      item({ copyId: "a", book: { isbn: null, title: "The Hobbit", authors: ["J. R. R. Tolkien"], coverUrl: null } }),
      item({ copyId: "b", home: false, book: { isbn: null, title: "Dune", authors: ["Frank Herbert"], coverUrl: null } }),
    ];
    const q = (status: "all" | "out", query: string) => applyFilter(books, { status, collectionId: null, q: query }).map((i) => i.copyId);
    expect(q("all", "hob")).toEqual(["a"]);
    expect(q("all", "   ")).toEqual(["a", "b"]);
    expect(q("out", "hobbit")).toEqual([]);
    expect(q("out", "herbert")).toEqual(["b"]);
  });
});

describe("matchesQuery", () => {
  const book = (title: string, authors: string[] = []) => ({ isbn: null, title, authors, coverUrl: null });
  test("an empty or blank query matches everything", () => {
    expect(matchesQuery(book("Dune"), "")).toBe(true);
    expect(matchesQuery(book("Dune"), "  ")).toBe(true);
  });
  test("any part of the title or an author, ignoring case and accents", () => {
    expect(matchesQuery(book("The Hobbit"), "HOBB")).toBe(true);
    expect(matchesQuery(book("Émile"), "emile")).toBe(true);
    expect(matchesQuery(book("Emile"), "émile")).toBe(true);
    expect(matchesQuery(book("Dune", ["Frank Herbert"]), "herb")).toBe(true);
    expect(matchesQuery(book("Dune", ["Frank Herbert"]), "tolkien")).toBe(false);
    expect(matchesQuery(book("Good Omens", ["Terry Pratchett", "Neil Gaiman"]), "gaiman")).toBe(true);
  });
  test("letters accents can't be dropped from are spelled plain, and hyphens are ignored", () => {
    expect(matchesQuery(book("The Snowman", ["Jo Nesbø"]), "nesbo")).toBe(true);
    expect(matchesQuery(book("Solaris", ["Stanisław Lem"]), "stanislaw")).toBe(true);
    expect(matchesQuery(book("Ægypt"), "aegypt")).toBe(true);
    expect(matchesQuery(book("Spider-Man"), "spiderman")).toBe(true);
    expect(matchesQuery(book("Spider-Man"), "spider man")).toBe(true);
  });
  test("every word must match somewhere, in any order", () => {
    const b = book("The Left Hand of Darkness", ["Ursula K. Le Guin"]);
    expect(matchesQuery(b, "le guin darkness")).toBe(true);
    expect(matchesQuery(b, "darkness  left")).toBe(true);
    expect(matchesQuery(b, "darkness tolkien")).toBe(false);
  });
  test("apostrophes, straight or curly, are ignored on both sides", () => {
    expect(matchesQuery(book("'Salem's Lot"), "salem’s")).toBe(true);
    expect(matchesQuery(book("Salem’s Lot"), "salems lot")).toBe(true);
    expect(matchesQuery(book("Charlotte's Web"), "charlotte's")).toBe(true);
    expect(matchesQuery(book("Charlotte‘s Web"), "charlottes")).toBe(true);
    expect(matchesQuery(book("Charlotteʼs Web"), "charlottes")).toBe(true);
  });
  test("a word may not straddle the title and an author", () => {
    expect(matchesQuery(book("Dune", ["Frank Herbert"]), "dunefrank")).toBe(false);
    expect(matchesQuery(book("Dune", ["Frank Herbert", "Brian Herbert"]), "herbertbrian")).toBe(false);
  });
});

describe("rail", () => {
  test("marks", () => {
    expect(RAIL_MARKS).toHaveLength(27);
    expect(RAIL_MARKS[0]).toBe("A");
    expect(RAIL_MARKS[25]).toBe("Z");
    expect(RAIL_MARKS[26]).toBe("#");
  });
  test("the strip is the up mark then the 27 letters", () => {
    expect(RAIL_STRIP).toHaveLength(28);
    expect(RAIL_STRIP[0]).toBe("↑");
    expect(RAIL_STRIP[1]).toBe("A");
    expect(RAIL_STRIP[27]).toBe("#");
  });
  test("markAt clamps", () => {
    expect(markAt(0, 280)).toBe("↑");
    expect(markAt(9.9, 280)).toBe("↑");
    expect(markAt(10, 280)).toBe("A");
    expect(markAt(20, 280)).toBe("B");
    expect(markAt(279, 280)).toBe("#");
    expect(markAt(-5, 280)).toBe("↑");
    expect(markAt(999, 280)).toBe("#");
    expect(markAt(0, 0)).toBe("↑");
  });
  test("targetLetter", () => {
    expect(targetLetter("C", ["A", "D"])).toBe("D");
    expect(targetLetter("D", ["A", "D"])).toBe("D");
    expect(targetLetter("Z", ["A", "D"])).toBe("D");
    expect(targetLetter("A", [])).toBeNull();
    expect(targetLetter("A", ["A", "D"])).toBe("A");
    expect(targetLetter("B", ["D", "C"])).toBe("C");
  });
  test("showRail", () => {
    expect(showRail(25, 2)).toBe(true);
    expect(showRail(24, 5)).toBe(false);
    expect(showRail(25, 1)).toBe(false);
  });
});

describe("countLine", () => {
  test("pluralises and counts lent out for the owner only", () => {
    expect(countLine([item({ copyId: "1" })], true)).toBe("1 book");
    const many = Array.from({ length: 248 }, (_, i) => item({ copyId: String(i), home: i >= 3 }));
    expect(countLine(many, true)).toBe("248 books · 3 lent out");
    expect(countLine(many, false)).toBe("248 books");
    expect(countLine(many.slice(3, 8), true)).toBe("5 books");
  });
});
