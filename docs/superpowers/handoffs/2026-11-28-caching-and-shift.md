# Handoff: caching and layout shift

Updated 2026-11-28. PR 1 (caching, Tasks 1–10) merged as #24 and was
released as v0.10.0. PR 2 (layout shift, Tasks 11–13) is open as #25 and
waits for the maintainer's review, merge and release.

## PR 2, as built (#25)

- The skeleton reserves the count line, the pinned row, the first letter
  heading and Mine's rail gutter. A collection's skeleton reserves its
  "Owned by" line. No fallback fonts.
- The preview has `&loadfor=<ms>` (it feeds `[]` while loading, as the
  screens do) and `&owned`.
- #25's body lists the shifts still accepted. Two are candidates for a
  follow-up: the owner's Rename / Make default row on their own collection
  (about 72px; it could be reserved when Mine's remembered collections
  include the id), and metric-matched fallback fonts if long titles are seen
  to wrap on the phone.
- The probe (`measure.mjs`) and its JSON lines are in session `db60fc85`'s
  scratchpad, and may vanish.
- Next: the maintainer's phone checks from #25, then merge and tag on
  approval. The same applies to the v0.10.0 checks below.

## Start here (PR 2, done)

1. Work on the branch `layout-shift`, which was cut from `main` after #24
   merged and holds only this handoff update. Rebase it on `main` first.
   Every change reaches `main` through a pull request (see `AGENTS.md`).
2. Read the plan, `docs/superpowers/plans/2026-11-28-caching-and-shift.md`,
   **PR 2: Tasks 11–13**, and the design it implements,
   `docs/superpowers/specs/2026-11-28-caching-and-shift-design.md`
   ("PR 2: layout shift").
   - The design is the source of truth. Don't reopen what it decided. Calls
     marked **(call)** were checked by the maintainer while reading.
3. Build Tasks 11–13 with `superpowers:subagent-driven-development`.
   - Every task gets the ordinary task review and an antagonist pass
     (`.claude/agents/antagonist.md`). Their findings go back into the fix loop
     before the next task starts.
4. Task 13 ends with `gh pr create`. Then stop, update this handoff and the
   `caching-and-shift` memory, and alert the maintainer. Merging and the
   release wait for the maintainer's approval.
5. Committed text says "the maintainer", never a name.

## What changed in PR 1 that PR 2 must know

- **`wallKey` takes a member.** It is now `wallKey(member | null)` and returns
  `wall:<member id>:<path>`, so wall places are per member, and `/mine` counts
  as `/`. The preview's remembered wall uses `wallKey({ id: "preview" })`.
- **The dev preview has `&remember` and `&grow`** (Task 9). Task 11 adds
  `&loadfor=<ms>` next to them, in `src/client/preview/preview.tsx`.
- **The preview root is in `<StrictMode>`.** In Task 9, StrictMode's replayed
  layout effects hid a production-only race. For timing-sensitive probes, run
  without StrictMode. In PR 1 that was a scratch-only toggle, never committed.
- **The preview adds `#root.has-tab-bar` during render.** App now does the
  same (PR 1's last fix), so the preview and the real boot agree on the
  bottom padding.
- **`CoverWall` tiles carry `data-copy-id`**, and `useKeepInView` runs inside
  `CoverWall`. Task 12's placeholders must not be `.wall-tile[data-copy-id]`,
  or the hook would treat them as covers.
- **The antagonist techniques file** has a new section, "Caching and shift
  (2026-11-28)". Task 13 adds its entry, "The skeleton swap doesn't shift",
  to that section.
  - The file is now about 180 lines. Its own header asks for under 100, so a
    trim is due; that's for the maintainer to decide.

## Evidence the next steps can reuse

The Task 9 probes are in session `283e085a`'s scratchpad. They may vanish.
- `antag9-probe.mjs`: headless Chrome over CDP on the dev preview, with
  `captureBeyondViewport: false`, an eval hook, and the first visible tile's
  `copyId` and `top` read before and after a refresh. Task 11's
  `measure.mjs` can start from it, or from `scripts/shoot.mjs` as the plan
  says.
- The antagonist's `&r24`/`&r25` preview patch (in `antag-t9/`) put 24 or 25
  covers on the first visit, to cross the rail threshold. Crossing it changes
  `.wall[data-rail]` padding and the tile width, which is exactly the shift
  Task 12 reserves for on Mine.

## Tools already in the repo

- **`scripts/shoot.mjs`** takes true-width headless Chrome screenshots. For
  sticky UI or measurements, copy it to the scratchpad with
  `captureBeyondViewport: false` and an eval hook.
- **The dev preview** is at `/src/client/preview/preview.html?view=wall`
  (`&loading`, `&q=`, `&status=`, `&collection=`, `&remember`, `&grow`).
  The real screens need a Google sign-in, which only the maintainer can do.
  The local D1 has no members.

## Off limits

- `storygraph_export.csv` and `.dev.vars` (`AGENTS.md`).
- Don't fetch covers by the library's own ISBNs. Use the preview fixtures'
  ids (`12645114`, `110556`, `109033`, `10541361`, `103292`).
- No `wrangler deploy`, and no `--remote` writes. Releases are tags the
  maintainer approves.

## Still open

- **v0.10.0 post-release checks.** A read-only curl of the live site on
  2026-11-28 confirmed:
  - `/assets/*.js` sends exactly one `public, max-age=31536000, immutable`.
  - `/` and the manifest still revalidate.
  - The page has two preload links.
  - `/covers/ol/b/id/12645114-M.jpg` (the archive.org redirect chain) is a
    200 `image/jpeg`, and a `HIT` on the second request.
  - A missing cover is a 404 with `max-age=86400`, and a `HIT` on the second
    request.

  Still to do:
  - A live Google cover. The fixtures have no Google id.
  - Workers Logs' cover classes over the first days. Mostly `image` is
    good. Mostly `error`, or `missing` for Google, means a host is refusing
    Cloudflare.
- **v0.10.0 phone checks** are listed in #24's body:
  - back to the wall, including the very end of a long wall;
  - no cover flicker on a second visit;
  - iOS momentum scrolling during a refresh;
  - sign-out then sign-in as someone else.
- **v0.9.0 phone checks:** iOS doesn't zoom when the find box is tapped; the
  search key dismisses the keyboard; the 104px row feels right.
- **Earlier ones:** listed in the release PRs (#18, #21, #22).
