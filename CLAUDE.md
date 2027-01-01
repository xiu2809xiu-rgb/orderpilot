# OrderPilot

This repository holds **OrderPilot**, our product for Problem Statement #11, Spectra Innovations, in the IT2134 IT Innovation Project (SCCCI x NYP AI Innovation Challenge, AY2026 Semester 2).

This file and [`AGENTS.md`](AGENTS.md) are the source of truth. This file holds the product brief, the stack, the standards and the rules for every story. `AGENTS.md` holds the rules for every teammate's AI tool. [Prompt 001](docs/ai/prompts/001-build-the-base.md) is the brief they were written from, and it still lists the stories of the base.

- **A fresh start for #11 only.** Our lecturer asked for a clean repository. Nothing from any other problem statement appears here: no code, names, fields, strings, comments, data, documents, decisions, prompts, logs, screenshots or history. [ADR 0002](docs/adr/0002-a-clean-repository-for-ps11.md) records the decision.
- **Richie, the team lead, builds the base for every area.** When it is done, each owner takes over their own area and the team works sprint by sprint, by tasks.
- **Every piece is merged the normal way:** one story, one issue, one branch, one pull request, green checks.
- **Kiro is only the IDE.** Don't use Kiro specs, steering or hooks.
- **Spectra's documents never go into Git.** Its logo is the one exception: Spectra gave it to us to use ([ADR 0083](docs/adr/0083-the-repository-is-public-again.md), decision 7).
- **Richie's ERP notes.** Richie studied a third-party ERP and may add domain notes in his own words under [`docs/research/`](docs/research/README.md). Use them for realism: document types, fields, numbering and statuses. Never ask for, open, commit or send to an AI service any screenshot or data from that ERP.

**Status words.** "Today" means it is in the repository now. "Planned" names the story that brings it. Until that story merges the thing does not exist, so never describe it as if it did.

## 1. The product

The brief every story serves.

### The client

Spectra Innovations is a Singapore distributor, and master distributor for appointed brands, of IT products and computer peripherals. Its customers are in South Asia (India, Sri Lanka, Bangladesh, Pakistan, Nepal, the Maldives), the Middle East (the UAE), and South-East Asia (Vietnam, Indonesia, Malaysia, Singapore). Prices are agreed one customer at a time, before the PO, and payment terms vary: some customers pay before their goods ship and some pay on credit terms. Its ERP is Microsoft Dynamics 365 Business Central.

### The problem

Six groups handle every order by hand: Product Managers, the management approvers, Support, Warehouse, Finance and Logistics. Staff re-type data from POs, proforma invoices (PIs), invoices, packing lists and AWB/BL into Business Central, and spend their time chasing approvals, payments and shipping papers.

### The two flows

