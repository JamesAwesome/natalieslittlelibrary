# A Me tab

Drafted 2026-11-28, after v0.12.0. This is a project: a schema change, the
StoryGraph import, a new read, a new screen and a tab swap. Calls made
without the maintainer are marked **(call)**.

## Why

The maintainer wants each member to learn something about their own
collection and to get a little delight from it. A Me tab shows them numbers
about their own books: how many they own, how much they lend and borrow, and
how the collection has grown.

## What the maintainer decided

- **Stats come only from what the app records.** StoryGraph reading data
  (read status, ratings, moods) stays out: it goes stale between imports,
  only importers would see it, and it would put more private reading data in
  the database.
- **The date fix is in.** Imported books carry StoryGraph's "Date Added", so
  the growth chart shows real growth and not one jump on the import day.
- **The look is "A · the ledger"** from the mockups: a big total, a grid of
  number tiles, bars per year, then short lists. It is calm and quick to scan,
  not the sentence-style or swipe-card versions.
- **The stat list and screen behaviour** in "The screen" below were played
  back and approved as they stand.
- **One read endpoint works the numbers out on request** (see Approaches).

## Goals

1. A signed-in member opens Me and sees, for their own books: the total and
   its split by collection; lent out now and holding now; lent and borrowed
   over all time; books added each year; top authors; friends they lend to
   and borrow from; their most-travelled book; how many are labelled.
2. Every number agrees with the screen it links to. "6 lent out now" opens a
   wall showing 6 books.
3. Imported books are dated by StoryGraph's Date Added, including books
   imported before this release, by importing the same file again.
4. Me takes More's place in the tab bar and keeps all of More's tools.

## Non-goals

- Reading data from StoryGraph beyond Date Added.
- Seeing another member's stats. Me is only ever about the viewer, and the
  endpoint takes no member id.
- Period views ("this year", Wrapped-style recaps), sharing a stat, or goals.
- Refreshing stats live while the page is open. They are read once per visit.

## Anti-goals

- A tile number that disagrees with the list it opens.
- A book given away that drops out of "lent, all time", or a new owner who
  inherits the previous owner's loans.
- A wall of zeros for a new member.
- A chart whose bars are not to scale, or that has no text equivalent.
- An import that starts refusing files without a Date Added column.

## Approaches considered

- **One read endpoint, computed on request (chosen).** `GET /api/me/stats`
  runs a few aggregate reads and replays the viewer's relevant history in
  the Worker. At around 300 copies and a few events each, this is a few
  queries and well under a millisecond of replay. The numbers are always
  current, and no write path changes.
- **Compute in the browser from loaded shelves.** Not chosen: the shelf the
  Books tab loads carries no history, so the lifetime counts and "most
  travelled" would need every copy's history fetched.
- **Stored running counters, updated by each ledger write.** Not chosen:
  every write path would have to keep them right, a missed one leaves a
  number quietly wrong forever, and at this size it buys nothing.

For the date:

- **A new nullable `copies.added_at` column (chosen).** `created_at` stays
  as the day the copy entered the app; the unlabelled list orders by it
  (`unlabelled.ts:43`, `:357`).
- **Overwriting `created_at` with Date Added.** Not chosen: it reorders the
  unlabelled list and loses when the copy actually entered the app.

## The design

### Data

- Migration: `copies` gains `added_at integer`, nullable (Known hazards:
  columns added to existing tables must be nullable; this works under the
  code already deployed).
- `added_at` holds a StoryGraph date as epoch milliseconds at **12:00 UTC**
  on that calendar day **(call)**. Noon keeps the UTC year right for every
  date, so a book added on 1 January never lands in the year before.
- Only the import writes `added_at`; pairing does not. A paired copy that a
  later import matches takes the row's Date Added, because StoryGraph's date
  is the truer one **(call)**. A paired copy no import matches keeps its
  `created_at`.

### The import

