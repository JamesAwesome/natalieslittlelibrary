// Development only: public-domain books with real Open Library cover URLs, so the preview needs no API.
// Cover ids are those of common modern editions, in the /b/id/ form the app stores; none of this is anyone's reading data.
import type { CollectionRef, CollectionSummary, CopyView, Holder, MyStats, Person, ShelfItem } from "../../shared/types";

const ol = (id: number) => `https://covers.openlibrary.org/b/id/${id}-M.jpg`;

export type FixtureBook = { title: string; authors: string[]; coverUrl: string | null };

export const LOADED: FixtureBook[] = [
  { title: "Pride and Prejudice", authors: ["Jane Austen"], coverUrl: ol(12645114) },
  { title: "Moby-Dick; or, The Whale", authors: ["Herman Melville"], coverUrl: ol(110556) },
  { title: "Frankenstein", authors: ["Mary Shelley"], coverUrl: ol(109033) },
  { title: "Dracula", authors: ["Bram Stoker"], coverUrl: ol(10541361) },
  { title: "Ruth", authors: ["Elizabeth Gaskell"], coverUrl: ol(103292) },
];

export const NO_COVER: FixtureBook = { title: "Beowulf", authors: ["Anonymous"], coverUrl: null };
// 90 characters, no spaces.
export const LONG_TITLE = "Donaudampfschifffahrtsgesellschaftskapitaenspatentinhaberskonferenzraumreservierungssystem1".slice(0, 90);
export const NO_COVER_LONG: FixtureBook = { title: LONG_TITLE, authors: ["Hans Müller-Schönenberger-Wolfsburg"], coverUrl: null };
// Nothing answers here, so the image really fails to load.
export const FAILED: FixtureBook = { title: "Middlemarch", authors: ["George Eliot"], coverUrl: "https://covers.invalid/b/isbn/0000000000-M.jpg" };
export const FAILED_LONG: FixtureBook = { ...NO_COVER_LONG, coverUrl: FAILED.coverUrl };

