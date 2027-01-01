# ADR 0135: One list says where each SPR stands

- **Status:** Accepted
- **Date:** 2027-01-01
- **Story:** [#155](https://github.com/xiu2809xiu-rgb/orderpilot/issues/155) (P-60), its first part. The drafts on the server are the second part.
- **Amends:** [ADR 0036](0036-the-menu-is-declared-by-entries-and-planned-features-are-hidden.md): a menu entry's count can belong to some of the roles that see the entry, and the entry then opens the rows that wait, with the samples among them named (decision 9). [ADR 0046](0046-orders-samples-and-stored-rows.md): master data no longer reads the SPRs from the sample data itself (decision 1).

## Context

- Nobody could see all SPRs in one place. One was found through its order, on its item's page or in My tasks.
- An item's page took the status of an SPR from the sample data. One that was approved in OrderPilot still read "With the approver" there.
- All 46 SPRs are samples. They are worked out from the sample orders anew each day, and area 1 stores none of them. Area 2 keeps a record of each, with its number and its decision. A person can raise, approve and reject them, and then the order that the SPR covers moves in area 2's state machine. That the vendor PO of an approved one is placed stands on its task there.
- An SPR with a record of its own and no order is being built in area 2 ([#251](https://github.com/xiu2809xiu-rgb/orderpilot/issues/251)). Drafts and the form that makes them come after this list.

## Decisions

1. **One directory of SPRs.** `SprDirectory` hands on every SPR: what it asks for, where it stands, who holds it and since when. The list and an item's page both ask it, so they cannot disagree. Stored SPRs will join there, and nobody who asks has to change. It has a module of its own that imports nothing leading back to master data, because master data asks it too.
2. **One class knows whom to ask.** `SprStandings` asks area 2's workflow where the orders of the samples stand, all of them in one question. When area 2's own record is on main, the stored SPRs are asked of its reader there. The list needs no list route in area 2.
3. **Five states, in the words a person uses:** Suggested, Waiting for approval, Rejected, Approved and Ordered. Each but the last names the team whose move it is and since when. A rejected SPR is back with the product manager, who corrects it. An approved one is with the product manager too, until My tasks has its vendor PO marked as placed. Then it is Ordered, and it names its purchase order once Business Central has one. Once the order has gone on to its payment nobody has a task for the SPR any more, so it names nobody. A suggested one names no requester, in the list and on the item's page, because nobody has asked for it. A state that no SPR can be in yet, such as a draft or one with the coordinator, comes with the pull request that brings it.
4. **What waits comes first, the longest wait on top.** That is the server's own order, for as long as a person has not sorted the list. An approved SPR waits too, for its vendor PO. What waits for nobody follows, so it never pushes the waiting ones off the first screen.
5. **A row is masked before anything looks at it,** as [ADR 0129](0129-an-sprs-cost-follows-the-item-costs-rule.md) decided for this list. The amount is a cost, so Support and the Auditor get it hidden with its reason. A sort by an amount that a role cannot see is answered as no sort, and the search never looks in it. The answer is sent with `no-store`, so the browser writes it to no cache. An open page keeps it in its own memory, as every list does.
6. **A row names no order.** An SPR belongs to the stock, not to an order (assumption A-52). The order that a sample covers stands on the SPR's own page until the samples move to the new way.
7. **A sample's number ends in 9000 plus its order's number.** A sample and a stored SPR have numbers of one form, such as `SPR-20270101-0001`, and both began at 1 each day. The seed moved the counter of a day past its samples once, while the samples' dates move on every day. So from the day after a seed the first stored SPR would have had the number of a sample on the screen: two SPRs with one address, and a decision finds its SPR by the number. Now the SPR of SO-0041 ends in 9041, whatever its day is. `sprSourceOf` tells a sample from a stored SPR by the number alone, and the seed leaves the samples out of the counters. The end is the same on every day, so a number never names another SPR than it did the day before.
8. **The proforma invoices have the same clash, and stay as they are.** It does no harm: no route finds one by its number, because they are found by their order.
9. **The number in the menu is the approver's.** It counts the stored SPRs that wait for approval. The entry then opens the list on the ones that wait, and the head of the list names the samples among them. A count can now name the permissions it needs and the address it opens. This one needs `approvals.decide` and `tasks.complete` together. Management holds the first, but has no inbox and is not in the approver group. Everybody else sees the entry without a number and opens the whole list.
10. **An SPR has one address, `/sprs/<number>`.** Its page is still area 2's. It stood under My tasks, so its trail and its way back led there, also for somebody with no task on it. The old address leads to the new one, because tasks, Home and the order page link to it and people may have saved it. A route can say where its page is now (`movedRoute`), so a Ctrl+click on an old link opens the tab of the new address, a tab that was open before the move gets it too, and one SPR never has two tabs. An old address that is opened by itself gives up its place in the browser's history (`leadOn`), so Back goes to the page before it and not to the old address again.
11. **Where it stands is one column.** The state, and under it the team and the day: "Waiting for approval, Management approver since 20 Dec 2026". A phone shows the number, the item and that status in one cell, with only the row's menu beside it. How many, what it costs and by when wait behind Columns there, because the room that is left would cut the next column off. A phone keeps its own choice of columns and its own saved views, apart from a laptop's: the columns chosen there would stand cut off on it.
12. **The head of a list names its samples.** The list template takes how many of the rows are samples and shows them beside the number of stored ones, as Exceptions does.

## Consequences

- **A database can hold the old numbers for some hours.** A release does not fill the database again, so until the reset in the night the samples' records and tasks carry the numbers of the version before. A stored record of a sample is found by its order, so the list, the approver's tasks and a decision go on working. A test puts the old numbers back and walks all of it. An address that somebody kept from before this release, with the old number of a sample, finds no SPR.
- **Since when, for a sample, is the day its order last moved,** or the day it was asked for when that is later. Area 2 says of an order only when it came to where it is now, so a hold on the order, and the end of the hold, each move that day. A stored SPR will have its own days.
- **Until a stored SPR can be submitted the approver's number is 0,** so the menu draws none. The page then says 0 and names the samples that wait beside it.
- **Area 2 will seed two SPRs of the new kind** with the second pull request of #251. They will have a record in area 2 and no row in area 1, so this list cannot show them at first. When the table of the drafts is there, a small seed of area 1 writes their two rows. Their numbers have to end beyond those of the 120 sample orders, in 9501 for example. They then count as samples too.
- **Measured** over HTTP on a GitHub runner, with the samples alone and with 2,000 stored orders beside them:

  | What is asked                     | Samples alone, median | 2,000 orders beside them, median |
  | --------------------------------- | --------------------- | -------------------------------- |
  | The first page of 25              | 4.4 ms                | 3.2 ms                           |
  | All 46 on one page                | 3.8 ms                | 3.6 ms                           |
  | A search                          | 3.3 ms                | 3.1 ms                           |
  | The number in the menu            | 3.5 ms                | 2.9 ms                           |
  | An item's page, with its SPRs     | 3.3 ms                | 76.0 ms                          |
  | The Orders list, for a comparison | 5.9 ms                | 83.4 ms                          |

  The stored orders do not slow the list, because it asks about the samples' orders alone. The question whether the vendor POs of the approved ones are placed came after these figures. On samples as they are seeded nobody has approved one here, so it was not asked at all. An item's page and the Orders list read all stored orders, as they did before.

- **What stored SPRs will cost.** With 2,000 of them a page needs their rows (50 ms for 2,000 stored orders with their lines), where they stand (11 ms for 2,000 orders) and the list built, sorted and cut (5 ms). So the list will take about as long as the Orders list does with as many, and has the same next step, a page cut by the database (ADR 0046, decision 7).
- **After an approval in OrderPilot an item stays "Short" on its page,** because an approval makes no purchase order in Business Central. The page says so now: "Business Central has no purchase order for the rest yet". Before, it said that no approved SPR covered the rest, and an approval in OrderPilot made that untrue.
- **The side panel is one row longer for five roles.** The Auditor's now has eleven rows, and they no longer fitted a laptop window 730 px high. So the lowest height of a row there is 36 px with a mouse, before 40 px. A finger keeps its 48 px. One more entry for that role would not fit again.
- **Spark cannot open this list yet.** Its places are a list of their own ([ADR 0108](0108-spark-offers-to-open-a-place-and-the-person-presses.md)). Ctrl K opens the list, but it finds no SPR by its number.

## Alternatives rejected

- **A paged list route in area 2.** It would know submitted SPRs only. The drafts are area 1's, so there would be two lists.
- **A prefix or a letter in a sample's number.** Everything that reads a record number would have to know two forms, and people would learn a number that no real SPR has.
- **Move the counter past the samples again at each start.** The day changes while the app runs.
- **Count the samples within each day, from 9001.** This list first did. Each day has other samples, so the number of one SPR would have named another one on the next day.
- **The number for everybody who sees the entry.** A number in the menu reads as work, and for the other roles it is somebody else's.
- **Open the list on "Waiting for approval" for everybody.** The product manager needs the suggested and the rejected ones first, and the auditor all of them.
- **A column for the team and one for the day.** They are parts of one fact, and on a phone both would stand out of sight.
- **Take the old address away.** Home, the tasks and the order's page still link to it, and somebody may have a tab open on it.