The two flows are linked by stock. Spectra sells only what it has, and the Product Manager buys to keep stock covered. The link is the SPR (Stock Purchase Requisition), raised from stock on hand and the last three months' run rate, never from one order's shortfall, which may only show as a hint beside the item (assumed, A-52). Today the code still raises an SPR from an order, and P-61 changes that. A line marked "assumed" is [our assumption](docs/assumptions.md#until-the-next-client-meeting) until the next client meeting.

- **Sales:**
  1. The customer's PO arrives.
  2. Stock is checked. When the PO asks for more than is available, the order is held and the customer is asked to revise the PO to the available quantity. No SPR is raised for it.
  3. Support generates a PI, and the bank details go with it as a file of their own (assumed, A-68).
  4. The customer pays.
  5. The warehouse packs.
  6. The invoice and packing list are made.
  7. The goods go to the forwarder.
  8. The customer gets the shipping details.
  9. The AWB/BL and import permit are followed up.
- **Purchase:**
  1. A Product Manager raises an SPR from stock on hand and the last three months' run rate. At Spectra the Product Manager and the purchase manager are the same person.
  2. A coordinator, a Support user, routes it to the group of three management approvers. Any one of them decides, so there is no substitute. If no one has decided after 24 hours, the whole group gets a reminder.
  3. After approval the coordinator hands the SPR back, and the Product Manager or Support places the vendor PO, by permission (assumed, A-51). Some vendors make Spectra enter POs in the vendor's own portal, and then OrderPilot records that portal's reference.
  4. The vendor's PI arrives. Bank details are checked wherever they arrive, on the PI, on the invoice or in an email, before any payment (assumed, A-50).
  5. A forwarder is arranged.
  6. The warehouse checks the goods against the invoice, packing list and AWB/BL.
  7. The goods are received into Business Central.
  8. The customer is told.
  9. Finance pays the vendor on the due date.

Steps 1 to 3 describe the process Spectra told us. Today the workflow has one approver and a substitute, and its SPR is raised from an order. Areas 2 and 4 change that, and [ADR 0049](docs/adr/0049-the-spr-process-the-client-described.md) records the facts and the open conflicts.

### What we build

OrderPilot is an AI-assisted order-automation layer **beside** Business Central, never instead of it. Its tagline is **"AI reads, rules decide, people approve."**

- **Users:** Spectra's staff only, in one web app behind a login. Each role sees its own tasks.
- **Devices:** desktop first and responsive. The warehouse screens also work on a tablet, with touch targets of 44 px or more.
- **Not a shop:** customers and vendors never log in. They keep emailing documents, and staff send them the updates OrderPilot drafts.

### Roles

| Role              | Access                                                                                                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SYSTEM_ADMIN`    | Configures the platform; never approves, posts or pays                                                                                                           |
| `PRODUCT_MANAGER` | Raises SPRs from stock and run rate, places vendor POs, and follows their brands' orders and stock                                                               |
| `APPROVER`        | One of three management approvers (shown as "Management approver"): any one decides an SPR, within a limit if limits are on                                      |
| `SUPPORT`         | Confirms documents, keeps orders current, produces PIs, invoices and packing lists, sends customer updates, routes each SPR as coordinator, may place vendor POs |
| `WAREHOUSE`       | Checks goods against documents, then packs and releases them                                                                                                     |
| `FINANCE`         | Confirms payments, pays vendors, and clears payment holds with a second approver                                                                                 |
| `LOGISTICS`       | Arranges forwarders, and follows shipment dates, AWB/BL and import permits                                                                                       |
| `MANAGEMENT`      | Reads the tracker, dashboards and reports, and decides above an approver's limit only if limits are switched on                                                  |
| `AUDITOR`         | Reads the audit trail                                                                                                                                            |

### Capabilities

- **A. Document intake and AI extraction:** email or upload; classification; extraction with a confidence score and a source link per field; layout mappings that AI proposes and a person approves.
- **B. Master data and Business Central:** items, customers, vendors, prices and stock behind a connector; any write-back needs a preview and an approval.
- **C. Order workflows and approvals:** a state machine; tasks for each role; SPR approval by the approver group, with limits switchable and none set; the payment gate; reminders and escalations; generated PIs, invoices and packing lists.
- **D. Checks, the tracker and insights:** part number, quantity, unit price and currency must match exactly across the PO, PI, invoice and packing list, with no tolerance setting for those four, and other differences are warnings; an exceptions queue; one tracker with every order's trail; six measures we derived from Spectra's priorities as KPIs (planned, replacing the five).
- **E. AI with a person in the loop:** extraction, mismatch explanations, and drafts that a person sends.
- **F. Financial controls and governance:** no self-approval; approval limits; bank-detail change control; masking of bank details and prices by role; a tamper-evident audit trail.
- **G. Monitoring:** tracing, metrics, clickstream analytics, and the AI cost per document.

### MoSCoW

- **Must, for the Week 4 prototype and Week 5 proposal: the sales pilot.**
  - PO upload, with AI classification and extraction.
  - A person confirms the uncertain fields.
  - A stock lookup in mock Business Central.
  - An SPR raised by a button and approved (for v0.1-proposal).
  - The tracker.
  - One mismatch: a packing list whose quantity differs from the PO.
  - The permission check, enforced on the server.
- **Should, by Week 13, in order:** the payment gate; a PI draft; full matching; AWB/BL and permit follow-ups; email intake with AI-drafted updates; more rules.
- **The purchase flow, brought forward and kept thin (A-20, decided 9 Nov):** Spectra named sales and purchasing as one first priority. The SPR and its approval are already in the Must list. The vendor PO, the vendor PI check, inbound shipments, goods receipt and vendor payments grow beside the sales flow once the sales pilot stands, and are deepened until the Week 18 final, with the bank-detail check.
- **Out of scope:** replacing Business Central, automatic postings, real payments, and real customer emails.

### The AI rules

- The AI reads, classifies, extracts, explains and drafts. It never approves, buys, posts, releases goods or pays: a person does, and that is audited.
- It never makes a purchase. It pre-fills an SPR or a vendor PO draft, and a person approves before anything happens.
- **Enter once, flows everywhere.** Data a person confirms feeds every team's task and the tracker. Writes to Business Central and messages to customers wait for a person's OK.

### Where we use AI

| Task                                                     | Approach                                              |
| -------------------------------------------------------- | ----------------------------------------------------- |
| Reading fields from POs, PIs, invoices and packing lists | AI extraction with confidence scores and human review |
| Telling document types apart                             | AI classification                                     |
| Comparing quantities, prices and PO references           | Fixed rules                                           |
| SPR routing and limits                                   | Workflow rules; a person approves                     |
| Releasing packing after payment                          | A rule plus Finance's confirmation                    |
| Explaining an exception                                  | An AI summary; the logs stay the source of truth      |
| Drafting customer or vendor emails                       | An AI draft; a person sends it                        |

### Data rules

- Synthetic data only, labelled "Synthetic demo data". Obviously fake bank details, no national ID numbers, and prices in USD.
- Mask bank details and prices by role, with a reason.
- Every extracted field keeps its confidence and source. AI output is a draft until a person confirms it.
- Match customers, vendors and items on their Business Central numbers, never on names. A look-alike name is shown as a possible match.
- Open business rules are configuration until Spectra confirms them: the PI sequence and the approver group's limits, which are switchable and have none set. There is no delegation or substitute: any one of the three approvers decides. The SPR trigger is settled: a person raises it from stock and run rate.
- Spectra's files stay on Richie's PC (`orderpilot-context` and `samples/`), never in Git and never on a public demo site, except its logo (ADR 0083, decision 7). On 16 Dec 2026 Richie lifted the condition of a written OK (A-31, ADR 0083): our coding tools may read them, and they may be tried with a cloud AI service that does not train on inputs, from one machine. Inside the app, area 4's policy keeps refusing real data until Angelyn reviews a change.

### Targets

- extraction accuracy of 95% or more on the synthetic test set;
- every seeded mismatch flagged;
- no duplicate orders;
- 100% of workflow tests passing;
- time and touches per order measured;
- every overdue follow-up visible.

Six measures sit alongside these. They are our own derivation from what Spectra told us: its first three priorities were time, then seeing where an order is held up, then fewer errors, and it hoped to save about an hour a day and to produce an audit pack in minutes, not days. The six replace the five of the brief, each old measure mapped to a new one:

| The five of the brief    | Becomes                                                                       |
| ------------------------ | ----------------------------------------------------------------------------- |
| Order-processing time    | PO received to PI sent, and PO received to shipped                            |
| Manual touches per order | Time stuck at each step, and who holds it                                     |
| Overdue orders           | Time stuck at each step (the tracker keeps its overdue flags)                 |
| Data-entry errors        | Mismatches caught before anything is issued                                   |
| Approval turnaround      | Time to decide an SPR                                                         |
| (new)                    | Time to produce an audit pack, which Spectra wants in minutes instead of days |

The six are the plan. Today the dashboard still shows the five, as mock lab estimates, until area 3 changes them (issue #253).

### End-to-end tests

- **#1, the sales pilot:** upload, two fields confirmed, stock, a revised PO for a short order, the PI, a reminder, the mismatch, the tracker and the audit trail. An SPR raised from stock joins it with P-100.
- **#2, AI layout mapping:** a new layout is mapped by AI and approved by a person.
- **#3, refusals:** an unauthorised direct API call is refused, segregation of duties and masking hold, and every refusal is audited.
- **#4, the purchase flow:** a vendor PI with changed bank details holds the payment.

### The areas

| Area                                 | Owner    | Builds                                                                                                                  |
| ------------------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------- |
| 1. Document AI and integration       | Richie   | The whole AI pipeline, intake, documents and orders data, master data, connectors, the platform and the 3D scene        |
| 2. Order workflows and approvals     | Azri     | The workflows on his state machine, tasks, SPR approval, the payment gate, reminders and generated documents            |
| 3. Checks, tracker and insights      | Iok Teck | The checks engine, the exceptions queue, the tracker and the KPIs                                                       |
| 4. Controls, security and monitoring | Angelyn  | The authorisation policy, bank-detail control, masking, audit, data-to-AI rules, observability, clickstream and AI cost |

### How the areas connect

- Order status lives only in area 2's state machine.
- Area 3 reports pass or fail to area 2.
- Area 4's policy is enforced on the server, and endpoints call it.
- The AI pipeline stays whole in area 1.
- The team agrees the order and event contract together in Week 3.

### The module

| Week | Assessment                                              | Weight          |
| ---- | ------------------------------------------------------- | --------------- |
| 5    | Proposal                                                | 25%             |
| 7    | Mock job interview: each member explains their own code | 15%, individual |
| 13   | Technical review                                        | 25%             |
| 18   | Final                                                   | 35%             |

- 85% of the marks are individual, so ownership must be obvious.
- The six module requirements are M1 design thinking, M2 GRS by design, M3 AI-assisted coding, M4 best practices, M5 team Git workflow, and M6 deploy and monitor.
- Every feature traces to at least one of them.

## 2. The stack

Each row says whether it exists today or which story brings it. Everything marked planned is the plan, not a fact. The story that delivers a row changes it to Today, and pins the exact versions when it installs them. Each tool added by Richie's addendum of 31 Oct (prompt 002, section 7) comes with an ADR, a pinned version and a traceability row. XState, json-rules-engine, CASL and PostHog are options for the area owners, not built ([ADR 0020](docs/adr/0020-options-left-to-the-owners.md)).

| Concern                 | Choice                                                                                                                                                                          | Status                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Runtime                 | Node 24.22.0, set in `.node-version`                                                                                                                                            | Today                                |
| GitHub scripts          | `scripts/github/`: plain Node ESM with no dependencies, calling GitHub through `gh api`, tested with `node --test` ([ADR 0016](docs/adr/0016-github-process-as-code.md))        | Today                                |
| Workspace               | pnpm workspace (`apps/*`, `services/*`, `packages/*`) with root scripts                                                                                                         | Today                                |
| Language                | TypeScript, strict, ESM, from `packages/tsconfig`                                                                                                                               | Today                                |
| Lint and format         | ESLint flat config from `packages/eslint-config` (type-aware, with jsx-a11y, failing on any warning), Prettier and commitlint (config-conventional)                             | Today                                |
| Git hooks               | Commit message: commitlint. Pre-commit: licence-key guard, samples guard, secretlint, em-dash check and lint-staged. Pre-push: samples guard on every commit                    | Today                                |
| Dependency updates      | Dependabot for npm, Actions and Docker base images, monthly on the 1st at 06:00 Singapore time, a 7-day cooldown, grouped                                                       | Today                                |
| CI and scans            | GitHub Actions: `ci.yml` (verify), `security.yml` (Semgrep, gitleaks, OSV), `docker.yml` (Trivy: images, config), `dast.yml` (ZAP), `demo-reset.yml` (ADR 0126), `pictures.yml` | Today (P-6, P-13, P-24)              |
| Shared contracts        | `packages/shared`: zod schemas and types                                                                                                                                        | Today (P-7)                          |
| API                     | NestJS in layers, with Swagger "OrderPilot API" at `/api/docs`                                                                                                                  | Today (P-8)                          |
| Logging                 | pino with correlation ids                                                                                                                                                       | Today (P-8)                          |
| Database                | Prisma with PostgreSQL                                                                                                                                                          | Today (P-9)                          |
| Queues                  | Redis with BullMQ                                                                                                                                                               | Today (P-9, P-13, P-15)              |
| Document storage        | MinIO behind a storage service that uses the S3 API, so AWS S3 drops in later                                                                                                   | Today (P-9)                          |
| Sessions                | argon2 (`@node-rs/argon2` 2.2.2), a JWT access token (`jose` 6.3.1) in a cookie, refresh-token rotation and CSRF protection                                                     | Today (P-10)                         |
| Web                     | Vite, React 19, TypeScript, Tailwind v4 and shadcn/ui ([ADR 0013](docs/adr/0013-the-web-stack.md))                                                                              | Today (P-11)                         |
| Web plumbing            | React Router, an `ApiClient` class, TanStack Query and a minimal Zustand store                                                                                                  | Today (P-11)                         |
| Text                    | react-i18next: English, with no hard-coded strings ([ADR 0014](docs/adr/0014-i18n-with-english-first.md))                                                                       | Today (P-11)                         |
| Forms                   | React Hook Form with zod                                                                                                                                                        | Today (P-11)                         |
| Icons and type          | Lucide only, and the Geist font with tabular numbers                                                                                                                            | Today (P-11)                         |
| Containers              | Docker Compose under project name `orderpilot`: the four stores, then the migrations, `api`, `worker` and `web`, plus a samples stack (ADR 0031)                                | Today (P-9, P-13)                    |
| Tests                   | Vitest, Testing Library, and Playwright 1.66.0 with `@axe-core/playwright` 4.14.1, Chromium only ([ADR 0034](docs/adr/0034-playwright-end-to-end-tests.md))                     | Today (P-8, P-11, P-14)              |
| Events and live updates | A typed domain event bus with a transactional outbox and idempotency keys, live updates to every open page over SSE, and a worker that runs the background jobs (ADR 0111)      | Today (P-15)                         |
| Diagrams                | Mermaid in `tools/diagrams/` (outside the workspace), rendered to SVG with Playwright's Chromium by `pnpm diagrams`; CI checks the stamps (ADR 0103)                            | Today (P-16)                         |
| AI                      | `LlmGateway` with four providers: mock (default, offline), OpenAI-compatible (Gemini and Groq as presets), Claude (`@anthropic-ai/sdk`), and optional Bedrock                   | Today (P-17)                         |
| Document processing     | pdfjs-dist 6.5.438, the legacy build: PDF text read in a child process (ADR 0076), pages drawn in the browser (ADR 0077). Page images for the vision models are planned (P-18)  | Today (P-18 steps 2 and 3)           |
| Demo documents          | `pdf-lib` and `@pdf-lib/fontkit` write PDFs in pure JavaScript, with each field's position, and a pack's index ([ADR 0033](docs/adr/0033-pdf-lib-for-the-demo-documents.md))    | Today (P-52, P-94)                   |
| Mock ERP                | `services/mock-business-central`: an API v2.0 mock in memory behind a stub of OAuth client credentials (no new dependency), labelled "Mock" wherever it's used                  | Today (P-19)                         |
| Integration             | A `SystemConnector` framework, a Business Central adapter on the mock, a connectors page, a card cache, and writes that need a preview and approval; offline takes none         | Today (P-20 steps 1 to 3b)           |
| 3D                      | Blender scripts, glTF Transform, and React Three Fiber with drei and postprocessing                                                                                             | Planned: P-23                        |
| Deployment              | Amazon Lightsail in Singapore, Caddy for HTTPS, images on GHCR, and OWASP ZAP against the live URL                                                                              | Live since 26 Dec 2026 (P-24)        |
| Slides                  | Marp                                                                                                                                                                            | Planned: P-25                        |
| Monitoring              | OpenTelemetry (API 1.10.0, SDK 3.1.2) for traces and metrics, `/metrics` with prom-client 15.1.3, and an `AnalyticsTracker` class                                               | Today (G-1)                          |
| Generated API client    | orval 8.52.0 turns the API's OpenAPI spec into typed TanStack Query hooks and MSW 3.0.10 mocks, used by every area base                                                         | Today (P-26, ADR 0019)               |
| Database image          | The `pgvector/pgvector` 0.8.7 PostgreSQL 18 image, with the `pgvector` and `pg_trgm` extensions                                                                                 | Today (P-9, ADR 0017)                |
| Email in development    | Mailpit v1.35.1, the only place OrderPilot sends email in development and demos, reached by one sender (`nodemailer` 10.6.7)                                                    | Today (P-9, P-87 step 2)             |
| AI SDK                  | The Vercel AI SDK under `LlmGateway` (`ai` 7.1.4, `@ai-sdk/openai-compatible` 3.0.104, `@ai-sdk/amazon-bedrock` 5.0.160) and `@anthropic-ai/sdk` 1.20.0 for Claude (ADR 0081)   | Today (P-17)                         |
| AI evaluation           | promptfoo 0.128.0 in `tools/ai-eval`, for documents (ADR 0093, 0097, 0098, 0100), and 31 questions for Spark (ADR 0128). CI runs both on the Mock AI. No real-model figure yet  | Today (E-2, E-3, #733)               |
| Document output         | React-PDF and ExcelJS 4.4.0 for the template engine                                                                                                                             | Today (P-12): table export; B-3 rest |
| Optional observability  | Grafana's `otel-lgtm` image 0.43.0 as a compose profile for traces, metrics and logs, and Sentry 11.26.0 for errors in the web app and the API. Both stay off unless configured | Today (G-1, ADRs 0021 and 0022)      |

## 3. Repository layout

| Path                             | Holds                                                                                                                                                                                                                                                                                                                                                                                       | Status                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `apps/api`                       | The NestJS API, with a worker entry                                                                                                                                                                                                                                                                                                                                                         | Today (P-8), P-13                                 |
| `apps/web`                       | The web app                                                                                                                                                                                                                                                                                                                                                                                 | Today (P-11)                                      |
| `apps/e2e`                       | The Playwright tests of a running stack: the smoke test of every role, and the helpers each CRUD spec uses                                                                                                                                                                                                                                                                                  | Today (P-14)                                      |
| `services/mock-template`         | The template every mock service starts from, built by `docker/mock/Dockerfile`                                                                                                                                                                                                                                                                                                              | Today (P-13)                                      |
| `services/mock-business-central` | The mock of Business Central                                                                                                                                                                                                                                                                                                                                                                | Today (P-19)                                      |
| `packages/tsconfig`              | The strict TypeScript config                                                                                                                                                                                                                                                                                                                                                                | Today                                             |
| `packages/eslint-config`         | The flat, type-aware ESLint config                                                                                                                                                                                                                                                                                                                                                          | Today                                             |
| `packages/shared`                | Shared zod schemas and types: envelopes, error codes, roles, permissions, and the order and event contract                                                                                                                                                                                                                                                                                  | Today (P-7)                                       |
| `packages/synthetic-data`        | The seeded, date-relative generator: 64 customers in eleven countries, 12 vendors, 300 items from 22 real brands with made-up part numbers ([ADR 0051](docs/adr/0051-real-brands-in-the-synthetic-data.md)), 120 live orders with documents, payments, SPRs, tasks, reminders, exceptions and the planted cases, 12 weeks of KPIs, and 24 months of history kept apart from the live orders | Today (P-31, P-86)                                |
| `packages/synthetic-documents`   | Real PDFs of POs, PIs, packing lists and invoices from the synthetic set, with the page, box and Mock AI confidence of every field. The API draws a sample order's papers and the index of an audit pack with it (P-94)                                                                                                                                                                     | Today (P-52, #633: 14 of them), P-21 for the rest |
| `apps/web/public/demo-documents` | Fourteen generated demo PDFs with their ground truth and a README, made by `pnpm docs:generate`                                                                                                                                                                                                                                                                                             | Today (P-52)                                      |
| `scripts/`                       | Repository checks and build scripts, beside `scripts/github/`                                                                                                                                                                                                                                                                                                                               | Today                                             |
| `scripts/github/`                | Idempotent scripts for labels, the sprint calendar, the board, the backlog and the wiki                                                                                                                                                                                                                                                                                                     | Today                                             |
| `docs/`                          | All documentation: `adr/`, `agile/`, `ai/`, `client/`, `design-thinking/`, `grs/`, `research/`, `team/` and more                                                                                                                                                                                                                                                                            | Today, growing                                    |
| `samples/`                       | Client samples tried on one machine. Git-ignored except its README. The ignore rule and the README exist                                                                                                                                                                                                                                                                                    | Today                                             |
| `assets-src/3d/`                 | Parametric Blender scripts                                                                                                                                                                                                                                                                                                                                                                  | Planned: P-23                                     |
| `docker/`                        | The Dockerfiles that are not an app's own: MinIO built from source (`docker/minio`) and the mock services (`docker/mock`)                                                                                                                                                                                                                                                                   | Today (P-13)                                      |
| `infra/deploy/`                  | The server bootstrap, Caddy, `docker-compose.prod.yml` and backups                                                                                                                                                                                                                                                                                                                          | Today (P-24)                                      |
| `.github/`                       | Issue forms, the pull request template, `CODEOWNERS`, `labels.json`, `rulesets/main.json` and workflows                                                                                                                                                                                                                                                                                     | Today                                             |

Today's root files are `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `AGENTS.md`, `CLAUDE.md`, `.claude/settings.json`, `.editorconfig`, `.gitattributes`, `.gitignore`, `.node-version`, `.dockerignore`, `.trivyignore`, `docker-compose.yml` and `docker-compose.samples.yml`.

## 4. Engineering standards

These apply from the first line of code. The tooling that enforces them arrives with the stories named.

### OOP layers and patterns

The API is NestJS, in layers ([ADR 0008](docs/adr/0008-nestjs-layered-modules.md)). Controllers call services, and services call repositories and domain classes.

| Layer          | Its job                                                    | Its limit                       |
| -------------- | ---------------------------------------------------------- | ------------------------------- |
| Controllers    | Routes, guards, and request and response shapes            | No business rules               |
| Services       | Use cases and transactions                                 | No direct Prisma calls          |
| Repositories   | Reading and writing data                                   | The only place Prisma is called |
| Domain classes | Business rules, as classes that can be tested on their own | No HTTP and no Prisma           |

- Use a named pattern where it earns its place, and record it in [`docs/architecture/patterns.md`](docs/architecture/patterns.md).
- The plan already names these: repositories (built in P-8), a transactional outbox (built in P-15), a gateway over AI providers (P-17), a factory and an adapter for connectors (P-20), a Strategy interface for check rules (D-1), and the state machine Azri writes after C-1.
- On the web, shared behaviour lives in classes too: `ApiClient` (P-11) and `AnalyticsTracker` (G-1).
- Keep components under 200 lines, with one component per file.

### Types

- TypeScript in strict mode, as ESM.
- **No `any`.** Use `unknown` and narrow it with a zod schema or a type guard.
- Lint runs with no warnings allowed (`eslint --max-warnings 0`).

### Validation at boundaries

- Everything that crosses a boundary is untrusted until a zod schema has parsed it: request bodies, queries and params, environment variables, queue messages, webhooks, connector responses and model output.
- Schemas that both sides use live in `packages/shared`.
- Inside the boundary, trust the types and don't validate twice.

### One error envelope

- Every API error has one shape: `{ error: { code, message, details, traceId } }`.
- The global exception filter produces it, and the codes live in `packages/shared`.
- The web app shows the `traceId` on its error state, so that a person can quote it.

### Comments that explain why

- A comment says why the code is this way: a constraint, a trap, a decision. The code itself says what it does.
- If code needs a comment to explain what it does, rename or simplify it first.

### Configuration

- Typed configuration, checked by a zod schema (`apps/api/src/config`).
- **One root `.env` is enough.** Load `apps/api/.env`, then the root `.env`, never overriding what the shell, CI or Docker set, and skipping missing files quietly. When something required is missing, the message names the file to create.
- `.env.example` is one root file documenting every variable with a safe default.
- Ports come from `.env` (`POSTGRES_PORT`, `REDIS_PORT` and `MINIO_PORT`), and the URLs are built from them, so changing one line moves them all (P-9).

## 5. Security

[`SECURITY.md`](SECURITY.md) says how to report a problem, and what runs today against what later stories bring.

- **Authorisation is enforced on the server.** Area 4's policy decides, and endpoints call it. The permissions guard calls the role-permission matrix, which area 4 owns. Hiding a button is never the control. Every refusal is audited.
- **Sessions:** argon2 password hashing; a JWT access token in an httpOnly, Secure, SameSite cookie; refresh-token rotation with reuse detection; CSRF protection.
- **API hardening:** helmet with a strict CSP, a CORS allow-list and rate limiting.
- **Financial controls (F-1 is the base, and Angelyn builds the rules):** no self-approval, approval limits, bank-detail change control, and masking of bank details and prices by role, with a reason.
- **Audit:** `AuditEvent` is append-only, held by a database trigger. The audit writer chains each event's hash to the one before it, verifies the chain, and joins the business transaction. Every sign-in, sign-out and change is audited, and so is every audit pack that somebody takes out ([ADR 0131](docs/adr/0131-an-audit-pack-is-made-while-it-is-sent.md)). The one exception is the live demo, whose nightly reset empties the trail with everything else and starts a new one ([ADR 0126](docs/adr/0126-the-demo-goes-back-to-its-sample-data-every-night.md)).
- **Uploads (P-18 for documents, ADR 0075, ADR 0082):** PDF, PNG, JPEG, XLSX and CSV are accepted today, and only those: each kind has its own limit (10, 8, 8, 5 and 2 MiB by default), a content type that must match it, a name whose extension must match it, and a sniffer that reads the bytes. An XLSX is judged from its ZIP directory before anything unpacks (entries, sizes, ratio, nested archives, macros), and a CSV cell that starts like a formula is refused. Nothing executable is accepted. A person's own PDF and a spreadsheet or CSV are read as text in a separate process with caps on pages or sheets, text, unpacked size and time (ADR 0076, ADR 0082). A photo or scan is stored and waits for the vision step (#525). A Support user deletes their own upload (`documents.delete`, ADR 0090): its file, text and fields go at once and a record with no name stays for a day, so the upload limits still count it; a confirmed document is reopened first, and one an order was made from cannot be reopened until that draft is voided (ADR 0099). The sweep removes uploads nobody confirmed after 30 days, and after 7 when nobody stated them to be synthetic (both settable, 0 is off). Backups may still hold removed content. The profile picture is one JPEG (ADR 0069).
- **AI (P-17):** `LlmGateway` (`apps/api/src/modules/ai`) is the one way to a model. Documents are treated as data, the model only returns text, validated fields or a request for a read-only tool that runs as the person asking, and no model output triggers an action. Area 4's policy decides what data may go to which provider, and the default is synthetic data only: anything else is refused and audited before it is sent. The mock is the default and needs no key. `pnpm ai:key` puts a real provider's key in the root `.env` without showing it. Only the System admin's probe, Spark and the fields job of a person's own PDF, spreadsheet or CSV call a model today. That job first reads the document's type. It goes on to a customer PO's fields when the evidence holds or a person decides the type, and to the fields of a PI, an invoice or a packing list only once a person decides its type ([ADR 0095](docs/adr/0095-a-model-reads-the-type-of-a-document-before-its-fields.md), [ADR 0096](docs/adr/0096-a-model-reads-the-fields-of-a-pi-an-invoice-and-a-packing-list.md)); it reads no fields of an AWB, a bill of lading or another type. A bank detail is never a field. A person says who a proforma invoice asks to be paid, and a vendor's account is found by rule, kept only as a fingerprint and its last four, and compared with the vendor's record when the document is confirmed ([ADR 0113](docs/adr/0113-a-person-says-who-a-proforma-invoice-asks-to-be-paid.md)). The text of a PI's payment box still goes to the model with the page, for synthetic data only: the job sends such a page as `restricted`, and area 4's policy refuses real data of that class for every provider. Spark asks through the gateway (`/api/v1/spark`, P-95 steps 1 and 2, with three read-only tools, two more that read a person's own synthetic uploads for a role that may upload, ADR 0092, one that offers a button to open a place and opens nothing itself, ADR 0108, and one that searches the help guide, ADR 0127), and its panel in the web shows the stored answers and says who wrote each, "Mock AI" for the mock; Spark shows for every role that holds `spark.use`. The fields job is P-18 step 5 ([ADR 0079](docs/adr/0079-a-second-job-reads-the-fields-through-the-ai-gateway.md)): the server decides the origin, so real data is refused for every provider, the mock too. A daily ceiling on real providers (`AI_DAILY_CALL_LIMIT`, default 200 calls, and `AI_DAILY_COST_LIMIT_USD`, default 5.00 USD, per Singapore day) refuses a call before anything is sent, audits it, and also refuses when the day's use cannot be read. The mock is never limited. It is a budget guard, not a hard cap, because calls already running can pass it ([ADR 0089](docs/adr/0089-a-daily-call-and-cost-ceiling-on-real-ai-providers.md)). Before a real AI answers on the live site, Spark has to pass 31 test questions with the same provider, model and instructions. CI asks them of the mock, and `pnpm eval:spark` asks a real one, which costs money and needs Richie's yes ([ADR 0128](docs/adr/0128-spark-passes-its-test-questions-before-a-real-ai-goes-live.md)). Spark's dictation ([ADR 0088](docs/adr/0088-sparks-dictation.md)) turns speech into text on the computer where the browser can. Otherwise it uses the browser's own speech service, after a notice and only when the server declares synthetic data. That sound never passes through `LlmGateway`, and the words reach Spark only when the person sends them.
- **Keys:** licence keys live only in `apps/web/.env.local`, and AI keys only in the root `.env`. Richie puts them there himself. Never print, echo or ask for a key in chat.
- **Client samples:** `samples/*` is ignored today. The pre-commit and pre-push hooks guard them, and `pnpm samples:up` starts a throwaway stack that only this machine can reach, deleted afterwards (P-13).
- **Supply chain:** exact version pins; `minimumReleaseAge`; reviewed `allowBuilds`; overrides and ignored advisories, each with a reason and a review date; actions pinned to commit SHAs; least-privilege `permissions`.
- **Claims:** never claim the prototype is PDPA compliant.

## 6. Performance

- Route-level code splitting, with 3D and charts lazy-loaded.
- Pagination and an index for every query.
- LCP under 2.5 s, and Lighthouse 90 or more at each release.
- Initial JS of 250 KB gzip or less, 3D excluded. The bundle budget is in the verify job (P-11).
- For 3D: 1.5 MB or less of assets in total, a lazy chunk, DPR clamped to [1, 2], adaptive quality, paused when off-screen or when the tab is hidden, and 60 fps on a mid-range laptop, reported honestly (planned: P-23).
- A k6 smoke load test of the extraction queue and the order endpoints (planned, not yet in a story).

## 7. Testing

| Level           | What it covers                                                    | Tool                | Status                                   |
| --------------- | ----------------------------------------------------------------- | ------------------- | ---------------------------------------- |
| Unit            | Domain logic, at 80% or more                                      | Vitest              | Today (P-8)                              |
| Scripts         | The pure logic of `scripts/github/`, against a simulated GitHub   | `node --test`       | Today, in `pnpm test`                    |
| API integration | Every endpoint, with 401, 403 and validation cases                | Vitest              | Today (P-10), with its harness in P-9    |
| Component       | Components in each of their states                                | Testing Library     | Today (P-11)                             |
| Contract        | Connectors against the mock                                       | Vitest              | Today (P-20 step 3b): reads and writes   |
| End-to-end      | The smoke test first, then E2E #1 to #4, with WCAG 2.2 AA checked | Playwright with axe | E2E #1 today, and #3 and #4 only in part |
| Load            | The extraction queue and the order endpoints                      | k6                  | Planned, not yet in a story              |
| Manual requests | `.http` request files in `apps/api/requests/`                     | Any REST client     | Today (P-8)                              |

- Tests use synthetic data only.
- 100% of workflow tests pass. A failing test is fixed or reported, never skipped to get a green run.
- A safety test counts only after you have seen it fail against deliberately broken code.
- Area bases ship test skeletons as `it.todo` with the key cases named. Their owners fill them in.
- `docs/agile/test-plan.md` holds the test levels, environments, data, and the failure and edge-case matrix (P-6).

## 8. UI rules

These apply to all screens.

- **The bar:** Linear or Stripe-dashboard quality, calm and trustworthy.
- **One thing first ([ADR 0114](docs/adr/0114-each-part-of-a-page-shows-one-main-thing-on-a-plain-ground.md)):** each part of a page shows one main thing, the most important first, with room around it. A plain background, one accent colour only where it matters, thin lines, one shared left edge, no decorative lines, and few small explanations.
- **Layout:**
  - design tokens only;
  - the same page anatomy everywhere: header, then filters and actions, then content;
  - 60 to 80 characters per line of prose;
  - at most 7 type sizes.
- **Every state** is handled: loading, empty, error with retry and a trace id, partial, success and permission denied.
- **WCAG 2.2 AA:**
  - text contrast of 4.5:1 or more, and visible focus;
  - full keyboard use, ARIA labels and semantic HTML;
  - reduced motion respected.
- **Motion:** 150 to 250 ms ease-out for UI, springs for spatial movement, and never animate tables or forms while they are in use.
- **GRS visible in the UI:**
  - classification badges;
  - masked fields with a reason;
  - audit links;
  - approval steps;
  - AI confidence with "Requires approval".
- **Banned:** lorem ipsum, "John Doe", emoji used as icons, mixed icon sets (Lucide only), centred body text, and more than one primary button per view.
- **Performance:** route-level code splitting, with 3D and charts lazy-loaded; pagination and an index for every query; LCP under 2.5 s; Lighthouse 90 or more at each release.

Built with P-11, restyled as Spectra in P-107, and made plain in #723:

- **Design tokens:** Spectra: one plain ground (near white, or a deep navy in dark); opaque cards with a thin edge; a teal accent; light and dark themes; an 8-pt spacing grid; radius and motion values; the Geist font, with tabular numbers.
- **UI sources until P-22 sets up the Pro kits:** shadcn/ui; Magic UI (free); React Bits (free, `@react-bits`); ReUI's free components, only if they install without the licence key.

[`CONTRIBUTING.md`](CONTRIBUTING.md) says how to add a component.

## 9. Git and AI rules

### Rules for every story

1. **One story, one issue, one branch, one pull request.**
   - Branch from the latest `main`.
   - The pull request closes its issue (`Closes #N`) and is merged with a merge commit once every required check is green.
   - The branch is then deleted and the story moves to Done.
2. **Names:** branches `feat/<area>-…`, `fix/…`, `docs/…`, `chore/…`, `ci/…` or `test/…`. Conventional Commits, small commits. Types: `feat`, `fix`, `docs`, `chore`, `ci`, `test`, `refactor`, `style`, `perf` and `build`.
3. **The pull request follows the template:**
   - what and why;
   - the acceptance criteria with evidence;
   - the real results of `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build`, plus `docker compose up --build` once it exists;
   - for UI changes, screenshots in light and dark from a Docker build of the branch, saved in `docs/design/screenshots/<area>/`. GitHub can take them (`pictures.yml`, see [`CONTRIBUTING.md`](CONTRIBUTING.md)).
4. **Each story brings its own pieces with it:**
   - its models and migration, tests, `.env.example` entries and `.http` request files;
   - an ADR when it makes a decision;
   - rows in the traceability matrix and `docs/architecture/patterns.md`;
   - one row in the AI usage log.
5. **No AI attribution anywhere.** No Co-Authored-By trailers for AI, no "Generated with" lines, and no AI emojis or session links in commits, pull requests, comments or docs. `.claude/settings.json`, as Richie placed it, turns attribution off.
6. **No em dashes** in any file, commit, pull request or UI text. Use a hyphen, a colon or a new sentence. `pnpm check:dashes` and the hooks enforce this.
7. **Data and secrets:**
   - Synthetic data only.
   - Licence keys live only in `apps/web/.env.local`, and AI keys only in the root `.env`. Richie puts them there himself.
   - Never print, echo or ask for a key in chat.
8. **The repository is public, by Richie's choice of 16 Dec 2026** ([ADR 0083](docs/adr/0083-the-repository-is-public-again.md); it was private from 5 Nov, ADR 0040). Anyone can read it, so no key, no Spectra file or figure other than its logo, and no paid UI kit source goes into it.
9. **Ask Richie first** before anything destructive or irreversible, and before any change to this plan.
10. **Honesty:** run the commands and report their real results. If something cannot be done, say so and propose the nearest alternative.

### The main branch

- The `Protect main` ruleset blocks deletion and force pushes, and requires a pull request: 0 approvals for now, stale reviews dismissed, review threads resolved, merge commits or squash. Repository admins can bypass it in pull request mode only. [`.github/rulesets/main.json`](.github/rulesets/main.json) mirrors it, and `scripts/github/check-ruleset.mjs` says if the two drift apart.
- Seven checks are required: `Lint, typecheck, test, build`, `SAST (Semgrep)`, `Secret scan (gitleaks)`, `Dependency scan (OSV)`, `Docker images`, `IaC and Dockerfile scan` and `End-to-end smoke`. A required check's name stays fixed once it is required.
- `Docker images` and `End-to-end smoke` skip when a change touches none of their inputs, which counts as passed ([ADR 0039](docs/adr/0039-heavy-ci-jobs-skip-by-job-condition.md)). Never put a path filter on a workflow that holds a required check: its check would stay pending for ever.
- One approving review plus code-owner review is switched on at T-9, only on Richie's yes.
- Never force push and never commit straight to `main`.
- **Every merge to `main` deploys the live site**, [orderpilotapp.com](https://orderpilotapp.com), once CI passes and while the repository variable `DEPLOY_ENABLED` is `true` ([ADR 0086](docs/adr/0086-the-deployment.md)). A change that needs a new setting passes it in `infra/deploy/docker-compose.prod.yml` in the same pull request. If the app cannot start without it, Richie puts it in the server's `.env` before the merge.
- **The live site goes back to its sample data every night** at 03:30 Singapore time, on a fresh seed ([ADR 0126](docs/adr/0126-the-demo-goes-back-to-its-sample-data-every-night.md)). What anybody entered there is gone then, and new seed data arrives.
- Release tags are `v0.1-proposal`, `v0.2-technical-review` and `v1.0-final`, each after a feature freeze.

### Time

- One sprint is one week, Monday to Sunday. Sprint 1 is 26 Oct to 1 Nov 2026, the module's Week 2, and Sprint _n_ is module Week _n_ + 1.
- Sprints are a rhythm, not a limit. Work never waits for a sprint.
- The [working agreement](docs/agile/working-agreement.md) holds the sprint rules, the ceremonies, the work-in-progress limit and the reviewer of the day.
- If your context is compacted, or a new session picks the work up, re-read this file and `AGENTS.md`, work out where you are from the board, the open pull requests and `docs/BUILD_REPORT.md`, and carry on.

### AI tools

- Every teammate's AI tool follows [`AGENTS.md`](AGENTS.md).
- AI tool folders stay out of Git. `.claude/settings.json` is the one exception.
- `docs/ai/ai-usage-log.md` is the honest record of AI use, with prompts kept in `docs/ai/prompts/` (teammates use `areaN-NNN-…`). The module requires that record, and it is not attribution.
- The person who opens a pull request answers for all of it. Each member must be able to explain their own code at the Week 7 interview.

## 10. Definition of Done

A story is done when all of this is true. [The Definitions of Ready and Done](docs/agile/definitions-of-ready-and-done.md) hold the same list, plus the Definitions of Ready and the levels for each sprint and each assessment release.

1. Every acceptance criterion is met, with evidence in the pull request.
2. `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass, and so does `docker compose up --build` once it exists. The pull request shows their real results.
3. New behaviour has tests at the right level, and domain logic stays at 80% or more unit coverage.
4. The story brought its own pieces: its models and migration, tests, `.env.example` entries and `.http` request files; an ADR if it made a decision; rows in the traceability matrix and `docs/architecture/patterns.md`; one row in the AI usage log.
5. UI changes handle every state, meet WCAG 2.2 AA, and have screenshots in light and dark from a Docker build of the branch, saved in `docs/design/screenshots/<area>/`.
6. The docs match what exists, and nothing claims to exist before it does.
7. No AI attribution, no em dashes, synthetic data only, no keys in Git and no AI tool folders.
8. Every required check is green and every review thread is resolved.
9. The pull request is merged with a merge commit, the branch is deleted, the issue is closed, and the story is at Done on the board, in the milestone of the week it finished.

Items that depend on something not yet built apply from the story that brings it. Until then, the pull request says so plainly.
