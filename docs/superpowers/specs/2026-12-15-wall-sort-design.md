# Wall sort: by author and recently added

Status: approved by the maintainer, 2026-12-15. Short design (a small change).

## Intent

The walls only sort by title. Home and public libraries shelve fiction by author's last name, and people browse what they
added lately. Add both orders beside title, using data the library already has.

## Goals

- A `Sort ▾` menu in the chips row, after `Collection ▾`: **Title** (today's order, the default), **Author**,
  **Recently added**.

  ```
  [All] [At home] [Lent out] [No label]  [Collection ▾]  [Sort: Author ▾]  [🔍 Title or author]
  ```

- **Author:** by the first author's last name, then the rest of that author's name, then title (today's title key).
  Particles stay with the surname whatever their case, so "Ursula K. Le Guin" files under L as "Le Guin". A trailing suffix
  ("Jr.", "Sr.", "II", "III", "IV") is skipped. A book with no author goes under "#". The A–Z rail jumps by surname
  letter, folded as title letters are today.
- **Recently added:** newest first, under year headings (2026, 2025, …), with no rail. A copy's date follows the
  Me tab's stats: when it became the viewer's (the latest give, approval or adoption to them), else its Date Added
  (`copies.added_at`), else the day it was paired in the app (`copies.created_at`).
- The choice is remembered per wall along with the filter, in the same place (`sessionStorage`, per member and path).
  A place saved before this change restores as Title.

## Where

- **My books:** Title, Author, Recently added.
- **A friend's shelf:** Title and Author only. Dates are sent only for the viewer's own copies, so nobody learns
  when a friend added a book.

## Non-goals

- Collection pages and Loans: they have no chips row and keep title order.
- Publication year, subject, series, colour, read status: they need data the library doesn't store.
- Hand-kept name records for authors the surname rule gets wrong (Spanish double surnames, single names,
  organisations). They sort by the rule's guess.

## Anti-goals

- Showing or sending another member's dates in any form.
- Moving the covers in view when a refresh lands. The wall's keep-in-view behaviour must hold under every sort.

## Approaches

The sort is done in the client, inside the wall's grouping. The wall already groups and orders on the client, and every
item is already loaded. The alternative was server-side ordering with a sort parameter on the shelf endpoints. That
would add round trips on every change, and the client would still need its own grouping for headings and the rail.
The maintainer approved the client approach with the design.

## Left to the builder

- The exact particle list (le, la, de, du, da, di, del, della, van, von, der, den, ten, ter, st., st), and how a
  particle at the start of a single name behaves.
- How the date reaches the client: `addedAt` on `ShelfItem`, null on items that aren't the viewer's.
- The menu's markup and keyboard behaviour, matching `Collection ▾`.