- `parse.ts`: "Date Added" is an **optional** column. It is not part of the
  required-header check, and a file without it imports as today.
- Its value is read as `YYYY/MM/DD` (StoryGraph's form, confirmed against
  the shape of every value in a real export) or `YYYY-MM-DD`. A
  blank or unreadable value, or an impossible date, gives null, and the row
  still imports. `ImportRow` gains `addedOn: string | null` in `YYYY-MM-DD`.
  The comment "built from three named fields only" becomes four.
- The Worker re-checks `addedOn` (strict shape, a real calendar date, from
  1900 to tomorrow) and drops a bad one to null rather than refusing the
  chunk **(call)**.
- **A new copy** gets `added_at` from its row.
- **A copy the importer owns now** that matches a row (the same match the
  skip check uses today, `unlabelled.ts:163-166`) and has `added_at` null
  gets the row's date. A copy that already has a date keeps it. Copies the
  importer gave up are not touched.
- The update runs only when the row has a date (`and ? is not null`):
  SQLite counts a null-to-null update as a change, and that would inflate
  `dated`. It carries `${ACTIVE}` and `c.owner_id = ?` like every other
  statement in the chunk (`unlabelled.ts:171`).
- All of a chunk's updates go before its inserts, so they only touch copies
  that existed before this chunk. A file that lists a book twice must not
  count the copy it just made as one "you already had".
- The import result gains `dated`, the count of existing copies given a
  date. One row can match more than one owned copy, so this counts copies.
  The import screen says, for example, "Added 3 books. Filled in dates for
  240 you already had." (wording left to the builder). When `dated` is 0, or
  missing because an older Worker answered, it says nothing extra.
