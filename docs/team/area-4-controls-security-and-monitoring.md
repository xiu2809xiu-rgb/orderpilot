# Area 4: Controls, security and monitoring

**Owner:** Angelyn. **Backup:** Richie. **Capabilities:** F and G. Paths and reviewers are in [module ownership](module-ownership.md#area-4-controls-security-and-monitoring-angelyn).

## Goal

Make sure the right person, and only the right person, does each thing, and that it can be proved afterwards. Area 4 is responsible for the authorisation policy (who may do what, up to which limit, with segregation of duties), the bank-detail control, masking, the audit viewer, the rules for what data may go to which AI provider, and monitoring: traces, metrics, clickstream and the AI's cost.

### User stories

- As the **approver**, I can approve only within my limit, and never a request I raised myself.
- As **Finance**, a payment whose vendor bank details differ from the record is held until I and a second approver clear it.
- As any role **without the right**, I am refused on the server, even if I call the API directly, and the refusal is audited.
- As a role **outside Finance**, I see bank details and prices masked, with the reason.
- As a **Product Manager**, I see only my brands' orders, if Spectra confirms brand ownership (Q-17).
- As a **system administrator**, I can copy a role's permissions to a new one, and disable a user without deleting them; I can never approve or pay.
- As an **auditor**, I can filter the audit trail, check that its hash chain is intact, and export it.
- As **Management**, I can see the AI's usage and cost per document, and how the app is performing.

## Contracts

How area 4 meets the others ([How the areas connect](../../CLAUDE.md#how-the-areas-connect)). The names below are proposals: P-7 drafts the shared contract, and the team agrees it in Week 3, with every owner reviewing it.

| With   | Area 4 gives                                                                                                                                    | Area 4 takes                                                                                   |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Area 1 | The policy that area 1's permissions guard calls; the rule for which data may go to which AI provider; masking for every screen                 | AI usage records (`AiUsageRecord`); the extracted bank details of vendor PIs; the audit writer |
| Area 2 | The decision on each approval, release and payment: allowed or refused, with the reason; payment holds (`payment.held`, `payment.hold-cleared`) | Each action before it runs, with the actor, the amount and the requester                       |
| Area 3 | The decision on who may see and resolve each exception; masking of prices                                                                       | Exceptions that need a controlled decision                                                     |

- **The policy is enforced on the server.** Every endpoint that acts calls it, through area 1's guard (planned: P-10). Hiding a button is never the control.
- **One shape for every decision:** allowed or refused, the rule that decided, and a reason a person can read. A refusal returns the standard error envelope `{ error: { code, message, details, traceId } }` and is audited.
- **Approval limits and delegation** follow the shape of Business Central's Approval User Setup (User ID, Approver ID, Sales and Purchase Amount Approval Limits, Unlimited flags, Substitute), shared with area 2 ([domain notes](../research/domain-notes.md)).
- **Bank details are compared with the Vendor Bank Account on record** (Bank Account No., SWIFT Code, IBAN). Any difference holds the payment. Area 2's state machine shows the hold and blocks the payment until it is cleared.
- **AI destinations:** area 1's gateway asks area 4's policy whether a piece of data may go to a provider. The default is synthetic data only.

## Recommended design

- **A policy as a domain class.** `decide(actor, action, resource)` reads the role-permission matrix, the data scope (for example, a Product Manager's brands), the limits and the segregation-of-duties rules, and returns a decision. It has no HTTP or Prisma, so every rule can be unit-tested.
- **Rules as a chain.** Each rule (permission, data scope, limit, no self-approval, second approver) is its own class, checked in order, and the first refusal wins with its reason.
- **Masking by classification.** Each field carries a classification (such as bank detail or price), and a masking rule per role decides what is shown, with the reason.
- **The audit trail is append-only and hash-chained** (planned: P-9): the viewer verifies the chain and shows where it breaks, if it ever does.
- **Monitoring:** OpenTelemetry for traces and metrics, `/metrics` for Prometheus, and an `AnalyticsTracker` class on the web that batches events, asks for consent and sends no personal data.

The bank-detail hold:

```mermaid
sequenceDiagram
  participant D as Area 1: documents
  participant G as Area 4: governance
  participant W as Area 2: workflows
  actor F as Finance
  actor S as Second approver
  D-->>G: Vendor PI confirmed, with its bank details
  G->>G: Compare with the Vendor Bank Account on record
  G-->>W: payment.held (the account differs)
  W->>W: Payment blocked
  F->>G: Clear the hold, with a reason
  S->>G: Clear the hold (not the same person, not the requester)
  G-->>W: payment.hold-cleared, audited
```

## What the base gives you

F-1 and G-1 have landed. F-2 fills in its item when it does.

- **From F-1, access policy and masking** (landed, [ADR 0024](../adr/0024-governance-base.md)):
  - **The matrix screen** at `/governance` (`apps/web/src/features/governance/`): a switch per role and permission over the real `RolePermission` table for whoever may change it, and a tick or nothing for whoever only reads, "Copy a role", and the users tab (disable and enable, never delete, on P-10's routes). Changes are saved at once and audited. Reading needs `roles.read`, changing needs `roles.manage`; an auditor can read and cannot change, and nor can a demo sign-in, whatever its role ([below](#a-demo-sign-in-and-the-roles-730)).
  - **The system admin never does the work itself.** `NEVER_FOR_SYSTEM_ADMIN` and `LOCKED_CELLS` in `packages/shared/src/governance/matrix.ts`; the default matrix leaves those permissions off and the server refuses to grant them (409). `roles.manage` is locked on. F-1 locked three (approve, confirm and post a payment); the list has grown since, to eight with #383 ([The administrator's own role](#the-administrators-own-role-383)).
  - **New permissions** in `packages/shared/src/permissions.ts`: `roles.read`, `approvals.decide`, `payments.confirm`, `payments.post`. Who holds the last three is a sample (Approver decides, Finance confirms and posts): settle it in your policy.
  - **Masking** in `apps/api/src/modules/governance/domain/masking.ts`: `mask(rules, role, field, value)` returns a `MaskedField` whose value is `null` for a role the rule does not list, so the value never reaches the browser. One neutral sample rule, `sample.customerNote`, shown on the Masking tab through P-12's `MaskedValue` with the reason. `GET /governance/masking/sample`.
  - **Classification and the AI rule:** the four levels and the mask reasons are in `packages/shared/src/governance/classification.ts`. `decideAiDestination` (`domain/ai-destination-policy.ts`) answers what data may go to which provider; the default is synthetic data only. `GET /governance/ai-destinations`, `POST /governance/ai-destinations/check`: P-17's gateway calls the second.
  - **How a refusal looks:** the standard error envelope with a trace id (403 `FORBIDDEN`, a generic message; the reason goes to the audit trail), drawn by `RefusalPanel`. The Refusals tab shows both. `PolicyRequest` and `PolicyDecision` in `governance/decision.ts` are the shape for your policy.
  - **Contracts only, no table and no rule:** approval limits and a substitute in the shape of Business Central's Approval User Setup (`governance/approval.ts`), and the payment type, prepayment among them, for payment confirmation (`governance/payment.ts`, for C-1's payment step to record).
  - **Data scope:** `RoleDataScope` in `governance.prisma` holds `all`, `brands` or `own` per role. It is stored, and no longer shown on the matrix: nothing filters a list by it yet ([ADR 0065](../adr/0065-the-data-scope-stays-off-the-matrix.md)).
  - **Routes and requests:** `apps/api/src/modules/governance/` (controllers, services, `domain/` with its own unit tests), `apps/api/requests/governance.http`, generated hooks in `apps/web/src/lib/api/generated/endpoints/governance`. Component tests use MSW and `test/http/governance.test.ts` runs against the real database.
  - **`it.todo` tests** in `apps/api/test/http/governance-controls.test.ts`, named by control: approval limits, no self-approval, the bank-detail hold, masking for each role, a direct API call being refused (E2E #3), and payment confirmation.
- **From F-2, the audit viewer:** the audit log viewer over the real hash chain, with filters and a chain check; the audit trail at the foot of every detail page (with P-12's audit link); and `it.todo` tests for export and retention.
- **From G-1, monitoring** (landed, [ADR 0021](../adr/0021-otel-lgtm-observability-profile.md), [0022](../adr/0022-sentry-for-errors.md) and [0028](../adr/0028-metrics-endpoint-protection-and-clickstream.md)):
  - **The screens** at `/monitoring` (`apps/web/src/features/monitoring/`), in three tabs. _AI usage and cost_ reads the real `AiUsageRecord` table (`GET /monitoring/ai-usage`, needs `aiUsage.read`): totals, cost per feature and the latest calls, with an honest empty state until P-17's gateway writes records. _Observability_ and _Clickstream_ show labelled mock data (`GET /monitoring/observability`, `GET /monitoring/clickstream`, both `meta.mock: true`, with the Mock badge) and carry `it.todo` tests in `MonitoringPage.test.tsx`. Because that data is made up, the Observability tab raises no alert from it, and says its statuses and trace IDs are samples (#369). G-1's real health brings the alert back, on live data only.
  - **Telemetry** in `apps/api/src/telemetry/`: OpenTelemetry traces and metrics for every request under the service name `orderpilot-api`, and for the worker's calls to other systems under `orderpilot-worker`, sent over OTLP only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set. A log line carries the request id and the trace id; the span carries the request id as `orderpilot.request_id`.
  - **`/metrics`** with prom-client (`modules/monitoring/metrics.controller.ts`): bearer token `METRICS_TOKEN`, and a 404 when none is set.
  - **The clickstream:** `POST /analytics/clickstream` (any signed-in role, 30 batches a minute, 20 events a batch) stores role, route pattern, event name and time in `ClickstreamEvent` (`analytics.prisma`), and nothing that names a person. In the web app, `AnalyticsTracker.ts` is the class (batching, consent, Do Not Track, Global Privacy Control, route patterns), `AnalyticsRoot.tsx` shows the consent banner and records one page view per screen, and `tracker.ts` is the one instance.
  - **Optional, off unless configured:** `docker compose --profile observability up -d otel-lgtm` starts Grafana's otel-lgtm 0.38.0 (Grafana on `GRAFANA_PORT`, 3300 by default). Sentry 11.9.0 reports errors from the API when `SENTRY_DSN` is set and from the web app when `VITE_SENTRY_DSN` is set; cookies, headers, bodies and the user are scrubbed. With neither set, nothing is sent.
  - **Screenshots** of every tab and state, light and dark, are in `docs/design/screenshots/area-4/` (names start with `monitoring-`).
  - **Tests:** `apps/api/src/telemetry/telemetry.test.ts`, `apps/api/test/http/monitoring.test.ts` (against the real database), `AnalyticsTracker.test.ts`, `lib/monitoring/sentry.test.ts`, `MonitoringPage.test.tsx`, and the shared schemas in `packages/shared/src/monitoring`. Requests: `apps/api/requests/monitoring.http`.
- **From F-2, the audit viewer** (landed, [ADR 0027](../adr/0027-audit-viewer-base.md)):
  - **The audit log** at `/audit` (`apps/web/src/features/audit/`): P-12's data table over the real hash-chained trail, newest first, paged on the server, with filters for the kind of actor, role, a person's id, an action prefix, record type and id, a date range, refusals only, and words in the summary or a whole trace ID (the demo fixes, below). The filters live in the address bar, so P-12's `AuditLink` (`/audit?entity=Order&id=...`) opens the right view. There is no export. The Synthetic demo data label shows. A refusal is known by how the name of its action ends (`isRefusalAction` in `packages/shared`): end a new one in `.refused`. A test reads the source of the API and fails at a name with "refus" in it that the rule does not know (#756).
  - **An event in full:** the Details button opens a side panel with who, when, where from (IP), the trace id, what changed and the hashes. Values in `changes` are masked on the server by F-1's `mask()`: a value the caller may not see is not in the response, and the panel shows the reason through `MaskedValue`. One neutral sample rule hides a refusal's `reason` from every role but the auditor and the system admin, who see it since ADR 0058 step 4 (`modules/audit/domain/audit-masking.ts`).
  - **The chain check:** a button that walks the whole chain through `AuditService.verify` and answers "Verified up to sequence N" or "Broken at sequence N", with the problem and the last sequence that still verifies.
  - **Routes** in `apps/api/src/modules/audit/`, all `GET`, all needing `audit.read` (the system admin and the auditor hold it): `/audit/events` (filters and paging), `/audit/events/:id` and `/audit/chain`. There is no route that writes, edits or deletes an event. They read only through P-9's `AuditEventRepository` and `AuditService`, to which F-2 added read methods (`search`, `findRecordById`, `lastSequence`, `sequenceOf`, `sequenceBefore`). Requests: `apps/api/requests/audit.http`. Generated hooks: `apps/web/src/lib/api/generated/endpoints/audit`. `test/http/audit-viewer.test.ts` runs against the real database, including a tampered chain.
  - **The operation log under a record,** fed from the audit trail. `EntityOperationLog` (`apps/web/src/features/audit/EntityOperationLog.tsx`) is the list filtered by record type and id, drawn with P-12's `OperationLog` and an `AuditLink`. It is shown once, as a History button on each user in the Users tab of `/governance`. To add it to another page, see [How another area feeds the operation log](#how-another-area-feeds-the-operation-log).
  - **`it.todo` tests** in `apps/api/test/http/audit-controls.test.ts`: export and retention.
- **From G-1, monitoring:**
  - OpenTelemetry traces and metrics, and `/metrics` with prom-client;
  - the `AnalyticsTracker` class (batching, consent, no personal data), a clickstream endpoint and a `ClickstreamEvent` model;
  - the AI usage and cost screen, reading real usage records;
  - the observability and clickstream screens, on mock data, with `it.todo` tests.
- **From the platform:** the shared roles and permissions (P-7); helmet, CORS and rate limiting (P-8); `AuditEvent` with its append-only trigger and the hash-chained writer (P-9); sessions, the permissions guard and the default matrix (P-10); the masked value, confidence badge and audit link components (P-12); the AI usage records (P-17); the help guide, which tells people how your pages are used, so that what you rename or move there changes in its page too ([how](../../CONTRIBUTING.md#the-help-guide)); and live updates (P-15), which ask your policy which lists a role may hear of ([what a new table or page adds](../architecture/live-updates.md)).
- **Generated hooks and mocks (planned: P-26):** the base's screens use the typed TanStack Query hooks and MSW mocks that orval generates from the API's OpenAPI spec, through the web app's `ApiClient`. Regenerate them when your routes change; CI fails when they are out of date.

## How another area feeds the operation log

Area 2 and area 3 wire their own detail pages; F-2 does not edit them. Two steps:

1. **Write events with a record type and id** when the record changes: `AuditService.record({ entityType: "Order", entityId: order.id, summary: "...", ... })`. The summary is the sentence the log shows as "what changed", so write it as one ("Rachel Goh approved SO-20261102-0001"), and keep any value a masking rule would hide in `changes`, not in the summary.
2. **Drop the component at the foot of the page:** `<EntityOperationLog entityType="Order" entityId={order.id} subject="order SO-20261102-0001" />` from `@/features/audit/EntityOperationLog`. It reads `GET /audit/events?entityType=...&entityId=...` through the generated hook, maps each event to a row of P-12's `OperationLog` (`toOperationRows`), adds the `AuditLink` and the Synthetic demo data label, and renders nothing for a role without `audit.read`.

If you need a different layout, call `useAuditViewerList({ entityType, entityId, pageSize })` yourself and pass `toOperationRows(data.data)` to `OperationLog`.

## The authorisation policy (F-3)

F-3 brings the first real policy ([ADR 0041](../adr/0041-the-authorisation-policy-with-approval-limits.md)):

- **One chain of rules** in `apps/api/src/modules/governance/domain/`:
  - The rules are `system-admin`, `permission`, `approval-route` and `approval-limit`, in that order, and the first refusal wins.
  - The guard runs the first two through `GovernancePermissionPolicy`.
  - An area runs all four through `AuthorisationService.enforce`.
- **The approval setup table**, `ApprovalUserSetup`: Business Central's Approval User Setup plus `awayFrom` and `awayUntil`.
  - Every change goes through `ApprovalSetupService.save`, which audits the before and after.
  - `seedApprovalSetups` writes the sample chain.
- **Tests:** a unit test beside each rule, and `apps/api/test/http/governance-controls.test.ts` against the real database, through a stand-in route that only the test app registers.

### How another area asks the policy

Import `GovernanceModule`, inject `AuthorisationService`, and ask before you act, before you open your transaction:

```ts
await this.authorisation.enforce(
  {
    actor: { userId: auth.user.id, role: auth.user.role },
    action: "spr.approve",
    resource: { type: "Spr", id: recordNo },
    amount: sprTotal,
    requesterUserId: raisedByUserId,
  },
  { ip: req.ip ?? null, traceId: requestIdOf(req) },
);
```

- **A refusal** throws the standard 403 `FORBIDDEN` and is already audited, so let it through.
- **To route a task,** `deciderFor(requesterUserId)` says who should receive it: the approver, their substitute, or the person the absent approver escalates to.
- **Take `requesterUserId` and `earlierDuties` from your stored records,** never from the request body: the SPR's raisedBy, the payment's approvedBy. A caller that copied them from the body would let anyone name someone else and pass the rules they guard.

For a payment step, add who did each earlier duty on the same record (F-4):

```ts
await this.authorisation.enforce(
  {
    actor: { userId: auth.user.id, role: auth.user.role },
    action: "payment-hold.clear",
    resource: { type: "Payment", id: payment.no },
    earlierDuties: { "vendor-payment.approve": payment.approvedByUserId },
  },
  { ip: req.ip ?? null, traceId: requestIdOf(req) },
);
```

### The absence and escalation rule (Q-6)

**Replaced by [the approver group](#the-approver-group-252) once `APPROVER_GROUP` is on.** Until area 2's #251 turns it on, this is still the rule, unchanged, and #280 removes it afterwards.

An open rule, configuration until Spectra answers [Q-6](../client/questions-for-client.md) (A-23, A-24):

1. The requester's approver (their Approver ID) decides.
2. While the approver is away, or disabled, their substitute decides. Away means from `awayFrom` until `awayUntil`, or until cleared when there is no end.
3. If the substitute is not set, is the approver themselves, has no setup, is disabled or is away too, the request escalates to the absent approver's own Approver ID. The seed points it at Management.
4. One level only. If that person cannot act either, nobody may decide, and the policy refuses.

**Nobody can be their own substitute:**

- `save` refuses it;
- a `CHECK` in the table refuses it;
- the chain treats such a row as having no substitute.

**Whose limit a substitute uses** is being confirmed with Richie.

- Today it is their own: `SUBSTITUTE_LIMITS = "own"` in `domain/approval-limit-rule.ts`.
- Flipping it to `"approver"` changes nothing else, and the unit tests cover both settings.

## No self-approval and segregation of duties (F-4)

F-4 adds three rules to the same chain ([ADR 0044](../adr/0044-no-self-approval-and-segregation-of-duties.md)). F-5 adds two more, [below](#the-bank-detail-hold-f-5). F-4's order is:

1. `system-admin`
2. `permission`
3. `no-self-approval`: whoever raised a request never decides it, as the approver, a substitute or through an escalation. It compares user ids, so a change of role changes nothing.
4. `own-setup`: nobody changes their own approval limits or substitute, even holding `roles.manage`. `ApprovalSetupService.save` asks the policy whenever a person makes the change.
5. `segregation-of-duties`: the pairs in `SEGREGATED_DUTIES`, below.
6. `approval-route`
7. `approval-limit`

**The chain never hands a request back to its requester.** Wherever the requester appears on it, they are passed over like someone away, and the request moves on. If that leaves nobody, the refusal records that the only person who could decide raised the request.

**The duties kept apart**, configuration until Spectra confirms them:

| Earlier duty                        | Rules out, on the same record                                            |
| ----------------------------------- | ------------------------------------------------------------------------ |
| `spr.raise` (the requester)         | `spr.approve`                                                            |
| `spr.route` (the coordinator, #252) | `spr.approve`                                                            |
| `vendor-payment.approve`            | `payment-hold.clear`                                                     |
| `vendor-bank.change`                | `payment-hold.clear`, `vendor-payment.approve`, `vendor-payment.release` |

Confirming a customer's payment (`customer-payment.confirm`) and paying a vendor (`vendor-payment.approve`, `vendor-payment.release`) are separate actions, and the customer's payment sits in no pair.

### Still to come

- **Area 2's payment steps** call `enforce`. Until they do, the payment pairs have no real caller. F-5 records who changed a vendor's bank details, and fills that part in itself.
- **`payments.post`** is held by no role by default, so the vendor payment actions are refused for everyone until the matrix grants it.
- **Azri** points `POST /workflows/sprs/:no/approve` at `decideSpr`, which already calls `enforce`. Today the route still uses the mock overlay, so E2E #3 through it stays `it.todo`.
- **The routes** to read and change a setup (`roles.read`, `roles.manage`), in a follow-up pull request that P-66's form needs.
- **The data scope,** as a second slice once Q-17 is answered.

## The bank-detail hold (F-5)

When a vendor's bank details differ from what is stored, nobody pays that vendor until two people have dealt with it ([ADR 0050](../adr/0050-the-bank-detail-hold.md)). The open rules wait for Spectra's answers to [Q-15 and Q-49](../client/questions-for-client.md#from-our-business-central-notes).

**No full number is stored or logged.** `BankDetails` (`governance/domain/bank-details.ts`) holds it in memory only, and cannot be printed. What is kept is a keyed fingerprint and a last-four mask per field. A reason with an account number in it is refused. `GovernanceModule` reads the key from `BANK_FINGERPRINT_KEY`. Without one nothing can be compared, so every report opens a hold, and the API logs one warning at startup.

The chain is now:

1. `system-admin`
2. `permission`
3. `bank-detail-hold`: while a hold is open, nobody approves or releases a payment to that vendor. The refusal names the hold.
4. `no-self-approval`
5. `own-setup`
6. `segregation-of-duties`: F-4's rule, with two more rows, so whoever changed the details can neither verify nor clear, and whoever verified cannot clear.
7. `hold-verification`: the state of the hold.
8. `approval-route`
9. `approval-limit`

### How areas 1 and 2 use it

Import `GovernanceModule` and inject `BankDetailHoldService`. Nothing else is needed.

```ts
// Area 1: when a person confirms a vendor PI or invoice, or a record edit arrives.
const report = await bankHolds.reportDetails(
  {
    vendorNo,
    details: { bankAccountNo, swiftCode, iban },
    source: "vendor-pi",
    sourceRef: documentNo,
    changedByUserId: confirmedByUserId,
  },
  { actor, ip, traceId },
);
// "match", "no-details", or "held" with holdId and differingFields.

// Area 1: the first read of a vendor's record. Never from a PI.
await bankHolds.recordFirstSight(vendorNo, [{ accountCode, details }], by);

// Area 2: to show a hold. Includes blockedReason.
const holds = await bankHolds.openHoldsFor(vendorNo);

// Area 2: before paying. A vendor payment without vendorNo is refused.
await authorisation.enforce(
  {
    actor: { userId: auth.user.id, role: auth.user.role },
    action: "vendor-payment.release",
    resource: { type: "Payment", id: paymentNo },
    vendorNo,
  },
  { ip: req.ip ?? null, traceId: requestIdOf(req) },
);
```

- **Take `vendorNo` and `changedByUserId` from your stored records,** never from a request body. Match vendors on their Business Central number, never their name.
- **`changedByUserId`** is whoever edited the record or confirmed the document's fields. It is null only when no person did.
- **Call `recordFirstSight` with all of a vendor's accounts at once.** It never overwrites what is stored, and adds nothing to a vendor that has any.
- **A refusal** is F-1's generic 403. The reason and the hold ID are in `decide()` and the audit trail, and a screen uses `openHoldsFor`.

### Clearing a hold

| Step   | Who                                                                          | Route                                           | Needs                                                                                                                                      |
| ------ | ---------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Verify | Finance (`payments.confirm`), not the person who changed the details         | `POST /governance/bank-holds/:id/verifications` | Who, from the session; when; the outcome; a reason; for a confirmation, that the contact came from the stored record, not the new document |
| Clear  | A second approver (`approvals.decide`), not the changer and not the verifier | `POST /governance/bank-holds/:id/clear`         | A reason, and a resolution that matches the latest verification                                                                            |

- **`accept-new-details`** follows a confirmed verification, and the new details become the stored ones.
- **`keep-stored-details`** follows a rejected one. The stored details stand, and the audit trail records "suspected fraud: details rejected".
- **A rejected verification** keeps the hold and records why. A later verification can supersede it.
- **A refused reason** (blank, missing, or holding an account number) is a 400 that names the field. It is audited as `governance.policy.refused` under the rule `hold-reason`, without its text.
- **"needs a different Finance user"** shows on a hold when nobody except the person who changed the details could verify it. Adding or enabling a Finance user clears it.
- **A step on a hold that is already closed** is refused by the policy with a 403 and audited as `governance.policy.refused` under the rule `hold-verification` ("this bank-detail hold is already closed"). The service's own 409, "This hold changed while you were working on it", is reached only when the hold closes or gains a verification between that check and the transaction: a race, which is not audited (#378).

### Still to come for the hold

- **Area 1:** call `reportDetails` for a vendor's invoice and for an edit of a vendor's record. A vendor's PI is done, below.
- **Area 2 and P-104:** call `enforce` with the stored `vendorNo`, and show `openHoldsFor`.
- **`payments.post`** is held by no role, so vendor payments are refused for everyone until P-104's permission is decided.
- **Events:** the bus is there since 27 Dec (P-15, [how to publish one](../architecture/domain-events.md)). `payment.holdRaised` and `payment.holdCleared` are not published yet.

### A vendor's PI, since 27 Dec (#633)

Area 1 calls the hold now ([ADR 0113](../adr/0113-a-person-says-who-a-proforma-invoice-asks-to-be-paid.md)). Angelyn reviews what it added to area 4's code:

- **Before the document is confirmed:** `seal` turns the numbers into fingerprints and last-four masks, which is all that area 1 stores, and `compare` says what a report would find. It holds nothing.
- **When it is confirmed:** `reportSealed`, in the same transaction. `reportDetails` is still there, and does both steps for numbers in hand.
- **What is stored for a vendor:** `recordFirstSight` stores the accounts of a vendor that nobody has met, all of them together, from its Business Central record. It does nothing once one is stored, so an account that turns up in the record later is a change that two people accept. The seed runs `seedVendorBankBaselines`, which goes through it now: it stored each new account by itself before, so a second run would have trusted a later one.
- **For a page that says only that much:** `openHoldCount`.
- **To see it work:** upload `apps/web/public/demo-documents/vendor-pi-po-0061-other-account.pdf` as Support, say that it is V-0003's, and confirm it. `vendor-pi-po-0061.pdf` is the same paper with the account on record, and holds nothing.
- **In a browser test:** `apps/e2e/tests/vendor-bank-details.spec.ts` is E2E #4, step 2. `openHoldsOf` and `closeHoldsOf` (`apps/e2e/src/bank-holds.ts`) read a vendor's open holds and close them. Finance's and the approver's steps go through the API, because no page shows them a hold yet.
- **In the audit trail:** `document.payee-decided` says how each detail was given. Two words are worth a look: `TYPED_OVER` (another number than the printed one) and `NONE_OVER` (none, where the page may print one).
- **The rule for AI destinations** has a line of its own, `real-restricted-data`: real data classed as restricted goes to no provider, whatever a rule is widened to. The jobs that read a document send a PI, an invoice and every page whose type nobody has decided as restricted. Spark sends the text of a person's own upload as confidential, and only a synthetic one (ADR 0092).
- **Tests:** `governance-first-sight.test.ts`, `documents-payee.test.ts`, and one case in `governance-domain.test.ts`.

## The approver group (#252)

Spectra's process: a coordinator, a Support user, routes each SPR to three management approvers, any one of whom decides, and hands it back ([ADR 0056](../adr/0056-the-approver-group-replaces-the-approval-chain.md)).

- **The group** is every enabled user with the `APPROVER` role except the requester. Absence moves nothing, and Management is not in it.
- **Limits** are switchable, with none set: `APPROVAL_LIMITS=off|on`, off by default. While they are on, only the approvers whose own limit covers the amount may decide.
- **The coordinator** holds `spr.route`, with `spr.read`, and never decides: Support has no `approvals.decide`, and whoever routed an SPR may not decide it. There is no coordinator role, so Support is an assumption until Spectra answers Q-50.
- **A temporary switch, `APPROVER_GROUP=off|on`, off by default.** While it is off, the old chain above decides, unchanged. #251 turns it on, and #280 then removes the switch, the old chain, `deciderFor`, substitutes and away dates.
- **Code:** `domain/approver-group.ts` (the group, a pure function), `ApprovalRouteRule` (both paths), `AuthorisationService.approversFor`, and the `spr.route` action with its duties pair.
- **Tests:** `approver-group.test.ts`, `approval-route.test.ts`, and three blocks in `test/http/governance-controls.test.ts`: the group, the group with its limits on, and the coordinator. F-3's block also proves that the switch off keeps the old chain.

### How area 2 uses it

Area 2 routes, records the decision and refuses a second one. Area 4 says who may decide, and refuses who may not.

```ts
// 1. Before routing: the coordinator asks the policy; area 2 stores who routed it.
await authorisation.enforce(
  {
    actor: { userId: auth.user.id, role: auth.user.role },
    action: "spr.route",
    resource: { type: "Spr", id: spr.recordNo },
    requesterUserId: spr.raisedByUserId,
  },
  { ip: req.ip ?? null, traceId: requestIdOf(req) },
);

// 2. Whom to route to: each is { userId, displayName }, never an email.
const { approvers, reason } = await authorisation.approversFor({
  requester: spr.raisedByUserId,
  action: "spr.approve",
  amount: spr.amount,
});
// An empty list comes with a reason to show. Otherwise each approver gets the task.

// 3. A decision: any one of them may make it, and the first one closes the SPR.
await authorisation.enforce(
  {
    actor: { userId: auth.user.id, role: auth.user.role },
    action: "spr.approve",
    resource: { type: "Spr", id: spr.recordNo },
    amount: spr.amount,
    requesterUserId: spr.raisedByUserId,
    earlierDuties: { "spr.route": spr.routedByUserId },
  },
  { ip: req.ip ?? null, traceId: requestIdOf(req) },
);
```

- **Take the requester, who routed it and the amount from area 2's stored SPR,** never from the request body.
- **A second decision** on an SPR already decided is area 2's 409, audited on area 2's side. Area 4's policy is not asked.
- **`deciderFor` is deprecated.** It still works, and still decides who may approve while `APPROVER_GROUP` is off. Area 2 stops calling it in #251: `spr-routing.service.ts`, `spr-approval.service.ts` and `workflows.service.ts`.
- **Turning the group on** is #251's, because it changes who may decide, so area 2's tests for the old chain change with it.
- **Until #251,** a request the old chain escalates to Management while the approver is away is decided by Management only while the group is off. Once it is on, Management decides no SPR.

## Finding and undoing on the matrix (F-8)

**Search and filters.** The matrix has a search box, a role filter and a permission group filter, in `MatrixFilterBar.tsx`, on the shared `SearchBox`, `FilterSelect` and `FilterChips`. The filtering is one pure function, `filterMatrix` in `matrixFilter.ts`, which searches a permission's label and key.

- The filters live in the address bar (`q`, `role`, `group`), so a view can be shared.
- A role filter leaves one column and a group filter leaves those rows.
- The groups go by the word before the first dot of a permission's name. One nobody has grouped is listed under Other.

**Undo.** A switch ends with a toast that offers Undo, for 10 seconds or with Ctrl+Z. Undo is the same save as the change, so a refusal shows its trace ID and the switches wait for it. On the server it is one more change with its own audit row, and the row of the change it reverses stays.

**Copying a role has no Undo,** because nothing keeps the target's old rows. A second step says so before anything is sent, and the audit trail keeps the change.

**The matrix's own refusals are audited (#378).** A locked cell (one the system admin never holds, or one a role always keeps, such as the system admin's `roles.manage`) and a copy of a role onto itself still answer 409 with the same words, and now leave a row: `governance.permission.refused` for one cell, `governance.role.copy.refused` for a copy, each with its `rule` (`locked-cell` or `same-role`) and, for a locked cell, the permission and its `lock`. The rules throw `MatrixRuleRefusedError` (`matrix-rules.ts`), and `matrix.service.ts` records it after the transaction has rolled back, so the row stays. Tests: `governance-domain.test.ts` and `test/http/governance.test.ts`.

**E2E #3 in a browser** is in `apps/e2e/tests/governance.spec.ts`. A script calls the SPR approval route as Warehouse, with no page involved, and gets the 403 envelope with its trace ID. The system admin then opens the audit viewer, filtered to that route and role, and the newest row's details must show that trace ID. A refusal's record is the route pattern, not the SPR number, so the trace ID is what proves the row is this call's. This covers the direct call and its audit row. F-9 adds a refusal's reason, which the system admin reads in full ([Audit viewer polish](#audit-viewer-polish-f-9)). The self-approval step of E2E #3 is not in it.

## What's yours to build

**Starter stories,** ready to pull on the board (planned: P-2 seeds them):

- **F-3: the authorisation policy with approval limits,** enforced on the server.
- **F-4: no self-approval and segregation of duties.**
- **F-5: the bank-detail hold,** cleared only by Finance and a second approver.

**What F-2 deliberately leaves to you,** and what is queued:

- **F-9: audit viewer polish:** the pickers for the person and the action, the link to the broken event, and the browser test are built ([below](#audit-viewer-polish-f-9)). Saved views on the server and a chain check that runs in the background are still to come.
- **F-10: a picture of the hash chain** on the chain check card is built ([below](#the-chain-picture-f-10)).
- Export, retention, anchoring and scheduled verification, and the dashboards: see the deeper work below. None is started, so none is half-done.

**What F-1 deliberately leaves to you** (nothing below is written, so none of it is half-done):

- the real matrix for all nine roles: the base's sample grants for approvals and payments are a starting point;
- enforcing the data scope (filtering lists by brand or by owner), and the brand ownership question (Q-17);
- the masking rules for bank details and prices, and the classification of each field;
- the real rules for data sent to AI: the base only has the safe default;
- no self-approval and segregation of duties (F-4): the contracts exist, the rules do not. F-3 brought the limits and substitutes, above;
- the bank-detail control (F-5);
- a policy class under the `PermissionPolicy` token that runs your rules in a chain (ADR 0012, point 7): F-3 wrote `GovernancePermissionPolicy`, and putting it behind the token is Richie's one line;
- the seed added missing pairs back, so a permission you revoked returned on the next seed: settled in F-8, a pair revoked on the matrix stays out ([ADR 0053](../adr/0053-revocations-survive-the-seed-and-the-masking-sample-reads-the-matrix.md)).

**What G-1 deliberately leaves to you** (the monitoring wiring works; the work that needs judgement is yours):

- the real dashboards in Grafana for traces, metrics and logs, and the budgets and alerts for the AI's cost (Weeks 14 to 16, Sprints 13 to 15);
- replacing the mock observability and clickstream summaries with real reads (the clickstream summary reads `ClickstreamEvent`), and filling in the `it.todo` tests;
- which events beyond `page_view` the product should count, and what an alert should wake someone for;
- deciding whether Prometheus should scrape the API, and how the token is given to it;
- polish nobody needs this week: the nginx policy for the Sentry origin, a settings page for the analytics choice and a browser test of the consent flow (backlog G-2).

**The deeper work,** for the A-level depth:

- the real role-permission matrix for all nine roles, and the data scope by brand (Q-17);
- the masking rules for each role, each with its reason;
- classification of every sensitive field, and the rules for what may go to which AI provider (R-03 in [GRS by design](../grs/grs-by-design.md));
- delegation beyond F-3: whose limit a substitute uses (being confirmed, `SUBSTITUTE_LIMITS`), and escalation past one level;
- audit export and retention per record type (F-2 left both out: the `it.todo` tests name the cases);
- anchoring the latest audit hash outside the database, and scheduling the chain check (both are in the backlog under F-2);
- the real masking rules for an event's `changes`, in place of the one sample rule;
- the audit dashboards;
- E2E #3, end to end, and in E2E #4 the steps of Finance and the second approver on a page;
- the real dashboards, budgets and alerts for traces, metrics, clickstream and AI cost, in Weeks 14 to 16 (Sprints 13 to 15);
- the PDPA framing in [GRS by design](../grs/grs-by-design.md#risk-register) (R-04), kept current. Never claim that the prototype is PDPA compliant.

## The seed and the masking sample (F-8)

Two of F-1's loose ends, settled in [ADR 0053](../adr/0053-revocations-survive-the-seed-and-the-masking-sample-reads-the-matrix.md).

**A revoked permission stays revoked.** Revoking on the matrix, by a switch or by copying a role, records the pair in `RevokedRolePermission` (`governance.prisma`) in the same transaction as the change and its audit event, and granting it again forgets it. `MatrixService` is the only writer. The seed's role permissions step calls `seedRolePermissions` (`modules/governance/role-permission-seed.ts`), which adds `pairsToSeed(DEFAULT_ROLE_PERMISSIONS, revoked)`: every default pair except those rows. A default pair that is missing with no row is still added, so a permission a later story brings reaches an existing database, and the seed's line says how many default pairs stay out. A release of the server does not seed, so it runs that one step by itself (`apps/api/src/database/permissions/`, #804). It holds off changes of the matrix meanwhile, and writes one `governance.permission.granted` event, by the system, for each pair it adds. Only the empty matrix of a new server is filled without them.

- **The limit:** a revocation made before F-8 has no row, so it comes back once on the next seed. Revoke it again on the matrix and it stays out.
- **Tests:** `pairsToSeed` in `governance-domain.test.ts`, and `test/http/governance.test.ts` runs the real seed against the real database.

**The masking sample reads the matrix.** Who sees the sample note is the row `masking.customerNote`, held by default by the five roles the hard-coded rule named. `PolicyService` reads the live matrix and builds the note's rule with `sampleNoteRule` (`domain/masking.ts`), so a system admin shows or hides the note for a role from the matrix, with no code change. The Masking tab says so and links to the row, and reads the sample again each time it opens. `SAMPLE_RULES` keeps the default roles for the callers in areas 1 and 3 that mask with it; only the sample reads the matrix.

## Ready for the Week 5 demo

On 14 Nov a walk through the demo as every role, on a Docker build, found nine gaps in Area 4's screens. They are fixed, with two ideas from Azri's #270:

- **The audit log** fits its card at 1440 px, so Details is in view without scrolling sideways (a browser test in `governance.spec.ts` checks it). Its search also finds a whole trace ID, such as one quoted from a refusal, and an event's trace ID has a copy button.
- **The audit log's record IDs and filters,** after #270: a UUID shows its first characters, with the whole in its title and a copy button, and the eight filters fold behind "More filters", which opens by itself when one is in use. The action code stays in view, and the search box and its trace ID hint sit outside the fold.
- **The matrix** tells a read-only role, such as the auditor, that it may read the matrix, and names what changing it needs in the matrix's own words.
- **Each role sees only the governance tabs it may use:** the Users tab needs `users.read`. Hiding a tab is not the control; the server refuses on its own.
- **Monitoring** keeps its tab in the address bar (`?tab=`) and, after #270, opens on Observability, listed first. A link to `?tab=aiUsage` opens AI use. The clickstream names roles as the rest of the app does.
- **Settings:** the analytics choice is a radio group that marks the chosen setting, as the Appearance choice does.
- **Wording:** the AI tab's classifications use the badges' words, and "trace ID" is written the same way in every Area 4 text, which `wording.test.ts` checks.

## Audit viewer polish (F-9)

F-9's criteria 1, 4 and 5, and the walkthrough's gaps A3 and A11, settled in [ADR 0064](../adr/0064-the-audit-filters-offer-what-the-trail-holds.md). Criteria 2 and 3 are still open on #103.

**The person and action pickers.** In the More filters fold, "Person" and "Action" replace the "Person ID" and "Action starts with" boxes. They offer what the trail holds, from `GET /audit/filter-options` (`audit.read`): each person who appears as an actor, by name, and each action name that exists. The options are read only when the fold is open, in `AuditPickers.tsx`, on the shared `FilterLookup`.

- **Names only.** The server sends an ID and a name, never an email. The address bar keeps the ID, so a link opens the same view, but the screen never shows it: "Loading the name" while the names load, "Someone not in the trail" for a person who is not.
- **The action is still a prefix on the server.** A picked name finds itself, and an older link's prefix shows as "Starts with auth.".
- **When the options fail to load,** the fold shows the error with its trace ID and Try again, in place of the pickers. The list itself still loads.

**A broken chain and the events around it.** `around=<sequence>` on the list returns the events within five sequences either side (`AROUND_RADIUS`), with the other filters. When the chain check finds a break, `ChainCheckCard.tsx` links to "Open event N", which opens the event over its neighbours, and to "Show the events around it". The centred row is marked Centre, a chip clears it, and a sequence that is not a whole number above zero is not sent: `auditQuery.ts` says why.

**The fifth criterion in a browser** is in `governance.spec.ts`. A script refuses a Warehouse call to the SPR reject route. The system admin filters to refusals with the pickers, opens the newest, and reads the reason in full, because step 4 of [ADR 0058](../adr/0058-seven-roles-six-teams-and-an-administrator.md) made it an unmasked reader. The criterion asks for an auditor who sees a masked value. No default role reads the trail masked, and a spec may not grant one, because the specs run side by side. So the masked side is in `audit-viewer.test.ts`: Warehouse is given `audit.read` for one block and gets the reason masked, with why. Step 5 stopped signing in as the auditor (#682). No masking rule is added for an SPR's amount, because whoever reads the trail needs the amounts.

**The matrix filter** lists `masking.customerNote` under its own group, Masking, instead of Other (`matrixFilter.ts`).

## The data scope off the matrix (#268)

The matrix no longer shows the data scope, and Copy a role leaves the target's scope as it was ([ADR 0065](../adr/0065-the-data-scope-stays-off-the-matrix.md)). No list reads the scope yet, so a control for it changed nothing a person could see.

- **What stays:** `RoleDataScope`, its defaults, the scope in the matrix's read, and `PUT /governance/matrix/:role/data-scope`, so enforcing the scope later needs no migration.
- **What a copy records:** the permissions granted and revoked, and no scope.
- **Enforcing it** is a story of its own: it needs brand ownership (Q-17) and a filter in each area's lists, and brings the selector back with it.
- **Tests:** `GovernancePage.test.tsx` ("offers no data scope control", and the copy dialog's words) and `test/http/governance.test.ts` ("leaves the target's data scope as it was").

## The chain picture (F-10)

The chain check card draws the chain above its words: glass blocks in a row, lit when they verify, with the break tilted and red and its link snapped ([ADR 0066](../adr/0066-the-chain-picture-is-a-shader-on-glcanvas.md)).

- **Where:** `apps/web/src/features/audit/chain/`.
  - `chainModel.ts` turns what the check returned into blocks.
  - `chainShader.ts` is the fragment shader.
  - `ChainPicture.tsx` puts it on the kit's `GlCanvas`, with the numbers under it. `ChainCheckCard.tsx` loads it as a lazy chunk.
- **Only what the check returns:**
  - The only numbers are the newest verified sequence and the break, because sequence numbers can have gaps.
  - Nothing is drawn after a break, because the check stops there.
  - A running check shows a looping light, not a count, because the check reports no progress.
- **Motion:** only while checking, and while the blocks light after it; a still picture under reduced motion; plain CSS without WebGL2. The picture is `aria-hidden`, and the words stay the result.
- **The red block** opens the broken event when clicked, the same link as "Open event N" (`brokenEventPath` in `ChainCheckCard.tsx`). It is for a mouse only, out of the tab order: the keyboard and a screen reader use "Open event N".
- **Tests:**
  - `chainModel.test.ts`: every state, and no number the check did not send.
  - `ChainPicture.test.tsx`: the uniforms on a recording WebGL stub, and that it rests when not checking.
  - `AuditPage.test.tsx`: the numbers on the card.
  - `apps/e2e/tests/audit-chain.spec.ts`: as the system admin, a real canvas, so the shader compiles, and `checkPage`; and a click on the red block, on a staged break, opens the event.

## The governance pages' findings (#276)

Four findings from the walk of 15 Nov as the system administrator and the auditor.

- **Your own row on the Users tab** has no Disable, since the server refuses it: someone else has to lock an administrator out. A "You" badge marks the row, and History stays. A refused change says the server's own reason and its trace ID in the toast; the panel above the table is for an access refusal only. The row's buttons are in `UserRowActions.tsx`, and the toggle in `useUserToggle.ts`.
- **The refusal is audited:** an administrator who tries to disable themselves leaves a `user.disable.refused` row, with the rule `no-self-disable`, written before the transaction so it stays (`users.service.ts`).
- **Copy a role** opens with no roles chosen, and Copy stays off until two different roles are. It says what the target gains and loses, from the matrix the page holds (`copyChange.ts`, `CopyChangeNote.tsx`), and the confirmation says it again. A copy that would change nothing says so.
- **The Refusals tab** fits a phone: each sample column may shrink, the JSON scrolls in its own box, and the sample trace ID wraps.
- **The audit log at 1440 px** fitted its card already, since #272. Its browser test now also checks that the side panel is open.
- **Tests:** `UsersTab.test.tsx`, `CopyRoleDialog.test.tsx`, `copyChange.test.ts`, `test/http/auth-guards.test.ts` (the audited refusal), and two browser tests in `governance.spec.ts`. The Refusals test measures the main panel itself. `checkPage` measured only the document then, and measures the panel too since #376.

## The administrator's own role (#383)

The system admin can change its own role, and from ADR 0058's step 6 it is the only role that reads the trail of that change. So the approvers are told, and two actions are locked ([ADR 0067](../adr/0067-the-approvers-are-told-what-the-administrator-gives-itself.md)).

- **Two more locks:** the system admin never holds `spr.route` or `documents.upload`. The same list drives the matrix's refusal (409, audited), the permissions guard and the policy's system admin rule, so a row put in the table another way is still refused.
- **The approvers are told.** When the System admin role gains a permission on one cell, or anything in a copy onto it, a `GovernanceNotice` is written in the same transaction, and the grant's audit row names it (`noticeId`). A revocation, another role, or a grant already held writes nothing.
  - **Who reads them:** only `approvals.decide` holders, at `GET /governance/notices` and `POST /governance/notices/:id/read`. The system admin never holds it.
  - **Read state** is per person, and marking one read is audited once (`governance.notice.read`).
  - **On screen:** the bell adds the unread notices to its count and lists them first, each with "Mark as read". Its name holds the number on its badge, then both counts: "Notifications: 10 (8 reminders, 2 notices)". A mark that fails says the server's reason and its trace ID in a toast, as the Users tab does, and the notice stays unread. The section is `features/governance/notices/AdminNotices.tsx`, and the bell calls `useAdminNotices` only for a role that decides approvals.
- **The approver keeps `approvals.decide`,** locked on, so the administrator cannot take it away to hide its notices. A copy onto the approver role from a role without it is refused too.
- **The seed repairs a broken lock:** a never-cell held, or an always-cell missing, from a script or an older database. Each repair has its own audit row by the seed, and a second run records nothing (`repairLockedCells` in `role-permission-seed.ts`, `lockRepairs` in `matrix-rules.ts`). A release runs the same step (#804), so it repairs one too, also under the seed's name.
- **No route changes an account's role.** The Users tab only disables and enables. A test pins this, so a story that adds a role change has to think about the notice.
- **Code:** `governance-notice.repository.ts`, `governance-notice.service.ts`, `governance-notice.controller.ts`, and `tellApprovers` in `matrix.service.ts`. The contract is `packages/shared/src/governance/notices.ts`.
- **Tests:** `test/http/governance-admin-notices.test.ts` (ten cases, including a grant that does not commit and leaves no notice, and a copy refused by each new lock), `governance-controls.test.ts` (the two locks at the guard and the policy), `governance-domain.test.ts` (the lock repairs), `AdminNotices.test.tsx` and `Notifications.test.tsx`.

## A demo sign-in and the roles (#730)

Anybody may take a demo sign-in, so it sees the matrix and never changes it ([ADR 0125](../adr/0125-a-demo-sign-in-sees-the-roles-and-never-changes-them.md)).

- **The rule** is `DemoSessionRule` in `domain/policy-rules.ts`, the last of `ROUTE_POLICY`. It refuses what `NEVER_IN_A_DEMO_SESSION` in `packages/shared` names, today `roles.manage` alone, unless the request says that the person signed in with a password. The guard says it from the session. `MatrixPermissionPolicy`, which yours replaces, asks the same list.
- **To change a role while you work,** sign in with `system.admin@example.test` and `DEMO_PASSWORD`. A test does the same: `adminByPassword(t)` over HTTP, `passwordSessionFor("SYSTEM_ADMIN")` on the web, and `signInAs(page, "SYSTEM_ADMIN", { by: "password" })` in a browser.
- **A new route that changes what the roles may do** asks for `roles.manage`, and is covered by that.
- **On screen** whoever only reads sees a tick or nothing in a cell (`MatrixCell.tsx`), and the line under the title says why nothing can be changed. Pictures: [the demo's System admin](../design/screenshots/area-4/roles-demo-admin-1440-light.png), [on a phone](../design/screenshots/area-4/roles-demo-admin-390-light.png) and [the auditor](../design/screenshots/area-4/roles-auditor-1440-light.png). The set `roles` of the pictures workflow takes them.
- **Tests:** `governance-permission-policy.test.ts`, `matrix-permission-policy.test.ts`, `test/http/governance.test.ts` (each change refused and audited, and the session does not list the right), `GovernancePage.test.tsx` and `governance.spec.ts`.

## The live demo starts fresh every night (#731)

At 03:30 Singapore time the live demo goes back to its sample data ([ADR 0126](../adr/0126-the-demo-goes-back-to-its-sample-data-every-night.md)). For this area that means:

- **The audit trail starts again.** It begins with the seed's events. The event `demo.reset` says how many events went and names the copy that holds them. The append-only trigger is off inside that one transaction only, and only where the settings and the database both say that this is the demo (`database/demo-reset/demo-only.ts`). `test/http/demo-reset.test.ts` checks the chain afterwards, and that no row can be changed or deleted.
- **Accounts, two-step, profile pictures and the role matrix** are as the seed makes them, every morning.
- **What real AI providers were asked stays** in `AiUsageRecord`, because the daily limit counts it. The mock's rows go.
- **A new table of yours** is emptied with the others, and you have nothing to add. If it names a stored file, call the field `objectKey`, as the others do, and add the table to `DemoResetRepository.fileKeys()`. A test finds the field and fails until you do.

## Audit packs (#232)

Area 1's audit packs take many papers out in one download ([ADR 0131](../adr/0131-an-audit-pack-is-made-while-it-is-sent.md)). Angelyn reviews three things:

- **The permission,** `auditPacks.build`: Support and Finance by default, and locked against the System admin in `NEVER_FOR_SYSTEM_ADMIN`. Both routes also ask for `orders.read`, `documents.read` and `workflows.read`. The pages offer a pack to whoever has all four (`useMayBuildPack.ts`), and the server decides again.
- **The rule for a vendor's bank account.** `documents/domain/vendor-account-rule.ts` asks the masking rule of `vendor.bankAccountNo`, so whoever sees the number in the vendor's record gets a paper that may print it, and nobody else gets a colleague's.
- **The audit row,** `audit-pack.built`: the scope, the orders, the files, the papers without one, the size, the SHA-256 of the file, how long it took and whether it was a demo sign-in. `audit-pack.broken-off` says what had left of a pack that did not arrive whole.

The tests are `test/http/audit-packs.test.ts`, `audit-pack.auditor.test.ts` and `vendor-account-rule.test.ts`.

## Task and flow amounts (#275)

Warehouse and Logistics could read an order's amount on a task and in an order's flow while the Orders page hid it. The rule is one: an amount built from the selling price follows `item.unitPrice`'s rule, whichever page shows it.

- **One function:** `maskAmount(role, value)` in `masking.ts`. A missing role is nobody, so a field with a rule is hidden from it.
- **Tasks:** `toTaskView` in area 2 masks a task's amount and expected payment with the role of the person asking, never the role whose inbox is read. An SPR task's amount is a cost, and follows the item cost's rule since #382.
- **Flow:** `maskFlow` in `workflows/domain/flow-view.ts` is pure: a new object, the input untouched, a missing or unknown role masked. The route passes the role of the person asking. The amount due and each confirmed amount are masked fields.
- **Timeline text:** a payment's line says it was confirmed and not how much, since the line reaches every role.
- **Finance's confirm route** returns the plain record the caller just entered. Only `payments.confirm` opens it: Finance by default, and never the system admin.
- **Not done here:** the audit row for a confirmed payment keeps `changes.amount` in plain form, and the trail's masking has no rule for it. It is area 4's own gap, tracked apart from #275 in [#480](https://github.com/xiu2809xiu-rgb/orderpilot/issues/480).

## Reset two-step on the Users tab (#388)

An administrator resets another person's two-step from Governance, Users, after a confirmation. The route and its rules are #380's (ADR 0068, decision 9), and this story changes none of them: who may reset whom is the same.

- **The server says where it works.** The users list's `meta.resetAvailable` comes from `resetAllowedHere`, the rule the reset's refusal asks too, so the button and the refusal cannot disagree. It is false in production, and stays so after the notice of #390 until #615 lifts the refusal. The web reads the flag and checks no environment.
- **Who learns who has two-step on.** Each row's `twoStepOn` is a boolean only for a reader who holds `users.manage`. Anyone else gets null, because a list of accounts with no second step is a list of targets. An unconfirmed setup counts as off.
- **The button** shows only when the reader manages users, the row is someone else's, that person has two-step on, and reset is available. Where it is not available, one note above the table says so. Hiding the button is not the control: the server still refuses a reset it does not allow, and audits it.
- **The confirmation** says what happens: the person signs in with a password alone until they turn two-step on again, and every session of theirs ends. Focus starts on Cancel, a second press sends nothing, and there is no Undo.
- **A refusal** says the server's words and its trace ID in a toast; an access refusal is also drawn above the table.

## The notice of a two-step reset (#390)

When an administrator resets the two-step of a person who had it on, that person is told on their own Account page the next time they sign in (the reset ends their sessions). Who may reset whom is unchanged.

- **What it says:** the day and the role of whoever reset it, in words that read right ("A System admin", "An Auditor"), never the person: no id, email or name is in the answer. It names the role because `users.manage` can be given to any role. While two-step is off, it adds that the password alone protects the sign-in, with Turn it on again where setup is possible.
- **Written with the reset or not at all.** `AccountNoticeRepository.recordTwoStepReset` writes an `AccountNotice` row in the reset's own transaction, after its audit row, so a reset whose notice fails rolls back whole. A setup nobody confirmed writes none. It is its own function so that the operator script can call it too, which it does not yet (#649).
- **Only the person marks it seen,** at `POST /auth/two-step/reset-notice/seen` with the id in the body: the two-step routes are called with fixed paths. Anyone else's id, the administrator's who wrote it included, is a 404, so a reset cannot be hidden from the person. Seeing one also marks any older one, never a newer one, and only the first mark is audited (`user.two-step-reset.notice-seen`).
- **On screen:** a warning above the two-step card's rows that stays until Got it is pressed, because being shown proves nothing. Got it sends once however fast it is pressed. A mark that fails says the server's reason and its trace ID in a toast, as the bell does, and the notice stays. Once seen, a line takes its place and the focus.
- **Production:** the reset is still refused there, before anything is read or written. The bell line (#614) and the operator script's notice (#649) come first, and lifting the refusal is #615.
- **Code:** `account-notice.repository.ts`, `account-notice.service.ts` and `account-notice.module.ts` in `modules/governance`, a leaf module so that the users and auth modules can import it without a cycle, and `ResetNotice.tsx` with `resetNoticeApi.ts` in `features/governance`. The contract is `twoStepResetNoticeSchema` in `packages/shared/src/two-step-routes.ts`.
- **Tests:** `test/http/governance-reset-notice.test.ts` (eight cases, production among them), `governance-reset-notice-rollback.test.ts` (a notice that cannot be written leaves the reset undone), `ResetNotice.test.tsx` (eight cases, with axe) and the contract's cases in `two-step-routes.test.ts`. Each rule was broken on purpose and its test seen failing.

## The tracker list's order values (#291, part 1)

The tracker list (`GET /tracker/orders`) sent every role each order's value in plain form, while the Orders page masks it for Warehouse, Logistics and the System admin. The server now masks it for the person asking, with the same rule. [ADR 0105](../adr/0105-money-leaves-the-tracker-and-the-exceptions-queue-only-in-masked-fields.md) records the rules for all three parts of #291: this list now, then the exceptions queue and an order's checks.

- **One rule:** `toTrackerOrderView` in area 3's `checks/domain/tracker-view.ts` masks the value with `maskAmount`, the rule of `item.unitPrice`. It masks with the role of the person asking, never the role that holds the order, and a missing or unknown role is masked. It returns a new row and leaves its input alone.
- **Mask first:** `TrackerService.list` masks each row as it builds it, before the search, the filters, the sort and the page, so none of them reads a figure the person asking cannot see.
- **The sort:** a sort by value from a role that cannot see the values answers as no sort (late orders first, then the newest), as the Orders list does, because the order of the rows would give the hidden values away.
- **No copy kept:** the list sends `Cache-Control: no-store`, because its answer depends on who asks.
- **The contract:** `trackerOrderSchema.amount` is a masked field, and `unmaskedTrackerOrderSchema` keeps the plain figure for the server's own use (`packages/shared/src/checks.ts`).
- **On screen:** Home's overdue block and the kit sheet draw the Orders page's mask, with the reason, in place of the figure. Since #734 the block asks for the late orders with no sort, and only its first order shows a value. No masked role has it in the default matrix: Warehouse and Logistics have an inbox, and the System admin gets the business rules.
- **Not done here:** an order's checks (`GET /tracker/orders/:orderNo`) still send plain figures: they are part 3 of #291. The exceptions queue is part 2, below.
- **Tests:** `test/http/governance-tracker-list-prices.test.ts` (nine cases: no figure anywhere in the answer for Warehouse, Logistics or a System admin given the tracker, every figure for the roles with prices, the person asking decides, the Orders page agrees, the sort both ways, and `no-store`), `tracker-view.test.ts`, three cases in `checks.test.ts`, the contract's case in `packages/shared`, `HomeBlocks.test.tsx` and `TableSection.test.tsx`. Each rule was broken on purpose and its test seen failing.

## The exceptions queue's values (#291, part 2)

The exceptions queue (`GET /exceptions`) sent every role that reads it the price check's expected, found and difference values in plain form, and the price check's summary printed both prices. The server now masks each value for the person asking, with the rule the Orders page and the tracker use, and no summary names a price. [ADR 0105](../adr/0105-money-leaves-the-tracker-and-the-exceptions-queue-only-in-masked-fields.md) records the rules.

- **One rule:** `toExceptionView` in area 3's `checks/domain/exception-view.ts` masks a price check's three values with `maskAmount`. A count of units and a shipping date go through area 4's `mask` under a field of their own (`exception.expected`, `exception.actual` and `exception.difference`), which no rule names, so every role that reads the queue sees them, and a rule added later applies at once. It masks with the role of the person asking, never the role that should fix the exception, and a missing or unknown role sees no price.
- **A new check starts masked:** only the checks the view names as carrying no money (the quantity check and the shipping-date check) are shown. Any other check's values count as money and are masked, so a check area 3 adds later hides its figures until it is named.
- **Mask first, then search:** `ExceptionsService.list` masks each row before the quick search reads it. The search now also reads the values the person asking may see, so Support finds the price check by its price, and Warehouse, who cannot see it, finds nothing. Both counts, the total and the samples named beside it (#703), are taken after the mask, so neither gives the price away.
- **No price in the words:** the synthetic data words the price check's summary as "Item I-0221: the PI's unit price differs from the PO's", with the figures only in the masked values. A quantity check's summary keeps its counts, which every role may see.
- **No copy kept:** the queue sends `Cache-Control: no-store`, because its answer depends on who asks.
- **The contract:** `exceptionSchema`'s `expected`, `actual` and `difference` are masked fields, and `unmaskedExceptionSchema` keeps the plain values for the server's own use (`packages/shared/src/checks.ts`). The tolerance stays plain: it is the check's setting, not an order's figure.
- **On screen:** the Exceptions page draws the mask, with its reason, in the variance pill and in the Expected and Found columns. Where a comparison's values are hidden, its line under the item says what differs in the summary's words. The page's export values write "Hidden" for a masked value, as the Orders and Items pages do, though the page offers no export or print today.
- **Not done here:** an order's checks (`GET /tracker/orders/:orderNo`) still send plain figures: they are part 3 of #291.
- **Tests:** `test/http/governance-exceptions-prices.test.ts` (ten cases: no price figure anywhere in the answer for Warehouse, Logistics or a System admin given the queue, quantities and dates shown to every role, every figure for the roles with prices, no figure in a summary, the person asking decides, a search by a price finds nothing and counts nothing for a role that cannot see it, and `no-store`), `exception-view.test.ts`, three cases in `checks.test.ts`, the contract's case in `packages/shared`, the synthetic data's summary tests, `ExceptionsPage.test.tsx` and `exceptionExports.test.ts`. Each rule was broken on purpose, 18 breaks in all, and its test seen failing.

## An SPR's cost and amount (#382)

An SPR's page sent its unit cost and amount in plain form to every role that reads SPRs, and an SPR task carried the same amount under the selling price's rule, so Support and the Auditor read what the Items page hides from them. Both now follow the item cost's rule, for the person asking. [ADR 0129](../adr/0129-an-sprs-cost-follows-the-item-costs-rule.md) records why.

- **One function per rule:** `maskCost(role, value)` sits beside `maskAmount` in `masking.ts`, with the rule of `item.unitCost`: the product manager, the approvers, Finance and Management see it. The Items page masks an item's cost with the same rule.
- **The SPR page:** `toSprView` in area 2's `workflows/domain/spr-view.ts` masks the unit cost and the amount with the role of the person asking, never the requester's, and a missing or unknown role is masked. `WorkflowsService.spr` masks last, and the route sends `Cache-Control: no-store`.
- **The tasks:** `TASK_AMOUNT_BASIS` in `workflows/domain/task-amounts.ts` names every task kind's amount as a cost or a price. `toTaskView` masks the three SPR kinds with `maskCost` and the others with `maskAmount`, and the read model's SPR kinds are the cost kinds.
- **The Auditor** no longer sees an SPR's cost, on its page or on a task, as on the Items page. It still sees an order's amount and a payment.
- **Decisions** are still judged on the stored amount, in plain form.
- **The contract:** `sprDetailSchema.unitCost` and `amount` are masked fields, and `unmaskedSprDetailSchema` keeps the plain figures for the server (`packages/shared/src/workflows/spr.ts`).
- **On screen:** the SPR page draws each through `SprMoney`: the currency and the figure, or the lock with its reason.
- **Not done here:** the policy's refusal rows in the audit trail keep an SPR's amount in `changes.amount`, which is [#480](https://github.com/xiu2809xiu-rgb/orderpilot/issues/480)'s, with the confirmed payment's. When P-60 brings the SPR list, it must mask before it sorts or searches (ADR 0129, decision 7).
- **Tests:** `test/http/governance-spr-costs.test.ts` (eight cases: all 46 synthetic SPRs for each role that reads them, no figure anywhere in a masked answer, Finance, Warehouse, Logistics and a System admin given `spr.read`, the person asking decides, `no-store`, the Auditor's inboxes, and a decision on the stored amount with limits on), `spr-view.test.ts`, `task-view.test.ts`, the service's case in `mock-workflow-read-model.test.ts`, the rule's cases in `governance-domain.test.ts`, the contract's cases in `packages/shared` and `SprApprovalPage.test.tsx`. Each rule was broken on purpose and its test seen failing.

## Options to consider, not built

Tools that may suit this area. None is installed, pinned or built ([ADR 0020](../adr/0020-options-left-to-the-owners.md)). If you adopt one, bring its ADR, an exact pinned version and a row in the traceability matrix with that story.

- **CASL** for expressing permissions in the web app. The authorisation policy stays on the server; CASL could only mirror its decisions for the UI.
- **PostHog** for product analytics. `AnalyticsTracker` and the clickstream screens are the plan; PostHog would need a decision about consent and about where the data is stored.

## At the Week 7 interview

Be ready to explain, in your own code:

- why the policy is enforced on the server, and how a test proves it with a direct API call;
- how a decision is made: which rules run, in what order, and how the reason is chosen;
- how no self-approval and the second approver are enforced;
- how the bank-detail hold works, and why it compares with the record and never trusts the PI;
- how masking chooses what each role sees;
- how the audit chain proves that nothing was changed;
- what the clickstream collects, how consent works, and why no personal data is sent.

## Risks

| Risk                                                      | What to do                                                                        |
| --------------------------------------------------------- | --------------------------------------------------------------------------------- |
| An endpoint forgets to call the policy                    | A test that lists every acting route and checks it is guarded; E2E #3             |
| A rule is right in the UI but missing on the server       | Test every rule through the API, not only the screens                             |
| A bank-detail change slips through on a format difference | Normalise the account number, SWIFT code and IBAN before comparing; test variants |
| Over-masking makes the app useless for a role             | Agree the masking table with Spectra (Q-12, Q-15); show the reason, not a blank   |
| Analytics collect personal data                           | No personal data by design; consent first; review every new event                 |
| A claim of compliance creeps into the proposal            | State what the controls do, and never that they make the prototype compliant      |

## Module requirements

| Requirement           | How area 4 covers it                                                                                  |
| --------------------- | ----------------------------------------------------------------------------------------------------- |
| M1 Design thinking    | Finance's and the auditor's needs (HMW-8, HMW-11)                                                     |
| M2 GRS by design      | The policy, segregation of duties, limits, the bank-detail hold, masking, audit and the AI data rules |
| M3 AI-assisted coding | The rules for data sent to AI, the AI cost per document, and prompts kept as `area4-NNN-…`            |
| M4 Best practices     | Server-side authorisation tested with direct calls, and security headers and limits kept              |
| M5 Team Git workflow  | Stories on the board, one branch and pull request each, reviews within a day                          |
| M6 Deploy and monitor | Traces, metrics, clickstream and the AI cost, with dashboards and alerts                              |
