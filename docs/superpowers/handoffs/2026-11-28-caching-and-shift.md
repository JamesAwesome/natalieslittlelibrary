# Handoff: caching and layout shift

Updated 2026-11-28. PR 1 (caching, Tasks 1–10) is open as #24 on the branch
`caching-and-shift`. The next session builds PR 2, but only after the
maintainer has merged #24.

## Start here

1. Check that #24 is merged. If it isn't, stop: PR 2 is cut from a `main`
   that contains it.
2. Cut a new branch, `layout-shift`, from an up-to-date `main`. Every change
   reaches `main` through a pull request (see `AGENTS.md`).
3. Read the plan, `docs/superpowers/plans/2026-11-28-caching-and-shift.md`,
   **PR 2: Tasks 11–13**, and the design it implements,
   `docs/superpowers/specs/2026-11-28-caching-and-shift-design.md`
   ("PR 2: layout shift").
   - The design is the source of truth. Don't reopen what it decided. Calls
     marked **(call)** were checked by the maintainer while reading.
4. Build Tasks 11–13 with `superpowers:subagent-driven-development`.
   - Every task gets the ordinary task review and an antagonist pass
     (`.claude/agents/antagonist.md`). Their findings go back into the fix loop
     before the next task starts.
5. Task 13 ends with `gh pr create`. Then stop, update this handoff and the
   `caching-and-shift` memory, and alert the maintainer. Merging and the
   release wait for the maintainer's approval.
6. Committed text says "the maintainer", never a name.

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

- **#24's post-release checks and phone checks** are listed in its body.
- **v0.9.0 phone checks:** iOS doesn't zoom when the find box is tapped; the
  search key dismisses the keyboard; the 104px row feels right.
- **Earlier ones:** listed in the release PRs (#18, #21, #22).