// The wall: 60 public-domain books over most letters (and "#"). Most have no cover; a few reuse the covers above.
// Copy ids are made up. A few are out, one with a removed member and one with a placeholder person.
const ann: Person = { id: "2", name: "Ann", pictureUrl: null };
const sam: Person = { id: "3", name: "Sam", pictureUrl: null, removed: true };
const natalie: Person = { id: "1", name: "Natalie", pictureUrl: null };
// k3's name is 60 characters, the longest a collection may have.
export const WALL_COLLECTIONS: CollectionRef[] = [
  { id: "k1", name: "Home library" }, { id: "k2", name: "Children’s shelf" },
  { id: "k3", name: "Russian, French and German novels in translation, mostly old" },
  { id: "k4", name: "Poetry" }, { id: "k5", name: "Plays" }, { id: "k6", name: "Lent to the school" },
];
const WALL_BOOKS: [string, string, string | null][] = [
  ...LOADED.map((b): [string, string, string | null] => [b.title, b.authors[0], b.coverUrl]),
  [NO_COVER.title, NO_COVER.authors[0], null],
  [FAILED.title, FAILED.authors[0], FAILED.coverUrl],
  [LONG_TITLE, NO_COVER_LONG.authors[0], null],
  ["Persuasion", "Jane Austen", null], ["Emma", "Jane Austen", LOADED[0].coverUrl], ["Northanger Abbey", "Jane Austen", null],
  ["Sense and Sensibility", "Jane Austen", null], ["Mansfield Park", "Jane Austen", null], ["Jane Eyre", "Charlotte Brontë", null],
  ["Villette", "Charlotte Brontë", null], ["Wuthering Heights", "Emily Brontë", LOADED[2].coverUrl],
  ["Great Expectations", "Charles Dickens", null], ["Bleak House", "Charles Dickens", LOADED[1].coverUrl], ["Oliver Twist", "Charles Dickens", null],
  ["Little Women", "Louisa May Alcott", null], ["Anna Karenina", "Leo Tolstoy", null], ["War and Peace", "Leo Tolstoy", LOADED[3].coverUrl],
  ["Crime and Punishment", "Fyodor Dostoevsky", null], ["The Odyssey", "Homer", null], ["The Iliad", "Homer", null],
  ["Aesop’s Fables", "Aesop", null], ["Silas Marner", "George Eliot", null], ["Tess of the d’Urbervilles", "Thomas Hardy", null],
  ["Jude the Obscure", "Thomas Hardy", LOADED[4].coverUrl], ["Uncle Tom’s Cabin", "Harriet Beecher Stowe", null], ["Vanity Fair", "William Makepeace Thackeray", null],
  ["Walden", "Henry David Thoreau", null], ["The Yellow Wallpaper", "Charlotte Perkins Gilman", null], ["Zuleika Dobson", "Max Beerbohm", null],
  ["Quo Vadis", "Henryk Sienkiewicz", null], ["The Time Machine", "H. G. Wells", LOADED[3].coverUrl], ["Heart of Darkness", "Joseph Conrad", null],
  ["Nostromo", "Joseph Conrad", null], ["Dubliners", "James Joyce", null],
  ["Ethan Frome", "Edith Wharton", null], ["North and South", "Elizabeth Gaskell", LOADED[4].coverUrl], ["Cranford", "Elizabeth Gaskell", null],
  ["Les Misérables", "Victor Hugo", null], ["Madame Bovary", "Gustave Flaubert", null], ["Don Quixote", "Miguel de Cervantes", LOADED[1].coverUrl],
  ["Effi Briest", "Theodor Fontane", null], ["Germinal", "Émile Zola", null], ["Kidnapped", "Robert Louis Stevenson", null],
  ["Treasure Island", "Robert Louis Stevenson", LOADED[2].coverUrl], ["Kim", "Rudyard Kipling", null], ["Ivanhoe", "Walter Scott", null],
  ["Robinson Crusoe", "Daniel Defoe", null], ["Gulliver’s Travels", "Jonathan Swift", null], ["Leviathan", "Thomas Hobbes", null],
  ["Pygmalion", "George Bernard Shaw", null], ["Siddhartha", "Hermann Hesse", null], ["Lysistrata", "Aristophanes", null],
  ["Metamorphoses", "Ovid", null], ["Candide", "Voltaire", null], ["1601", "Mark Twain", null],
];
const OUT: Record<string, Holder> = {
  Emma: { kind: "member", person: ann },
  Kidnapped: { kind: "member", person: sam },
  "Bleak House": { kind: "person", id: "p1", name: "Grandad" },
  Walden: { kind: "member", person: ann },
};
const KIDS = new Set(["Little Women", "Treasure Island", "Kidnapped", "Kim", "Aesop’s Fables", "Gulliver’s Travels", "Robinson Crusoe"]);
const TRANSLATED = new Set(["Anna Karenina", "War and Peace", "Crime and Punishment", "Les Misérables", "Madame Bovary", "Germinal", "Effi Briest", "Siddhartha"]);
export const WALL: ShelfItem[] = WALL_BOOKS.map(([title, author, coverUrl], i) => ({
  copyId: `p${i + 1}`,
  book: { isbn: null, title, authors: [author], coverUrl },
  labelled: i % 7 !== 3,
  owner: natalie,
  holder: OUT[title] ?? { kind: "member", person: natalie },
  home: !OUT[title],
  collection: KIDS.has(title) ? WALL_COLLECTIONS[1] : TRANSLATED.has(title) ? WALL_COLLECTIONS[2] : WALL_COLLECTIONS[0],
  // Spread over 2024 to 2026 for Recently added's year headings; every tenth has no date, for Undated.
  addedAt: i % 10 === 9 ? null : Date.UTC(2026 - (i % 3), 11 - (i % 12), 1 + (i % 28)),
}));

// A book's page: Natalie's own copy, a friend's copy that someone else has, one no one owns, and one with the long title.
const day = (d: number) => Date.UTC(2026, 10, d, 12);
export const BOOK_COLLECTIONS: CollectionSummary[] = WALL_COLLECTIONS.map((c, i) => ({ ...c, isDefault: i === 0, count: 0, unlabelled: 0 }));
export const BOOK_VIEWER = { natalie: natalie.id, ann: ann.id };
const base = (book: FixtureBook): Pick<CopyView, "book" | "request"> => ({ book: { isbn: null, ...book }, request: null });
export const BOOK_OWNER: CopyView = {
  ...base(LOADED[3]), copyId: "p4", code: null, ownerCode: "t7k2q9xzmb", owner: natalie, holder: { kind: "member", person: natalie }, home: true,
  collection: WALL_COLLECTIONS[0], actions: ["lend", "give", "move", "relabel", "release"],
  history: [
    { at: day(22), type: "returned", actor: ann },
    { at: day(19), type: "lent", actor: natalie, subject: { kind: "member", person: ann } },
    { at: day(16), type: "labelled", actor: natalie },
    { at: day(16), type: "added", actor: natalie },
  ],
};
// Ann looks at Natalie's book that Grandad has: the server offers her claim, never request (only the holder may ask).
export const BOOK_FRIEND: CopyView = {
  ...base(LOADED[0]), copyId: "p1", code: "abc", ownerCode: null, owner: natalie, holder: { kind: "person", id: "x1", name: "Grandad" }, home: false,
  collection: WALL_COLLECTIONS[0], actions: ["claim"],
  history: [{ at: day(20), type: "lent", actor: natalie, subject: { kind: "person", id: "x1", name: "Grandad" } }, { at: day(12), type: "added", actor: natalie }],
};
export const BOOK_OWNERLESS: CopyView = {
  ...base(NO_COVER), copyId: "p6", code: "def", ownerCode: null, owner: null, holder: null, home: false, collection: null, actions: ["adopt"],
  history: [{ at: day(21), type: "released", actor: sam }, { at: day(2), type: "added", actor: sam }],
};
export const BOOK_LONG: CopyView = {
  ...base(NO_COVER_LONG), copyId: "p8", code: null, ownerCode: null, owner: { ...natalie, removed: true }, holder: { kind: "member", person: sam }, home: false,
  collection: WALL_COLLECTIONS[2], request: { by: sam, at: day(23) }, actions: [],
  history: [{ at: day(23), type: "requested", actor: sam }, { at: day(14), type: "claimed", actor: sam }],
};

