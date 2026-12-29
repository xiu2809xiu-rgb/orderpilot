# ADR 0121: The pressed button shows its work, and Save ends with a tick

- **Status:** Accepted for [#729](https://github.com/xiu2809xiu-rgb/orderpilot/issues/729). That Save shows progress and then a tick, and that less motion is respected, is Richie's, of 27 Dec 2026.
- **Date:** 2026-12-29
- **Amended:** 29 Dec 2026 ([#729](https://github.com/xiu2809xiu-rgb/orderpilot/issues/729)) by [ADR 0122](0122-a-long-wait-has-a-bar-that-fills-only-by-what-is-done.md): Read with Spark, Check again on the upload page and Print have the ring too, and Print no longer counts its rows in its words.
- **Story:** #729 (area 1, M1), its second pull request, after the highlight that glides ([ADR 0120](0120-the-highlight-glides-to-the-entry-a-person-picks.md)). Waiting, and the steps that are hard to undo, follow.

## Context

A button that stores or sends something said so in another way on every page. Some changed their words, to "Submitting" or "Checking", and so their width. Most only turned grey, which is also how a button looks that cannot be used. A few showed nothing. That it had worked was said in a corner of the page, away from where the person had pressed.

## Decision

1. **One shared button shows the work it started.** `ProgressButton` takes one more property, `progress`: at rest, working or done. It stands wherever a press stores, sends or checks something, apart from the places named under Consequences.
2. **While it works it shows a ring, and nothing else about it changes.** The ring takes the place of the button's icon, or stands over its words when it has none. The button keeps its words, its colour, its width and the keyboard's place. A second press does nothing until the first has ended.
3. **A tick is for a button that stays as it was.** The Save of a form and Confirm payment show one for 1.2 seconds once the server has stored it. A button that leaves with its work, or turns into another one, has none: the page has changed, and a message in the corner, where there is one, has the same tick. A button that only checks something has none either, because its answer is the sign.
4. **The ring lasts until the page shows the answer,** not only until the server has given it. Else the button would stand at rest for a moment beside the old state.
5. **Only the pressed button has the ring.** The buttons that wait for it turn grey, but only after 0.3 seconds, so a quick save does not make them blink. While something works, every button that turns off waits that long. At any other time a button that is off says so at once.
6. **A screen reader hears it from one place.** Once the work has taken half a second, the app says "Working on it". Before, a page said it only if somebody had thought of it.
7. **With less motion** the ring stands still and the tick is there at once.

## Consequences

- In a form, `SaveButton` and the bar of the document form do all this by themselves. Elsewhere a button takes `progress={isPending ? "working" : "idle"}`, and one that ends with a tick takes `useProgress(isPending, isError)`.
- React Query puts an answer on the page a moment after the request has ended. A component that keeps its own note of what is running, and gets the data from another component, waits for that with `onThePage()` before it clears the note. Where one component holds both, one drawing shows both.
- The primary button of a form's bar has a thin edge in no colour, as wide as the edge of the others. Without it the whole bar moved by 2 px whenever Save became the primary button or stopped being it.
- These stay as they were: the buttons of the sign-in page and of the page for a server that cannot be reached, which lead to another page; Read with Spark on the upload page, where a line names the file that is being sent and a bar follows with the waits; Spark's Send, which turns into Stop; a message to a customer, which has a card of its own while the AI writes it; the bell's "Mark as read" and the Undo in the corner, because their code is in the first download; the switches and pickers that say "Saving" beside themselves; the buttons that only read something again, such as Try again and Reload the order; and Print, which counts its rows in its words.
- Submit, Approve, Reject and Void in the bar have no ring there. Where they open a dialog, the button of the dialog has it.

## Alternatives rejected

- **Other words while it works.** The width changes with them, and each page needs words of its own.
- **A tick on every button.** Most leave with their work, so the tick would flash, or the page would have to wait for it.
- **A shortest time for the ring,** so that it never flashes. It would make every quick save slower than it is.
