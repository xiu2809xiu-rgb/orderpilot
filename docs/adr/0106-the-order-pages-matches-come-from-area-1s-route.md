# ADR 0106: The order page's matches come from area 1's route

- **Status:** Accepted for #511, on 25 Dec 2026.
- **Date:** 2026-12-25
- **Story:** [#511](https://github.com/xiu2809xiu-rgb/orderpilot/issues/511) (area 1, M2). It builds on [ADR 0008](0008-nestjs-layered-modules.md) (the layers) and on the data rule of CLAUDE.md: customers, vendors and items are matched on their Business Central numbers, never on names, and a look-alike name is shown as a possible match.

## Context

- The old tracker's order page showed, for the customer and each item, the number printed on the document, the Business Central record it matched, and look-alike names with other numbers as "possible". #510 removed it, and the new order page (P-107) shows no matches. Its Checks tab said a Business Central group of checks replaced the table, but no check carries a look-alike yet (area 3's `it.todo`).
- The tracker's `matches` exist only for the 120 sample orders, and its look-alikes are a stand-in (other records whose name starts with the same word). For an order OrderPilot stores itself, the tracker answers 404, so the page has nothing to draw.
- A stored order keeps `customerNo`, each line's `itemNo` and `description`. `POST /orders` and `PUT` already refuse a number that is not in master data, so for a stored order the customer's name is master data's own and a line's number matched when it was saved. It keeps neither the number nor the name as printed on the PO: those live in the source document's fields, which only the uploader may read.
- Area 1 already has the rules: `PoMasterMatcher` matches on numbers only, and its look-alike names come from `closeNames` and `nameSlips` in `packages/shared`.

## Decisions

1. **A route of our own, `GET /orders/:orderNo/matches`, behind `orders.read`.** The tracker has no stored order, and making area 3 serve them is a larger change in another owner's area. The route reads the order through `OrdersService.one`, so an unknown number is the same 404, a draft and a void order work, and a stored order and a sample take one rule. There is one source and one rule on the page, never a tracker list for samples and a route for the rest that show different look-alikes on neighbouring orders.
2. **A match is by number only, and only by the Business Central No.** Two new lookups, `customerByNo` and `itemByNo`, compare `normaliseKey` of the master record's No. to the number the order holds. An item is never matched on its part number or its vendor item No. here (the PO form's `item()` does, because a PO prints a part number; an order holds a Business Central No.). A name is never a key, not even an identical one.
3. **Look-alikes are other records with a similar name.** `customerLookAlikes` and `itemLookAlikes` use the same name rules as the PO form, never list the matched number or the number as written, and stop at five. They are shown beside a matched record too, which the PO form does not do. For an item whose number matched nothing, a number a few slips away is offered as well. An AI decides none of it.
4. **"On the order", not "On the PO".** The page shows what the order holds. It does not re-read the source document: that read is the uploader's alone, so the section would differ by viewer, and an order typed in has no PO. The printed values are not shown: Richie took that default on 26 Dec 2026.
5. **The section is not a check.** It has its own request and states, sits below the check groups, is always drawn (also on an order typed in here, which the tab says is not checked), and adds nothing to the tab's count or tone: a lookup is not a pass or a fail, and a failure to load it must not blank the checks.
6. **The page guards twice.** The server never lists the matched or the written number among the possibles, and the table drops an entry equal to `matchedNo` again. The matched column prints only `matchedNo` and `matchedName`.
7. **No price is in the answer.** The row has no money field, so a role whose prices are masked sees the same section. A test compares the two roles' answers.
8. **No label for the mock.** The route carries no `meta.mock`, as the order and the seed routes do not. The records come from the mock reader or the Business Central adapter, as every master-data read does; the order page has no "Synthetic demo data" label of its own, and this section does not invent one.
9. **The tracker is left as it is.** `OrderTimeline.matches` and `mockMatches` stay in the contract and are no longer read by the order page. Area 3's `it.todo` for a look-alike check stays theirs, and the section stays until they say otherwise.

## Alternatives rejected

- **Read `timeline.matches` for the samples and nothing for stored orders.** Two behaviours for neighbouring orders, and the stand-in look-alike rule.
- **Add the look-alikes to the tracker.** Area 3's code, and the tracker still has no stored order.
- **Reuse `PoCustomerMatch` and `PoLineMatch`.** They carry a form and "Use" buttons that write into it. Choosing a record is the PO form's job, and this page only shows.
- **Match an item on its part number too.** An order holds a Business Central No.; a part number could match another item's record.

## Consequences

- One new read route and no new permission, error code, migration or setting. Area 4 may look at the route: it is under the class's `orders.read`.
- A role that holds `orders.read` sees customer and item names here, as it already does on the order.
- A stored order's customer and items always match by number at the time it is saved, so the "No record with this number" row appears for a sample, or for a record Business Central has since lost. No HTTP test reaches that row; the builder's unit tests do.
- Each lookup reads the customer and item lists of the matcher's projection, as the PO form does. A real connector (P-20) must give the matcher a search instead of whole lists.
