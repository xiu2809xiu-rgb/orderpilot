# ADR 0117: The page of a customer, a vendor or an item leads with what needs a look, in three layers

- **Status:** Accepted for [#727](https://github.com/xiu2809xiu-rgb/orderpilot/issues/727). The three layers, what a customer's page has in each, the late ones first and no currency column are Richie's, of 27 Dec 2026.
- **Date:** 2026-12-28
- **Amended:** 1 Jan 2027 ([#156](https://github.com/xiu2809xiu-rgb/orderpilot/issues/156)) by [ADR 0138](0138-how-long-an-items-stock-lasts-is-worked-out-in-one-place.md)): decisions 1 and 2, for an item only. Its first sentence says how long the stock lasts, and the line under it what that is taken from. Short, Low and what is available stand beside the name. By how much an order is short stands in the list, as it did.
- **Story:** #727 (area 1, M1). It follows the rule of [ADR 0114](0114-each-part-of-a-page-shows-one-main-thing-on-a-plain-ground.md). It changes the order the three lists open in, which are still declared as [ADR 0037](0037-a-list-is-declared-and-the-template-draws-it.md) says.

## Context

Somebody opens a customer's page to see if something is wrong there, or to start an order. The page began with seven facts of one size, and its late orders stood in a second table, under the orders that were fine. A vendor's page had its bank accounts above its purchase orders, and nothing in OrderPilot said that a delivery was late. An item's page had two cards of facts and figures above the orders that need it.

The three lists opened by number. A customer with a late order could stand on any page of the list.

## Decision

1. **A record's page has three layers.** First one card, with one sentence in large text and one other figure beside it. Then the record's one list. Then what few people need, each part behind a line that opens with a press.

   | Page     | The sentence, when something is wrong | The other figure              | The list                          | Behind a line                                                         |
   | -------- | ------------------------------------- | ----------------------------- | --------------------------------- | --------------------------------------------------------------------- |
   | Customer | "1 order late"                        | The credit used, of the limit | Its open orders, and any late one | Address, tax number and terms                                         |
   | Vendor   | "1 delivery late"                     | What Spectra owes             | Its open purchase orders          | The items it supplies, its bank account, terms                        |
   | Item     | "Short by 36"                         | The next delivery             | The open orders that need it      | How Available adds up, purchase orders, SPRs, price and other details |

2. **The sentence is the problem, or a plain fact when there is none:** "2 orders to ship", "Next delivery on 5 Jan 2027", "46 available". Late and short are red and low is amber, and the words say it too. For a customer, a vendor and an item that is short, one line under the sentence names the order or the delivery to look at first. The page never says that no order is late, because an order entered in OrderPilot is not measured for lateness here.
3. **The server says what is late and sorts it.** The page only draws. What an order waits for, and for how long, comes from the two functions that also give the tracker its reason (`whatIsDue` and `mockOverdue`, area 3), so a customer's page and Orders name the same thing. A delivery is late from midnight in Singapore after the day the goods were expected, whatever clock the viewer's computer has. A customer's orders start with the one that is late the longest, and then go by ship date. A vendor's purchase orders go by the day the goods were expected, so a late one is first. An item's orders start with the ones it is short for, then the late ones.
4. **The lists open with the ones that need a look:** the customers with the most late orders, the vendors with the most late deliveries, the short items and then the low ones. That order holds only until somebody sorts the list. No column is marked as sorted, because nobody chose it, and the address stays as it was.
5. **New order is the one button of a customer's page.** It opens the order form with that customer already chosen. What is typed there is kept apart from an order that was started without a customer or on another customer's page. Save and new starts the next order for the same customer. A role that may not enter orders has no button.
6. **Credit used is the balance, of the limit.** The bar under it only draws the words. In Business Central a limit of 0 means that there is none, so the page then says so and draws no bar.
7. **Currency is not a column.** Every amount is written with its currency, in an exported and a printed list too. The page of a customer and of a vendor has the account's currency behind its last line, and an item has none. In the list of items the vendor waits behind Columns: the vendor filter and the item's page say it, and the descriptions need the room.
8. **What a role may not see is still the server's decision.** A figure that it keeps back shows as hidden, with the reason, also in the first layer and on a phone.

## Consequences

- A vendor's bank account takes one press more. For a role that may not read it, the line opens to the reason.
- The four stock figures of an item and the rule behind Short are one press away on its page. The list of items still has the figures and the rule, with the mark and Available moved to the front.
- The pages say "late" where they said "overdue". The API keeps its word (`overdue`, `daysOverdue`).
- Two deliveries of the sample data are planted late, because a rule that nothing in the demo shows cannot be looked at.
- The address, tax number and terms cannot be seen at a glance any more. They are needed when somebody checks a document, and then one press is little.
- On a phone a table shows what fits. How a row stands goes under its number, and the rest is on the page that the number leads to. A purchase order has no page here, and neither has an SPR for a role that may not open it, so those rows say the rest in one small line. A laptop gets the same layout when its page is enlarged, so nothing may be lost in it (WCAG 2.2, 1.4.10).

## Alternatives rejected

- **A tab for each layer.** The orders would be out of sight until somebody pressed the right tab.
- **"On time" when nothing is late.** Nothing here is measured against a promise, and an order entered here is not measured at all.
- **Working out what is late in the browser.** The page would depend on the clock and the time zone of the computer it is drawn on, and could say something else than the tracker.
- **The late ones first as a sort in the address.** The column head would show an arrow that nobody chose, and every link to a list would carry it.
- **All open details at once, small.** That is what the page was: everything at the same volume.