// Google Books thumbnails are about 128px wide; drawn here at 128x192 and 128x160, the sizes that used to move the page.
const googleSized = (h: number) => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="${h}" viewBox="0 0 128 ${h}"><rect width="128" height="${h}" fill="#33506b"/>` +
  `<rect x="10" y="${h - 46}" width="108" height="30" fill="#e9dcc2"/><text x="64" y="${h - 26}" font-family="Georgia" font-size="12" text-anchor="middle" fill="#33506b">Emma</text></svg>`,
)}`;
export const BOOK_GOOGLE: CopyView = { ...BOOK_FRIEND, book: { ...BOOK_FRIEND.book, title: "Emma", coverUrl: googleSized(192) } };
export const BOOK_GOOGLE_SHORT: CopyView = { ...BOOK_FRIEND, book: { ...BOOK_FRIEND.book, title: "Emma", coverUrl: googleSized(160) } };

// Me: a long-standing member with four-digit numbers, the longest collection name, a removed top borrower and a
// 90-character most-travelled title, so the ledger is pushed as far as it goes; and a member with nothing yet.
// Each year's count spread over a few months, so the months of a year add up to the year.
const monthsOf = (years: { year: number; count: number }[]): MyStats["addedByMonth"] =>
  years.flatMap(({ year, count }) => {
    const months = [3, 7, 11].slice(0, Math.min(3, count));
    return months.map((month, i) => ({
      year, month, count: Math.floor(count / months.length) + (i < count % months.length ? 1 : 0),
    }));
  });
const FULL_YEARS = [4, 0, 12, 30, 22, 61, 48, 95, 160, 120, 88, 140, 212, 180, 75].map((count, i) => ({ year: 2012 + i, count }));
const FEW_YEARS = [{ year: 2024, count: 2 }, { year: 2025, count: 38 }, { year: 2026, count: 21 }];
export const ME_FULL: MyStats = {
  owned: 1247,
  collections: [
    { id: "k1", name: "Home library", count: 1031 }, { id: "k2", name: "Children’s shelf", count: 180 },
    { id: "k3", name: WALL_COLLECTIONS[2].name, count: 36 }, { id: "k4", name: "Poetry", count: 0 },
  ],
  outNow: 16, holdingNow: 2, lentAllTime: 1031, borrowedAllTime: 214,
  addedByYear: FULL_YEARS, addedByMonth: monthsOf(FULL_YEARS),
  topAuthors: [{ name: "Charles Dickens", books: 14 }, { name: "Jane Austen", books: 6 }, { name: NO_COVER_LONG.authors[0], books: 4 }],
  lentTo: 19,
  topBorrower: { who: { kind: "member", person: sam }, loans: 48 },
  topLender: { who: ann, loans: 25 },
  mostTravelled: { copyId: "p8", book: { isbn: null, ...NO_COVER_LONG }, loans: 12 },
  labelled: 1189,
};
// Three years of books, the common case: the year labels must sit under the first and last bar.
export const ME_FEW: MyStats = {
  ...ME_FULL, owned: 61, collections: [{ id: "k1", name: "Home", count: 41 }, { id: "k4", name: "Poetry", count: 20 }],
  addedByYear: FEW_YEARS, addedByMonth: monthsOf(FEW_YEARS), labelled: 40,
};
export const ME_EMPTY: MyStats = {
  owned: 0, collections: [{ id: "k1", name: "Home library", count: 0 }], outNow: 0, holdingNow: 0, lentAllTime: 0, borrowedAllTime: 0,
  addedByYear: [], addedByMonth: [], topAuthors: [], lentTo: 0, topBorrower: null, topLender: null, mostTravelled: null, labelled: 0,
};
