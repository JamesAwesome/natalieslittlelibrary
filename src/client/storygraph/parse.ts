import { cleanBookFacts } from "../../shared/bookFacts";
import { toIsbn13 } from "../../shared/isbn";
import type { ImportRow } from "../../shared/types";
import { parseCsv } from "./csv";

// StoryGraph's column names, in one place. If an export's header differs, this is the only thing to correct.
export const COLUMNS = { title: "Title", authors: "Authors", isbn: "ISBN/UID", format: "Format", owned: "Owned?" } as const;
// Optional: older exports may lack it, so it is not in COLUMNS and never counts as a missing header.
const DATE_ADDED = "Date Added";
// What the Owned? column holds for a book she owns (compared trimmed, case-insensitive).
export const OWNED_VALUE = "yes";

export type ParseResult =
  | { ok: true; rows: ImportRow[]; skipped: { notOwned: number; notPhysical: number; noTitle: number } }
  | { ok: false; missing: string[] }
  // ISBNs a spreadsheet app rewrote in scientific notation: their digits are gone, so no book in the file could be found.
  | { ok: false; mangled: number };

// Excel shows a 13-digit number as 9.78031E+12 (9,78031E+12 where the decimal mark is a comma) and saves the file that way.
const SCIENTIFIC = /^\d(?:[.,]\d+)?e\+\d+$/i;

const norm = (s: string) => s.trim().toLowerCase();

// YYYY/MM/DD or YYYY-MM-DD to YYYY-MM-DD, when it is a real calendar date. Whether it is a sensible one is the Worker's call.
export function parseDateAdded(cell: string): string | null {
  const m = /^(\d{4})[/-](\d{2})[/-](\d{2})$/.exec(cell.trim());
  if (m === null) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  // Date.UTC maps years 0-99 to 1900s, so setUTCFullYear keeps the year as written.
  t.setUTCFullYear(y);
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

export function parseExport(text: string): ParseResult {
  const records = parseCsv(text);
  const header = (records[0] ?? []).map(norm);
  const at = {} as Record<keyof typeof COLUMNS, number>;
  const missing: string[] = [];
  for (const key of Object.keys(COLUMNS) as (keyof typeof COLUMNS)[]) {
    const i = header.indexOf(norm(COLUMNS[key]));
    at[key] = i;
    if (i === -1) missing.push(COLUMNS[key]);
  }
  if (missing.length > 0) return { ok: false, missing };
  const addedAt = header.indexOf(norm(DATE_ADDED));

  const rows: ImportRow[] = [];
  const skipped = { notOwned: 0, notPhysical: 0, noTitle: 0 };
  let mangled = 0;
  for (const rec of records.slice(1)) {
    if (rec.every((c) => c.trim() === "")) continue;
    const cell = (k: keyof typeof COLUMNS) => rec[at[k]] ?? "";
    if (norm(cell("owned")) !== OWNED_VALUE) {
      skipped.notOwned++;
      continue;
    }
    const format = norm(cell("format"));
    if (format !== "" && !format.includes("hardcover") && !format.includes("paperback")) {
      skipped.notPhysical++;
      continue;
    }
    const facts = cleanBookFacts({ title: cell("title"), authors: cell("authors").split(",") });
    if (facts === null) {
      skipped.noTitle++;
      continue;
    }
    // Built from four named fields only: nothing else in the record can reach a request.
    if (SCIENTIFIC.test(cell("isbn").trim())) mangled++;
    const addedOn = addedAt === -1 ? null : parseDateAdded(rec[addedAt] ?? "");
    rows.push({ title: facts.title, authors: facts.authors, isbn: toIsbn13(cell("isbn")), addedOn });
  }
  if (mangled > 0) return { ok: false, mangled };
  return { ok: true, rows, skipped };
}
