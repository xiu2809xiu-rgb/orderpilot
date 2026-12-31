# ADR 0116: An order's side panel leads with its problem, and the list keeps one Filters button

- **Status:** Accepted for [#726](https://github.com/xiu2809xiu-rgb/orderpilot/issues/726). What the panel says first, its one line of steps, its three facts and the one Filters button are Richie's, of 27 Dec 2026.
- **Date:** 2026-12-28
- **Story:** #726 (area 1, M1). It follows the rule of [ADR 0114](0114-each-part-of-a-page-shows-one-main-thing-on-a-plain-ground.md). For the Orders page it changes the filter bar of [ADR 0037](0037-a-list-is-declared-and-the-template-draws-it.md) and the place of the saved views and columns of [ADR 0043](0043-the-list-grid-saved-views-and-a-record-scoped-log.md).

## Context

Somebody opens an order's side panel to see what is wrong with it. The panel began with six facts of the same size, then drew the nine steps one under the other. For an order that was ten days late, the words "10 days late" were not in it, and the step it stood at was below the edge of a laptop's screen.

The list had eleven controls in three rows above it, besides its four tabs. Most of them are used now and then, and they stood as large as the search.

## Decision

1. **The panel says the problem first, in one sentence, and who has it:** "10 days late, waiting on Logistics". It is the one large text in the panel, and how late the order is stands in red. The sentence is worked out from the order's row in the list, so nothing that the panel loads afterwards changes it. Only a refresh of the list can, when something about the order has changed. What comes first is what a person has to know first: that the order is void, a draft, done or cancelled, that it is late, that a check found something, that no team has it, that stock is short, and only then where it waits. At most two quiet lines follow, each with something the sentence does not say. An order with no problem is not called on time, because nothing here is measured against a promise.
2. **The nine steps are one line of marks.** A press on a mark shows that step's name, its state and its times under the line, and nothing else moves. A phone may need two lines for them, so the room for two is always kept there. The line opens on the step the order is at. The marks are tabs: the arrow keys walk along them, and a screen reader hears "Step 9 of 9: AWB/BL and permit, Now, late".
3. **An order entered here has the same line once a team has it.** The workflow's record knows the step it is at. A finished step there says who finished it and on which day, since the record gives each its own move ([#803](https://github.com/xiu2809xiu-rgb/orderpilot/issues/803)). The release and the message to the customer are no steps of the record, so those two only say that they are done. A draft, a void order, a cancelled one and an order that no team has say why there are no steps.
4. **Three facts stand small under a thin line:** the value, the ship date and the customer's PO number. Everything else is on the order's own page, one press away.
5. **One frame for a panel beside a page.** `SideSheet` (`components/common/SideSheet.tsx`) floats over the dimmed page with the round corners of a card. It stands 8 px from the top, the right and the bottom of the window, and on a phone 8 px from the left too. It comes in on the app's own spring and leaves a little faster, and under reduced motion it is simply there, from its first moment. Its head and foot stay, and what is between them scrolls only when it has to. It takes the keyboard's place itself when it opens, so a screen reader says its title first and no button looks chosen before a key was pressed.
6. **One Filters button holds every filter but the search, and how the list is laid out.** The button says how many filters are on. The panel starts with the five yes-or-no filters, then stage and status, customer and order date. The filters few people need are folded under More filters, which stands open if one of them is on when the panel opens. Below a line come the sort, the columns and the saved views. A choice changes the list at once. The button at the foot says how many orders are left and closes the panel, so there is nothing to apply and nothing to lose.
7. **What narrows the list stays in sight.** The pills above the list are as they were. A sort by a column that is not on screen has a pill of its own ("Sort: Ship date"), because no heading can show it. That pill is no filter: it is not counted, it is not printed, and "Clear filters" leaves it alone. That button has the same name beside the pills and in the panel, because it does the same.
8. **An open panel stays open when its order leaves the list.** The list refreshes by itself ([ADR 0111](0111-domain-events-leave-through-an-outbox.md)), and what it brings can take the open order out of what the filters show. The panel then stays and says "Not in this list now" where its place in the list was. Before, it closed without a word. The row it was opened from is gone by then, so closing it takes the keyboard to the page's heading.
9. **The keyboard's ring is for the keys.** A step or a view pressed with a mouse or a finger shows no ring, and the arrow keys and Tab still show one. The tabs we use take focus by a script when they are pressed, and the browser then draws the ring as if a key had been used. The rule is in the shared tabs (`components/ui/pressFocus.ts`), so every strip of tabs in the app has it.

## Consequences

- Stage and customer take one press more than before. The search, the four tabs, the pills and the address of a filtered list work as they did.
- The nine marks share the panel's width. On a phone 390 px wide each has about 37 px across and 44 px down, because nine times 44 px does not fit beside one another. That is over the 24 px that WCAG 2.2 AA asks for, and under the 44 px we keep elsewhere on touch screens.
- On a phone the search, the Filters button and More share one row. The number of filters therefore takes the place of the button's picture, and the hint in the search is "Order, PO, customer".
- The order's age, how it was entered, the expected ship date and the explanations of terms left the panel. The order's page has them, and gives the order's date for its age.
- A row whose order is late or short on stock no longer says "No issues" under Alerts. On a phone those words stood in the same cell as "3 d late".
- axe judges no contrast of words that another element lies over. Two things lie over the words of a side panel: the marks at the edges of a scrolling region, and the layer that draws the ring of a press over the whole window. Both came in November, and since then no browser test had judged the contrast of the words in a side panel. The test of these two takes both away first, and fails when another layer covers the words. Since [#737](https://github.com/xiu2809xiu-rgb/orderpilot/issues/737) one function does so for every page ([ADR 0034](0034-playwright-end-to-end-tests.md), decision 9).
- The other lists keep the filter bar of ADR 0037.
- The panel's files are in `orders/peek/` and the filters are in `orders/filters/`. The old `OrdersFilters`, `StatusFilter`, `SortMenu` and `ShipLine` are gone, and so is Orders' own `FilterPanel`.

## Alternatives rejected

- **The name of each step under its mark.** Nine names do not fit beside one another in a panel, even in the smallest text.
- **A bar in nine parts instead of nine marks.** It was drawn beside the marks on a sheet. A part of a bar does not look like something to press, and it cannot show a number or a tick.
- **A strip of steps that scrolls on a phone, with 44 px for each.** Then the last steps would be out of sight, and those are where late orders stand.
- **The filters in a small menu under the button.** They are too many for one: the menu would scroll inside itself, and a phone needs the whole height anyway.
- **An Apply button.** A person would press it to see what a choice does, and could close the panel and lose what they chose.
