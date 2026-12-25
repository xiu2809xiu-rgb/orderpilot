# ADR 0106: An SPR's cost follows the item cost's rule

- **Status:** Accepted. Angelyn decided on 25 Dec 2026, with two choices of her own: the Auditor no longer sees an SPR's cost, and the audit trail's refusal rows go to #480.
- **Date:** 2026-12-25
- **Story:** [#382](https://github.com/xiu2809xiu-rgb/orderpilot/issues/382)

## Context

An SPR's page (`GET /workflows/sprs/:recordNo`) sent its unit cost and its amount, the quantity times that cost, in plain figures to every role that reads SPRs: by default the product manager, the approvers, Support, Management and the Auditor. The Items page masks an item's cost by its own sample rule, `item.unitCost`, which only Finance, the approvers, Management and the product manager see. So Support and the Auditor read on the SPR page what the Items page hides from them.

The same figure travels on the SPR tasks (Raise the SPR, Approve the SPR and Place the vendor PO), because an SPR task's amount is its SPR's. #275 masked task amounts by the selling price's rule, `item.unitPrice`, which Support and the Auditor do see, so the cost reached the Auditor there too: it reads every inbox.

An SPR's amount is a cost, not a price: it is what Spectra pays a vendor, not what a customer pays. The two rules differ on exactly these two roles.

There are no side channels today. The SPR route answers one SPR, with no list, sort or search, and the SPR list is planned (P-60). Task lists sort by urgency and filter by kind, overdue and priority, never by amount. No SPR text holds a figure: its fields hold none, the decision's comment is a person's words and task titles are fixed, and a scan of the synthetic data found the figures only in their own number fields.

One more place keeps the amount: when area 4's policy refuses an SPR decision, the audit row `governance.policy.refused` keeps it in `changes.amount`, and the trail has no masking rule for it.

## Decision

1. **An SPR's unit cost and amount follow the item cost's rule.** Both go through area 4's new `maskCost`, so a role sees on the SPR page what it sees of an item's cost on the Items page. The plain shape is `unmaskedSprDetailSchema`, for the server's own use, and the route's schema refuses a plain figure.
2. **The mask follows the person asking,** never the requester. A missing or unknown role is nobody and sees no figure. The service masks last, so nothing in it reads a masked figure.
3. **An SPR task's amount follows the same rule.** Every task kind says whether its amount is a cost or a price (`TASK_AMOUNT_BASIS`, in area 2's domain): the three SPR kinds are costs and the others prices. The map names every kind, so a new kind must say which, and the read model's SPR kinds are the cost kinds, so the two lists cannot drift apart.
4. **The Auditor no longer sees an SPR's cost,** on its page or on a task, as on the Items page. It still sees an order's amount and a payment, which are prices.
5. **A decision is still judged on the stored amount,** in plain form. Only what leaves the server is masked.
6. **The SPR route sends `Cache-Control: no-store`,** as #291 decided for the tracker (ADR 0105, in review in #679): the answer depends on who asks.
7. **The SPR list must mask first.** When P-60 brings it, rows are masked before they are searched, filtered, sorted or paged, and a sort by cost from a role that cannot see it answers as no sort, as #291 decided for the tracker list.
8. **The audit trail's refusal rows are #480's,** together with the confirmed payment's amount and reference already there: one story for the money in the trail.

## Alternatives considered

- **Keep the price rule for an SPR.** One rule fewer, but Support and the Auditor would keep reading what the Items page hides from them.
- **A rule of its own for SPRs.** It could drift from the Items page, while an SPR's cost is an item's cost.
- **Choose the rule by where the task's amount came from.** The read model knows when a figure is an SPR's, but every read model would have to say so, and a new one could forget. The kind is in the contract.
- **Mask the refusal rows here.** They are the trail's masking, which #480 already holds for another amount.

## Consequences

- The SPR route's `unitCost` and `amount` are masked fields. The SPR page draws each as the currency and the figure, or as the lock with its reason (`SprMoney`).
- Support and the Auditor get both masked, on the SPR page and on every SPR task, and so do Warehouse, Logistics and the System admin if the matrix lets them read SPRs. Finance sees both once it is given `spr.read`.
- An SPR task whose SPR the read model cannot find carries its order's value, a price, and is still masked as a cost, by its kind. That hides more, never less.
- The reason shown is the item cost's, "price", whose text says prices are hidden unless a role works with pricing. Support works with selling prices, so a reason of its own for costs would read better. That adds a reason to the shared contract and the web, so it is left for a follow-up (#680).
- Who sees a cost stays one rule in one function, `maskCost`, so a change to it reaches the Items page, the SPR page and the tasks at once.
