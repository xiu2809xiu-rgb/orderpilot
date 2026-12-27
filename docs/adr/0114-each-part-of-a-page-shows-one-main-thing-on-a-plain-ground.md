# ADR 0114: Each part of a page shows one main thing, on a plain ground

- **Status:** Accepted for [#723](https://github.com/xiu2809xiu-rgb/orderpilot/issues/723). The rule is Richie's, of 27 Dec 2026, for every change to the screens from now on.
- **Date:** 2026-12-27
- **Story:** #723 (area 1, M1). It replaces the ground and the glass of [ADR 0054](0054-spectra-is-the-products-design-and-its-prototype-screens-are-the-pages.md) and the Home that came with it. It moves the twelve-week lines of [ADR 0030](0030-recharts-for-small-charts.md) to the KPIs page.

## Context

- Richie looked at the live site and wrote that it "has too many words and no clear first thing to look at". The rule that followed: each part of a page shows one main thing, the most important first, with room around it. A plain background, one accent colour only where it matters, thin lines, one shared left edge, no decorative lines, and fewer small explanations.
- Home was the worst of it. Support had a greeting, two buttons with a line that explained them, five tiles of numbers (most of them in the menu too), a timeline, nine boxes of steps in a second card, and "Needs you". The last one listed the same tasks as the timeline and had the buttons the timeline had not. An approver had three more parts below.
- Everything stood on the same kind of glass card over the same coloured ground, so nothing was first.

## Decisions

1. **Home is one timeline.** _Now_ is the most urgent task, large, with its order, how late it is and its one button. _Next_ is the four after it, one short line each, with a link to the whole list when there are more. _Done today_ is small and last. The work comes before the samples and the longest overdue comes first, as before. Only _Now_ is red when it is late.
2. **A page has one filled button.** For Support it is Upload a PO, with New order smaller beside it. For every other team it is the button of the task in hand, and for Management and the auditor the button of the first thing on their page.
3. **A role without tasks has the same shape.** Management starts with the order that is late the longest, the auditor with the action refused last, and the system administrator with the answer to "is every service up?".
4. **The orders in each step are one row,** left to right, under a thin line. The step where most orders wait takes the accent, and says so in words to a screen reader.
5. **What is shown elsewhere has left Home.** Most of the tiles repeated a number in the menu, and the list behind each one is a press away. The five measures are on the KPIs page, which has their twelve-week lines now: one small chart under the bars of each measure. That page is area 3's. The line that explains its chart changed with it, and nothing else did.
6. **The plain ground is the whole app's.** One colour lies under every page, panels and cards are opaque with a thin edge and have no blur, sheen or glow, and no title has a gradient. What floats over a page for a moment, such as the availability picker, keeps its glass, and the KPI tiles keep the light under the pointer. A page with the old ground beside one without it would look like two products. The other pages keep their layout: their turn comes one at a time. The sign-in page keeps the scene it was given.
7. **The lines of a list share their columns:** what, when, which. A value stands under the one above it and close to the words it belongs to. On a page too narrow for a long name beside them, the values stand under the name.
8. **The second press of a double click does nothing.** The next task's button now appears where the last one was, under the same finger. For 0.6 seconds after a task takes its place nothing there reacts, whether its button does the task or opens its page, so nobody finishes or opens a task they have not read.

## Consequences

- **Management, the auditor, the approver and the Product manager no longer see the measures on Home.** They are one press away, under KPIs in the menu. A person who comes to do work now starts with the work.
- `styles/tokens.test.ts` still measures every pair of text and surface in both themes. With one ground there is less to sample, and axe can see the ground now. It found a link that only its colour told from the sentence around it, “See its steps” on an order's page: a link inside a sentence is underlined.
- The name that glides across on a page change (ADR 0055) is still there. [#729](https://github.com/xiu2809xiu-rgb/orderpilot/issues/729) decides about motion for the whole app.
- What only the tiles and the old quick actions read went with them: the counts in every area's feature file (`cues`), `quick` on an action, and the hooks that counted for a tile. A number in the menu is still declared beside its entry.
- The first load is 248.6 KB of its 250 KB. The next addition to the frame around the pages needs room first.

## Alternatives rejected

- **Keep the parts and make them smaller.** Richie's complaint was not their size: the same order stood on the page twice, and nothing said where to start.
- **Change Home alone and leave the other pages on the coloured ground.** Smaller, but every press in the menu would change the look of the product.
- **Name when a task is due at the right edge of the page.** It was built that way first. The picture showed the time some 450 px from the task it belongs to.
- **Show the amount on every task.** Only four kinds of task are decided with a sum in mind: raising and approving an SPR, placing a vendor PO and confirming a payment. The others leave it to the order's page.
- **Take the plain ground to the sign-in page too.** Richie asked for that page's moving scene on 17 Nov, and nothing on it competes with work.
