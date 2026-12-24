# ADR 0099: An order from a confirmed PO

- **Status:** Accepted on 24 Dec 2026: Richie asked for P-55 to be built, and left the technical calls to the lead. Angelyn may still look at the questions at the end, none of which blocks the merge.
- **Date:** 2026-12-24
- **Story:** [#150](https://github.com/xiu2809xiu-rgb/orderpilot/issues/150) (P-55). It builds on [ADR 0047](0047-draft-orders-and-the-duplicate-rule.md) (the duplicate rule), [ADR 0073](0073-submitting-an-order.md) (a refusal audited once, after the rollback), [ADR 0074](0074-po-versions.md) (a changed PO), [ADR 0084](0084-a-person-decides-what-the-ai-read-from-a-document.md) (a person confirms the document) and [ADR 0087](0087-the-handoff-from-a-confirmed-document-to-the-checks.md) (the handoff, and "never round a read price").

## Context

- Until now a confirmed document rested on CONFIRMED and nothing came of it. ADR 0084 said "the step that makes the order closes reopening", and ADR 0087 left the link from an order to its document, and the match of a part number to an item No., to this story.
- A synthetic PO prints the customer's name and never a Business Central number. A name is never a key, so the system cannot choose the customer by itself, and `SalesOrder.customerNo` cannot be empty.
- A confirmed price is held to 4 decimals and an order price to 2.
- Two people, or one person with two tabs, can try to make an order from one document, or from the same file, at the same moment. A void and an edit of one draft can arrive together too.

## Decisions

1. **A seed, then a person's save, never a draft made at the click.** Create order opens `/orders/new?document=<id>`. That page asks `GET /orders/from-document/:documentId` for a seed (the order fields taken from the confirmed `finalValue` of each field, with the customer and each line matched) and draws the order form pre-filled, with a panel "From the PO". Nothing is written until the person presses Save, which is the existing `POST /orders` with one optional part, `sourceDocument: { id, version, warningsChecked }`. A person must pick the customer when the PO printed only a name, so a draft made at the click would have been made with a guess.
2. **Matching only on Business Central numbers.**
   - The customer matches only on the customer No. the PO prints, and only when that No. exists.
   - An item matches on its No., then on the manufacturer part number, then on the vendor item No. At each step exactly one item must hold the identifier. When several items share it, there is no match and those items are the possible matches (basis `shared_identifier`).
   - Look-alike names, identifiers within a few slips of the printed one and look-alike descriptions are offered as possible matches, at most 5, and never picked. An identical name is ranked first and is still only offered. The look-alike rule moved to `packages/shared` (`close-names.ts`) so the order form and the API use one rule.
   - The match shape is the seed's own (`seedMatchSchema`): it records what the match was made on, and a basis for each possible match.
3. **Nothing is rounded.** A price that matches the order's own price pattern is used as it is. A price with a non-zero third or fourth decimal, a negative price, a quantity the order cannot hold, or a missing value is left empty, with a problem in words that the person resolves by typing the agreed figure. The panel shows what the PO printed beside the empty field. The seed is `blocked` only for problems that no typed value can fix: a currency other than USD, a PO number that is missing or too long, no lines, or more lines than an order holds.
4. **Storage.**
   - `SalesOrder` gains four columns that are all set or all empty: `sourceDocumentId`, `sourceFileSha256`, `sourceConfirmedById` and `sourceConfirmedAt`. They say how the order was first made and who confirmed the fields it came from.
   - Two partial unique indexes hold them: one live order per source document, and one live order per source file (`captureState <> 'VOID'`). Prisma cannot say a partial index, so the migration (`20261224100000_order_from_document`) is hand-written and the schema files carry no `@unique` for them.
   - `Document` gains `orderNo`, the order made from it.
   - A PO revision (ADR 0074) leaves the four columns as they are: they are not part of what a PO version says.
5. **One live order per PO file, whoever uploaded it, checked before the customer and PO number rule.** The same bytes are the same PO, not a new version, so the right answer is "an order was already made from this PO file" with a link, not the old duplicate with an offer to confirm a revision. The PO revision panel stays for a changed PO in another file. The rule spans every user on purpose, as the PO number rule does. This completes ADR 0084's decision 12, which left the check of the file hash to the step that makes the order. Before the transaction the check looks for a live order holding this document first, then this file, as the mapping after a rollback does, so a save that lost a race to another save from the same document hears `order_made` (#659, 24 Dec 2026).
6. **Reopen closes while an order holds the document; a void gives the document back.**
   - Reopen is refused with `order_made` (409) while `Document.orderNo` is set. Delete already requires a reopen first (ADR 0090), so an ordered document cannot be deleted either.
   - Voiding the draft clears `orderNo`, counts the document's version up and audits `document.order-released`. The document is then CONFIRMED with no order: it can be reopened, corrected, deleted, or make a new order.
   - The voided order keeps its four source columns as history.
7. **One lock order on every path: the document row, then the order row (or the record-number counter on a save), then the audit chain.** The save, the void and the update all follow it. The API review found a deadlock before merge: a void wrote its `document.order-released` row, which takes the audit chain's lock, before it took the order row, while an update took the order row and then the chain. The void now locks the document, runs its guarded update of the order, clears the document and writes the release row, and only then writes `order.voided`. An integration test sends a PATCH and a void of one draft together and expects no 500.
8. **The source of an order is shown to its owner only.** `GET /orders/:orderNo/source-document` answers `{ data: null }` for an order not made from a document. Otherwise it answers `mine`, the document id and the file name (both null unless `mine`), `confirmedAt`, and `confirmedByYou`. "Mine" means the viewer's own upload in their own sign-in scope. Anyone else reads "Made from a customer PO" with no file name and no link. No person's name is served, and `confirmedById` never leaves the server: the order row and the audit trail hold it. A document erased after a void answers `mine: false`. In the web the link to the document is offered only where the Upload page is open to the session (a demo session or a development build, as the Documents tab already decides), and is plain text elsewhere.
9. **Refusals are fixed sentences with a code, and never carry the PO number.** `order.create.refused` is written once, after the rollback, for refusals made by this path only: `not_confirmed`, `not_a_customer_po`, `order_made`, `file_ordered`, `stale`, `po_number_differs`, `currency_not_usd` and `warnings_not_checked`. It carries `reasonCode` and `sourceDocumentId`, never a message or a value. The documents gate keeps its own rows for a 403 and a 404, and writes no second row. A failed audit write never changes the answer. The order's PO number must equal the confirmed one (case and spaces aside), so the link stays true, and a draft made from a document keeps that PO number when it is edited.
10. **The audit says how the order was made.** `order.created` carries `sourceDocumentId`, `documentVersion`, `confirmedById`, `warningsChecked` as one string of codes, `customerMatched` and `linesMatched`. The two counts are recomputed on the server at save time against current master data, never taken from the client. A second action, `document.ordered`, is written in the same transaction on the document. All values are flat scalars: never a price or a field value.
11. **The orders module reads master data through a narrow provider.** `PoMasterLists`, built inside `MasterDataModule`, answers only what the matcher needs: a customer's No. and name, and an item's No., part number, vendor item No. and description. `MasterDataModule` does not export the raw reader, which serves costs, balances, credit limits, tax numbers and addresses that `MasterDataService` masks by role. A unit test shows the projection carries nothing else. A real connector (P-20) will need a search instead of the whole lists, which the mock's 64 customers and 300 items allow today.
12. **Where the code sits.** `PoMasterMatcher` and `OrderSeedBuilder` are domain classes with no HTTP and no Prisma. `OrderSourceGate` is a collaborator of `OrdersWriteService` that holds the checks and the document calls of a sourced save, so the write service stays readable. `DocumentOrderSource` is the documents module's one door for this story: it reads the facts, claims the document under its lock, marks it ordered, and releases it on a void, so the documents module keeps owning its row.

## Out of this decision

Each of these has its own issue, and none is claimed as built.

- Attaching a file to an order: [#656](https://github.com/xiu2809xiu-rgb/orderpilot/issues/656). The footer lists the source document today and has no Attach button.
- Adding a new customer from the panel: P-88 ([#226](https://github.com/xiu2809xiu-rgb/orderpilot/issues/226)). The panel says this build cannot add a customer, and the field takes an existing one.
- Linking a re-sent PO to its document: [#657](https://github.com/xiu2809xiu-rgb/orderpilot/issues/657). A revision confirmed from the duplicate panel is a typed PO and takes no source document, so the body kept for that panel has its `sourceDocument` stripped and the document stays without an order.
- The `document.confirmed` event with the matched items (ADR 0087): P-15 ([#30](https://github.com/xiu2809xiu-rgb/orderpilot/issues/30)). It is still only an audit action.

## Alternatives rejected

- **Make the draft at the click.** It needs a customer, and a name is not a key. A guess would have been saved, and a person who never looked would have saved it.
- **Match a customer on its name when it is identical.** A look-alike name is shown as a possible match, never picked, so a second customer with the same name cannot be chosen by mistake.
- **Round a price to two decimals.** A price the order cannot hold is a price the person must state.
- **Keep the old duplicate answer for a re-sent file.** It would offer a revision of an order whose PO did not change.
- **Let the source read name the person who confirmed.** The order page's readers are not the document's owner. The order row and the audit trail already record who.

## Consequences

- **Area 4 reviews** the source read's visibility (decision 8), the new audit actions (`document.ordered`, `document.order-released`, `order.create.refused` and the added facts of `order.created`), and that `orders.create` gates the seed while the documents gate still applies on top of it, so a role that holds `orders.create` but cannot see prices (Warehouse, Auditor) gets a 403 before any document is read.
- **Questions for Angelyn, not blocking.** Should the file hash stay on a voided order after its file is erased? It keeps the file rule's history, and holds a hash of a file the system no longer has. Should the source read be visible to every holder of `orders.read`, as it is now?
- A voided draft that held a document stays in the table with its four columns, so a person can still ask which order a document once made.
- The web app's new states are in [the test plan](../agile/test-plan.md) and the pictures are in `docs/design/screenshots/area-1/order-from-po/`.
