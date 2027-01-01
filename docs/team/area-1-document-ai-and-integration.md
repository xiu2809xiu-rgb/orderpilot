# Area 1: Document AI and integration

**Owner:** Richie. **Backup:** Angelyn. **Capabilities:** A, B and E, plus the platform. Paths and reviewers are in [module ownership](module-ownership.md#area-1-document-ai-and-integration-richie).

## Goal

Read each document once, and pass its data on to every team and system that uses it. Area 1 owns the whole AI pipeline (intake, classification, extraction, confidence and its thresholds, and the review screen), layout mapping, the order's data and its documents with their provenance, master data, the Microsoft Dynamics 365 Business Central connector, and the platform the other areas build on, including the 3D scene.

### User stories

- As **Support**, I upload a PO or forward it by email, and OrderPilot tells me what type it is and reads its fields.
- As **Support**, I confirm only the fields the AI is unsure of, each marked "Requires approval" and linked to where it was found in the document.
- As **Support**, a PO in a new layout is mapped by the AI and approved by me, and the next one in that layout needs no help.
- As **Support**, I see each line's stock from Business Central, matched on the item No.
- As **Support**, the same PO sent twice is caught as a duplicate.
- As **Support**, once I have confirmed a PO, I make the order from it: the form is filled in, I choose the customer and any item the system could not match, and I save.
- As a **teammate**, I build my area on a platform that already signs people in, checks permissions, queues jobs, publishes events and renders documents.

## Contracts

How area 1 meets the others ([How the areas connect](../../CLAUDE.md#how-the-areas-connect)). The event names below are proposals: P-7 drafts the order and event contract, and the team agrees it in Week 3, with every owner reviewing it.

| With   | Area 1 gives                                                                                                                                                             | Area 1 takes                                                                  |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Area 2 | The order's data and its documents (`order.created`, `document.confirmed`); stock levels; the template engine for PIs, invoices and packing lists; AI drafts of messages | Requests for generated documents and drafts                                   |
| Area 3 | Documents with every field's value, confidence and source (`document.extracted`, `document.confirmed`); master data and prices; AI explanations of exceptions            | Requests for explanations                                                     |
| Area 4 | AI usage records; the permissions guard, which calls area 4's policy; the audit writer; vendor PIs' bank details for the bank-detail check                               | The policy's decisions; which data may go to which AI provider; masking rules |

- **The handoff from a confirmed document to the checks** is in [ADR 0087](../adr/0087-the-handoff-from-a-confirmed-document-to-the-checks.md). Area 3 agreed to it on 30 Dec 2026.
- **The AI pipeline stays whole in area 1:** classification, extraction, the thresholds that decide when a person must check a field (and the fields a person always checks), and the review screen.
- **Area 1 owns the order's data, never its status,** which lives only in area 2's state machine.
- **Match on Business Central numbers,** never on names. A look-alike name is shown as a possible match only.
- **Business Central stays the system of record.** OrderPilot reads it, and any write-back needs a preview and an approval, against the mock only until Spectra agrees.
- **Shared code changes in small pull requests,** with the affected owners reviewing ([module ownership](module-ownership.md#shared-files-and-who-reviews-them)).

## Recommended design

- **A gateway over AI providers** (`LlmGateway`): mock by default, OpenAI-compatible by configuration, Bedrock optional. Structured output is validated with zod and retried. Documents are data: the model only returns fields, and nothing it returns triggers an action.
- **A pipeline of steps** on queues: store, sniff the type, extract text and page images, classify, extract with the layout's mapping, score confidence, and wait for a person where needed. Each step is idempotent and keyed by the document's content hash.
- **An adapter and a factory for connectors** (`SystemConnector`): one interface over named record kinds, one adapter per system, credentials only from the environment, a health probe and retries with backoff.
- **Provenance on every field:** value, confidence, source page and position, model, and who confirmed it.
- **Repositories** are the only place Prisma is called, in every module.

The intake sequence:

```mermaid
sequenceDiagram
  actor S as Support
  participant I as Intake
  participant Q as Queue
  participant G as LlmGateway
  participant N as Business Central connector
  S->>I: Upload the PO
  I->>I: Check type and size, hash, store
  I->>Q: Job: read the document
  Q->>G: Classify, then extract with the layout's mapping
  G-->>Q: Fields, each with confidence and source
  Q-->>S: Two fields marked "Requires approval"
  S->>I: Confirm them
  I->>N: Stock for each item No.
  I-->>I: document.confirmed, order.created
```

## What the base gives you

All planned. Area 1's core is part of the base itself, so these stories are Richie's to build (001, section 6), and each fills this section in as it lands:

- **The way of working:** the ground rules (P-1, merged), GitHub as code (P-2), these docs (P-3, P-4), the tooling (P-5) and CI with the security scans (P-6).
- **The app:** shared contracts (P-7), the API shell (P-8), the database, queues, storage and audit writer (P-9), sign-in and sessions (P-10), the web shell (P-11), common components (P-12), Docker images (P-13), the end-to-end smoke test (P-14), domain events through an outbox, live updates of every open page and the worker that runs the background jobs (P-15) and diagrams as code (P-16).
- **Area 1's core:** the AI gateway with usage tracking and the destination check (P-17), document intake and storage (P-18), mock Business Central and synthetic master data (P-19), the connector framework and the Business Central adapter (P-20), and synthetic documents with planted mistakes and ground truth (P-21).
- **Built and merged for P-17 (pull request #343, 22 Nov):** the Vercel AI SDK under `LlmGateway`, with the gateway keeping cost tracking and the data-to-AI policy, and `pnpm ai:key` for the key ([ADR 0059](../adr/0059-the-ai-gateway-and-the-person-in-the-loop.md)).
- **Spark (P-95, `apps/api/src/modules/spark`):** the in-app assistant asks the model through `LlmGateway`. Its tools (`check_stock`, `find_orders`, `get_order`, `search_help`, which searches the help guide of [ADR 0127](../adr/0127-the-help-guide-is-data-that-spark-and-settings-share.md), and for a role that may upload `find_documents` and `get_document`, which read only the person's own synthetic uploads, ADR 0092) are read-only, each is checked against the permission matrix for the person asking, and each runs as that person, so a role that may not read orders gets nothing from the tools for stock and orders. Spark has no tool that writes, so a request to approve or change something, from a question or from text a tool returned, is refused and audited. Its tests are in `apps/api/test/http/spark-tools.test.ts`, `apps/api/test/http/spark-requests.test.ts`, `apps/api/test/http/spark-documents.test.ts` and `apps/api/test/http/spark-help.test.ts`. Before a real AI answers on the live site, Spark has to pass the 31 questions of [this page](../ai/spark-questions.md): CI asks them of the Mock AI, and `pnpm eval:spark` asks a real one, only with Richie's yes ([ADR 0128](../adr/0128-spark-passes-its-test-questions-before-a-real-ai-goes-live.md)). After a change to Spark's instructions or to its model it has to pass again before that goes live.
- **An order from a confirmed PO (P-55, `apps/api/src/modules/orders`, [ADR 0099](../adr/0099-an-order-from-a-confirmed-po.md)):** after Support confirms a customer PO on the Upload screen, **Create order** opens the order form pre-filled from the confirmed values, with a panel "From the PO". The customer matches only when the PO prints its Business Central number, so for a synthetic PO Support picks the customer from the possible matches and picks any item that did not match. A price or quantity the order cannot hold stays empty for Support to type. Support ticks that the warnings were checked, if there are any, and saves. The draft's footer says "Made from" the file, and the document names its order and cannot be reopened until the draft is voided. Support also attaches a file to a saved draft from the footer's **Attach a file** button (#656): the file goes through the upload route, is linked to the order, and is listed with its state; only its uploader sees its name. Not built: a new customer from the panel (P-88, #226), removing an attachment, and linking a re-sent PO (#657).
- **The SPR list (P-60, its first part, `apps/api/src/modules/sprs` and `apps/web/src/features/sprs`, [ADR 0135](../adr/0135-one-list-says-where-each-spr-stands.md)):** `SprDirectory` is the one place that hands on SPRs: to the list, to the approver's number in the menu and to an item's page. `SprStandings` asks area 2's workflow where each one stands. An SPR of the new kind, with a record of its own, will be asked about there too, and nowhere else. All 46 are samples today. The page of one SPR and what is decided on it stay in area 2. Not built yet: the drafts on the server, and the form (P-61).
- **Asking for a revised PO (P-90, first of two parts, `apps/api/src/modules/drafts`, [ADR 0104](../adr/0104-drafts-that-a-person-sends.md), decisions 43 to 50):** when the product manager finds the stock short, Support's task opens a message to the customer that lists each short item with what was ordered and what we can supply. Rules write those lines and a model may only copy them. Sending it finishes the task, and the order says that it waits. Entering the revised PO from the held order is the second part. Until then Support enters it as a new order with the same PO number, which the app offers to add as the next PO version.
- **Prompt-injection tests (E-3, built, [ADR 0100](../adr/0100-prompt-injection-tests-with-a-model-that-obeys.md)):** three stand-in-model suites in `apps/api/test/http` and a sixth gate in `pnpm eval`, which reuses the accuracy harness of E-2 (`apps/api/eval`, `tools/ai-eval`, [ADR 0093](../adr/0093-extraction-accuracy-harness-with-promptfoo-and-the-app.md); built, with no real-model figure yet).
- **How long an item's stock lasts (P-61, its first part, [ADR 0138](../adr/0138-how-long-an-items-stock-lasts-is-worked-out-in-one-place.md)):** the run rate is what was sold in the last three full months, divided by three, and the months of cover are the stock on hand divided by that. Goods on order are not in it, and what open orders need is not taken off. An item's page says how much is on order, and when open orders need all that is on hand. The two sums are in `packages/shared/src/stock-cover.ts`, and `StockCoverLookup.coverOf(itemNos)` in `apps/api/src/modules/master-data` answers them for any items, with the reason where nobody can say. When the sales cannot be read each item says so, and only a list narrowed by the months fails. `MasterDataModule` exports it, so area 2 can ask it for the basis of an SPR (#251). The list of items and an item's page ask it today. The sales are the history of the sample data: an order entered in OrderPilot does not add to them. Not built yet: the form that raises an SPR from an item.
- **Planned work in area 1's stories:** React-PDF and ExcelJS for the template engine (B-3). Each comes with an ADR, a pinned version and a traceability row.
- **Generated hooks and mocks (planned: P-26):** orval generates typed TanStack Query hooks and MSW mocks from the API's OpenAPI spec, through the web app's `ApiClient`, and every area base uses them. CI fails when the generated code is out of date.
- **Later:** the design system with the Pro kits (P-22), the 3D order constellation (P-23), cloud deployment (P-24) and the slides (P-25).

## What's yours to build

Area 1's own stories, after the base (001, section 10), under epics A, B and E:

- **The AI pipeline:** classification; extraction with confidence and provenance; the review screen with source highlighting; the accuracy harness, with a 95% target and a comparison of models; learning from corrections, one layout at a time; layout mapping proposed by AI and approved by a person (E2E #2); prompt-injection tests; and email intake through a mock mailbox with signed webhooks.
- **Orders and Business Central:** duplicate-PO protection (Sell-to Customer No. plus External Document No., and the content hash); a Business Central-ready import file; and the template engine for PIs, invoices, packing lists and Excel, used by areas 2 and 3.
- **Could:** QR codes on generated documents and carton labels for the warehouse to scan; passkeys to confirm risky approvals, with area 4's policy deciding when; a first-run tour for each role; and an "Ask OrderPilot" help panel that answers from our docs, labelled as AI ([domain notes](../research/domain-notes.md)).

## At the Week 7 interview

Be ready to explain, in your own code:

- how a document moves from upload to confirmed fields, and where a person steps in;
- how confidence is scored, how the thresholds are set, and which fields always need a person;
- how the gateway keeps a model's output from ever triggering an action;
- how prompt injection is defended against, and how the tests prove it;
- how the connector framework lets the mock be swapped for the real Business Central;
- how accuracy is measured against the ground truth;
- how the platform pieces the other areas use are kept stable.

## Risks

| Risk                                                 | What to do                                                                                                        |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Extraction accuracy falls short of 95%               | Measure per field and layout; tune mappings and thresholds; compare models                                        |
| Spectra's Business Central differs from the standard | Keep Business Central behind the connector; update [the data formats](../data-formats.md) from samples            |
| A client document reaches a third-party AI           | The mock is the default; area 4's destination check; samples only on the throwaway stack                          |
| The base is late and teammates wait                  | Phase A of [prompt 002](../ai/prompts/002-finish-the-base-by-sunday.md): everything a teammate needs merges first |
| The platform changes under the other areas           | Small shared pull requests, reviewed by the owners they affect                                                    |

## Module requirements

| Requirement           | How area 1 covers it                                                                            |
| --------------------- | ----------------------------------------------------------------------------------------------- |
| M1 Design thinking    | Support's re-typing pain (HMW-1, HMW-2), and the problem statement and research                 |
| M2 GRS by design      | A person confirms AI output; the destination check; synthetic data; prompt-injection defence    |
| M3 AI-assisted coding | The AI gateway and usage tracking, and the AI usage log and prompts for the base                |
| M4 Best practices     | The platform's security, tests at every level, validation at boundaries and performance budgets |
| M5 Team Git workflow  | GitHub as code, the board, the ruleset and the pull request template                            |
| M6 Deploy and monitor | Docker, the cloud deployment and the AI usage records                                           |
