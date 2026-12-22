# From a confirmed document to a check

The boundary between area 1 (documents and the AI) and area 3 (checks and the tracker), as it is in the code on 17 Dec 2026. It is for all four owners. The decisions it leads to are in [ADR 0087](../adr/0087-the-handoff-from-a-confirmed-document-to-the-checks.md), which is proposed and not yet agreed.

Each step and row says **built**, **mock** (it runs on planted sample data) or **not built**.

## Who owns what

| Feature                                                    | Owner  | Code                                                                      | State                                                                        | Issue                                                                                                                                      |
| ---------------------------------------------------------- | ------ | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Upload, reading, PO extraction, review and confirm         | Area 1 | `apps/api/src/modules/documents`, ADR 0078 and ADR 0084                   | built, for the four readable types (ADR 0096)                                | A-2 [#65](https://github.com/xiu2809xiu-rgb/orderpilot/issues/65), E-1 [#73](https://github.com/xiu2809xiu-rgb/orderpilot/issues/73)       |
| The 0.9 confidence line                                    | Area 1 | `packages/shared/src/confidence.ts` (`CONFIDENCE_HIGH`)                   | built                                                                        | ADR 0078                                                                                                                                   |
| Document type                                              | Area 1 | `documents/domain/document-lifecycle.ts` (nothing writes CLASSIFYING)     | built (ADR 0095)                                                             | A-1 [#64](https://github.com/xiu2809xiu-rgb/orderpilot/issues/64)                                                                          |
| Fields of a PI, an invoice and a packing list              | Area 1 | `documents/domain/extraction/*-prompt.ts`                                 | built (ADR 0096)                                                             | A-2 #65                                                                                                                                    |
| Checks inside one PO (quantity times price, totals)        | Area 1 | `documents/domain/extraction/cross-checks.ts`, `review/decided-checks.ts` | built                                                                        | ADR 0078                                                                                                                                   |
| An order from a confirmed PO, with item and customer match | Area 1 | none                                                                      | not built                                                                    | P-55 [#150](https://github.com/xiu2809xiu-rgb/orderpilot/issues/150), P-88 [#226](https://github.com/xiu2809xiu-rgb/orderpilot/issues/226) |
| Event bus and outbox                                       | Area 1 | `packages/shared/src/events.ts` (names and wrapper only)                  | not built                                                                    | P-15 [#30](https://github.com/xiu2809xiu-rgb/orderpilot/issues/30)                                                                         |
| Cross-document rules, the engine, tolerances               | Area 3 | `modules/checks/domain/check-rule.ts` (interface), `mock-samples.ts`      | mock; no class implements `CheckRule`                                        | D-2 [#42](https://github.com/xiu2809xiu-rgb/orderpilot/issues/42), closed                                                                  |
| Exceptions flow and the AI explanation of one              | Area 3 | `modules/checks/exceptions.service.ts` (lists only)                       | mock                                                                         | D-3 [#43](https://github.com/xiu2809xiu-rgb/orderpilot/issues/43)                                                                          |
| The tracker                                                | Area 3 | `modules/checks/tracker.service.ts`                                       | mock, on sample orders                                                       | [#253](https://github.com/xiu2809xiu-rgb/orderpilot/issues/253)                                                                            |
| What a failed check blocks                                 | Area 2 | `modules/workflows/workflow-check-reporter.ts`                            | built, called by nothing                                                     |                                                                                                                                            |
| The compare screen                                         | Area 1 | none                                                                      | not built                                                                    | P-91 [#229](https://github.com/xiu2809xiu-rgb/orderpilot/issues/229)                                                                       |
| Spark                                                      | Area 1 | `modules/spark/tools`: `check_stock`, `find_orders`, `get_order`, +2      | built (documents in #586); none for checks or exceptions                     | ADR 0060 (proposed); P-98 [#236](https://github.com/xiu2809xiu-rgb/orderpilot/issues/236) plans one                                        |
| Price masking                                              | Area 4 | `modules/governance`                                                      | built on orders; the tracker and exceptions still return prices in the clear | [#291](https://github.com/xiu2809xiu-rgb/orderpilot/issues/291)                                                                            |

## From upload to exception

1. **Upload, then read the text or the pictures.** Built.
2. **Decide the document type.** Built (ADR 0095). A model reads the type, and a person confirms or changes it.
3. **Extract the fields with a confidence.** Built for a customer PO, a PI, an invoice and a packing list (ADR 0096): a clear PO draft at once, the other three once a person decides their type. An AWB, a bill of lading and OTHER have no fields.
4. **A person confirms or corrects each field.** Built. The document becomes CONFIRMED, and each field holds a `finalValue`.
5. **Publish `document.confirmed`.** Not built. Today it is only an audit action (`document-review-auditor.ts`). A comment in `document-sweep.service.ts` says there is no outbox until P-15.
6. **Match part numbers and the customer to Business Central numbers, and make the order.** Not built (P-55, P-88). A document has no order id, and an order has no link to a document.
7. **Run the rules on the order.** Mock. The results come from planted scenarios in `mock-samples.ts`.
8. **Open an exception.** Not built. The exceptions service only lists.
9. **Report `check.completed` to area 2.** Area 2's reporter is built. Nothing provides `CHECK_REPORTER` in `checks.module.ts`, so nothing calls it.
10. **Explain the difference with AI.** Not built. The gateway has no such feature.
11. **Show both values side by side.** Not built (P-91).

## Shared structures, and where they differ

| What          | Area 1                                                                                                            | Area 3 and the order contract                                                                                                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Document type | only the kind of file                                                                                             | `DOCUMENT_TYPES` in `packages/shared/src/order.ts`                                                                                                                                           |
| Field names   | `poNumber`, `customerNumber`, `currency`, `lines.partNumber`, `lines.quantity`, `lines.unitPrice`, `lines.amount` | order: `externalDocumentNo`, `sellToCustomerNo`, `currencyCode`, `no`, `quantity`, `unitPrice`, `lineAmount`; check lines: `fromItemNo`, `fromQuantity`, `fromPrice`, no currency            |
| Field id      | `lines.quantity[1]`, lines counted from 0                                                                         | `EvidenceRef.location` is free text: the schema's example is "line 2: quantity", and the mock writes "item <no>: quantity"                                                                   |
| Document id   | a uuid                                                                                                            | `EvidenceRef.documentId` takes any string; the mock writes `SO-0001-customer-po`                                                                                                             |
| Part number   | printed on the PO                                                                                                 | the Business Central item No.; nothing maps one to the other yet (`masterMatchSchema` fits)                                                                                                  |
| Decimals      | reads money to 4 decimals, quantities as whole numbers, compares exactly                                          | an entered order keeps prices to 2 decimals; the mock compares with `Number()`                                                                                                               |
| "Confirmed"   | document status CONFIRMED, and PENDING, CONFIRMED or CORRECTED per field                                          | a lower-case `extracted`, `confirmed`, `corrected` that nothing uses; the synthetic data's to-confirm, confirmed, expected, which the tracker filter reads; area 2's step "fields-confirmed" |
| Confidence    | one line, in `confidence.ts`                                                                                      | no check reads it, and none should                                                                                                                                                           |
| Orders        | stored orders are numbered like `SO-YYYYMMDD-NNNN`                                                                | the tracker reads sample orders such as `SO-0001`; an order entered in OrderPilot does not reach the checks                                                                                  |

## Overlaps

- **Totals.** Area 1 checks the totals of one PO. Area 3's guide lists totals among its future rules. Proposed split: inside one document is area 1, across documents is area 3.
- **The AI explanation of a difference.** D-3 (#43) and P-98 (#236) both claim it.
- **Whether stock covers an order.** Judged in `orders/domain/shortage-calculator.ts`, in area 2's state machine, and in the mock live-inventory card.
- **The side-by-side view.** D-4's criterion and P-91 both claim it. #253 asks to move it to P-91.
- **Event names.** The guides of area 1 and area 3 said `fields.confirmed`, and area 2's guide said it too. The event in `events.ts` is `document.confirmed`, and ADR 0084 names the audit action.

## The decisions

[ADR 0087](../adr/0087-the-handoff-from-a-confirmed-document-to-the-checks.md) proposes the handoff, and its open questions are not settled here.
