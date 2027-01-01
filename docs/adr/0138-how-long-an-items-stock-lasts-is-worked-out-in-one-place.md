# ADR 0138: How long an item's stock lasts is worked out in one place, and its page starts with it

- **Status:** Accepted
- **Date:** 2027-01-01
- **Story:** [#156](https://github.com/xiu2809xiu-rgb/orderpilot/issues/156) (P-61), its first part. The form that raises an SPR from an item is a later part.
- **Amends:** [ADR 0051](0051-real-brands-in-the-synthetic-data.md): the list of items reads totals of the sales history now (decision 7), and the API works the cover out from that history, not from the figure that a sample item carries (decision 8). [ADR 0117](0117-a-record-page-leads-with-what-needs-a-look-in-three-layers.md): what an item's page says first (decisions 1 and 2). [ADR 0102](0102-hub-and-spoke-integration.md): one more kind of record that stays in OrderPilot's own set (decision 5).

## Context

- Spectra raises an SPR from stock on hand and the last three months' run rate, and the months of cover are one divided by the other (assumptions A-17 and A-21). OrderPilot showed what is on hand, but how fast an item sells and how long it lasts stood only on the page of an SPR. A product manager had to work out what runs out first.
- An item's page began with what is free to sell: "Short by 36" or "46 available". Available counts the goods on order as if they were there, so an empty shelf could look fine.
- The sample data kept a run rate and a cover on each item. The cover was worked out from a run rate that was already rounded, so for 5 of the 300 items it was not the cover that the sales give.
- Area 2 needs the same figures for what an SPR was based on ([#251](https://github.com/xiu2809xiu-rgb/orderpilot/issues/251)).

## Decisions

1. **One sum.** `runRateOf` and `monthsOfCoverOf` in `packages/shared/src/stock-cover.ts`. The run rate is what was sold in three months, divided by three. The months of cover are the stock on hand divided by that. Each is divided once and then rounded to one decimal. The sample data and the API use the two functions, and the form will.
2. **One place to ask.** `StockCoverLookup`, which the master data module hands on. The list of items and an item's page get their answer from it. Area 2 can ask it the same way, for one item or for all of them (`coverOf`), and so will the form. An item that has no stock record in Business Central counts as none on hand, whoever asks. It is worked out when somebody asks, so it is never older than the stock that stands beside it. The sample items still carry both figures, for the SPRs of the samples. They come from the same two functions, and a test compares all 300.
3. **The last three full months.** The month that runs is left out, because its sales are not all in. It would make every run rate too low and every stock last too long.
4. **Goods on order are not in the figure.** They are not there yet, and a delivery can be late. The page says how many are on order and that they are not counted. What open orders need is not taken off either: the figure is the stock on hand at the pace of sales, as A-17 has it. When they need all that is on hand, the page says so under the sentence, whichever sentence that is, because the stock goes with them then. An order entered in OrderPilot counts for that too: it is not in Business Central's Qty. on Sales Order, and the page lists it.
5. **No figure where nobody can say.** An item is in one of five states, and only the first two have a figure:

   | State          | When                                                     | What the page says                           |
   | -------------- | -------------------------------------------------------- | -------------------------------------------- |
   | It lasts       | It sold in the three months, and some is on hand         | "Stock lasts 1.2 months, until 6 Feb 2027"   |
   | None is left   | It sold in the three months, and none is on hand         | "No stock left"                              |
   | It sold none   | No sale in the three months                              | "Nothing sold in the last three full months" |
   | It is new      | Its first sale ever lies in the three months             | "Too new to say how long stock lasts"        |
   | It is not read | The sales could not be read. A warning stands in the log | "Not known how long stock lasts"             |

   An item that sold none, or whose sales could not be read, can be empty as well. Its page says "No stock left" too then, because that much is certain. The list still gives it no figure: an item that nobody buys would otherwise stand at its top for ever.

   When the sales cannot be read, the list and the page still open. Only a list that is narrowed by the months fails, as any list does whose source is away, because "No results match" would be untrue there.

6. **The page of an item starts with that sentence.** Small, under it, stands what it is taken from, what is on hand and what was sold in the last three full months. What is on order stands there too, as not counted. The page shows no formula and never says what to buy. That belongs to the form, where a person decides.
7. **What is free to sell stands beside the name:** "Short: 27 available", "Low: 14 available" or "412 available". The orders that are short still say by how much, in the list under it, and the rule behind Short and Low opens with "How Available adds up". So nothing was taken away, and the first card answers one question. With none on hand it reads "247 available, all on order", without the green tick, because a green "247 available" beside "No stock left" would read as a contradiction. The list says "On order" for such an item, in grey in place of the green OK, and the filter still finds it under OK.
8. **The list has a column, "Months of stock".** It sorts what runs out first to the top. Items without a figure come last in both directions, and say "No sales", "New" or "Not known" in its place. A filter behind More filters finds those with less than one month, one to three, more than three, or no figure. The list still opens with the short items. On hand waits behind Columns, because one more column does not fit a laptop with the side menu open.
9. **A low figure has no colour.** Spectra's own formula is not known (assumption A-17), and nobody there has said how many months are enough. So the page does not call one low. Only "No stock left" is amber, because that is a fact. The page of an SPR, which is area 2's, marks less than one month in amber, and keeps it: there it says which SPR is urgent.
10. **Everybody who may read items sees it.** There is no price and no cost in it, so nothing in it is masked.
11. **The sales are the history of the sample data.** An order that is entered in OrderPilot does not add to them. The help guide says so. With a real Business Central they would be its posted sales, read through the same method of the port (`itemSales`).
12. **Three sample items are planted,** so that each state but the last can be looked at on any day: one with none left, one that stopped selling four months ago, and one whose first sale was two months ago.

## Consequences

- **The history is read for a list.** ADR 0051 kept it from every list route. The list needs only what each item sold in each month. That is added up once for a data set, which is once a day, and then looked up. Measured on a GitHub machine, making the 24 months and adding them up took 55 ms, and the first page of Items 23 to 24 ms where it took 22 without the figures (medians).
- **The page names a day now,** and that day moves with the stock. It is what the stock would do at that pace, not a promise. It is the last day with stock, and today is the first: what lasts ten days on 1 January lasts until 10 January.
- An item page no longer starts red when the item is short. The mark beside the name is red, and the word Short says it too.
- A month is taken as a third of the three months, so the day and the figure always agree.
- On a phone most of these sentences take two lines, and the line under them two or three. The orders still begin on the first screen.

## Alternatives rejected

- **Show the figure that each sample item carries.** It is out of date as soon as stock moves, and Business Central has no field for it.
- **Count what is on order.** The figure would promise goods that nobody has seen, and a late delivery would hide an empty shelf.
- **Take off what open orders need.** It may be what Spectra does, but it is not what it told us (A-17), and the pace already stands for the orders to come, so they would count twice. It is a question for the next client meeting ([Q-73](../client/questions-for-client.md#for-the-next-client-meeting)).
- **The last 90 days, or the month that runs as well.** Sales are kept by month. A month that has just begun would count as a whole one, and a stock would seem to last up to half as long again.
- **A new card for it.** The page was made shorter on purpose (ADR 0117), and a sixth part would stand beside the first instead of in its place.
- **Red under one month.** It would say that one month is too little, and nobody at Spectra has said that.
- **Only the run rate on the page.** Somebody would have to divide.
