# Antagonist techniques

The techniques that settled this project's false or untested claims. Each entry
is the claim, why it was believed, and what settled it. Read the whole file
before a pass; the same shapes recur. Keep it under 100 lines: when it grows,
cut or merge the entries whose shape has not recurred.

## Steps 1 and 2 (2026-11-16, 2026-11-25)

- **"The tests run against the real schema."** Believed because tests and
  production apply the same migrations. Settled by mutating the migration and
  dumping `sqlite_master` in the test run, and by applying a new migration to a
  seeded database (an empty one hides migrations that fail only with rows).
- **"The cleaner blocks off-site redirects" / "the cleaned value is safe."**
  Believed because its table passed. Settled by removing each guard in turn and
  resolving every emitted `Location` with `new URL(loc, origin)` as a browser
  would, feeding inputs the code normalises (dot segments, `%2e`, tabs). A list
  of bad inputs proves the list; assert the property on what the code emits.
- **"PKCE is wired end to end."** Believed because each half was unit tested.
  Settled with a cross-seam pairing mutant: swap the value on one side. If the
  suite stays green, the pairing is untested.
- **"The test proves X happens after Y."** Believed because it asserted call
  order, which proves only the order calls started. Settled by giving the mock
  a deferred promise: assert X has not happened, resolve, assert it has.
- **"Only X can deploy" / "an environment gates it."** Believed because the
  workflow says so. Settled by asking which copy of the workflow runs (the
  triggering commit's own) and testing the guard against an older ref on main.
  A check a thing runs on itself stops mistakes, not intent.
- **"The problem path is covered."** Believed because a mock pinned it. A
  stubbed fetch hid that workerd refuses `redirect: "error"`. Build a real
  `Request` inside workerd; send the credentials a real browser would.
- **"The screen handles it" / "the handler sends the right thing."** Believed
  because text was asserted or a render followed. Settled by making a value read
  once at load go stale and asserting the way forward (a link, a working
  button), and by calling the path with no render between set and read and
  asserting the request body (a stale closure sent the previous state).
- **"The label prints and scans."** Believed because it decodes nominally.
  Settled by decoding under real tolerance (dark surround, 1 mm shift).
- **"Every guard condition is tested."** Believed because a wholesale mutant
  turned a test red. Settled by removing each condition singly, as
  `(1 or cond)`, and singly and in pairs where guards mask each other.

## Step 3 (2026-11-25)

- **"The drift check covers the schema."** drizzle-kit rc.5 tracks indexes by
  name only, so a changed WHERE, uniqueness or column list passes. Prove a
  drift check attribute by attribute; the stored-shape test pins index SQL.
- **"The guard is tested."** Three shapes of a guard that is not:
  (1) a cross-owner guard is only tested when the other member holds the state
  the guard protects and no sibling guard refuses first; (2) a guard that goes
  red only through a neighbour's FK or NOT NULL error is not tested, so re-run
  with the neighbour's precondition true; (3) a refusal test must aim at a
  request a same-site control proves would succeed, or it passes vacuously.
- **"A lookup by id works."** Ask for a non-first row and an unknown id while
  the table has rows; one row and an empty table both hide a missing filter.
- **"The new validator is equivalent."** When one changes, run old against new
  over a generated corpus split by prefix and spelling, and check every
  disagreement against the authority's list. The 979-1x ISBN prefixes (France,
  Korea, Italy, Spain) were refused by a regex whose table all passed.
- **"The new writer is safe."** Race it against the old path in BOTH
  directions; one order can pass because the other side's guard is the one
  doing the work.
- **"Session loss is recovered."** Test 401 recovery on every path a page can
  load by (first load, reload, after an action, back-forward), not one.
- **"The screen is consistent."** When a screen combines two reads, every
  value must come from the same read as the rows it describes; a heading count
  from a summary beside rows from a shelf disagree after a change elsewhere.
- **"The scanner stops."** Check every branch that returns to a scanner (a
  refusal, a not-found, a remount) against a camera still on the label.
