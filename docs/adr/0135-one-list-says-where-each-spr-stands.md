# ADR 0135: One list says where each SPR stands

- **Status:** Accepted
- **Date:** 2027-01-01
- **Story:** [#155](https://github.com/xiu2809xiu-rgb/orderpilot/issues/155) (P-60), its first part. The drafts on the server are the second part.
- **Amends:** [ADR 0036](0036-the-menu-is-declared-by-entries-and-planned-features-are-hidden.md): a menu entry's count can belong to some of the roles that see the entry, and open the rows it counts (decision 9). [ADR 0046](0046-orders-samples-and-stored-rows.md): master data no longer reads the SPRs from the sample data itself (decision 1).

## Context

- Nobody could see all SPRs in one place. One was found through its order, on its item's page or among the approver's tasks.
- An item's page took the status of an SPR from the sample data. One that was approved in OrderPilot still read "With the approver" there.
- All 46 SPRs are samples. They are worked out from the sample orders anew each day and never stored. A person can raise, approve and reject them, and then the order that the SPR covers moves in area 2's state machine.
- An SPR with a record of its own and no order is being built in area 2 ([#251](https://github.com/xiu2809xiu-rgb/orderpilot/issues/251)). Drafts and the form that makes them come after this list.

## Decisions

1. **One directory of SPRs.** `SprDirectory` hands on every SPR: what it asks for, where it stands, who holds it and since when. The list and an item's page both ask it, so they cannot disagree. Stored SPRs will join there, and nobody who asks has to change. It has a module of its own that imports nothing leading back to master data, because master data asks it too.
2. **One class knows whom to ask.** `SprStandings` asks area 2's workflow where the orders of the samples stand, all of them in one question. When area 2's own record is on main, the stored SPRs are asked of its reader there. The list needs no list route in area 2.
3. **Five states, in the words a person uses:** Suggested, Waiting for approval, Rejected, Approved and Ordered. The first three name the team whose move it is and since when. A rejected SPR is back with the product manager, who corrects it. An ordered one names its purchase order. An approved one names nobody, because no state of the order says whether the vendor PO was placed. A state that no SPR can be in yet, such as a draft or one with the coordinator, comes with the pull request that brings it.
4. **What waits comes first, the longest wait on top.** That is the server's own order, for as long as a person has not sorted the list. Approved and ordered ones follow, so they never push the waiting ones off the first screen.
5. **A row is masked before anything looks at it,** as [ADR 0129](0129-an-sprs-cost-follows-the-item-costs-rule.md) decided for this list. The amount is a cost, so Support and the Auditor get it hidden with its reason. A sort by an amount that a role cannot see is answered as no sort, the search never looks in it, and the browser keeps no copy of the answer.
6. **A row names no order.** An SPR belongs to the stock, not to an order (assumption A-52). The order that a sample covers stands on the SPR's own page until the samples move to the new way.
7. **The samples' numbers begin at 9001.** A sample and a stored SPR have numbers of one form, such as `SPR-20270101-0001`, and both began at 1 each day. The seed moved the counter of a day past its samples once, while the samples' dates move on every day. So from the day after a seed the first stored SPR would have had the number of a sample on the screen: two SPRs with one address, and a decision finds its SPR by the number. Now `sprSourceOf` tells the two apart by the number alone, and the seed leaves the samples out of the counters.
8. **The proforma invoices have the same clash, and stay as they are.** It does no harm: no route finds one by its number, because they are found by their order.
9. **The number in the menu is the approver's.** It counts the stored SPRs that wait for approval, and the entry then opens just those. A count can now name the permissions it needs and the address it opens. This one needs `approvals.decide` and `tasks.complete` together. Management holds the first, but has no inbox and is not in the approver group. Everybody else sees the entry without a number and opens the whole list.
10. **An SPR has one address, `/sprs/<number>`.** Its page is still area 2's. It stood under My tasks, so its trail and its way back led there, also for somebody with no task on it. The old address leads to the new one, because tasks, Home and the order page link to it and people may have saved it. A route can say where its page is now (`movedRoute`), so a Ctrl+click on an old link opens the tab of the new address, a tab that was open before the move gets it too, and one SPR never has two tabs.
11. **Where it stands is one column.** The state, and under it the team and the day: "Waiting for approval, Management approver since 20 Dec 2026". A phone shows the number, the item and that status in one cell, and nothing beside it. How many, what it costs and by when wait behind Columns there, because the room that is left would cut the next column off.
12. **The head of a list names its samples.** The list template takes how many of the rows are samples and shows them beside the number of stored ones, as Exceptions does.

## Consequences

- **A database can hold the old numbers for some hours.** A release does not fill the database again, so until the reset in the night the samples' records and tasks carry the numbers of the version before. A stored record of a sample is found by its order, so the list, the approver's tasks and a decision go on working. A test puts the old numbers back and walks all of it.
- **Since when, for a sample, is the day its order last moved,** or the day it was asked for when that is later. Area 2 says of an order only when it came to where it is now, so a hold on the order, and the end of the hold, each move that day. A stored SPR will have its own days.
- **Until a stored SPR can be submitted the approver's number is 0,** so the menu draws none. The page then says 0 and names the samples that wait beside it.
- **Area 2 seeds two SPRs of the new kind on its branch.** They have a record in area 2 and no row in area 1, so this list cannot show them yet. When the table of the drafts is there, a small seed of area 1 writes their two rows, with numbers from 9001, so that they count as samples.
- **Measured** over HTTP on a GitHub runner, with the samples alone and with 2,000 stored orders beside them:

  | What is asked                     | Samples alone, median | 2,000 orders beside them, median |
  | --------------------------------- | --------------------- | -------------------------------- |
  | The first page of 25              | 4.4 ms                | 3.2 ms                           |
  | All 46 on one page                | 3.8 ms                | 3.6 ms                           |
  | A search                          | 3.3 ms                | 3.1 ms                           |
  | The number in the menu            | 3.5 ms                | 2.9 ms                           |
  | An item's page, with its SPRs     | 3.3 ms                | 76.0 ms                          |
  | The Orders list, for a comparison | 5.9 ms                | 83.4 ms                          |

  The stored orders do not slow the list, because it asks about the samples' orders alone. An item's page and the Orders list read all stored orders, as they did before.

- **What stored SPRs will cost.** With 2,000 of them a page needs their rows (50 ms for 2,000 stored orders with their lines), where they stand (11 ms for 2,000 orders) and the list built, sorted and cut (5 ms). So the list will take about as long as the Orders list does with as many, and has the same next step, a page cut by the database (ADR 0046, decision 7).
- **What the item's page still says after an approval in OrderPilot:** the item stays "Short", with "no approved SPR covers the rest". That sentence goes by the purchase order of the sample, and an approval makes none.
- **The side panel is one row longer for five roles.** The Auditor's now has eleven rows, and they no longer fitted a laptop window 730 px high. So the lowest height of a row there is 36 px with a mouse, before 40 px. A finger keeps its 48 px. One more entry for that role would not fit again.
- **Spark cannot open this list yet.** Its places are a list of their own ([ADR 0108](0108-spark-offers-to-open-a-place-and-the-person-presses.md)).

## Alternatives rejected

- **A paged list route in area 2.** It would know submitted SPRs only. The drafts are area 1's, so there would be two lists.
- **A prefix or a letter in a sample's number.** Everything that reads a record number would have to know two forms, and people would learn a number that no real SPR has.
- **Move the counter past the samples again at each start.** The day changes while the app runs.
- **The number for everybody who sees the entry.** A number in the menu reads as work, and for the other roles it is somebody else's.
- **Open the list on "Waiting for approval" for everybody.** The product manager needs the suggested and the rejected ones first, and the auditor all of them.
- **A column for the team and one for the day.** They are parts of one fact, and on a phone both would stand out of sight.
- **Take the old address away.** A link that somebody saved or sent would end on "Page not found".
