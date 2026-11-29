# Me tab monthly view Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Me tab's growth chart switches between Yearly and Monthly; Monthly shows one year's twelve months at a time, stepped with ‹ ›.

**Architecture:** `createStats` buckets each owned copy's join date by UTC month as well as by year and returns `addedByMonth`. `MeStats.tsx` gets a Yearly | Monthly switch. The monthly view builds twelve slots for the chosen year from `addedByMonth`. No new endpoint, no request when switching.

**Tech Stack:** Cloudflare Worker + D1, React 19, plain CSS tokens, Vitest (workers pool + jsdom).

**Spec:** `docs/superpowers/specs/2026-11-29-me-monthly-design.md`

## Global Constraints

- `MyStats.addedByMonth: { year: number; month: number; count: number }[]`. `month` is 1–12. Only months with count ≥ 1, oldest first. `[]` when owned is 0.
- A copy's month comes from the same date its year does (`joined.get(c.id) ?? c.added_at ?? c.created_at`), read as a UTC month.
- For every year, the month counts sum to that year's `addedByYear` count.
- Switch: two buttons, "Yearly" and "Monthly", `aria-pressed` true on the active one. Starts on Yearly and isn't remembered. Shown only when the chart is (owned > 0).
- Monthly heading: "Added in {year}". Arrow buttons have the accessible names "Previous year" and "Next year". It opens on the last year of `addedByYear`. Previous is disabled on the first year, Next on the last.
- Year total: "{n} books" / "1 book", in the same row as the arrows, under the switch (the heading stays a plain h2). None for an empty year.
- Empty year: "No books added in {year}." in place of the bars.
- Bars: twelve, Jan–Dec, each with its month number `1`–`12` under it, `aria-hidden` (changed from initials at the maintainer's request). Each year is scaled to its own busiest month. A non-zero month gets a 2px min-height.
- Hidden table caption: "Books added each month in {year}". Twelve rows with full English month names (January … December) and counts.
- At 320px the twelve bars and their month numbers fit the column with no horizontal scroll, each number centred under its bar.
- The yearly view's heading, table and markup stay as they are ("Added each year", "Books added each year").

## Review Focus

1. A date at a month's UTC edge (e.g. `2025-01-31` at noon, or a copy paired at 23:30 UTC on 31 Dec) lands in the month the yearly bars agree with. Pinned in Task 1.
2. A copy given to the member lands in the month they were given it, not the month the giver added it. Pinned in Task 1.
3. Stepping across a year with no books shows the empty line and no total, and stepping on still works. Pinned in Task 2.
4. A one-year history: both arrows are disabled, and the view still renders. Pinned in Task 2.
5. Switching back to Yearly shows the yearly chart exactly as before (heading, table). Pinned in Task 2.

---

### Task 1: Month counts in the stats

**Files:**
- Modify: `src/shared/types.ts` (MyStats)
- Modify: `src/worker/ledger/stats.ts:80-92`
- Test: `src/worker/ledger/stats.test.ts`
- Modify (compile only, add `addedByMonth`): `src/client/App.test.tsx:22`, `src/client/screens/MeStats.test.tsx`, `src/client/screens/Me.test.tsx:16`, `src/client/preview/fixtures.ts`

**Interfaces:**
- Produces: `MyStats.addedByMonth` as in Global Constraints.

- [ ] **Step 1: Write the failing tests** in `stats.test.ts`, using the file's `clocked`, `row`, `homeCopy` and `copyIdOf` helpers:
  - `"added each month lists the months with books, oldest first"`. Clock at `Date.UTC(2026, 5, 1)`. Import `row("A", "2019-03-01")`, `row("B", "2019-03-20")`, `row("C", "2021-06-01")`, then `homeCopy`. Expect `addedByMonth` toEqual `[{year:2019,month:3,count:2},{year:2021,month:6,count:1},{year:2026,month:6,count:1}]`.
  - `"a month at the edge of the year falls where its year does"`. Clock at `Date.UTC(2025, 11, 31, 23, 30)`, then `homeCopy`. Import `row("Last", "2025-12-31")` and `row("First", "2025-01-01")`. Expect `{2025,12,2}` and `{2025,1,1}`. For each year in `addedByYear`, expect the sum of that year's month counts to equal its count.
  - `"a given copy counts in the month it was given"`. Kim imports `row("Kim's", "2020-04-01")`. The clock moves to `Date.UTC(2026, 6, 15)` and Kim gives it to Natalie. Natalie's `addedByMonth` contains `{2026,7,1}` and no 2020 entry. Kim's is `[]`.
  - Extend the existing all-zero stats expectation near line 253 with `addedByMonth: []`.
- [ ] **Step 2: Run** `pnpm test:worker -- stats`. Expected: the new tests FAIL (`addedByMonth` undefined).
- [ ] **Step 3: Implement.** Add the field to `MyStats` with a comment matching `addedByYear`'s style. In `createStats`, bucket the same date by `${year}-${month}` during the existing loop over `owned`. Emit the entries sorted by (year, month).
- [ ] **Step 4: Add `addedByMonth`** to every `MyStats` literal the typecheck flags. Use `[]` in the tests' fixtures.
  - In `preview/fixtures.ts`, give `ME_FULL` and `ME_FEW` month entries whose per-year sums equal their `addedByYear` counts. A small helper that spreads each year's count over a few months is fine. Include at least one in-range year with no books in `ME_FULL` (2013 already has 0).
- [ ] **Step 5: Run** `pnpm typecheck && pnpm test:worker && pnpm test:client`. Expected: all PASS.
- [ ] **Step 6: Commit** `feat: the stats count books added each month`.

### Task 2: The Yearly | Monthly switch

**Files:**
- Modify: `src/client/screens/MeStats.tsx` (`Years` and its call site)
- Modify: `src/client/styles/me.css` (chart section)
- Test: `src/client/screens/MeStats.test.tsx`
- Modify: `src/client/preview/preview.tsx` only if a monthly shot needs a fixture switch. Otherwise leave it.
- Modify: `docs/ROADMAP.md`. Add a line to "The Me tab" entry saying the chart switches to monthly, one year at a time.

**Interfaces:**
- Consumes: `MyStats.addedByMonth` (Task 1), `MyStats.addedByYear`.

- [ ] **Step 1: Write the failing tests** in `MeStats.test.tsx`, using `@testing-library/user-event` if the file's neighbours use it, else `fireEvent`. Give the `full` fixture `addedByMonth: [{2023,2,40},{2025,1,100},{2025,9,60},{2026,3,47}]`.
  - `"the chart opens on Yearly and switches to Monthly"`. Yearly has `aria-pressed="true"`. The heading "Added each year" and the table "Books added each year" are present. Click Monthly: its `aria-pressed` is true, the heading "Added in 2026" and the text "47 books" show, and the table "Books added each month in 2026" has 12 body rows. Row 1 is `January 0` and row 3 is `March 47`. The `.me-bar`s number 12.
  - `"Monthly steps through the years and stops at each end"`. Next is disabled on 2026. Previous goes to 2025 ("160 books", September 60). Previous again goes to 2024: "No books added in 2024." shows, there are no bars and no total. Previous goes to 2023, where Previous is disabled.
  - `"the busiest month fills the chart; an empty month is the baseline"`. In 2025, January's bar height is 100%, September's 60% and February's 0% with no min-height. A month with count 1 when the max is 200 gets min-height 2px.
  - `"one year of books: both arrows disabled"`. A fixture with `addedByYear: [{2026,3}]` and `addedByMonth: [{2026,11,3}]`. Both arrows are disabled. "3 books".
  - `"back to Yearly shows the yearly chart"`. Monthly, then Yearly: the "Added each year" heading and the "Books added each year" table are back.
  - Update the existing h2 order assertions (lines 63, 78) only if the switch changes them. It shouldn't, because the heading stays an h2 in the same section.
- [ ] **Step 2: Run** `pnpm test:client -- MeStats`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** In `MeStats.tsx`, the chart section holds:
  - the h2 (its text depends on the view);
  - the switch;
  - in Monthly, the stepper (‹ button, total, › button);
  - the bars plus labels, the empty line, or the yearly chart;
  - the hidden table.

  Twelve slots come from `addedByMonth` filtered to the chosen year. The month names come from a fixed English array, not `Intl`, so the tests and the phone agree. In `me.css`, lay the monthly bars and their month numbers out so each number is centred under its bar at 320px. A shared 12-column grid, or each bar and its label in one column, both work. Style the switch as a small segmented pair with existing tokens, 44px tap targets, and a visible focus ring.
- [ ] **Step 4: Run** `pnpm typecheck && pnpm test:client`. Expected: PASS.
- [ ] **Step 5: Look at it.** Run `node scripts/shoot.mjs` (or the project's preview shot command) for Me at 320px, light and dark, Monthly on `ME_FULL`. Check that the month numbers sit under the bars, nothing scrolls sideways, and the arrows don't wrap.
- [ ] **Step 6: Commit** `feat: the growth chart switches to monthly, a year at a time`.
