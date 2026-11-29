# Lend clarity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The lend step lends only when its labelled button is pressed, shows who is on the app and who isn't, and lists everyone before you type.

**Architecture:** Client only. `LendBox.tsx` keeps its two loads (`listPeople`, `listMembers`). Each suggestion row becomes a native radio input. A `picked` key is resolved against the current choices on every render. A main submit button sits under the input with Cancel beside it. Because Cancel moves inside `LendBox`, `LendBox` takes an `onCancel` prop. `CopyPage.tsx` stops rendering its own Cancel for the lend step.

**Tech Stack:** React 19, plain CSS tokens (`src/client/styles/book.css`), Vitest + Testing Library + user-event (jsdom).

**Spec:** `docs/superpowers/specs/2026-11-29-lend-clarity-design.md`

## Global Constraints

- Copy, verbatim:
  - The input's label: "Who's borrowing it?"
  - The button: "Lend" (disabled, nothing picked); "Lend to {name}" for a member or an existing person; "Lend to {name} (not on the app)" for a new name; "Lending…" (disabled, `busy`).
  - Cancel: "Cancel".
  - Group headings: "On the app" and "Not on the app".
  - Row second lines: "sees it under Holding" (members), "lent before" (people).
  - The new-name choice: `Add "{name}" as someone not on the app`, with the note "Only you see this name. You can link it to their account later in People."
- Nothing calls `onLend` except the submit button or Enter, and only with a pick.
- Automatic pick, recomputed as the text changes:
  - Exactly one suggestion whose name equals the typed text (fold case, trim ends): that suggestion.
  - No suggestions at all and the new name is offered: the new name.
  - Otherwise none.
  - A manual pick lasts until its row leaves the choices.
- Keep every existing rule: the holder is never offered; the owner and removed members are never offered; linked people are offered as their member; there's a 60-character limit; NFC folding; the failed-load message stays "Couldn't load your people, but you can still type a name."
- Rows are native `<input type="radio">` in one group, with an accessible name that includes the person's name and their second line. Tap targets are at least 44px.
- Long names wrap (no ellipsis) at 320px. No sideways scroll at 320px.
- The button row (main button, then Cancel) sits directly under the input, above the list.
- No server, API or schema changes. Give is untouched.

## Review Focus

1. Typing "sa" with Sam (member) and Sarah (person) listed, then pressing Enter, lends nothing. Pinned in Task 1.
2. Picking Sam, then typing until Sam no longer matches: the pick clears and the button returns to disabled "Lend". Pinned in Task 1.
3. A member and an unlinked person who share a name: the two are told apart by their group and lend to their own target. Pinned in Task 2 (rework the existing test).
4. A failed load with an empty box: no groups, the message shows, and typing a name still offers Add and lends on submit. Pinned in Task 3.
5. `busy` while picked: the button reads "Lending…" and is disabled, and Enter does nothing. Pinned in Task 1.

---

### Task 1: Pick, then lend

