import { expect, test } from "vitest";
import { addedOnToMs, cleanAddedOn } from "./addedOn";

const now = Date.UTC(2026, 10, 28, 15);

test("a real day in range is kept, up to the day after now", () => {
  expect(cleanAddedOn("2019-01-01", now)).toBe("2019-01-01");
  expect(cleanAddedOn("2026-11-29", now)).toBe("2026-11-29");
});

test.each(["2024-02-30", "2024/01/05", "2024-1-5", 42, undefined, null, "1899-12-31", "2026-11-30"])("%s is dropped", (raw) => {
  expect(cleanAddedOn(raw, now)).toBeNull();
});

test("a day is stored at noon UTC", () => {
  expect(addedOnToMs("2026-01-01")).toBe(Date.UTC(2026, 0, 1, 12));
  expect(new Date(addedOnToMs("2026-01-01")).getUTCFullYear()).toBe(2026);
});
