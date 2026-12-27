# ADR 0118: Every dropdown is one of our own two menus

- **Status:** Accepted for [#728](https://github.com/xiu2809xiu-rgb/orderpilot/issues/728). That no dropdown is the browser's own any more is Richie's, of 27 Dec 2026.
- **Date:** 2026-12-28
- **Story:** #728 (area 1, M1), its first of two pull requests. The second gives Spark's panel its place under the top bar. It changes how the filters of [ADR 0037](0037-a-list-is-declared-and-the-template-draws-it.md) are drawn, not how they are declared, and the language picker of [ADR 0088](0088-sparks-dictation.md).

## Context

A browser draws the open list of a `<select>` itself: with square corners, in the system's font and colours, and with another look on Windows, a Mac and a phone. No style sheet of ours reaches it. Thirteen places in our code drew one: in the lists, the audit trail, the governance pages, the payment form, the upload review, the versions of a PO and Spark. Beside them stood dropdowns of our own, and two of those, the customer filter of Orders and the filter of the shared lists, were copies of one another that had drifted apart.

## Decision

1. **Two menus, by the length of the list.** `SelectMenu` is for a choice from a few. `SearchMenu` starts with a search box, for a list too long to scan, such as customers or people. Both live in `components/common`. A form that stores a record keeps its lookup field, which also asks the server and checks what was typed.
2. **One look for everything that opens over a page.** `components/ui/menuSkin.ts` holds it, for the two dropdowns, the menus of actions, the search lists and the small panels: round corners, rows of 36 px with a mouse and 44 px on a touch screen, a tint under the pointer. The row that holds the keyboard has a line round it as well, because the tint alone is too faint to find. The chosen row has heavier words and a tick. A menu keeps 12 px from the window's edge, as the top bar does.
3. **The keys and what a screen reader says stay the same.** Enter, Space or an arrow opens the list, a letter goes to a row, Escape leaves the choice as it was, and the keyboard is back on the field afterwards. It is a combobox with options, named by its label.
4. **The closed field is a field of our forms,** also in the row of filters above a list. It is as wide as its longest choice, so what stands beside it does not move when another choice is made.
5. **"All brands" is a choice like any other.** Its value is empty, and the field says it in full colour. A placeholder is only for a field where nothing is chosen yet, such as "Choose a type".
6. **A lint rule keeps the browser's dropdown out.** `<select>` and `<datalist>` are refused in every component of the web app, with a message that names the two menus. A second rule keeps both menus out of the first load.
7. **A date field keeps the browser's calendar.** It is a calendar and not a list, and a calendar of our own is a piece of work of its own.
8. **On a phone the tools of a list share one row.** Saved views and Columns keep their words, and More is its three dots, with its name for a screen reader.

## Consequences

- A phone no longer shows its own wheel or sheet for a choice. The list opens in the page, with rows for a finger.
- While a list is open, the page behind it does not scroll, and a screen reader reads the list only.
- The names of the languages of dictation are drawn by the page and no longer by the system's list, so they come from the same fonts open and closed.
- Small changes in the pages of areas 2 and 4 come with this: the type of a payment, the filters of the audit trail, the check of the AI rule and the copy of a role. Only the dropdown is another one.

## Alternatives rejected

- **The browser's own list with our style (`appearance: base-select`).** [Not every browser knows it](https://caniuse.com/mdn-css_properties_appearance_base-select). One person would see our menu and another the system's.
- **One menu for both.** A search box over three choices is noise, and a list of sixty customers without one is slow.
- **A test that searches the source instead of a lint rule.** The editor shows a lint rule while the line is typed, with the way out in its message.
