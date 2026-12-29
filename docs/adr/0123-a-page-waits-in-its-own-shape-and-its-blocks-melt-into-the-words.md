# ADR 0123: A page waits in its own shape, and its blocks melt into the words

- **Status:** Accepted for [#729](https://github.com/xiu2809xiu-rgb/orderpilot/issues/729). That skeletons fade into the content with no jump, and that less motion is respected, is Richie's, of 27 Dec 2026.
- **Date:** 2026-12-29
- **Story:** #729 (area 1, M1), its fourth of five pull requests, after the bar for long waits ([ADR 0122](0122-a-long-wait-has-a-bar-that-fills-only-by-what-is-done.md)). The steps that are hard to undo follow.

## Context

While its records were on their way, a page drew grey blocks that had little to do with what came. The head of a list grew when its count came. The rows pushed the list's foot down. An order's page changed its shape twice, and the lines of a draft said "Not known" for a moment before each grew by a line. A browser sums up how much of a window is pushed about while a page loads: 0.1 counts as good, and Orders had 0.79 on a phone. Then the words stood there from one frame to the next. Eleven pages even went away again for about a third of a second when they were first opened, because a small file of words was asked for too late.

## Decision

1. **Nothing that a person can read moves when the records come.** What the app knows, such as a title, the name of a card or of a setting, is said at once. What only the server knows has a grey block in the frame, on the line and in the size of the words it stands for. How high a row or a card will be is not known before it is there, so it waits with the commonest height of its kind, measured on finished pages.
2. **A part whose place is not known is hidden until it is.** The foot of a list, what stands under the tasks on Home and the note under a page depend on how much comes above them. They keep their room, hidden from everybody, a screen reader and the Tab key too, and fade in where they stay. One CSS class does this (`.dx-late`): such a part waits while anything before it in the same box shows a grey block, unless somebody's keyboard stands in it, because it would lose the focus. The foot of a list is told by its own code instead: it stays when the rows are asked for again.
3. **A page waits once, for all that decides its shape.** Orders waits for the four answers that decide the order and the height of its rows. An order's page waits for the order, its steps, the latest act and the person's own task. The form of an order waits for the stock and the last price of its lines. The list of a document's fields waits for who gets paid, whose card stands above it. A question that could not be answered holds nothing up any longer. Once the page is there, a question that is asked again takes nothing away.
4. **One address has one placeholder.** Whether an order's address leads to its page or to its form is known only when the order has come, so the page's shape stands until all that belongs to either is there. An order made from a purchase order has one shape too, from the first moment to its form.
5. **A page asks for all its words when it opens.** When a part of it asks for a file of words later, React takes the whole page away until the file is there, and for at least 0.3 seconds, unless that part has a placeholder of its own, as the Messages tab of an order has. A test reads the code that each page is built from, and holds this.
6. **The blocks melt into the words.** Still pictures of the blocks, and of the frames that go with them, fade out over what came, and what came fades in from a tenth of its strength, both in 250 ms. Only the strength changes, so nothing moves, and the words can be read and pressed from the first moment. Words that are said again do not fade.
7. **Every grey block does this by itself.** `Skeleton` and `Bone` have a ref, and the code behind it is a file of its own that comes when the browser is idle. With less motion, in a tab that nobody looks at, and for a block that nobody saw, the words are there at once.

## Consequences

- `apps/e2e/tests/page-fills.spec.ts` opens the pages on a laptop and on a phone with their answers held back, and lets them come one at a time: in the order they were asked for on the laptop, the last one first on the phone. After each answer, every word that a person saw must be in its place still, and every card too, unless the record says more or less than most or is a draft: the test names those pages. The browser's sum may be 0.01 at the most. A new page is added to its list.
- The browser's sum alone is not enough. It does not count a block that is replaced by words, and it says 0 for a page that was away in between. Nor is it enough to compare the first moment with the last: what is said or drawn for a moment in between is seen only by looking after each answer.
- In the rule for `.dx-late`, `:has()` asks of a block only what it is, never what it stands in. With such a condition inside of it the rule was right on the page that opened first and wrong on the next one, because Chromium does not look at it again when a new page takes the place of the old one. The test therefore also opens pages by a press.
- The form of an order opens one round trip later than before when its lines are looked up for the first time, and then it is right at once.
- On Home, Upload a PO and New order come together with the tasks, not before them. Before, a person with few tasks saw them jump up when the list came. Upload is in the top bar the whole time, and on a phone in the menu.
- The top bar keeps the place of the demo's role button until the server has said whether this is a demo. In an installation that is not a demo, that place closes once at each load.
- These cannot be known beforehand, and still move something once: a sentence, a name or a record that needs more or fewer lines than the usual one, a list with nothing in it, an item that no order asks for, a line of a form when an item is picked in it, and Sign out on this device in Settings, for a person who has two-step verification on. A draft waits in the shape of an order's page too, and then its form takes the place of all of it.
- The page of a PDF had a fade of its own before this, and keeps it.

## Alternatives rejected

- **Blocks that melt over words at their full strength.** The words then show through the grey from the first frame, and nothing seems to fade.
- **Words that glide to their new place.** It would make the jumps look intended, and a table in use would move.
- **The browser's own page transition for each answer.** It takes a picture of the whole page, and nothing can be pressed while it runs.
- **Each part of a page fading by itself, in its own code.** There are over a hundred places with a grey block, and the next one would be forgotten.
- **A time limit for the waits.** The page would then jump exactly on the slow line where it is noticed.
