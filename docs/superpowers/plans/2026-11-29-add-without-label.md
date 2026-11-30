# Add Without a Label Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pair can save a new book to the owner's shelf without a label, to be labelled later at home.

**Architecture:** A new `ledger.addUnlabelled` writes an unlabelled copy with the same book and collection rules as `ledger.add`. It is idempotent on a client-made copy id and reuses an existing unlabelled copy of the same ISBN. `POST /api/copies` with no `code` routes to it. Pair's label step gains an "Add without a label" link for new copies only.

**Tech Stack:** Cloudflare Worker + Hono + D1 (worker), React (client), Vitest (`vitest.worker.config.ts` with the Workers pool, `vitest.client.config.ts` with jsdom).

**Spec:** `docs/superpowers/specs/2026-11-29-add-without-label-design.md`

## Global Constraints

- Link text: `Add without a label`.
- Loop note after an unlabelled add: `Added <Title>. Put a label on it when you're home.` Title is wrapped in `<Name>` as today's "Paired" note does.
- The link never shows for an existing copy (`pending.stays !== null`), while collections are unknown, or on `/pair?copy=`.
- The labelled add (`ledger.add`, `addCopy`, the labelled Pair path) behaves exactly as before; its existing tests must pass unchanged.
- No new dependencies. No schema change.

## Review Focus

1. **A second book in the same Pair run must get a fresh copy id.** Reusing the first one would make the server answer with the first book. Test in Task 2.
2. **A retry after a lost answer must send the same copy id and make one copy.** Server test and client test, Tasks 1 and 2.
3. **Two identical requests at once (a double tap that gets past the client guard) leave one copy and one `added` event.** Test in Task 1.
4. **The picked collection was deleted before the tap.** Expect the same handling as a labelled add: the list is re-read with the "just deleted" notice, and nothing is saved. Test in Task 2.
5. **A removed member, or someone else's collection id, writes nothing.** Expect `not-allowed` / `not-found`. Test in Task 1.

---

### Task 1: Server: unlabelled add

**Files:**
- Modify: `src/worker/ledger/ledger.ts`. Add `AddUnlabelledInput`, the `Ledger.addUnlabelled` member, and the function next to `add`, and pull `add`'s book parsing and lookup into shared helpers.
- Modify: `src/worker/index.ts:177-182` (`POST /api/copies`)
- Modify: `src/client/api.ts:100-103` (add `addUnlabelledCopy`)
- Test: `src/worker/ledger/ledger.test.ts` (new tests after the "adding by title" group), `src/worker/index.test.ts`

**Interfaces:**
- Produces:
  - `export type AddUnlabelledInput = { copyId: string; book: { isbn: string } | { title: string; authors: string[] }; collectionId?: string | null }`
  - `Ledger.addUnlabelled(owner: Member, input: AddUnlabelledInput): Promise<CopyView | Rejection>`. It answers with `viewCopy(copyId, owner)`, so `code` and `ownerCode` are null and `actions` include `"label"`.
  - `POST /api/copies` body `{ copyId, isbn } | { copyId, title, authors }`, plus an optional `collectionId`, and no `code`.
  - Client: `export const addUnlabelledCopy = (input: ({ copyId: string; isbn: string } | { copyId: string; title: string; authors: string[] }) & { collectionId?: string }) => call<CopyView>("/api/copies", "POST", input)`

- [ ] **Step 1: Write the failing ledger tests**