**Files:**
- Modify: `src/client/screens/LendBox.tsx`
- Modify: `src/client/screens/CopyPage.tsx:186-191` (drop the lend step's own Cancel and pass `onCancel={close}`)
- Modify: `src/client/styles/book.css` (lend-box rules)
- Test: `src/client/screens/LendBox.test.tsx`, `src/client/screens/CopyPage.test.tsx` (the lend tests around 255-277 and 405-420 click a row and then the new button)

**Interfaces:**
- Produces: `LendBox({ ownerId, holder, onLend, onCancel, busy })`. `onCancel: () => void` is new.

- [ ] **Step 1: Write the failing tests** in `LendBox.test.tsx`, reusing the file's `typed` helper (extend it to pass `onCancel`):
  - `"picking a row lends nothing until the button is pressed"`: type "sa", click the Sam radio, and `onLend` is not called. The button reads "Lend to Sam". Click it, and `onLend` is called once with `{ member: "2" }`.
  - `"the button is a disabled Lend until someone is picked"`: render, and the button "Lend" is disabled.
  - `"Enter on a fragment with several matches lends nothing"`: `typed("sa{Enter}")`, and `onLend` is not called.
  - `"Enter lends to the one exact match"`: `typed("sARAH{Enter}")` gives `{ person: "p1" }`. Keep the existing case-insensitivity.
  - `"Enter on a name nothing matches lends to the new name"`: `typed("Zed{Enter}")` gives `{ name: "Zed" }`, and the button read "Lend to Zed (not on the app)".
  - `"a pick that stops matching is cleared"`: type "sa", pick Sam, type "r" (giving "sar"), and the button is a disabled "Lend".
  - `"busy shows Lending… and Enter does nothing"`: rerender with `busy` and a pick; the button reads "Lending…" and is disabled; Enter doesn't call `onLend`.
  - `"Cancel calls onCancel"`.
  - Rework the tests that clicked a row expecting an immediate lend so they pick the row and then press the button. Rework the Enter tests (lines 132-154) to the new rules.
  - In `CopyPage.test.tsx`, the lend tests pick the row and then press "Lend to …". The 403 test still reaches `lendCopy` with `{ member: "4" }`.
- [ ] **Step 2: Run** `pnpm test:client -- LendBox CopyPage` and confirm the new tests FAIL.
- [ ] **Step 3: Implement.**
  - The rows become radios in one group.
  - Hold a `picked` key in state. Compute the effective pick as: the manual pick if its key is still among the choices, else the automatic pick.
  - Put the button row (submit, then Cancel) directly under the input. `submit()` calls `onLend` with the effective pick's target, or does nothing.
  - Keep the group's list structure simple. Task 2 adds the headings.
  - CSS: style radio rows as the existing rows, with a visible checked state and a focus ring from the existing tokens. Keep the main button's existing primary style.
- [ ] **Step 4: Run** `pnpm typecheck && pnpm test:client` and expect PASS.
- [ ] **Step 5: Commit** `feat: lending waits for its button; Enter never lends a fragment`.

### Task 2: On the app, not on the app, and new names

**Files:**
- Modify: `src/client/screens/LendBox.tsx`, `src/client/styles/book.css`
- Test: `src/client/screens/LendBox.test.tsx`

**Interfaces:**
- Consumes: Task 1's radio rows and the effective pick.

- [ ] **Step 1: Write the failing tests:**
  - `"members and people sit under their own headings"`: type "s". Under "On the app" is Sam, with "sees it under Holding". Under "Not on the app" is Sarah, with "lent before". Query by heading and scope with `within` on each group (use `role="group"` with `aria-labelledby` pointing at the heading, or a `fieldset` and `legend`).
  - `"a new name is its own choice with its note"`: type "Zed". The radio `Add "Zed" as someone not on the app` is present, and the note text shows.
  - `"an empty group has no heading"`: type "Sar", and there's no "On the app" heading.
  - Rework `"a member and a placeholder with the same name are told apart…"` so each name is found inside its group and lends to its own target.
  - `"a linked person's name offers their member under On the app"`: adapt the existing linked-placeholder test.
- [ ] **Step 2: Run** the LendBox tests and confirm they FAIL.
- [ ] **Step 3: Implement** the groups and the Add choice. Long names wrap: remove `white-space: nowrap` and the ellipsis from the lend rows (`book.css` ~181-193), leaving the Give list's `.book-choices` rule alone. Give each row a two-line layout (name, then the muted second line).
- [ ] **Step 4: Run** `pnpm typecheck && pnpm test:client` and expect PASS.
- [ ] **Step 5: Commit** `feat: the lend list says who is on the app and what a new name is`.

### Task 3: Everyone before you type

**Files:**
- Modify: `src/client/screens/LendBox.tsx`
- Modify: `src/client/preview/preview.tsx` (plus `fixtures.ts` if needed), to show the lend step open with sample people for screenshots, dev-only
- Modify: `docs/ROADMAP.md`: a line under the relevant entry saying lending now waits for its button and tells on-app from off-app, plus phone checks
- Test: `src/client/screens/LendBox.test.tsx`

**Interfaces:**
- Consumes: Tasks 1 and 2.

- [ ] **Step 1: Write the failing tests:**
  - `"an empty box lists everyone, alphabetically, in their groups"`: render without typing. "On the app" lists Kim then Sam, and the owner isn't there. "Not on the app" lists Sarah. No Add choice and no pick; the button is a disabled "Lend".
  - `"the holder is not listed in the empty box either"`: use a holder of Sam.
  - `"a failed load with an empty box shows the message and no groups; typing Zed still lends"`.
  - `"typing filters the full list"`: "ki" leaves only Kim.
- [ ] **Step 2: Run** the LendBox tests and confirm they FAIL.
- [ ] **Step 3: Implement.** When the trimmed text is empty, the choices are every lendable member and every unlinked person. Sort each group by name with `localeCompare(…, "en")`. With an empty box nothing is offered as a new name, so the automatic pick is none.
- [ ] **Step 4: Preview and look.** Add the smallest dev-only way for the preview to open a book page's lend step with sample members and people. Shoot it at 320px in light and dark: the empty box, "sa" typed with Sam picked, and "Zed" typed. Use `node scripts/shoot.mjs <url> <out-dir> --widths 320 --schemes light,dark`, which exits 2 on sideways scroll. Look at the shots: headings, second lines, the button row under the input, and a long name wrapping.
- [ ] **Step 5: Run** `pnpm typecheck && pnpm test:client` and expect PASS. Then commit `feat: the lend list shows everyone before you type`.