- A chunk becomes up to 4n + 2 statements (82 for 20 rows). A D1 batch
  counts as one query and has no per-batch statement cap
  ([limits](https://developers.cloudflare.com/d1/platform/limits/)), so the
  chunk size stays at 20. Update the budget comment at
  `unlabelled.ts:152-155`.

### When a copy joined your shelves

For a copy the viewer owns now, the date it joined their shelves is the
first of these that exists:

1. the latest event that made the viewer its owner: `given` or `approved`
   with the viewer as subject, or `adopted` with the viewer as actor;
2. `copies.added_at`;
3. `copies.created_at`.

The year is the UTC year of that date **(call)**. For paired copies this can
put a book paired late on New Year's Eve in the next year, depending on the
time zone. It is rare and harmless, and avoids sending the viewer's time zone.

### Loans, worked out from history

Events don't record who owned a copy at the time, so the endpoint replays
each relevant copy's events in `id` order, tracking the owner:

- The starting owner is the actor of the copy's `added` event.
- `given` and `approved` set the owner to the subject member. `adopted` sets
  it to the actor. `released` sets it to nobody.

A **loan** is an event that puts the copy with someone other than its owner:

- `lent`: the recipient is the subject (a member or a placeholder);
- `claimed`: the recipient is the actor. Claiming is never done by the
  owner (`rules.ts:45`), so a friend's own claim counts as a loan, and so
  does a friend claiming the copy from another borrower.

Returns, gives, moves and label events are not loans.

A placeholder recipient counts as the member it is linked to, if any, as
`subjectOf` already does for history (`ledger.ts:123`). Otherwise it is its
own recipient, shown by its name.

From the replay:

- **Lent, all time:** loans where the viewer owned the copy at the time.
- **Borrowed, all time:** loans where the viewer is the recipient.
- **Friends lent to:** distinct recipients of the viewer's loans.
- **Borrows most from you:** the recipient with the most of the viewer's
  loans. A tie goes to the most recent loan **(call)**.
- **You borrow most from:** the owner-at-the-time with the most loans to
  the viewer, with the same tie rule.
- **Most travelled:** among copies the viewer owns now, the one with the
  most loans *while the viewer owned it*. A tie goes to the most recent loan.
  It is hidden when no copy has a loan.

The relevant copies are those with any event where the viewer is actor,
subject member, or subject through a placeholder linked to them. This takes
in everything they added, were given, adopted, borrowed or lent. The replay
reads **every** event of each relevant copy, not only the viewer's own.
Otherwise, if A gives a copy to B and B lends it to the viewer, the owner
at the time comes out as A. Pin this in a test. The query shape is left to
the builder.

Every copy has an `added` event whose actor is its first owner. The only
two copy writers both write one (`ledger.ts:385`, `unlabelled.ts:216`),
and they have since the first release.

"Lent out now" can be larger than "lent, all time". A copy given away while
it is lent out keeps its borrower (`rules.ts:96-99`), so the new owner sees
it out with no loan of their own. The rules allow this. It is left as it is.

### The numbers that mirror existing screens

These must use the same predicates as the screens they open:

- **Books owned:** copies with `owner_id` = viewer (the Books wall).
- **Per collection:** grouped with `inCollection` (`shelves.ts:5`), so a
  rollout-era null `collection_id` counts in the default.
- **Lent out now:** owned and not home, which in SQL is
  `owner_id is not holder_member_id`, and **not** `<>` (`shelfItem`'s `home`,
  and the wall's Out filter). A lend to a placeholder sets
  `holder_member_id` to null (`rules.ts:92`), and `<>` drops that row. The
  test fixture for "tile equals Out filter" must include a placeholder loan.
- **Holding now:** the `/api/holding` predicate (`shelves.ts:140`).
- **Labelled:** owned copies where a label row exists, as `SHELF_SELECT`
  computes `labelled`.
- **Top authors:** each author counts once per distinct book the viewer
  owns, so two copies of one book count once **(call)**. Names are compared
  after trimming and shown in full as stored. The mockup's "Le Guin" was
  shortened only to fit the sketch. The top three are shown, and only
  authors with at least two books **(call)**: a "top author" with one book
  is no fun. A tie at the cut-off is broken by name.
- **Collections:** "across N collections" counts all the viewer's
  collections, empty ones included, and the split lists each with its count
  **(call)**.

### The endpoint

`GET /api/me/stats`, members only, through the same `member(...)` wrapper
as `/api/holding`. People are serialised as `Person` (no email; a removed
member carries `removed: true`). A placeholder is `{ kind: "person", id,
name }`, as `Holder` does. The exact response shape is left to the builder.

### The screen

```
Me
247                              ← books you own, all collections
books across 3 collections · Home 201 · Work 30 · Cabin 16

[ 6 lent out now ] [ 2 you're holding ]
[ 31 lent, all time ] [ 14 borrowed, all time ]

ADDED EACH YEAR        ▁▂▄▃▆▅█▄   2019 … 2026
TOP AUTHORS            Le Guin 5 · Pratchett 4 · Jemisin 4
FRIENDS                Lent to 9 friends · Sam borrows most (8)
                       You borrow most from Priya (5)
MOST TRAVELLED         [cover] lent 5 times
LABELS                 189 of 247 labelled
───
Print labels · People · Import from StoryGraph · Sign out
```

- **The tab.** `Tab` "more" becomes "me", labelled "Me", with its own icon
  in the hand-drawn set (24×24, 1.6 stroke, a `.fill` shape). `/me` is the
  route. `/more` still shows Me, so old links and home-screen bookmarks keep
  working, and App rewrites the address to `/me` as it does for `/mine`
  **(call)**. Labels, import and people map to the "me" tab.
- **Signed out**, Me shows the sign-in that More shows today.
- **The total** is large in the display face, with "books across N
  collections" and the split beneath. With one collection the split is
  omitted. Each collection name links to its shelf (`/collections/:id`).
- **Tiles:**
  - "Lent out now" opens the Books wall showing Out, all collections, an
    empty find box, at the top of the page. It is a peek that leaves your
    own place alone **(call)**. The wall keeps its place in session storage
    (`wall/memory.ts`), and tab links are full page loads that restore it
    (`TabBar.tsx:53`, `memory.ts:76-77`). So the tile links to a form such
    as `/?out`, and on that form the wall neither restores nor saves a
    place. Tapping the Books tab afterwards goes back to whatever place the
    member had before. Tests: start from a saved place with a collection,
    find text and scroll set, follow the tile and check that the wall
    shows exactly the tile's count. Then tap Books and check the saved place
    comes back. `scrollToTop` bails on a query string (`TabBar.tsx:41`), so
    on `/?out` tapping Books is a plain load of `/`, which is wanted.
  - "You're holding" opens `/holding`.
  - The lifetime tiles do not link.
  - **A tile whose number is 0 is hidden**, and with all four at 0 the grid
    goes **(call)**. Someone who just imported 200 books and never lent sees
    the total, the chart, authors and labels, with no row of zeros.
- **Added each year:** one bar per year, from the first year with a book to
  the later of the current year and the latest year present, zero years
  included, all on one scale. The latest year present can be ahead: a date
  of 1 January imported while UTC is still on 31 December. It has a text
  equivalent for screen readers (a list or table of year and count). Year
  labels may be shortened to fit at 320px.
- **Most travelled** shows the cover (the wall's cover component and its
  fallback tile) and links to `/copies/:id`.
- **Sections with nothing to say are hidden:** no loans means no Friends or
  Most travelled; no qualifying authors means no Top authors. A member who
  owns nothing and has no history sees one friendly line linking to Pair,
  then the tools.
- **A member who owns nothing but has history** (a borrower only) gets no
  total, chart, authors or labels. In their place is one line, "You don't
  own any books here yet", linking to Pair, then their non-zero tiles and
  Friends **(call)**.
- **Below a rule**, More's tools as they are now (Print labels, People,
  Import from StoryGraph) and Sign out with its notice.
- **Loading and errors** follow the existing `useLoaded` pattern. The stats
  are fetched on each visit and not cached **(call)**.

## Constraints

- React 19, no router library, plain CSS with the existing tokens. Light
  and dark looks, 44px targets, text at 4.5:1 or better, and tabular figures
  where numbers line up.
- It must render at 320, 375, 414 and 768px with no sideways scroll
  (`scripts/shoot.mjs`).
- The migration must work under the code already deployed, and is tested
  against a populated local database.
- The Worker stays within its CPU limit for a member with about 300 copies.
- Tests go by role and visible text. Worker tests pin each definition above,
  including: a loan still counted after the copy is given away; a new owner
  not inheriting earlier loans; a friend's self-claim counted; a loan to a
  placeholder later linked counted as borrowing; tile counts equal to the
  Out filter and Holding results on the same fixture; and an import with
  and without the Date Added column, with re-import filling only null dates.
- `storygraph_export.csv` is never committed or printed. Fixtures use made-up
  rows.
- The work goes through one pull request. The maintainer approves the merge
  and the tag.

## Left to the builder

- The response shape of `/api/me/stats` and how the queries are split.
- The Me icon, within the existing set's style.
- How the Out-filter link is made, within the constraint above.
- The import screen's wording for `dated`.
- Whether the tools sit as a list or a row under the rule.
- ROADMAP updates where it mentions More (`docs/ROADMAP.md:182`). The README
  never mentions More.

## Where "more" lives today

For the swap, from the review: `App.tsx:127-138`; `shell.tsx:4, 13, 29-33`;
`route.ts:11, 32`; `TabBar.tsx:28, 37`; tests in `App.test.tsx` (including
`returnTo=%2Fmore` at `:274`), `shell.test.tsx:12-16`, `TabBar.test.tsx:5`
and `More.test.tsx`; styles in `more.css`, `styles/index.css` and
`styles/visited.test.ts`. `scripts/shoot.mjs` takes a URL and needs no
change. `/api/*` is already `no-store` (`index.ts:47`).
