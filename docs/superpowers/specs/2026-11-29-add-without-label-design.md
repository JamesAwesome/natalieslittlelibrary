# Add without a label

## Why

A book arrives while its owner is out (bought, given) and there's no label to hand. They want it on their shelf
now, from the phone, and the label put in once they're home.

## Goals

- From Pair, a new book can be saved to the owner's shelf without a label, in the collection they picked.
- At home, labelling it needs nothing new: "Put a label on it" on the shelf or copy page, or plain Pair (scanning the
  barcode finds the unlabelled copy and labels that copy, never a duplicate).

## Non-goals

- No "not at home" mode for a run of books. It's one link per book.
- No offline saving. The phone needs a connection, as it does for the rest of Pair.
- No new list of books waiting for a label. They already show "Put a label on it" on the shelf.

## Anti-goals

- A duplicate copy. That covers both a book already on the shelf and a retry on a patchy connection that saves twice.

## Approaches

1. **"Add without a label" on Pair's label step (picked).** It's one link on a screen already in use, and the way back
   at home already exists.
2. A "Not at home" switch that skips labels for the whole run. Rejected: it's easy to leave on, and a later pairing at
   home would then skip its label without saying so.
3. A separate "Add a book" screen. Rejected: it duplicates the whole scan, confirm and collection flow.

## Design

**Client (`src/client/screens/Pair.tsx`).**

- On the `label` step, under "Now scan a blank label", there's an "Add without a label" link button. It shows only
  for a new copy (`pending.stays === null`), once the collections are known (`!unknown(pending)`), and not while the
  "New collection…" option is picked and uncreated. It saves to the picked collection, as a labelled save would.
- It is never offered for an existing copy, whether the scan matched an unlabelled copy already on the shelf, a copy was
  picked from "Is it one of these?", or it's `/pair?copy=`. Saving one of those would make a duplicate.
- On plain `/pair` the loop carries on as it does after a labelled save. The note reads "Added *Title*. Put a label on
  it when you're home." Its "See it" link opens `/copies/<copyId>`, because there's no label code to link to. The tally
  still counts it. Started from a `?label=` link, the page goes to `/copies/<copyId>`.
- Failures read as they do for a labelled save, apart from the label refusals, which can't happen here.

**Server.**

- `POST /api/copies` with no `code` makes an unlabelled copy. The book's facts are worked out exactly as for a
  labelled add (ISBN lookup, or typed title and authors, with `book-not-found` as today), and so are the collection rules
  (picked collection or default, which must be the adder's own) and the "added" history event. It answers with the
  copy's `CopyView` (`code` and `ownerCode` null).
- **No duplicates (builder's call).** The request carries a client-made `copyId` (a UUID), and the client keeps it for
  that book across retries. If a copy with that id already exists and is the adder's, the server answers with it
  instead of writing again. Any other owner's copy with that id is `invalid`. An ISBN add that finds the adder already
  has an unlabelled copy of that ISBN answers with that copy, which matches how the labelled add's
  `bindToUnlabelled` treats it.
- The labelled add is unchanged.

**Tests.** Ledger tests cover: an unlabelled add by ISBN and by title; collection pick and default; a retry with the
same `copyId` returning one copy; an ISBN that already has an unlabelled copy returning that copy; and the later
"Put a label on it" and barcode-scan relabel binding the same copy. Pair tests cover: when the link shows and when it
doesn't, the loop note and link, and the `?label=` exit.

## Left to the builder

- How the no-code path is shared with the existing `add` (one function with a branch, or a sibling in
  `unlabelled.ts`).
- The exact wording beyond the two strings above, kept in the app's existing voice.
