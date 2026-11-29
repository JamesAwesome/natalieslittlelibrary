# Me tab: a monthly view of the growth chart (short design)

## Intent

The Me tab's "Added each year" chart shows one bar per year. The maintainer wants it switchable to monthly too, so a member can see how their collection grew inside a year. It's the same goal as the Me tab itself: learning about your own collection, with some delight.

## Goals, non-goals

- Goal: switch between yearly and monthly; monthly shows one year at a time, and every year from the first to the last can be stepped to.
- Non-goal: every month of all time on one strip. The real export runs from May 2007 to now, about 230 months, far too many bars for a 320px phone.
- Non-goal: remembering the choice. Each visit opens on Yearly.

## Approaches

1. **The stats also carry month counts (chosen).** The server already works out each copy's join date for the yearly bars. It buckets the same dates by month. Fewer than 240 entries for 20 years, so the payload stays tiny and switching or stepping needs no request.
2. A request per year (`/api/me/stats?year=`). Every ‹ › press waits on the network. Rejected.
3. Send every copy's join date and bucket on the phone. A bigger payload for no gain. Rejected.

The maintainer approved the design with approach 1.

## Design

**Data.** `MyStats.addedByMonth: { year: number; month: number; count: number }[]`. `month` runs 1 to 12. Only months with at least one copy are listed, oldest first. It's `[]` when `owned` is 0. Each copy counts in the UTC month of the same date the yearly bars use: when it became the member's, else StoryGraph's Date Added, else when it was paired. The sum of the month counts in a year equals that year's `addedByYear` count.

**Switch.** A two-button group above the chart, "Yearly" and "Monthly", with `aria-pressed` on each. It starts on Yearly. It's shown only when the chart is (owned > 0).

**Monthly view.**
- The section heading reads "Added in 2025", a plain h2. Under the switch, one row holds the ‹ and › buttons labelled "Previous year" and "Next year" with the year's total between them.
- The view opens on the last year of `addedByYear`. That's the current year, unless a copy's date runs past it. ‹ is disabled on the first year of `addedByYear` and › on the last.
- Twelve bars, January to December, each with its month number (1 to 12) under it. Letters were tried first, and the maintainer found them messy. Months with no books, including those still to come this year, sit on the baseline. A month with a book or two still clears the baseline, as in the yearly chart.
- Each year is drawn to its own busiest month. In the arrows' row is the year's total ("143 books", "1 book"). It isn't shown for an empty year. (The approved sketch read "2025 · 143 books". The heading already names the year, so the total drops it.)
- A year with no books shows "No books added in 2014." in place of the bars.
- A visually hidden table, captioned "Books added each month in 2025", lists all twelve months by full name with their counts.

**Yearly view.** Unchanged, apart from sitting under the switch.

## Left to the builder

- Markup and CSS for the switch and the arrows, using existing tokens. At 320px the twelve bars and their month numbers (1 to 12) have to fit the column, each number centred under its bar.
- Whether the monthly view is a component of its own.
