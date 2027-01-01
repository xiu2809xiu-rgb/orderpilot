# Hero journey

The story the demo tells, and the four end-to-end tests that prove it. Each area presents the part it built, because each member is marked on their own work.

E2E #1 runs in CI on every pull request that changes the app (`apps/e2e/tests/sales-pilot.spec.ts`), on synthetic data, with the Mock AI, mock Business Central and a test inbox. It makes one order from a customer's PO and takes it through steps 1 to 5, 8 and 9 below. Steps 6 and 7, and the exception and the overdue flag of step 8, stand on sample orders: a new order is reminded of only after hours and is not late yet, and the rules that find a mismatch are not built (D-2, [#42](https://github.com/xiu2809xiu-rgb/orderpilot/issues/42)). OrderPilot does not make the PI itself yet (P-70), so Support marks it as sent. Each step names the story that brings it.

The end-to-end tests run in Playwright with axe. E2E #2 is not built. E2E #3 is built in part (`apps/e2e/tests/governance.spec.ts`: the direct call and its audit row; self-approval is tested in the API only, and masked bank details in `session-boundary.spec.ts`), and so is E2E #4 (`apps/e2e/tests/vendor-bank-details.spec.ts`: its step 2).

## The story

A synthetic customer in Colombo emails a PO for three lines of IT peripherals. Today, Support would re-type it into Microsoft Dynamics 365 Business Central, check stock by hand, write to the customer when there is not enough, compare the packing list by eye and answer "where is my order?" by asking around.

With OrderPilot, the PO is read once. A person confirms the two fields the AI is unsure of and makes the order from it. Stock is checked in mock Business Central, there is less than the customer ordered, and the order is held. Support asks the customer for a revised PO in a message whose quantities are already filled in. The revised PO joins the same order as PO version 2, the stock covers it, and the PI goes out. A task left waiting gets a reminder. When the packing list arrives with the wrong quantity on one line, OrderPilot flags it before anything ships. The tracker shows the order's status, who holds it, its history and the exception, and every action is in the audit trail.

All data in the demo is synthetic and labelled "Synthetic demo data". Mock Business Central and the mock AI provider are labelled "Mock" and "Mock AI".

## E2E #1: the sales pilot

The Must list, for the Week 4 prototype and the Week 5 proposal. It grows as each Should item lands.

| Step | Who             | What happens                                                                                  | What it shows                                                      | Area | Built in                     |
| ---- | --------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---- | ---------------------------- |
| 1    | Support         | Uploads the customer's PO. OrderPilot classifies it as a PO and extracts its fields           | AI reads, with a confidence score and a source link for each field | 1    | P-17, P-18, area 1's stories |
| 2    | Support         | Decides the two fields the AI is unsure of, makes the order from the PO and submits it        | A person confirms what the AI is unsure of                         | 1    | P-18, P-55, P-114            |
| 3    | Product Manager | Sees each line's stock from mock Business Central and says it is short: the order is held     | Data matched on Business Central numbers, never names              | 1, 2 | P-19, P-20, area 2's hold    |
| 4    | Support         | Asks the customer for a revised PO. The message lists what was ordered and what there is      | Rules count, the AI words it, a person sends it                    | 1, 2 | P-87, P-90                   |
| 5    | Support         | Enters the revised PO as PO version 2. The stock covers it now, and the PI is marked as sent  | One order keeps every PO version, and nothing ships in part        | 1, 2 | P-89, P-90, C-2              |
| 6    | Support         | A task left waiting past its deadline gets a reminder                                         | Nobody has to chase                                                | 2    | C-4                          |
| 7    | Warehouse       | The packing list arrives with a different quantity on one line. It is flagged as an exception | Documents checked against each other by fixed rules                | 3    | D-1, D-2, D-3                |
| 8    | Approver        | Opens the tracker: the order's status, owner, history and the exception, with overdue flags   | One view of every order                                            | 3    | D-1, D-4                     |
| 9    | System admin    | Opens the audit trail for the order: every action, who did it and when, with the chain intact | Every decision is audited and tamper-evident                       | 4    | P-9, F-2                     |

Steps 4 and 5 changed on 1 Jan 2027 (P-90, [#228](https://github.com/xiu2809xiu-rgb/orderpilot/issues/228)). For `v0.1-proposal` they were an SPR raised from the short line and its approval, and the tag keeps that text. At the briefing of 5 Nov Spectra told us that it raises an SPR (a Stock Purchase Requisition) from stock on hand and the last three months' run rate, never from one order's shortfall, and that it holds a short order while the customer revises the PO ([ADR 0049](../adr/0049-the-spr-process-the-client-described.md)). An SPR raised from stock, and decided by one of the three approvers, joins the journey with P-100. Steps 8 and 9 were Management's and the Auditor's, two roles that are being retired ([ADR 0058](../adr/0058-seven-roles-six-teams-and-an-administrator.md)).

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

For the Week 5 proposal demo, with steps 4 and 5 as they stood then. The team agrees the slots of the technical review itself. Each presenter shows their own area's code and explains one decision in it. The times are a first plan, about 10 minutes in all, and T-5 fixes them.

| Slot | Presenter | Area                                 | Shows                                                                                  | Time    |
| ---- | --------- | ------------------------------------ | -------------------------------------------------------------------------------------- | ------- |
| 1    | Richie    | 1. Document AI and integration       | The problem, then steps 1 to 3: upload, extraction, the two confirmed fields and stock | 3 min   |
| 2    | Azri      | 2. Order workflows and approvals     | Steps 4 to 6: the SPR raised and approved, and the reminder                            | 2.5 min |
| 3    | Iok Teck  | 3. Checks, tracker and insights      | Steps 7 and 8: the mismatch, the exceptions queue and the tracker                      | 2.5 min |
| 4    | Angelyn   | 4. Controls, security and monitoring | Step 9 and E2E #3: a refused direct call, masking and the audit trail                  | 2 min   |

If a step is not ready by the demo, its presenter says so and shows its screens on the synthetic data, labelled as planned. A demo never pretends.
