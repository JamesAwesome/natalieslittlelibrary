// A StoryGraph "Date Added" is a calendar day with no time. It is stored at 12:00 UTC on that day, so no timezone shifts
// it to another date.
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const EARLIEST = "1900-01-01";

// A strict YYYY-MM-DD real calendar date from 1900-01-01 to the UTC day after `nowMs` (a day's slack for timezones
// ahead of UTC); anything else is null.
export function cleanAddedOn(raw: unknown, nowMs: number): string | null {
  if (typeof raw !== "string") return null;
  const m = DAY.exec(raw);
  if (m === null) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(Date.UTC(y, mo - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== d) return null;
  const latest = new Date(nowMs + 86_400_000).toISOString().slice(0, 10);
  return raw >= EARLIEST && raw <= latest ? raw : null;
}

export function addedOnToMs(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d, 12);
}