- **"The spy proves it."** A spy proves nothing until the environment provides
  the object it watches (`localStorage` was undefined, so the test was vacuous).
- **"The layout audit passed."** Geometry audits never look at colour; compute
  the WCAG ratio of computed link colour against background under
  `prefers-color-scheme` (default blue on dark was 1.89:1).
- **"The README setting is covered."** An env var the README tells the maintainer to set
  locally must be pinned in `miniflare.bindings`, or a real key changes tests.

## Pair faster (2026-11-27)

- **"The link's colour beats the global `:visited` rule."** A fresh browser
  profile has never visited the link, and `getComputedStyle` hides visited
  colours. Click the link in the probe profile first, then sample rendered
  pixels. Then swap the two stylesheets' import order and sample again: if
  the colour changes, the win was source order on a specificity tie.
- **"Nothing from the last item leaks into the next."** A screen that used to
  navigate away after a save, and now resets in place, keeps whatever its
  reset function doesn't list. Inventory every piece of state and every late
  async answer that leaving the page used to throw away. Drive each one across
  the reset with a deferred promise, and mutate each removal on its own.
  (Pair kept `stale`, `linked` and `afterGone`'s late notice.)
- **"The label lines up and the decoration stays inside the bar."** Eyeballed
  crops at two widths can't settle a claim that is off by a pixel or two.
  Measure with `getBoundingClientRect` against the container's border box,
  across width × scheme × root font size × safe-area inset
  (`Emulation.setSafeAreaInsetsOverride`). Then do the arithmetic to see
  whether all the constraints can hold at once. For the 40px Pair disc in a
  4rem bar, they couldn't.
- **"Drawing every other mark keeps the drawn glyphs apart."** When a mark is
  added to a thinned list, check that the drawn marks are still apart, not
  only which marks are drawn. Measure each drawn mark's text box
  (`Range.getBoundingClientRect` on its contents) against its band at the
  shortest landscape heights. A new first mark on the rail put "↑" next to
  "A", and at 568×320 their boxes overlapped by 6.6px.
- **"The tap is only taken over on the tab's own page."** `matchRoute` keys on
  the pathname, but screens read the query. List every link into the route
  that carries a query (`/pair?copy=`, `/pair?label=`) and probe each one. A
  pathname-only guard swallowed the Pair tab on all of them.
- **"Making the sticky row taller changes nothing outside the row."** Every
  check at scroll 0 agrees. Once the row is stuck, the larger
  `scroll-padding-top` makes each programmatic `focus()` on something in the
  row (a menu's first item, Clear, the button a menu hands focus back to) jump
  the page. Scroll deep into the wall, run each focus path, and diff `scrollY`
  against main. The find box's taller row made opening Collection jump 280px.

## Caching and shift (2026-11-28)

- **"The canonical form makes the cache key unique per resource."** Believed
  because the shape check refused every non-canonical spelling. Leading zeros
  passed it, and Open Library served one cover under many ids, so one cover
  could fill many cache entries. Settled by asking upstream whether two
  shape-allowed strings are one resource (its ETag or `Location`). A shape
  check proves the text is canonical, not that each resource has one key.
- **"The timeout bounds a real upstream."** The proxy also raced its own
  timer against every fetch and body read, as a backstop. Delete the backstop
  and test the primary mechanism (the fetch's `signal`) against the real
  runtime, or only the backstop is tested.
- **"The route is registered before middleware X."** A green suite proved
  nothing: no test failed with the route moved below `servicesFor`. Move it and
  see. For a route that fetches out, give the scratch config a miniflare
  `outboundService` that refuses and logs, so a probe can't reach a real host.
- **"The image fallback chain advances on each failure class."** jsdom never
  decodes images. Settled in real Chrome with CDP `Fetch.fulfillRequest`,
  faking one hop at a time (empty 404, empty 502, 200 1x1 GIF), then reading
  the final `src` and state and counting requests.
- **"A clear since the read began stops the store."** The guard counted this
  tab's clears only. A read in flight across another tab's sign-out was stored
  under the new epoch. Settled by changing the shared epoch "from another tab"
  between `clearCount()` and `remember()`. A generation guard must cover every
  source of clears.
- **"Remembered data kept on a failure is safe while nothing has landed since
  the draw."** The person's own write, then a failed refresh, kept the
  pre-write data on screen with live controls. Cross the flag with every event
  that voids it (clears, 401s, epoch changes), with the write going through the
  real `api.ts` between the draw and the failed refresh.
- **"Clearing on sign-out covers what one person leaves for the next."** The
  clear covered `read:` keys; the `wall:` places (find text, filter, scroll)
  carried to the next member. List every storage key the client writes, sign
  out, and boot as another member.
- **"Where `overflow-anchor` is supported, the browser keeps the covers
  still."** Inserting rows agreed. Crossing the 24-book rail threshold changed
  the `.wall` padding, which suppressed Chrome's anchoring, and the covers moved
  about 629px. An anchoring probe must cross every layout threshold the refresh
  can cross, not just add rows.
- **"The skeleton swap doesn't shift."** Believed because Chrome's layout-shift
  score read 0 across the skeleton-to-content swap. CLS scores only nodes present
  in both frames, and React replaces the skeleton's nodes, so a 160px move
  scored 0. Settled by measuring the first content box's rect in the skeleton,
  after the swap and once settled, with a 100px insert above the wall as a
  control to prove the observer works (it scored 0.113).
- **"A preview state reproduces the screen's state."** The preview flipped
  `loading` but kept feeding the loaded `items`, and it never passed Shelf's
  `top`. A reservation keyed on `items` read 0 in the preview, while a preview
  fed as the screens are read -9.3 (a mutant), and the collection walls moved
  44-116px unseen. Settled for `items`, `collections` and Shelf's `top` by
  listing what each real screen passes CoverWall while loading and once loaded,
  and feeding the preview the same. `title`, `incomplete` and Mine's `top` still
  differ; the long-title wrap hid there.
- **"Fonts don't shift the layout."** Believed because the fixture titles gave
  identical tops with the web fonts blocked and open. With fixed line-heights a
  font swap changes a box's height only through wrapping, so only text near a
  wrap boundary can show it. Settled by sweeping the real text that can wrap
  (names up to their 60-char cap) across widths in both font states: a ~20-char
  title wrapped one line more in the fallback at 320-414px.

## Standing facts about this codebase's tools

- D1 state is shared between tests in one file and isolated between files.
  Tests clean tables themselves.
- `wrangler types --check` compares a header hash. It catches config changes
  that were not regenerated; it does not notice hand edits to the generated
  file.
- D1 does not allow `PRAGMA foreign_keys=OFF`, so Drizzle's table-rebuild
  migrations fail on a database with rows.
- A local `.dev.vars` overrides `vars` from a Wrangler config, including in
  tests; test values live in `miniflare.bindings` for that reason.
- Google only vouches for an email that is `@gmail.com` or on a Workspace
  domain (`hd` set). Elsewhere `email_verified` can be stale.
- Google refuses OAuth in embedded browsers. Google Books refuses keyless
  requests.
- Fake timers do not drive `AbortSignal.timeout` in the Workers test runtime.
- Two concurrent D1 batches that each checked state beforehand both succeed
  unless every statement is conditional on that state.
- workerd refuses fetch `redirect: "error"`; use `"manual"` and check status.
  With `"manual"` the 3xx comes back as is, `Location` included, to follow by hand.
- Node 26's built-in `localStorage` is unusable in jsdom tests; stub it.
- `vite preview` adds `Vary: Origin` through its CORS middleware. A header
  check through the preview sees it; the Worker never sent it.
- Chrome drops CSS backgrounds when printing unless background graphics are on
  or `print-color-adjust: exact`; draw print marks with borders.
