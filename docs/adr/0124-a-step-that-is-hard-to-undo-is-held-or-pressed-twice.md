# ADR 0124: A step that is hard to undo is held, or pressed twice

- **Status:** Accepted for [#729](https://github.com/xiu2809xiu-rgb/orderpilot/issues/729). That a step is held to confirm, only where it is hard to undo, and that less motion is respected, is Richie's, of 27 Dec 2026. Which steps those are, and how the button works, is this record.
- **Date:** 2026-12-29
- **Story:** #729 (area 1, M1), its last pull request, after the highlight that glides ([ADR 0120](0120-the-highlight-glides-to-the-entry-a-person-picks.md)), the pressed button ([ADR 0121](0121-the-pressed-button-shows-its-work-and-save-ends-with-a-tick.md)), the bar of a long wait ([ADR 0122](0122-a-long-wait-has-a-bar-that-fills-only-by-what-is-done.md)) and the blocks that melt ([ADR 0123](0123-a-page-waits-in-its-own-shape-and-its-blocks-melt-into-the-words.md)).

## Context

A few steps in the app cannot be taken back. Each of them asked first, in a dialog or a panel, and then one press did it. A question that always gets the same answer is soon answered by habit, so the press on its button follows the first one without a thought. The buttons did not look alike either: three were red, two had the colour of every main button, and one was a plain outline.

The kit had a button to hold, adapted from React Bits, which only the kit sheet showed. It acted while it was still down, so there was no way back once the time was over. Whoever cannot hold a button had no other way.

## Decision

1. **Six steps are held to confirm:** voiding an order, cancelling an order that is held for stock, deleting an upload, reversing and reissuing a proforma invoice, resetting somebody's two-step, and replacing a role's rights by a copy. Nothing in the app brings back what was there before, and none of them is a step of every day.
2. **One shared button asks for it.** `HoldButton` is held for a second and let go of, or it is pressed twice. The rule is the same for a mouse, a finger, a pen and a key. The second way is for whoever cannot hold, and it is how a screen reader, a switch and a voice press.
3. **It counts when it is let go of, not while it is down.** Sliding off, with a mouse or a finger, or leaving with the focus takes it back. A key that is pressed together with Cmd is the one exception (see the consequences).
4. **A press that is let go of too early is the first of two.** Two presses within half a second are one, so a double-click confirms nothing. For the second press there is no time limit.
5. **It always says what comes next:** "Hold to void order", then "Press again to confirm" or "Let go to confirm". A line that only a screen reader hears says the same. All its words lie in one place, so the button keeps its size.
6. **It is always red, and a darker red grows over it** for as long as it is held, stands at half after a first press, and covers it once letting go confirms. The white words only gain contrast by it.
7. **While something is missing, such as the reason, it is a button like any other.** One press says what is missing.
8. **Once it was confirmed, no press counts until the page shows its work** (ADR 0121), or for a tenth of a second when there is none to show. Presses that waited behind a busy page would confirm it again. After a failure it starts from the beginning.
9. **With less motion nothing grows.** The button takes a tint while it is held, and is full when letting go confirms.
10. **In a contrast theme the fill is a solid bar at the foot of the button.** Such a theme paints every ground in its own colour, and a tint is lost in it.

## Consequences

- The steps of every day keep one press: Submit order, Confirm payment, Confirm the document, Send. A hold that comes with every order would become a habit too, and then it guards nothing. Reject and Disable in the shared forms and lists keep one press as well, because they have a way back. So do taking a picture down, discarding a draft message and confirming a version of a PO, because a new one can follow. Turning two-step off and making new recovery codes ask for a typed code already.
- A document form or a list gives the button to every action of the kind "void" by itself. Any other step takes `HoldButton` in the place of its own button.
- In the dialog of a void, Ctrl+Enter is the first of the two presses. It moves the keyboard to the button, which then asks for the second.
- The field and the button of a reissue are no longer a form, because a button that is held does not send one.
- A browser gives a finger to what it touched first and tells nothing when it slides off that. The button sets the finger free at once, or sliding off would confirm the step.
- Two rules are for Apple's browsers, and were not tried on them. A key that is pressed together with Cmd counts as a whole press at once, because a Mac does not say when it is let go of. And a click gives the button the focus, because Safari does not.
- The kit's button is gone, and the kit sheet shows the one that the app uses.

## Alternatives rejected

- **Typing the number of the record.** It is slow, most of all on a phone, and the reason that three of the six ask for already takes a thought.
- **Doing it at once and offering Undo.** For these six the server offers no way back: the file is deleted, the sessions have ended, the proforma invoice has gone out.
- **Doing it when the time is over,** as the kit's button did. A person who sees what they hold could not turn back any more.
- **Only a hold.** It shuts out whoever cannot press for a second.
- **A time limit for the second press.** Whoever reads or moves slowly would start again and again.
