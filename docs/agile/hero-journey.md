# Hero journey

The story the demo tells, and the four end-to-end tests that prove it. Each area presents the part it built, because each member is marked on their own work.

Part of this runs today, on the synthetic data. Steps 3 to 6, 8 and 9 below have working screens, and step 7's mismatch is shown from seeded data, but the rule that finds it is not built (D-1 left it as `it.todo`). Steps 1 and 2 wait for P-18 and the AI extraction. Step 3 works today from mock Business Central data inside the API; P-19 and P-20 bring the separate mock service and the connector. Each step names the story that brings it. The end-to-end tests run in Playwright with axe: E2E #3 is built in part (`apps/e2e/tests/governance.spec.ts`: the direct call and its audit row; self-approval is tested in the API only, and masked bank details in `session-boundary.spec.ts`), so is E2E #4 (`apps/e2e/tests/vendor-bank-details.spec.ts`: its step 2), and E2E #1 and #2 are not.

## The story

A synthetic customer in Colombo emails a PO for three lines of IT peripherals. Today, Support would re-type it into Microsoft Dynamics 365 Business Central, check stock by hand, chase the approver for an SPR, compare the packing list by eye and answer "where is my order?" by asking around.

With OrderPilot, the PO is read once. A person confirms the two fields the AI is unsure of. Stock is checked in mock Business Central, one line is short, and an SPR is raised with a button and approved within the approver's limit. A task left waiting gets a reminder. When the packing list arrives with the wrong quantity on one line, OrderPilot flags it before anything ships. The tracker shows the order's status, who holds it, its history and the exception, and every action is in the audit trail.

All data in the demo is synthetic and labelled "Synthetic demo data". Mock Business Central and the mock AI provider are labelled "Mock" and "Mock AI".

## E2E #1: the sales pilot

The Must list, for the Week 4 prototype and the Week 5 proposal. It grows as each Should item lands.

| Step | Who             | What happens                                                                                  | What it shows                                                      | Area | Built in                     |
| ---- | --------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---- | ---------------------------- |
| 1    | Support         | Uploads the customer's PO. OrderPilot classifies it as a PO and extracts its fields           | AI reads, with a confidence score and a source link for each field | 1    | P-17, P-18, area 1's stories |
| 2    | Support         | Confirms two low-confidence fields, marked "Requires approval"                                | A person confirms what the AI is unsure of                         | 1    | Area 1's review screen       |
| 3    | Support         | Sees stock for each line from mock Business Central. One line is short                        | Data matched on Business Central numbers, never names              | 1    | P-19, P-20                   |
| 4    | Product Manager | Raises an SPR with a button, pre-filled from the shortfall                                    | The system suggests; a person raises                               | 2    | C-1, C-2                     |
| 5    | Approver        | Approves the SPR within their limit, with a comment. The approval is logged                   | Rules decide who may approve; people approve                       | 2, 4 | C-3, F-3                     |
| 6    | Support         | A task left waiting past its deadline gets a reminder                                         | Nobody has to chase                                                | 2    | C-4                          |
| 7    | Warehouse       | The packing list arrives with a different quantity on one line. It is flagged as an exception | Documents checked against each other by fixed rules                | 3    | D-1, D-2, D-3                |
| 8    | Management      | Opens the tracker: the order's status, owner, history and the exception, with overdue flags   | One view of every order                                            | 3    | D-1, D-4                     |
| 9    | Auditor         | Opens the audit trail for the order: every action, who did it and when, with the chain intact | Every decision is audited and tamper-evident                       | 4    | P-9, F-2                     |

The briefing of 5 Nov changes step 4: Spectra raises an SPR (a Stock Purchase Requisition) from stock on hand and the last three months' run rate, not from an order's shortfall, and a short order is held while the customer revises the PO. The steps above stay as they are for `v0.1-proposal`. With P-61 the SPR's pre-fill moves from the shortfall to stock on hand and the run rate, and P-90 records the switch in this table after the tag.

As the Should items land, the journey adds: the payment gate (packing waits for Finance), the PI draft, full matching, the AWB/BL and permit follow-ups, and email intake with an update drafted by AI and sent by a person.

## E2E #2: AI layout mapping

1. Support uploads a PO in a layout OrderPilot has not seen.
2. The AI proposes a mapping of the layout's fields.
3. A person reviews and approves the mapping.
4. The next PO in that layout is read with the approved mapping, with no code change.

Area 1. Built in area 1's layout-mapping story, after P-17 and P-18.

## E2E #3: refusals

1. A role without the right calls the approval endpoint directly, bypassing the UI. The server refuses it.
2. A requester tries to approve their own SPR. Segregation of duties refuses it.
3. A role outside Finance opens a vendor's bank details and sees them masked, with the reason.
4. Each refusal and each masked view is in the audit trail.

Area 4, on area 1's permissions guard. Built in P-10, F-1, F-3 and F-4.

## E2E #4: the purchase flow

1. An approved SPR becomes a vendor PO draft, which a person approves.
2. The vendor's PI carries bank details that do not match the Vendor Bank Account on record, so the payment stops until Finance and a second approver release the hold.
3. The goods arrive, and the receipt is compared with the invoice, packing list and AWB/BL.
4. The payment-due reminder fires.

Step 2 runs today (#633). Two of the [demo documents](../../apps/web/public/demo-documents/README.md) are one proforma invoice of a vendor, with the account on record and with another. Confirming the second one holds the vendor's payments. No page shows the hold to Finance or to the second approver yet, so the test takes their steps through the API.

Areas 2, 3 and 4, on area 1's documents. The purchase flow starts thin beside the sales flow (A-20) and is deepened in Weeks 8 to 12: F-5 brings the bank-detail hold, and the rest comes from the owners' purchase-flow stories.

## Presenter slots

For the Week 5 proposal demo. Each presenter shows their own area's code and explains one decision in it. The times are a first plan, about 10 minutes in all, and T-5 fixes them.

| Slot | Presenter | Area                                 | Shows                                                                                  | Time    |
| ---- | --------- | ------------------------------------ | -------------------------------------------------------------------------------------- | ------- |
| 1    | Richie    | 1. Document AI and integration       | The problem, then steps 1 to 3: upload, extraction, the two confirmed fields and stock | 3 min   |
| 2    | Azri      | 2. Order workflows and approvals     | Steps 4 to 6: the SPR raised and approved, and the reminder                            | 2.5 min |
| 3    | Iok Teck  | 3. Checks, tracker and insights      | Steps 7 and 8: the mismatch, the exceptions queue and the tracker                      | 2.5 min |
| 4    | Angelyn   | 4. Controls, security and monitoring | Step 9 and E2E #3: a refused direct call, masking and the audit trail                  | 2 min   |

If a step is not ready by the demo, its presenter says so and shows its screens on the synthetic data, labelled as planned. A demo never pretends.
