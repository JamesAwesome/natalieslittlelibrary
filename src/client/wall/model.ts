import type { BookInfo, ShelfItem } from "../../shared/types";
import { authorKey } from "./author";

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/** Title without a leading The/A/An; unchanged if that would leave nothing. */
export function sortKey(title: string): string {
  const rest = title.replace(/^(?:the|an|a)\s+/i, "");
  return rest.trim() === "" ? title : rest;
}

/** A–Z for the sort key's first character (accents folded), else "#". Ø, Æ and ß fall under "#" for now. */
export function letterOf(title: string): string {
  return plainLetter(sortKey(title.trim()));
}

// A–Z for the first character, accents folded, else "#"; no article is dropped (a surname is not a title).
function plainLetter(s: string): string {
  const first = s.trim().normalize("NFD").replace(/\p{M}/gu, "").charAt(0).toUpperCase();
  return /^[A-Z]$/.test(first) ? first : "#";
}

export const WALL_SORTS = ["title", "author", "added"] as const;
export type WallSort = (typeof WALL_SORTS)[number];
/** `id` is the h2's element id; `heading` is what it shows. */
export type WallGroup<T> = { id: string; heading: string; items: T[] };

type Sortable = { copyId?: string; book: { title: string; authors: string[] }; addedAt?: number | null };

export const letterId = (l: string) => `letter-${l === "#" ? "hash" : l}`;
const byId = (a: { copyId?: string }, b: { copyId?: string }) => {
  const x = a.copyId ?? "", y = b.copyId ?? "";
  return x < y ? -1 : x > y ? 1 : 0;
};
const byTitle = (a: Sortable, b: Sortable) => collator.compare(sortKey(a.book.title.trim()), sortKey(b.book.title.trim()));

export function groupWall<T extends Sortable>(items: T[], sort: WallSort): WallGroup<T>[] {
  if (sort === "added") return groupByYear(items);
  // Only the first author files the book; a book with none goes under "#".
  const key = (x: T) => (sort === "author" && x.book.authors[0] !== undefined ? authorKey(x.book.authors[0]) : null);
  const letter = (x: T) => (sort === "author" ? (key(x) ? plainLetter(key(x)!.surname) : "#") : letterOf(x.book.title));
  const byLetter = new Map<string, T[]>();
  for (const it of items) {
    const l = letter(it);
    const bucket = byLetter.get(l);
    if (bucket) bucket.push(it);
    else byLetter.set(l, [it]);
  }
  const order = (a: T, b: T) => {
    // No author counts as an empty name, so those books sort first and the order stays total.
    const ka = key(a) ?? { surname: "", rest: "" }, kb = key(b) ?? { surname: "", rest: "" };
    return collator.compare(ka.surname, kb.surname) || collator.compare(ka.rest, kb.rest) || byTitle(a, b) || byId(a, b);
  };
  return RAIL_MARKS.filter((l) => byLetter.has(l)).map((l) => ({ id: letterId(l), heading: l, items: byLetter.get(l)!.sort(order) }));
}

function groupByYear<T extends Sortable>(items: T[]): WallGroup<T>[] {
  const dated = items.filter((i) => i.addedAt != null).sort((a, b) => b.addedAt! - a.addedAt! || byId(a, b));
  const groups: WallGroup<T>[] = [];
  for (const it of dated) {
    const year = String(new Date(it.addedAt!).getUTCFullYear());
    const last = groups[groups.length - 1];
    if (last && last.heading === year) last.items.push(it);
    else groups.push({ id: `year-${year}`, heading: year, items: [it] });
  }
  const undated = items.filter((i) => i.addedAt == null).sort((a, b) => byTitle(a, b) || byId(a, b));
  if (undated.length > 0) groups.push({ id: "year-undated", heading: "Undated", items: undated });
  return groups;
}

/** The letters the rail can jump to: the headings of letter groups, none for year groups. */
export const railLetters = (groups: WallGroup<unknown>[]): string[] => groups.filter((g) => g.id.startsWith("letter-")).map((g) => g.heading);

export type Status = "all" | "home" | "out" | "unlabelled";
/** `q` is what's typed in the find box; absent or blank, it matches every book. `sort` is absent for the title order. */
export type WallFilter = { status: Status; collectionId: string | null; q?: string; sort?: WallSort };
export const ALL: WallFilter = { status: "all", collectionId: null };

// Letters NFD leaves whole, spelled as an English keyboard would type them: "nesbo" finds Nesbø.
const PLAIN: Record<string, string> = { ø: "o", ł: "l", æ: "ae", œ: "oe", ß: "ss", đ: "d", ð: "d", þ: "th", ı: "i" };

// Lower case, accents dropped, and apostrophes (straight, curly, modifier) and hyphens gone: iOS types ’ where titles
// often hold ', and "spiderman" or "spider man" should both find Spider-Man.
const fold = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/['‘’ʼ\-‐‑]/g, "").replace(/[øłæœßđðþı]/g, (c) => PLAIN[c]);

/** Every word of the query is found in the title or in one author's name, in any order. */
export function matchesQuery(book: BookInfo, q: string): boolean {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  // Separate fields, so a word never matches across the join between the title and an author.
  const fields = [book.title, ...book.authors].map(fold);
  return words.every((w) => fields.some((f) => f.includes(w)));
}

export function applyFilter(items: ShelfItem[], f: WallFilter): ShelfItem[] {
  return items.filter((i) => {
    if (f.collectionId !== null && i.collection?.id !== f.collectionId) return false;
    if (f.q && !matchesQuery(i.book, f.q)) return false;
    if (f.status === "home") return i.home;
    if (f.status === "out") return !i.home;
    if (f.status === "unlabelled") return !i.labelled;
    return true;
  });
}

export const RAIL_MARKS: readonly string[] = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "#"];

// The mark above A: not a letter, it goes back to the top. The strip is what the rail draws; RAIL_MARKS stays the letters.
export const RAIL_TOP = "↑";
export const RAIL_STRIP: readonly string[] = [RAIL_TOP, ...RAIL_MARKS];

export function markAt(offsetY: number, height: number): string {
  if (!(height > 0)) return RAIL_STRIP[0];
  const i = Math.floor((offsetY / height) * RAIL_STRIP.length);
  return RAIL_STRIP[Math.min(RAIL_STRIP.length - 1, Math.max(0, i))];
}

export function targetLetter(mark: string, present: string[]): string | null {
  const order = [...present].sort((a, b) => RAIL_MARKS.indexOf(a) - RAIL_MARKS.indexOf(b));
  const at = RAIL_MARKS.indexOf(mark);
  return order.find((l) => RAIL_MARKS.indexOf(l) >= at) ?? order[order.length - 1] ?? null;
}

export const showRail = (itemCount: number, groupCount: number): boolean => itemCount > 24 && groupCount >= 2;

export function countLine(items: ShelfItem[], owner: boolean): string {
  const base = items.length === 1 ? "1 book" : `${items.length} books`;
  const out = items.filter((i) => !i.home).length;
  return owner && out > 0 ? `${base} · ${out} lent out` : base;
}
