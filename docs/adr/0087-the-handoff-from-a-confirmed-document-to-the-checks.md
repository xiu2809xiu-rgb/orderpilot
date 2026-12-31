# ADR 0087: The handoff from a confirmed document to the checks

- **Status:** Proposed on 17 Dec 2026 by the lead (area 1). Iok Teck [agreed for area 3](https://github.com/xiu2809xiu-rgb/orderpilot/issues/560#issuecomment-8216865344) on 30 Dec 2026, and Azri (area 2) has not answered yet. Area 1's half, the two events, is built since 27 Dec ([ADR 0111](0111-domain-events-leave-through-an-outbox.md), and the notes at the end).
- **Date:** 2026-12-17
- **Story:** the order and event contract that all four owners review ([module-ownership.md](../team/module-ownership.md)), with [P-15](https://github.com/xiu2809xiu-rgb/orderpilot/issues/30) (#30) for the outbox. It touches D-3 ([#43](https://github.com/xiu2809xiu-rgb/orderpilot/issues/43)), P-98 ([#236](https://github.com/xiu2809xiu-rgb/orderpilot/issues/236)), P-55 ([#150](https://github.com/xiu2809xiu-rgb/orderpilot/issues/150)), A-1 ([#64](https://github.com/xiu2809xiu-rgb/orderpilot/issues/64)) and A-2 ([#65](https://github.com/xiu2809xiu-rgb/orderpilot/issues/65)).
- **Builds on:** [ADR 0049](0049-the-spr-process-the-client-described.md) (item 6, the four exact fields), [ADR 0078](0078-evidence-capped-confidence.md) (confidence) and [ADR 0084](0084-a-person-decides-what-the-ai-read-from-a-document.md) (a person decides what the AI read).

## Context

Area 1 reads a document and a person confirms it. Area 3 compares documents with fixed rules. Nothing joins them today: no event is published when a document is confirmed (only an audit action), a document has no link to an order, and area 3's rules run on planted sample orders. The map of the boundary is in [documents-to-checks.md](../architecture/documents-to-checks.md).

Four facts shape the handoff:

- Two shapes of one field exist in `packages/shared`. `documentFoundFieldSchema` is the one the code uses. `fieldValue` and `extractedOrderSchema` in `order.ts` are used only by a shared test.
- The guides of area 1 and area 3 call the event `fields.confirmed`. The code calls it `document.confirmed` (`EVENT_NAMES` in `events.ts`), and ADR 0084 names the audit action `document.confirmed`. `check.completed` has a schema in `checks.ts` but is not in `EVENT_NAMES`.
- A PO prints a part number. Orders and area 3 match on the Business Central item No.
- "AI reads, rules decide, people approve" says no confidence score and no model output may change a pass or a fail.

## Decision

1. **One event name, `document.confirmed`,** published through the outbox (P-15) in the same transaction that moves a document to CONFIRMED. Reopening publishes `document.reopened`. `document.reopened` and `check.completed` are added to `EVENT_NAMES`; `document.confirmed` was already there. The data of the first two is `documentConfirmedDataSchema` and `documentReopenedDataSchema` in `packages/shared/src/document-handoff.ts`; the data of `check.completed` stays `checkCompletedSchema` in `checks.ts`.
2. **The data shape.** `documentId` (uuid), `documentType`, `documentVersion`, `confirmedAt`, `confirmedById`, `orderNo` (null until the document is linked to an order), `currency`, `lines` (`lineIndex`, `partNumber`, `itemNo` or null, `matchStatus`, `quantity`, `unitPrice`, `amount`) and `fields` (`id`, `key`, `finalValue`, `readValue`, `confidence`, `reviewStatus`, `page`, `box`). Quantities and money are decimal strings. Dropped lines are left out.
   - **A packing list (proposed by [ADR 0096](0096-a-model-reads-the-fields-of-a-pi-an-invoice-and-a-packing-list.md)):** its lines would carry no unit price and no amount, and its `currency` would be null, because none is printed. Area 3 would read their absence as "does not apply", never as a pass or a fail. The schema allows this since 27 Dec 2026. Area 3 agreed to it, and area 2 can still change it. A consumer masks amounts with `maskAmount`.
3. **Only `finalValue` is a rule input.** `readValue`, `confidence` and `reviewStatus` travel as evidence, to show and to audit. No confidence score and no model output changes a pass or a fail.
4. **Reopening makes results stale (agreed for area 3).** On `document.reopened`, area 3 is to mark the results computed from that `documentVersion` as stale. The next `document.confirmed` brings the new values.
5. **Who checks what.** A check inside one document (quantity times price, totals, the customer is Spectra) is area 1's, in the documents module, and can only lower confidence. A check across documents is area 3's.
6. **The four exact fields (agreed for area 3).** Item No., quantity, unit price and currency are to be compared as decimals, never with `Number()`, using `compareDecimal` from `packages/shared`. A line with no matched item No. is to fail, and never pass.
7. **Evidence (agreed for area 3).** An evidence reference is to carry the document's uuid and area 1's field id, so the page and the box are found through area 1.
8. **One explanation feature.** One "explain a check difference" feature in area 1's AI gateway serves D-3 (#43) and P-98 (#236). It returns one sentence, labelled as AI. The logs stay the source of truth.
9. **One confidence threshold.** The line lives only in area 1's `confidence.ts` (`packages/shared/src/confidence.ts`). Area 3 keeps none (agreed).
10. **`fieldValue` and `extractedOrderSchema` are deprecated,** not removed, with a pointer to the shapes above.

## Consequences

- **P-55 (#150)** must not round a read price: an order holds prices to 2 decimals today, and the documents module reads them to 4. It keeps the link from the order to the document, and resolves each part number to an item No. as a `MasterMatch`.
- **A-1 (#64) and A-2 (#65)** give the fields of a PI, an invoice and a packing list the PO's key names wherever they mean the same thing, so one rule can read two documents.
- **For area 3, which agreed on 30 Dec 2026, and area 2, which has not answered yet:**
  - wire area 2's `WorkflowCheckReporter` into `checks.module.ts` (it exists; nothing provides `CHECK_REPORTER` yet);
  - read stored orders through area 1's `OrderDirectory`, as well as the samples;
  - compare with `compareDecimal`;
  - add rules for currency and part number, and make the tolerance optional for the four exact fields (`CheckRuleContext` requires one today);
  - give `EvidenceRef` a uuid `documentId` and the field id;
  - mask expected, actual and evidence by role (#291);
  - call area 1's explanation feature instead of writing a second prompt.
- No class implements `CheckRule` yet, and P-91 (#229) and P-98 (#236) depend on D-2 ([#42](https://github.com/xiu2809xiu-rgb/orderpilot/issues/42)), which brings the first. It was closed when this ADR was written, and Iok Teck reopened it on 30 Dec 2026.
- `document.confirmed` was only an audit action until P-15 built the outbox (27 Dec 2026). Nobody handles the event yet.

## Alternatives considered

- **Area 3 reads the document tables directly.** Rejected: it couples the checks to area 1's storage, and a reopen would not reach them.
- **Send only ids and let area 3 fetch.** Rejected: the rules would run on whatever the document holds later, not on what was confirmed.
- **A tolerance on the four fields.** Rejected by ADR 0049 item 6.
- **A second confidence threshold in area 3.** Rejected: two lines drift apart, and rules run on what a person decided, not on how sure the reader was.
- **Each of D-3 and P-98 writes its own explanation prompt.** Rejected: two prompts, two audits, two costs for one sentence.

## Open questions

These were not confirmed in the code or the issues.

- Does "part number must match exactly" (ADR 0049 item 6) mean the printed text, or the matched item No.? This ADR proposes the item No., with the printed text kept as evidence. **Answered for area 3 on 30 Dec 2026:** the item No. A look-alike shows as a possible match, and never passes a check.
- Which price wins when the PO and the catalogue differ? Issue #253 says it is still open with the client. The mock catalogue check compares them exactly, and ADR 0049 item 6 says the PO's price is the agreed price.
- Is every Business Central figure of the web Checks tab masked for a masked role? #457 is closed and #460 is merged, but this was not walked.
- Where does `documentType` come from, while a document has no type column and nothing writes CLASSIFYING? A-1 (#64) plans it. **Answered on 22 Dec 2026** by [ADR 0095](0095-a-model-reads-the-type-of-a-document-before-its-fields.md): a model reads the type, and a person confirms or changes it.

## Note of 24 Dec 2026: P-55 built

[ADR 0099](0099-an-order-from-a-confirmed-po.md) (P-55, #150) makes an order from a confirmed customer PO. A document now knows its order (`orderNo`, null until one is made) and an order records its source document. It resolves each part number to an item No. and matches the customer only on its Business Central number, and it rounds nothing: a price or a quantity the order cannot hold is left empty for a person to state. The matches are used to make the draft and are not published: `document.confirmed` still does not exist beyond its audit row, and its `itemNo` and `matchStatus` wait for P-15 ([#30](https://github.com/xiu2809xiu-rgb/orderpilot/issues/30)). Nothing else in this ADR changed.

## Note of 27 Dec 2026: the two events are published

[ADR 0111](0111-domain-events-leave-through-an-outbox.md) (P-15, [#30](https://github.com/xiu2809xiu-rgb/orderpilot/issues/30)) publishes `document.confirmed` and `document.reopened` through an outbox, in the transaction of the change. Each line's `itemNo` and `matchStatus` are found after the confirm and before anyone sees the event. Two shapes changed:

- **`currency`, `unitPrice` and `amount` can be null** where the type of the document has none, as decision 2 proposed for a packing list. The schema refuses a value the type never has and, once the fields were read, the lack of one it always has. `amount` can also be null on a PO, a PI or an invoice that prints no amount for a line. Null never counts as a pass or a fail.
- **`document.reopened` carries no values:** the document, its type, the version that was reopened, its order, when and by whom. Decision 4 needs nothing else.

Nobody handles either event yet, so areas 2 and 3 can still change both shapes. What this ADR proposes for them is still a proposal. How to write a handler is in [domain-events.md](../architecture/domain-events.md).

## Note of 30 Dec 2026: area 3 agrees

Iok Teck [agreed for area 3](https://github.com/xiu2809xiu-rgb/orderpilot/issues/560#issuecomment-8216865344) on [#560](https://github.com/xiu2809xiu-rgb/orderpilot/issues/560), with no objection to area 1's side. This ADR is therefore no longer a proposal for area 3, and its rules compare the item No. (the first open question above). Iok Teck named four changes to make:

- make `CheckRuleContext.tolerance` optional (no rule uses it yet);
- give `EvidenceRef` a uuid `documentId`, with a location such as `lines.quantity[1]`;
- provide `CHECK_REPORTER` and an `OrderStatusReader` in `checks.module.ts` that reads stored orders through `OrderDirectory`, as well as the samples;
- mark results as stale on `document.reopened`.

The other points for area 3 under Consequences stand as well. None of them is built yet, and area 2 can still change its part.
