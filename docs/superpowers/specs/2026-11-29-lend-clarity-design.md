# Lending: a clear submit, and on the app vs not (short design)

## Intent

The maintainer finds lending confusing. The lend step on a book's page has no submit button: each suggestion row lends the moment it's tapped, and nothing says so. It's also unclear whether a choice is someone on the app or a name only the lender sees, or that typing a new name creates a person. A Hallmark audit (2026-11-29) ranked the problems. The maintainer approved fixing them in this order: submitting, then the on-app vs off-app distinction, then the list before typing.

## Goals, non-goals

- Goal: nothing lends until a clearly labelled button is pressed. Enter can never create a person from a fragment.
- Goal: it is obvious whether the borrower is on the app, and that a new name is a private note that can be linked later.
- Goal: with an empty box, you can pick from a list instead of having to remember names.
- Non-goals: Give, server or API changes, schema changes, and ordering by most recently lent (that needs new server data, so the list is alphabetical).

## Approaches

1. **Choose, then a button (chosen).** Rows become a radio group, and one main button lends to whoever is picked. Give already confirms before acting, so this brings Lend in line without a third step.
2. Keep tap-to-lend but restyle the rows as buttons ("Lend to Sam"). Rejected: Enter would still have to guess, and a mis-tap still lends.
3. A confirm screen after a tap, like Give. Rejected: an extra step for an action that's easy to undo (the book can be marked returned).

## Design

**Submitting (task 1)**
- The box is labelled "Who's borrowing it?"
- Each suggestion is a radio choice. Picking one doesn't lend.
- Directly under the box sit the main button and Cancel. The button reads "Lend to {name}", or "Lend to {name} (not on the app)" for a new name. Before anyone is picked it reads "Lend", disabled. While the page is busy it reads "Lending…", disabled.
- Automatic picks, made fresh as you type:
  - What you typed matches exactly one suggestion (ignoring case and spaces at the ends): that one is picked.
  - Nothing matches at all and the typed name is offered: the new name is picked.
  - Otherwise nothing is picked automatically.
- A pick you made yourself stays until it drops out of the list or you pick another.
- Enter (the phone's Go) does exactly what the button does. With nothing picked, it does nothing.
- Cancel works as today.

**On the app vs not (task 2)**
- Suggestions sit under two headings:
  - **On the app:** members. Each row's second line reads "sees it under Holding".
  - **Not on the app:** the lender's own unlinked people. Each row's second line reads "lent before".
- A typed name that matches a linked person offers their member under On the app, as now.
- A new name is its own choice after the groups: + Add "{name}" as someone not on the app. Under it: "Only you see this name. You can link it to their account later in People."
- An empty group shows no heading.
- Names wrap instead of being cut off.

**Before you type (task 3)**
- With an empty box, both groups list everyone who can be lent to, alphabetically by name. The holder and the owner are still left out, as now.
- Typing filters the groups.
- A failed load keeps today's message, and typing a new name still works.

## Left to the builder

- Markup and CSS. Use native radio inputs so keyboard and screen-reader behaviour comes free, styled as the existing 44px+ rows with existing tokens. Where the button row sits is fixed by the design.
- How the preview opens the lend step with sample people, so it can be screenshotted.