```ts
const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const ID2 = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

test("adding without a label makes an unlabelled copy owned and held by the adder", async () => {
  const { ledger } = make();
  const copy = ok(await ledger.addUnlabelled(natalie, { copyId: ID, book: { isbn: DUNE.isbn! } }));
  expect(copy).toMatchObject({ copyId: ID, code: null, ownerCode: null, book: DUNE, home: true });
  expect(copy.actions).toContain("label");
  expect(copy.history.map((h) => h.type)).toEqual(["added"]);
  expect(await count("labels")).toBe(0);
});
test("adding without a label by title stores no ISBN and makes no lookup", ...);   // book { isbn: null, title, authors, coverUrl: null }; lookup not called
test("adding without a label goes in the picked collection, or the default", ...); // collection id matches the pick; absent → the default "Home library"
test("adding without a label to someone else's collection is not-found and writes nothing", ...); // count("copies") 0
test("a removed member adding without a label is not-allowed", ...);  // update members set removed_at = 5; count("copies") 0
test("an unknown ISBN without a label is book-not-found", ...);       // lookup → null
test.each(["", "nope", ID.toUpperCase(), 42, undefined])("copy id %s is invalid", ...);
test("the same copy id twice is one copy and one added event", async () => {
  // two sequential calls with ID → same copyId, count("copies") 1, count("events") 1
});
test("the same copy id twice at once is one copy and one added event", async () => {
  // Promise.all of two calls with ID → both CopyView with copyId ID; count("copies") 1, count("events") 1
});
test("a copy id that is someone else's copy is invalid", ...);        // sam's addUnlabelled with natalie's ID
test("an ISBN with an unlabelled copy already answers with that copy", async () => {
  // first addUnlabelled ID → second addUnlabelled ID2 same ISBN → copyId ID; count("copies") 1
});
test("a later label scan binds the copy added without a label", async () => {
  // addUnlabelled ID by ISBN, then ledger.add(natalie, { code, book: { isbn } }) → copyId ID, ownerCode code; count("copies") 1
});
test("labelCopy labels the copy added without a label", ...);         // via the ledger's labelCopy(owner, ID, code)
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run -c vitest.worker.config.ts src/worker/ledger/ledger.test.ts -t "without a label|copy id|already answers"`
Expected: FAIL, `ledger.addUnlabelled is not a function`.

- [ ] **Step 3: Implement `addUnlabelled` in `src/worker/ledger/ledger.ts`**

- Move `add`'s book parsing (lines ~291-307) and the ISBN lookup (lines ~322-336) into two local helpers, `readBook(form: unknown)` and `factsFor(isbn)`, which `add` and `addUnlabelled` both call. The behaviour stays identical.
- Validate `copyId` against `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/`. Anything else is `invalid`.
- Order of answers:
  1. Bad input → `invalid`.
  2. A copy with `copyId` exists: if it's the adder's, answer `viewCopy`; otherwise `invalid`.
  3. If ISBN, `oldestUnlabelledFor(db, owner.id, isbn)` → answer `viewCopy` of it.
  4. Lookup → `book-not-found` as `add` does.
  5. Write.
- The write is one `db.batch`: `ensureDefault` when there's no pick, the books insert (`on conflict(isbn) do nothing`), and the copies insert using the same `dest` guard as `add` plus `${ACTIVE}`. The copies insert also carries `not exists (select 1 from copies where id = ?)` and, for an ISBN, `add`'s `hasNone` clause. Then the `added` event: `where exists (select 1 from copies where id = ?) and not exists (select 1 from events where copy_id = ? and type = 'added')`.
- If the copies insert changed nothing, re-check in this order: copy id now exists (step 2 again), ISBN unlabelled copy now exists (step 3 again), member removed → `not-allowed`, collection not theirs → `not-found`, else `not-allowed`.
- Add `addUnlabelled` to the `Ledger` type and the returned object.

- [ ] **Step 4: Run the ledger tests**

Run: `pnpm vitest run -c vitest.worker.config.ts src/worker/ledger`
Expected: PASS, including every existing `add` test.

- [ ] **Step 5: Route test, then the route**

In `src/worker/index.test.ts`, add `test("POST /api/copies without a code adds an unlabelled copy")`. A body `{ copyId, title: "T", authors: ["A"] }` returns 200 with `code: null`. The same body again returns 200 with the same `copyId`. `{ title: "T", authors: ["A"] }` with no `copyId` returns 400.

In `src/worker/index.ts`, when `body.code === undefined`, call `ledger.addUnlabelled(who, { copyId: body.copyId, book, collectionId: body.collectionId } as AddUnlabelledInput)`. Otherwise keep today's call. Add `addUnlabelledCopy` to `src/client/api.ts` with the signature above.

Run: `pnpm vitest run -c vitest.worker.config.ts src/worker/index.test.ts`
Expected: PASS.

- [ ] **Step 6: Typecheck, lint, commit**

Run: `pnpm typecheck && pnpm lint`. Expected: no errors.

```bash
git add src/worker src/client/api.ts
git commit -m "feat: a copy can be added without a label"
```

---

### Task 2: Pair: "Add without a label"

**Files:**
- Modify: `src/client/screens/Pair.tsx`
- Modify: `README.md` ("How it works", step 2: one sentence)
- Test: `src/client/screens/Pair.test.tsx` (add `addUnlabelledCopy: vi.fn()` to the `vi.mock("../api")` list)

