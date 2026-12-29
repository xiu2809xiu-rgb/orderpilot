# ADR 0122: A long wait has a bar that fills only by what is done

- **Status:** Accepted for [#729](https://github.com/xiu2809xiu-rgb/orderpilot/issues/729). That a short wait shows a skeleton and a long one a progress bar, such as while a PO is read, is Richie's, of 27 Dec 2026.
- **Date:** 2026-12-29
- **Story:** #729 (area 1, M1), its third pull request, after the button that shows its work ([ADR 0121](0121-the-pressed-button-shows-its-work-and-save-ends-with-a-tick.md)). Skeletons that fade into the page, and the steps that are hard to undo, follow.

## Context

A purchase order that was sent went through three pictures: a line of small words under the form, a card with a list of four steps, and the result. Nothing said how far it was, though a scan over a slow line can take a minute. The demo's reading was a third look, with a large orb. An export of a long list showed nothing until its file was there. A printout counted its rows in a line of words that pushed the list's tools aside.

## Decision

1. **A wait that is long enough to ask how far it is has a bar.** A shorter one keeps its skeleton, and a button's work its ring. After a press the bar waits 0.4 seconds, because most files are stored and most exports are done sooner. A document that is stored before that has its card at once, because its reading has begun.
2. **The bar fills only by what is done:** bytes that have left, steps the server has ended, pages a model has read, rows that are in. Where nobody knows how long a step takes, a light runs through what is left of it, so a person sees that it goes on. With less motion there is no light.
3. **One card follows a document from the press until it is read.** It takes the place of the form, has the file's name as its title, and shows one bar with a part for each of the server's four steps: stored, its text, its type, its fields. What came of the reading comes in the same card. A file that was not stored brings the form back, with the reason above its button. The keyboard's place is on the title, also when a step that ends takes the pressed button with it.
4. **A file on its way can be cancelled until all of it has left,** and the form comes back with the file still in it. From then on the server stores it, or refuses it, whatever the page does, so the button goes. After eight seconds of reading, the card says that the person can leave the page, because the reading goes on without them.
5. **An export and a printout say how many rows are in, in the corner where messages come,** so nothing in the list moves. An export belongs to the person and not to the page: it goes on when they leave the list, and the message about its end takes the place of its card. A printout ends when its list is left, because its dialog would open over another page.
6. **An export belongs to whoever asked for it.** When they have signed out meanwhile, or somebody else has signed in, its card goes, nothing is downloaded and nothing is said.
7. **The demo's scripted reading has the same card, and says that it is scripted.** Its bar is the only one that follows a clock.

## Consequences

- A page shows a long wait with `WorkBar`. Work that goes on without its page is told with `startWork(label, steps)`, which gives back `tell(done, total)`, `next()` and `end()`. A list that declares `loadPage` has the rows of its export and of its printout counted.
- A browser says how much of a file has left only to an `XMLHttpRequest`, never to `fetch`. `sendWithProgress` puts one behind the shape of `fetch`, and `ApiClient` takes it for a single call. Its code comes with the upload page.
- The dialog that attaches a file to an order has the same bar under the file, with one part for the file and one for the order. Its Cancel waits for the end, as before.
- The upload page follows a stored document only while it is open. Before, a page that was left while a file was on its way wrote the document into the address of the next page.
- It asks once about a document that is gone. Before, it asked every second for as long as it was open, and changed between a grey shape and its message each time.
- Read with Spark, Check again on the same page, and Print have their ring now. ADR 0121 had left them as they were.
- The export menu of Orders no longer says that a file holds the rows on this page. It holds every order that the filters show, or every order that is ticked.
- These have no bar. Nobody knows how far Spark's answer is, or the checks of the audit trail and of the connectors, or the drawing of a PDF page. A profile picture is a small file.

## Alternatives rejected

- **A bar on a timer that waits near its end.** It shows progress where there is none.
- **The time that is left.** A reading takes about a second with the Mock AI and much longer with a real model, so it would be a guess.
- **The list of steps beside the bar.** It would say everything twice, and the result says in words what was read.
- **A dialog over the page until an export is done.** Nobody could go on working meanwhile.
