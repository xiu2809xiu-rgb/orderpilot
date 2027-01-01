# ADR 0105: Money leaves the tracker and the exceptions queue only in masked fields

- **Status:** Accepted. Angelyn decided on 24 Dec 2026. Part 1 of #291 applies it to the tracker list and part 2 to the exceptions queue; part 3 (an order's checks) is planned, in its own pull request.
- **Date:** 2026-12-24
- **Story:** [#291](https://github.com/xiu2809xiu-rgb/orderpilot/issues/291), Angelyn's half

## Context

Three of area 3's routes answered every role with plain figures: the tracker list (`GET /tracker/orders`, each order's value), an order's timeline (`GET /tracker/orders/:orderNo`, the checks' prices, line amounts and totals) and the exceptions queue (`GET /exceptions`, the price rule's values). Warehouse and Logistics do not see prices on the Orders page, and #275 made tasks and the order flow follow the same rule, but these three routes still sent the figures. The Checks tab hid some of them by guessing from the words, which is not a control: the figures were still in the answer.

#510 retired the tracker's own pages, not the routes. Home, the Orders list, the order page and the kit sheet still read them.

Figures also sit in text. A check's summary prints the order's total, and the price exception's summary prints both prices. And two side channels would outlive a mask on the fields alone: a sort by a hidden value ranks the rows by it, and a search over a summary finds a row by its figure.

## Decision

1. **A figure leaves these routes only in a masked field.** Every value that can carry money is a `MaskedField`, masked by area 4's `maskAmount` (the selling price's rule, `item.unitPrice`), so a role sees the same thing here as on the Orders page. The plain shapes are `Unmasked*` schemas for the server's own use, and the route's schema refuses a plain figure.
2. **The mask follows the person asking,** never the role that holds the order. A missing or unknown role is nobody and sees no figure.
3. **Mask first, then the list.** Rows are masked before they are searched, filtered, sorted, counted or paged, so none of those can read a figure the person asking cannot see.
4. **A sort on a hidden column answers as no sort,** as on the Orders list (`order-sorter.ts`): the order of hidden values would give them away, and asking for the hidden column must not look different from asking for nothing. For the tracker that is late orders first, then the newest, whichever direction is asked.
5. **No money figure in text, for any role.** A summary says what differs and never by how much money; the figure travels only in its masked field. A count of units or a date may stay in the words, since every role may see it. One sentence for everyone cannot leak, where a sentence per role would have to be kept in step.
6. **Each value is marked as money or plain where it is built,** never guessed later from its words. A value whose kind is not known counts as money, so a new rule starts masked.
7. **The web draws the server's mask** and makes no guess of its own, as Home's task amounts do since #275.
8. **These routes send `Cache-Control: no-store`,** so a copy kept for one person is never shown to another. Each part brings it with its route. The orders and tasks routes answer by who asks as well, and do not send it yet (#752).

| Part | Route                                                                                                                                 | Status                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| 1    | The tracker list: each order's value, the sort fallback, `no-store`                                                                   | The first pull request of #291  |
| 2    | The exceptions queue: the price rule's values, the search after masking, a summary with no figure, the Exceptions page and its export | The second pull request of #291 |
| 3    | An order's timeline: the checks' values and summaries, and the Checks tab                                                             | Planned (#291)                  |

## Alternatives considered

- **Hide the figures on the web only.** They would still be in the answer and the network tab, as they were.
- **A sentence per role.** Twice the text to keep in step, and the next sentence written could carry a figure again.
- **Refuse a sort on a hidden column with an audited 403.** Safe, but Home's overdue block asks for that sort on every load, and the Orders list already falls back instead.
- **Order a hidden sort by order number.** Safe as well, but it differs from the Orders list, and Home's overdue block would no longer show the most late first.
- **Leave a hidden value out of the answer.** A missing figure is unexplained on the screen. A masked field carries its reason, and the screens already draw it.

## Consequences

- The tracker list's `amount` is a masked field, so whatever reads it handles `{ masked, value, reason }`. Home's overdue block and the kit sheet draw the Orders page's mask in place of the figure.
- Home's overdue block asks for the late orders with no sort since #734, so every role gets the most late first, and only its first order shows a value. No role without prices has that block in the default matrix.
- The exceptions queue's `expected`, `actual` and `difference` are masked fields. A check's values are plain only when the view names the check as carrying no money (the quantity and shipping-date checks today), so a new check starts masked. The search reads only what the person asking may see: typing a hidden price finds nothing, and neither the total nor the count of samples beside it (#703) gives it away. The Exceptions page draws the mask in its variance pill and its Expected and Found columns, and the price check's summary names no price.
- Who may see prices stays one rule in one function (`maskAmount`), so a change to it reaches every page at once.
- Area 3's stories that replace the mock builders (D-2, the first real check; D-3, the exceptions flow; D-4, the tracker from workflow events) build the `Unmasked*` shapes and send them through the same views.