**Interfaces:**
- Consumes: `addUnlabelledCopy` from Task 1. It answers with a `CopyView` whose `code` is null.

- [ ] **Step 1: Write the failing Pair tests**

```ts
test("a new book can be added without a label, and the run carries on", async () => {
  // isbn → Yes → label step → click "Add without a label"
  // addUnlabelledCopy called once with { copyId: <uuid>, isbn: "9780000000002" } (no collectionId with one collection)
  // await findPara("Added Dune. Put a label on it when you're home.")
  // link "See it" href "/copies/<the copyId the mock returned>"; "1 paired this time"; wantOf() === "isbn"
});
test("the next book in the run gets a new copy id", ...);            // two books → two different copyId values sent
test("a retry after a failed save sends the same copy id", ...);     // first call rejects new Error("network") → "Try again" → second call has the same copyId
test("Add without a label uses the picked collection", ...);        // mineIs(two), pick Garage → collectionId "g"
test("Add without a label waits while a new collection is uncreated", ...); // pick "New collection…" → link hidden or notice, no call
test("Add without a label is not offered for a copy already on the shelf", ...); // sameIsbn import → label step → no link
test("Add without a label is not offered for a copy picked from similar", ...);
test("Add without a label is not offered on /pair?copy=", ...);
test("Add without a label is not offered while collections are unknown", ...);
test("a collection deleted before Add without a label is read again", ...); // reject ApiError not-found → myCollections called again, notice "That collection was just deleted…", still label step
test("a book the lookup can't find goes to typing", ...);           // reject book-not-found → TypeForm with "We couldn't find that book. Type the title instead."
test("from a label link, Add without a label opens the copy page", ...); // search "?label=bad" → refused label → link → assign("/copies/<id>")
test("an existing unlabelled copy answered in another collection says it stays there", ...); // returned collection differs from pick → "Added Dune. … It stays in Imported." in the loop
```

Use `ApiError` the way existing Pair tests do for rejections.

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run -c vitest.client.config.ts src/client/screens/Pair.test.tsx -t "without a label|copy id|carries on"`
Expected: FAIL, link not found.

- [ ] **Step 3: Implement in `Pair.tsx`**

- `freshId = useRef(crypto.randomUUID())`. Reset it in `startOver()`, so each book gets its own id and a retry of the same book keeps it.
- Pull the collection choice out of `withLabel` into `targetFor(p: Pending): string | undefined | "new" | "unknown"` and use it in both places. `"new"` sets the existing "Create the new collection first, or pick another." notice.
- `saveUnlabelled(p: Pending, collectionId: string | undefined)` mirrors `save` with no label. It uses the same `inFlight` and `seq` guards, the `stayed` detection, `writePick`, and the loop or exit. On failure:
  - 401 → lost.
  - `not-found` → the same collection-gone branch as `save` (without `setLinked`), then `go("label")` and `afterGone()`.
  - `book-not-found` → type step with today's notice.
  - Anything else → `failed` step, whose "Try again" calls `saveUnlabelled` again. Track it with `retrySkip: boolean` state, because `code` is null.
- `last` becomes `{ title; authors; coverUrl; href: string; labelled: boolean; stays: string | null }`. The labelled save sets `href: /b/<label>, labelled: true`. The note renders `Paired …` or `Added … Put a label on it when you're home.`, and then the existing "It stays in …" sentence.
- `stays` (the non-loop "already in" screen) takes `href` instead of `label`. Outside the loop, an unlabelled add ends with `location.assign("/copies/<copyId>")`.
- On the `label` step, after the scanner and `CodeForm`, show `<p><button type="button" className="link">Add without a label</button></p>` when `pending.stays === null && !unknown(pending) && pick !== "new"`.

- [ ] **Step 4: Run the client suite**

Run: `pnpm vitest run -c vitest.client.config.ts`
Expected: PASS, including all 132 existing Pair tests.

- [ ] **Step 5: README**

In "How it works", step 2, add: "Not at home? On the label step, Add without a label puts the book on your shelf now; label it later with Put a label on it, or by scanning its barcode in Pair."

- [ ] **Step 6: Full check and commit**

Run: `pnpm test && pnpm typecheck && pnpm lint`. Expected: all pass.

```bash
git add src/client/screens README.md
git commit -m "feat: Pair can add a book without a label"
```
