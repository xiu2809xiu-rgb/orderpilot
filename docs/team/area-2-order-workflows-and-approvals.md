# Area 2: Order workflows and approvals

**Owner:** Azri. **Backup:** Iok Teck. **Capability:** C, with parts of E. Paths and reviewers are in [module ownership](module-ownership.md#area-2-order-workflows-and-approvals-azri).

## Goal

Move every order through Spectra's steps without anyone chasing. Area 2 owns the state machine that holds each order's status, the tasks it gives each role, SPR approval within limits, the payment gate, reminders and escalations, and the documents and notifications each step produces.

### User stories

- As a **Product Manager**, I raise an SPR from a shortfall with one button, and see who holds it and when it was decided.
- As the **approver**, I approve or reject an SPR within my limit, with a comment, and anything above my limit escalates.
- As the **coordinator**, a Support user, I send each SPR to the approvers and hand an approved one back to the product manager.
- As **Support**, my inbox shows only the tasks that wait on me, oldest and most overdue first.
- As the **warehouse**, a packing task appears only once Finance has confirmed the payment.
- As **Finance**, confirming a payment opens the gate for packing, and the order moves on by itself.
- As **Logistics**, a missing AWB/BL or import permit reminds me before it is late, and escalates if I miss it.
- As **Management**, I can see how long each step takes and where orders wait.

## Contracts

How area 2 meets the others ([How the areas connect](../../CLAUDE.md#how-the-areas-connect)). The event names below are proposals: P-7 drafts the order and event contract, and the team agrees it in Week 3, with every owner reviewing it.

| With   | Area 2 gives                                                                                                               | Area 2 takes                                                                                                             |
| ------ | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Area 1 | Requests for generated documents (PI, invoice, packing list) through the template engine; who holds each SPR, for its list | The order and its documents (`order.created`, `document.confirmed`); stock levels; submitted SPRs; AI drafts of messages |
| Area 3 | Every status change (`order.status-changed`) and task event (`task.overdue`), for the tracker and the KPIs                 | Check results (`check.completed`, pass or fail). Area 2 decides what a failure blocks                                    |
| Area 4 | Each approval, release and payment action, to be checked before it happens                                                 | The policy's decision on each action; payment holds (`payment.held`, `payment.hold-cleared`)                             |

- **Order status lives only here.** No other area stores or computes an order's status. The order's data belongs to area 1; area 3 only reads the status.
- **Every transition is checked on the server before it runs:** by role in the state machine's table, or, for SPR decisions, by area 4's policy. A refusal leaves the order as it was. An SPR raised from stock names no role at all: [its own flow](#an-sprs-own-flow-251-point-1) asks for a permission and the policy.
- **Every transition is audited,** with who, when, from which state to which, and why.
- **Open rules are configuration:** the SPR trigger, the PI sequence, approvers and limits, and delegation ([assumptions](../assumptions.md) A-21 to A-24).
- **Approval limits and delegation** follow the shape of the Approval User Setup in Microsoft Dynamics 365 Business Central (Approver ID, Sales and Purchase Amount Approval Limits, Unlimited flags, Substitute), shared with area 4 ([domain notes](../research/domain-notes.md)).

## Recommended design

- **State machine as data.** A transition table: from state, event, guard, to state, effects. The machine is a domain class with no HTTP or Prisma, so every transition can be unit-tested. Azri writes it himself (C-2).
- **Commands for actions.** Each action (approve, reject, confirm payment, release) is a command with its own validation, checked by the policy, then applied by the machine.
- **Events out, through the outbox** (it is there since 27 Dec, and the machine does not publish yet: [how to](../architecture/domain-events.md)). A transition and its events commit in the same transaction, so a retry never loses or doubles one. Idempotency keys make a repeated command harmless.
- **Strategies for timing.** Reminder and escalation schedules are a Strategy, configured per step, run by a background job (`WorkflowSweepJob`, C-4). Deadlines are in Singapore time.
- **Numbers.** OrderPilot's own records take a type prefix, the date and a running number, such as `SPR-20261102-0001` (planned: P-7 and C-1), shown beside Business Central's numbers.

The PO-to-approval sequence:

```mermaid
sequenceDiagram
  actor PM as Product Manager
  participant W as Area 2: workflows
  participant P as Area 4: policy
  actor A as Approver
  PM->>W: Raise SPR (pre-filled from the shortfall)
  W->>P: May this user raise it?
  P-->>W: Allowed
  W->>W: SprRaised, task for the approver
  W-->>A: Task in the inbox
  A->>W: Approve, with a comment
  W->>P: Within the limit, and not the requester?
  P-->>W: Allowed
  W->>W: SprApproved, audited, events out
```

## The state machine (C-2)

`workflows/domain/order-state-machine.ts` holds the sales flow as a table, and `OrderWorkflowService` runs it against the database ([ADR 0042](../adr/0042-the-order-state-machine-as-a-table.md)). No other code decides an order's status.

| Event                         | From                                            | To                          | Who                                |
| ----------------------------- | ----------------------------------------------- | --------------------------- | ---------------------------------- |
| `FIELDS_CONFIRMED`            | `Received`                                      | `Confirmed`                 | `SUPPORT`                          |
| `STOCK_CHECKED`               | `Confirmed`                                     | `StockChecked`              | `PRODUCT_MANAGER`                  |
| `SPR_RAISED`                  | `StockChecked`                                  | `AwaitingSpr`               | `PRODUCT_MANAGER`                  |
| `SPR_APPROVED`                | `AwaitingSpr`                                   | `SprApproved`               | a person; area 4's policy says who |
| `SPR_REJECTED`                | `AwaitingSpr`                                   | `StockChecked`              | a person; area 4's policy says who |
| `SPR_DECISION_UNDONE`         | `SprApproved`, `StockChecked`                   | `AwaitingSpr`               | a person; area 4's policy says who |
| `SPR_RAISE_WITHDRAWN`         | `AwaitingSpr`                                   | `StockChecked`              | `PRODUCT_MANAGER`                  |
| `PI_SENT`                     | `StockChecked`, `SprApproved`                   | `AwaitingPayment`           | `SUPPORT`                          |
| `PAYMENT_CONFIRMED`           | `AwaitingPayment`                               | `Paid`                      | `FINANCE`                          |
| `PAYMENT_UNDONE`              | `Paid`                                          | `AwaitingPayment`           | `FINANCE`                          |
| `PACKING_STARTED`             | `AwaitingPayment`, `Paid`                       | `Packing`                   | `WAREHOUSE`                        |
| `PACKING_UNDONE`              | `Packing`                                       | `Paid`                      | `WAREHOUSE`                        |
| `INVOICED`                    | `Packing`                                       | `Invoiced`                  | `SUPPORT`                          |
| `RELEASED`                    | `Invoiced`                                      | `Released`                  | `WAREHOUSE`                        |
| `SHIPPING_DETAILS_SENT`       | `Released`                                      | `AwaitingShippingDocuments` | `SUPPORT`                          |
| `SHIPPING_DOCUMENTS_RECEIVED` | `AwaitingShippingDocuments`                     | `Closed`                    | `LOGISTICS`                        |
| `HOLD_RAISED`                 | any but `Closed` and `Cancelled`                | `OnHold`                    | the system                         |
| `HOLD_CLEARED`                | `OnHold`                                        | back where it was           | the system                         |
| `CANCELLED`                   | up to `Invoiced`, or `OnHold` if held from them | `Cancelled`                 | `SUPPORT`                          |

`Closed` and `Cancelled` are final. The rules the table cannot express:

- **The stock check:** `FIELDS_CONFIRMED` needs every uncertain field confirmed. On a shortfall, `PI_SENT` from `StockChecked` is refused until an SPR is approved (`sprRequiredOnShortfall`, an open rule: A-21).
- **The payment gate:** with a prepayment due, `PACKING_STARTED` from `AwaitingPayment` is refused. `PAYMENT_CONFIRMED` opens the gate only for `prepayment` or `full-payment`, and only if it covers the amount due. With no prepayment, packing goes straight ahead.
- **Rejecting an SPR:** needs a reason, and returns the order to `StockChecked`.
- **Holds:** a failed check or a payment hold moves the order to `OnHold`. A check's hold belongs to its rule, so one rule passing never frees an order another rule still holds. The order returns only when every hold has cleared.
- **Cancelling:** needs a reason, and is refused once the goods have gone.

A wrong actor is refused with 403 and an illegal move with 409, in the one error envelope, and each refusal is audited. Where a status meets Business Central's Sales Header Status is `navisionStatusOf`, an assumption to confirm (A-36).

**SPR approval (C-3).** `POST /workflows/sprs/:recordNo/approve`, `reject` and `undo` are real: `SprApprovalService` asks area 4's policy, the machine moves the order, and the decision commits with the move. The amount and the requester come from the SPR's own record (`WorkflowRecord.data`), never from the request. **The approver group decides** (ADR 0056, #251): any one enabled management approver except the requester may decide, and the first decision closes the SPR (a second answers 409). Nothing is passed on: while approval limits are on, an approver above their own limit is refused (403, audited by area 4) and another approver whose limit covers it decides. The seed puts the orders with a submitted SPR on the machine as `AwaitingSpr`, the short orders whose SPR is only suggested as `StockChecked`, and the orders waiting for a prepayment as `AwaitingPayment`; the rest stay samples, and deciding one is refused. Area 2 turns `APPROVER_GROUP` on in `docker-compose.yml` and `.env.example`, and its integration tests pass it to the test app; area 4's tests keep the old chain until #280 removes the switch.

**The SPR thread (#251, #290).** On an order the machine runs, the SPR's tasks follow it from one team to the next, stored as `WorkflowTask` rows beside the mock's tasks:

- **Raise.** The product manager's Raise task (on My tasks, or the SPR page's own Raise button) is `SPR_RAISED`: `SprRaiseService` gives the SPR its record (amount and requester, from the dataset, never the request), closes the Raise task and opens the approvers' `APPROVE_SPR` task, all in the one commit. Undo is `SPR_RAISE_WITHDRAWN`, allowed while nobody has decided it.
- **Decide.** Any one approver decides, and a second decision is refused with 409, as before.
- **Hand back.** An approval opens the product manager's `PLACE_VENDOR_PO` task (place the vendor PO in Business Central; marking it done only closes the task, because the machine already waits for Support's PI). A rejection reopens the Raise task, so the product manager corrects the SPR and raises it again, from My tasks or the SPR page. Undoing the decision closes whichever task it opened.
- **What the page shows.** `GET /workflows/sprs/:recordNo` answers a `stage` (`suggested`, `with-approvers`, `decided`) and the `raiseTaskId` when the product manager can raise it, so the page says "Not raised yet" with no decision form until then.

`RunningTaskActions` completes and undoes these tasks: only the task's own role (403, audited), only the kinds finished by marking them done (409), only while open (404).

**The payment thread (#290).** On the orders the machine runs, Finance's confirmations are stored in `PaymentConfirmation` (`payment-confirmation.repository.ts`), not in the mock overlay:

- **Confirm.** `RunningPayments` keeps each confirmation and audits it. Once the prepayments and full payments together cover the prepayment due (`domain/payment-gate.ts`), `PAYMENT_CONFIRMED` moves the order to `Paid`, closes Finance's `CONFIRM_PAYMENT` task and opens the warehouse's `PACK_ORDER` task, in one commit. A smaller payment is kept and the order waits; a deposit never counts. A payment in a currency other than US dollars is refused, since Spectra bills in USD. A duplicate is the same type under the same bank reference, so two equal instalments are two payments; a unique key on the order, type and reference keeps a second confirmation out even when two arrive at once from two containers.
- **Undo.** Taking back a confirmation the gate still needs on a `Paid` order is `PAYMENT_UNDONE`: the order waits for Finance again, and the Pack task closes. Once the goods are being packed against it, it is refused (409). Any other confirmation, such as a deposit or one kept before the order reached the gate, is simply removed.
- **Pack.** The warehouse marking the order packed is `PACKING_STARTED`, which leaves it with Support to invoice; its undo is `PACKING_UNDONE`.
- **Who holds it.** On a running order, `GET /workflows/orders/:orderNo/flow` takes the current step and its owner from the machine (`running-flow.ts`), so the order's page names the team that holds the open task: a short order names the product manager, who raises its SPR. The stored payments join the sample's, and the timeline names the task the order waits on. Each finished step carries the moment of the move that finished it, and its line in the timeline the person too (#803). `domain/finishing-moves.ts` says for every kind of move which step it finishes and which it opens again, so a new kind does not compile before somebody has decided it. On credit terms the payment stays to come after the goods are packed, until somebody pays, and an approval that the order went past without reads as not needed. While the order waits, `amountDue` is what is left of the prepayment, and the route answers `meta.mock: false`; the page keeps its synthetic-data label.

Every refusal on this path (wrong currency, a duplicate, an unknown payment, a payment taken back meanwhile, goods already being packed) writes a `workflows.payment.refused` audit event, outside the transaction it rolls back.

The seed runs the twelve orders waiting for a prepayment at `AwaitingPayment`. The two that expect only a deposit stay samples. Support's invoice task is the next hand-over to build.

**The PI, and reverse and reissue (#251, point 6).** On the orders the machine runs, Support's Send the PI is `PI_SENT`: `PiIssueService` marks the PI's record sent (`pi-record.repository.ts`, the PI's `WorkflowRecord`) and opens the next team's task, Finance's Confirm the payment when a prepayment is due, else the warehouse's Pack. An order entered here has no PI before that: its number (`PI-YYYYMMDD-NNNN`) is taken when it first goes out, in the same transaction, and stays through an undo and a reissue (#749). Its undo is `PI_SEND_UNDONE`, back to the stock check (or the approved SPR of a short order), only while nothing has followed. A PI that really went out wrong is fixed only by reverse and reissue (`POST /workflows/orders/:orderNo/pi/reissue`, `orders.edit`): the issue number goes up, the reason, who and when are kept on the PI's record and audited (`workflows.pi.reissued`), and the order stays where it is. It is allowed while the order waits for a payment none has been confirmed against; after that, or once reissued, the mistaken-send undo no longer applies. Every refusal is audited (`workflows.pi.refused`), an undo after a reissue included (#402). An undo closes only the tasks still open, so a task finished earlier keeps the time it was finished; opening a kind of task again uses its row again, so the times of an earlier round are in `WorkflowEvent`, not on the task. The order's steps page shows the PI, its issue and every reversal, and asks for a reason before reversing. The seed runs the four PI-to-send orders with no prepayment and enough stock. The invoice's credit note waits until invoicing exists.

**The sales approval, off by default (#251, point 9).** Spectra has no approval on the sales side today (A-19), but asked to keep the capability. With `SALES_APPROVAL=on`, an order at the stock check (or with its SPR approved) waits for a management approver before its PI can go: `PI_SENT` is refused, and the order waits on the approvers. `POST /workflows/orders/:orderNo/sales-approval` (`approvals.decide`, with a comment) is `SALES_APPROVED`, checked by area 4's policy as `sales-order.approve` against the sales limit; it keeps the order where it is and lets its PI go. Its undo is `SALES_APPROVAL_UNDONE`, only by the person who approved. The person who raised the order never approves it: the workflow records who started it (`raisedByUserId`) and the order's total when given, so a seeded sample, which nobody raised, is refused as `requester-unknown`. Every refusal is audited (`workflows.sales.refused`). Off, an approval is refused and the PI goes as before. There is no screen for it yet; it follows once Spectra says what a sales approval is.

**The order handoff, the stock check and the short-stock hold (#251, points 4 and 5).** Area 1's `OrderHandoff` port (ADR 0072) is bound to area 2's `WorkflowOrderHandoff` (`workflow-order-handoff.ts`), inside area 1's transaction, so it asks no policy and a refusal rolls area 1's write back. A submitted order starts its workflow at `Confirmed`, as the system actor `order handoff`, with the submitter as `raisedByUserId`, its total, its PO version and the prepayment due; the product manager gets Check the stock (`CHECK_STOCK`). A repeat changes nothing. `POST /workflows/orders/:orderNo/stock-check` (`tasks.complete`, the product manager only, from the state machine) records `STOCK_CHECKED` and opens the next task in the same commit (`stock-check.service.ts`): Support's PI when the stock covers the order; the product manager's SPR for a sample with a suggested one, as before; and otherwise a hold with the source `stock`, with Support's Ask the customer to revise the PO (`REQUEST_PO_REVISION`), since an SPR comes from stock on hand (ADR 0049). Marking that task done only records that the request went. The task lives only while the order is held for `stock`: off that hold it counts as open for nobody, so no reminder runs, and marking it done or undoing it is refused and audited. While a stock hold is among the order's holds, the order waits on Support. The stock check's undo, `POST .../stock-check/undo`, is `STOCK_CHECK_UNDONE`, which also lifts the stock hold, refused while a check or a payment holds the order, once a sales approval is given, or once an SPR was raised on the check (the order's `sprRaised`, kept until the raise is withdrawn or a revised PO starts a new check). Every transition checks the role first, so a role that may not act gets the same audited 403 for a sample as for a running order, and a sample's stock check is an audited 409. The handoff's actor names the person it acts for, so the event, the audit row and its summary ("order handoff for <name>") say whose submit or PO version it was. A prepayment figure that is not a number, or too large to hold, is refused, never read as nothing due. A confirmed PO version is `PO_REVISED`: it takes the order back to `Confirmed` with its new figures, clears the stock hold, closes the open tasks before the PI and opens the stock check again. It is refused once the PI has gone (reverse and reissue it first), on a finished order, and while a check or a payment holds it; no refusal names a figure.

**An order typed in here, on the screens (#251, points 4 and 5).** The samples answer from the synthetic data, and a stored order from its own facts.

- **The read side.** `CompositeWorkflowReadModel` sends each number to the right model. `StoredWorkflowReadModel` reads the order through area 1's `ORDER_DIRECTORY` and writes nothing: `flowOf` gives the order's steps, which `runningFlowOf` then sets from the state machine, and `describe` gives its tasks a customer and an amount on Home and My tasks. A draft, a void order and one the machine does not run have no flow (404).
- **Who holds it.** The Orders API sends `workflowOwnerRole` beside the status label, from `WorkflowOrderStatusReader`. It is null when no team holds the order, a cancelled or closed one included, and the list and the page then say "Nobody". The tracker still knows only the samples; teaching it stored orders is area 3's.
- **What is left to do with the goods.** `goodsLeftOf`, beside the machine in `domain/order-state-machine.ts`, says for every status whether an order's goods are to pack, to ship, or neither because they have left or the order was cancelled. An order is short of stock only while they are to pack (#738), and it counts as open on the pages of its customer and items until nothing is left to ship (#773). A new status has to say which it is, or the code does not compile.
- **How area 1 asks.** `standingOf` of `WorkflowOrderStatusReader` answers for many orders at once: the state in words, the team that holds it, and what is left to do with its goods. Orders and master data both ask it. The machine's service and this reader are in `OrderStatusModule`, because `WorkflowsModule` imports master data and could not be imported by it.
- **The stock check on the steps page.** While the check is open or its answer stands, the flow carries `stockCheck`: each line's item and quantity beside the stock available, the answer, and whether Support may cancel. It carries no price. `StockCheckPanel` asks the product manager one question, and the toast offers Undo while nothing has followed. Other roles read where the check stands.
- **Support's cancel.** `POST /workflows/orders/:orderNo/cancel` with a reason (`tasks.complete`, Support only, from the state machine) works only while the short-stock hold alone keeps the order. It cancels the open tasks in the same commit. The machine keeps the step where the order stopped and the reason, so the later steps read "Not done: cancelled". A wrong role gets 403 before anything is said about the order, a sample or an order not held that way gets 409, and all of these are audited without a figure; an unknown order gets 404. The hold is judged by the state machine on the same read the version check protects (`onlyIfHeldFor`), so an order that has just left the hold cannot be cancelled. It cannot be undone here. A general cancel is area 1's P-50.

**Handing over the orders submitted earlier (ADR 0073, decision 14).** An order submitted before the handoff was bound has no workflow, and nothing calls the port for it again. With the database and the other services running, run this once from the repository root:

```bash
pnpm hand-over-submitted-orders
```

It starts each such order at the product manager's stock check, one transaction each, and prints how many it started, how many answered `none` and how many it left. A second run starts nothing. An order it cannot start is left and named with the reason, the rest go on, and the command exits with 1. Each order it starts also gets an audit row of the script's own, in the same transaction: `workflow.handed-over`, by `operator script hand-over-submitted-orders`. The submitter and the time come from the order's `order.submitted` audit row, and an order without one is left: a guessed name could let a person approve their own order. The time is the real one, so an old order's stock check opens already overdue.

**Who receives an SPR (C-3).** The whole approver group: the SPR stays in the approvers' inbox until one of them decides, and nobody stands in for anyone. `SprRoutingService` asks area 4's `approversFor` on every read and never stores it, and the SPR page lists who can decide this one (`approverGroup`): everyone in the group but the requester, and only those whose limit covers the amount while limits are on. The route that listed SPRs handed to a person answers an empty list; it and its "Waiting for you" section go in a follow-up, after #348.

**What the briefing changes for this area.** [What Spectra said](../assumptions.md#what-the-briefing-said) conflicts with what is built in three ways, and each waits on an answer, so nothing has been rebuilt on a guess:

- **Who approves.** Built as Spectra described it: the approver group, any one of whom decides (ADR 0056, #368). No limits were mentioned (Q-28), so `APPROVAL_LIMITS` is off; the seeded 5,000.00 limit applies only when it is turned on. The coordinator's two steps are built for an SPR raised from stock, in the API only ([its own flow](#an-sprs-own-flow-251-point-1)). A sample still goes straight to the group.
- **What a shortage does.** Built: an order typed in here is held until the customer revises the PO; a sample with a suggested SPR still waits at that SPR, until the samples move (an issue of its own, after P-61). Spectra: the customer revises the PO or takes what is there, and SPRs are for purchases (Q-25), so an SPR raised from stock has a flow that no order waits on. If that holds, C-3's approval belongs to the purchase flow, and the sales flow's rule `sprRequiredOnShortfall` should default to off.
- **"Return remarks."** Built: approve or reject. Spectra may mean a third outcome (Q-30).

**Reminders and escalations (C-4).** `WorkflowTaskSla` holds, per kind of task, when it is due, how long before that the owner is reminded, how long after it escalates, and to which role. `GET /workflows/sla-settings` reads it, and `PUT /workflows/sla-settings/:taskKind` changes it (`settings.manage`, audited). There is no screen yet. Spectra asked for one of these: an approval not actioned in 24 hours goes to management, which is the seeded `APPROVE_SPR` row, and it keeps naming the `MANAGEMENT` role until the role cut (step 6 of ADR 0058) makes that account an approver. The whole approver group is also emailed, through the port below. The rest are our drafts (A-37), and each passes up to the management approvers (the `APPROVER` role, the default target). `TaskSweepService` finds open tasks on orders the machine runs, and on SPRs raised from stock, and sends what has come due, as a repeating BullMQ job (`WorkflowSweepJob`, every `WORKFLOW_SWEEP_SECONDS`). A notice, its workflow event and its audit event commit together, and `task.overdue` is recorded at the due time itself. D-4 can read these events for the tracker's overdue flag, but the tracker does not yet: it still uses its mock. Each notice has a key the database holds only once, so a retried or doubled job cannot send it twice. A reminder goes to whoever holds the SPR, and a new holder is told once too, while an escalation goes once, to the role in the settings. A task on a held order gets no notices, because nobody can act on it. If the role named for an escalation can no longer see tasks, the sweep fails loudly and sends it once it can. A decision closes the task, which stops its notices and takes them off `GET /workflows/reminders/for-me`, and an undo reopens it. The bell counts that list and the Reminders page opens with it (#755): `source=stored` leaves out what went out about the samples the machine runs, and `meta.samples` says how many those are. There is no code in this that sends anything outside the app. Step 3 of the role cut moved the stored escalation roles to `APPROVER` with a data migration (not the `APPROVE_SPR` row). A migration cannot write an audit event, so it left a `MigrationMarker` for each moved `WorkflowTaskSla` row, and the migrate step writes one `workflows.sla.changed` event for each (the seed too, on a database made without it), by the system, once. The same migration leaves a task or a check exception that names a retired role as it is.

**The 24-hour email (#251, point 3).** When an SPR approval's escalation goes out, the sweep also hands an `ApprovalOverdueNotifier` port (`domain/approval-overdue-notifier.ts`) the overdue SPR: its task, order and SPR numbers, when it was due, and the approver group from area 4's `approversFor`, each by id and name only. It carries no amount, price or contact, so nothing reaches a mailbox that masking would hide; the email links to the SPR. The whole group is asked to approve it or to reply with remarks, once: the escalation's key is passed on, and the sweep never calls it again for the same task. The coordinator gets no copy until Spectra says so. The call is inside the escalation's transaction, so if it fails nothing is kept and the next sweep tries again with the same key; the adapter sends at most one email per key and approver. Area 1's P-100 implements the adapter (the mail sender, to Mailpit only). Until then `LogApprovalOverdueNotifier` logs a count and sends nothing.

**What happens when the worker restarts.** Nothing is lost and nothing is sent twice: the sweep works out what is due from each task's start time and the settings, and the next run finds whatever was missed. A long outage can send a reminder and an escalation together.

**Retries with an idempotency key (follows C-2).** `POST /workflows/sprs/:recordNo/approve`, `reject` and `undo` take an optional `Idempotency-Key` header. `CommandReplayService` runs a command once per person and key. It claims the key in `WorkflowCommand` before the command runs, and the command writes its answer there inside its own transaction. A repeat with the same key gets that answer and runs nothing, even after an undo. A copy sent while the first is still running finds the claim and waits for the answer, up to five seconds, and is then told to try again with 409. While the first succeeds, the copy never runs the command, so it writes no refusal. A command that fails gives its claim back, so a waiting copy or a later retry runs it again, and is refused and audited again. A claim left by a command that stopped is taken over after a minute. The same key with a different command, SPR or comment is refused with 409. Without a key, a command behaves as before. Keys are per person, so two people never collide.

**How other areas use it:** `WorkflowOrderStatusReader` implements area 3's `OrderStatusReader`, and `WorkflowCheckReporter` implements its `CheckReporter`: a failed check holds the order and that rule passing clears it. Both are exported from `WorkflowsModule` for area 3 to bind in place of its mock. `WorkflowSprStatusReader` says who holds each SPR raised from stock, and `SprHandoff` takes one from area 1's form ([its own flow](#an-sprs-own-flow-251-point-1)). `OrderWorkflowService` underneath has `statusOf`, `statusOfMany`, `start`, `apply`, and `decideSpr`, which asks area 4's policy first. `OrderRecordReader` says what is on record of an order: its flow as the role sees it, and every move with its own moment and the person behind it. Audit packs read it ([ADR 0131](../adr/0131-an-audit-pack-is-made-while-it-is-sent.md)), because the timeline of the order's steps page gives each step that the machine has finished the moment of the last change.

**Not done yet:**

- The routes and screens still answer from the mock until a story binds them (C-3 is the first). A seeded sample order is not the machine's to run, so the tracker needs its mock until the demo's orders run on the machine.
- Events are saved as rows and not published. The outbox for them is there since 27 Dec: [how to publish one](../architecture/domain-events.md).
- **The browser does not send an Idempotency-Key yet.** Area 1's generated client and `ApiClient` drop extra headers. Passing it on is the next pull request, with Richie's review.
- **Only an SPR's approve, reject and undo take a key.** The coordinator's two moves and a withdrawal take none, so a repeat answers 409. The task and payment commands still run on the mock overlay, and take one when C-5 moves them to the database.
- **Keys never expire.** `WorkflowCommand` keeps every one. Clearing out old ones can use its `createdAt` index later.
- **The kept answer includes the comment,** as the SPR's record and the audit trail do, and it is kept for good. How long to keep it is a question for area 4's retention rules.
- **A key is tied to the SPR's number.** A retry across midnight on a sample SPR, whose number moves with the date, is refused as a different request.
- Area 4's policy knows only approval actions, so other moves are checked by role alone.
- **"Waiting for you" is only on the task inbox page.** The home page's queue and the My tasks count read the role's inbox, so they do not show it. The home page is area 1's.
- **An oversight role picking the Approver's inbox does not see a handed SPR.** The holder does, and the order tracker shows the order.
- **The inbox is still by role.** With more than one approver, each sees the others' tasks and is refused if they try to decide. This needs the real read model.
- **Every inbox read works out the routing for every waiting SPR.** That is cheap on the demo's dozens, but needs batching once real volumes arrive.
- **Spectra asked for an email, and this sends an in-app notice.** Whether we may send real email, and to whom, is Q-29.
- **The sweep runs in the worker** since P-15, and in the API under `pnpm dev` ([ADR 0111](../adr/0111-domain-events-leave-through-an-outbox.md), decisions 24 to 27). While nobody uses the site it looks once an hour and not every minute, so that the live database can sleep: a reminder can be up to an hour late then ([ADR 0112](../adr/0112-the-database-sleeps-while-nobody-uses-the-site.md)). If its scheduler cannot be registered when that process starts, it is logged and tried again only at the next start.
- **Only tasks on orders the machine runs, and on SPRs raised from stock, get real notices:** the orders entered here, and the samples the seed puts on it, which wait for an SPR to be raised or decided, a PI to be sent or a payment to be confirmed. The reminders of every other sample are made up with the rest of the sample data.
- **A stored order has no plan of reminders yet:** what is due, when it is sent and where it goes next. `CompositeWorkflowReadModel` takes a role's list (`GET /workflows/reminders`) from the samples only. So the Reminders page shows what has gone out under "Sent to you", and below it the samples' plan under their own heading.
- **Every overdue follow-up is not yet visible to everyone.** The role the settings name sees an escalation, but an oversight role has no list of them, and between the due time and the escalation only the owner's reminder shows. The tracker's flag (D-4) is what closes this.
- **An undo keeps the task's original clock,** and notices already sent do not go again. An undo long after a decision can therefore send a reminder and an escalation straight away.
- **A hold does not stop the clock.** After a long hold, the first sweep can send a reminder and an escalation together, though nobody could act during it.
- **A former holder keeps the reminder they were sent** while the task stays open, after the SPR moves on.
- **A run in progress at shutdown can fail,** if the database closes first. Each notice rolls back, and the next run sends it.
- **A notice cannot be marked as read.** It clears when the task is done.
- **When a passed-on SPR comes back because nobody above can act,** the Approver sees it again, but the page still says it waits for the person it was passed to. Deciding it above the limit is refused with a plain message.
- The approver and limits panel on the SPR page still comes from `MockApprovalPolicy`, and the page still shows the Mock badge because most of it is sample data.
- The demo data has no SPR above 5,000.00, and only orders with a submitted SPR run on the machine.
- The PI sequence (A-22) is in the table, not yet a setting, and `sprRequiredOnShortfall` has only its default. `SHIPPING_DOCUMENTS_RECEIVED` is one event for the AWB/BL and the permit until the follow-ups (Should 4) split them.
- A deposit followed by a balance does not open the gate, even if together they cover the prepayment: a question for Spectra.

## An SPR's own flow (#251, point 1)

Spectra raises an SPR from stock and the run rate, and no order waits for it. So an SPR submitted from area 1's form (P-60) is a workflow of its own, `stock-purchase`, beside the sales order's. [ADR 0136](../adr/0136-an-spr-has-a-flow-and-a-record-of-its-own.md) has the decisions. Everything above about an order's SPR is about the seeded samples, which keep the old path until an issue of their own, after P-61.

**This is the API. No such SPR can exist yet:** its page comes first, in the second part, together with two seeded ones.

`workflows/domain/spr-state-machine.ts` holds the flow as a table, and `SprFlowService` runs it against the database. It names no role:

| Event              | From                                           | To                | Who may                                                | The task it opens                           |
| ------------------ | ---------------------------------------------- | ----------------- | ------------------------------------------------------ | ------------------------------------------- |
| `SUBMITTED`        | new, `Rejected`                                | `WithCoordinator` | whoever the form's route lets (`spr.raise`, with P-60) | Support: `ROUTE_SPR`                        |
| `ROUTED`           | `WithCoordinator`                              | `WithApprovers`   | area 4's policy, `spr.route`                           | The approvers: `APPROVE_SPR`                |
| `APPROVED`         | `WithApprovers`                                | `Approved`        | area 4's policy, `spr.approve`                         | Support: `HAND_BACK_SPR`                    |
| `REJECTED`         | `WithApprovers`                                | `Rejected`        | area 4's policy, `spr.approve`, with a reason          | The product manager: `RAISE_SPR`            |
| `DECISION_UNDONE`  | `Approved`, `Rejected`                         | `WithApprovers`   | the person who decided it, and area 4's policy         | `APPROVE_SPR` again, on its first clock     |
| `HANDED_BACK`      | `Approved`                                     | `HandedBack`      | area 4's policy, `spr.route`                           | The product manager: `PLACE_VENDOR_PO`      |
| `VENDOR_PO_PLACED` | `HandedBack`                                   | `Ordered`         | no route yet: P-101 brings the permission (A-51)       | None                                        |
| `PLACEMENT_UNDONE` | `Ordered`                                      | `HandedBack`      | no route yet                                           | `PLACE_VENDOR_PO` again, on its first clock |
| `WITHDRAWN`        | `WithCoordinator`, `WithApprovers`, `Rejected` | `Withdrawn`       | the person who raised it, whatever their role, and why | None                                        |

- **How one gets in.** `SprHandoff` (`domain/spr-handoff.ts`) is a port of ours that the form calls inside its own transaction, so the draft and the SPR are stored together or not at all. Check the permission in the route: the port takes whoever it is given. A submission taken before answers `none`. A correction comes after a rejection, under the next submission number. A refusal is a `DomainError` that names no cost, and the caller audits it after its rollback. `spr-handoff.contract.ts` is the test to run against a double.
- **The routes.** `POST /workflows/sprs/:recordNo/route` and `.../hand-back` (`spr.route`), and `.../withdraw` with a reason (`tasks.complete`, and `spr.raise` once P-60 has merged). Approve, reject and undo keep their addresses: `SprApprovalService` looks at the record and sends an SPR of this kind to `SprFlowService`, and a sample the way it goes today. Every move and every refusal is audited (`workflows.spr.*`).
- **Who may not decide.** Whoever raised it and whoever routed it. Both come from the SPR's record, never from the request.
- **The record.** `StockSprRepository` keeps the latest submission: the item, the vendor, the quantity, the cost and the amount worked out from it, the reason, the date needed, the stock figures and when they were read, and who routed and decided it. The status and the record are saved under one version check.
- **Its tasks.** `SprTaskService` closes the task of the step that is over and opens the next team's, in the transaction that saves the move. They name the SPR and no order, and their amount is masked as a cost. None can be marked as done by its id (409). Each round opens rows of its own, so a second round is reminded like the first. An order's tasks still use one row for each kind, so there a second round is not.
- **Its timing.** The coordinator's two tasks are due after 8 hours, with a reminder 2 hours before and the approvers told 8 hours after (our drafts, A-37). `APPROVE_SPR` keeps Spectra's 24 hours and hands the email port the SPR's number, no order, and the group without whoever routed it.
- **Who holds each one.** `WorkflowSprStatusReader.standingOf(numbers)`, from `OrderStatusModule`, answers for many at once: `stage`, `decision`, `heldBy`, `since`, `dueAt` and `open`. Approved and rejected are both the stage `decided`, so read the decision beside it. It carries no cost. A draft's number and a sample's are left out.
- **The suggested quantity.** `SprSuggestion.forCover(figures, config.workflows.sprTargetCoverMonths)` gives the target times the run rate, less the available stock, rounded up to a whole unit. It is null while `SPR_TARGET_COVER_MONTHS` is unset (Spectra gave no target, A-17), for an item that does not sell, and when the stock covers the target.

**Not done yet:**

- The SPR page, its decision form and its history for the new stages. Until then `GET /workflows/sprs/:recordNo` answers 404 for these SPRs, and Home's "Raise" and "Mark as placed" are not right for them: the server refuses both.
- Two seeded SPRs, numbered from 9001.
- Nothing calls the port, the reader or `forCover` yet. P-60 and P-61 do.
- The tasks to correct a rejected SPR and to place its vendor PO go to the product managers, whoever raised it. That has to change if another role is given `spr.raise`.
- What an earlier round asked for is not kept, only who submitted and decided it, when, and why it was rejected.
- The compose files pass `SPR_TARGET_COVER_MONTHS` to no container yet. It needs a line there, which is area 1's, before a target works in Docker.

## What the base gives you

C-1 landed these. Every route and screen answers with typed mock data from `@orderpilot/synthetic-data` and says so (`meta.mock` in the response, the Mock and Synthetic demo data badges on screen), except the document configuration, which is read from its table.

- **Models** (`apps/api/prisma/schema/workflows.prisma`, migration `workflows_base`): `WorkflowDefinition`, `WorkflowInstance`, `WorkflowTask`, `WorkflowEvent`, `WorkflowNotification`, `PaymentConfirmation`, `WorkflowRecord`, `RecordCounter` and `DocumentTypeConfig`. The inbox queries have indexes on role, status and due date. `WorkflowInstance.status` is plain text that only your state machine writes; the base writes it in one place, the demo seed, with the dataset's `sample-` labels. Events carry an optional idempotency key, unique per instance, for your retries story.
- **Contracts** (`packages/shared/src/workflows`): tasks, order steps and timeline, SPR detail and decisions, reminders, payments with their type, the document configuration, and `ApprovalUserSetup`, the shape of Business Central's Approval User Setup (approver, sales and purchase limits, the two unlimited flags, substitute). New permissions are additive: `workflows.read`, `spr.read`, `approvals.decide`, `payments.confirm` and `workflows.inboxes.any`, with the default matrix extended in `DEFAULT_ROLE_PERMISSIONS`.
- **Routes** (`apps/api/src/modules/workflows`, in layers; every one behind the global guards):
  - `GET /workflows/tasks` and `GET /workflows/reminders`: the caller's own inbox (`workflows.read`). Both take `source=stored` or `source=sample`, as another role's inbox does, and `meta.samples` says how many samples match the same filters. The side menu counts the stored ones ([ADR 0036](../adr/0036-the-menu-is-declared-by-entries-and-planned-features-are-hidden.md)).
  - `GET /workflows/tasks/handed-to-me`: the SPRs the approval chain has handed to the caller, whatever their role (`workflows.read`).
  - `GET /workflows/reminders/for-me`: the reminders and escalations sent to the caller or their role (`workflows.read`). `source` keeps those about stored orders or about samples, and `meta.samples` counts the samples'.
  - `GET /workflows/sla-settings` and `PUT /workflows/sla-settings/:taskKind`: the timing of each kind of task (`settings.manage`).
  - `GET /workflows/inboxes/:role/tasks` and `.../reminders`: any role's inbox (`workflows.inboxes.any`, which the approver, Management and the Auditor hold; Management and the Auditor retire at step 6).
  - `GET /workflows/orders/:orderNo/flow`: an order's steps, timeline and payment.
  - `POST /workflows/orders/:orderNo/payments`: a payment confirmation with its type (`payments.confirm`).
  - `GET /workflows/sprs/:recordNo`, `POST .../approve` and `POST .../reject` (`spr.read`, `approvals.decide`): the commands validate a comment, check the SPR exists and answer `applied: false`. They change nothing and say so.
  - `GET /workflows/document-config`: the fields and defaults for each document type, read from the `DocumentTypeConfig` table (seeded from `DEFAULT_DOCUMENT_CONFIG`), so a default is an edit to a row.
- **Two ports, bound to mocks.** `WorkflowReadModel` is where the routes read from (`MockWorkflowReadModel`); `ApprovalPolicy` is what area 2 asks of area 4 (`MockApprovalPolicy`, rows in Approval User Setup shape). Swap each by providing a real class under the same token; the controller, service and screens stay. [ADR 0026](../adr/0026-area-2-base-ports-and-mocks.md) has the reasoning.
- **Record numbers.** `RecordNumberService.next("SPR")` gives `SPR-20261102-0001` through the shared helper, from one atomic upsert on `RecordCounter`, so concurrent requests never share a number (tested against the database). `WorkflowRecord.navisionNo` holds Business Central's number beside it, null until Business Central has the record. Both numbers show together on every screen.
- **The SPR pre-fill.** `SprSuggestion` works out available stock (Inventory, minus Qty. on Sales Order, plus Qty. on Purch. Order) and suggests the shortfall. The SPR page marks suggested fields as suggestions, default fields as defaults and typed ones as entered by a person. It is arithmetic only: when to raise an SPR is yours. For an SPR raised from stock, `SprSuggestion.forCover` works the quantity out from the run rate, once a target is set ([its own flow](#an-sprs-own-flow-251-point-1)).
- **Payment type.** The confirmation form and contract carry `prepayment`, `deposit`, `balance` or `full-payment` (area 4's list, imported from the governance contracts). Prepayment is what your payment gate will watch.
- **Screens** (`apps/web/src/features/workflows`, strings in the lazy `workflows` namespace, generated hooks only):
  - `/workflows`: the task inbox. Each role sees its own; the approver, Management and the Auditor pick a role (Management and the Auditor retire at step 6). The warehouse view is a tablet layout with 44 px or larger targets.
  - `/workflows/orders/:orderNo`: steps, timeline and payment, with the confirm-payment form for Finance, the stock check for the product manager, and Support's cancel of a short-stock hold.
  - `/workflows/sprs/:recordNo`: the SPR approval page. One primary button (Approve), Reject beside it, a required comment, suggested fields marked.
  - `/workflows/reminders`: what is due, who was told, and where it goes if nobody acts.
  - Each covers loading, empty with a next action, error with retry and a trace id, permission denied and success. Screenshots are in `docs/design/screenshots/area-2`.
- **Test skeleton** (`workflows.todo.test.ts`): `it.todo` for transitions, SPR limits, the payment gate, reminders and escalations, and retries with idempotency. Real tests cover the pieces the base wrote: the mock data against the contracts, the shortfall arithmetic, record numbers (including concurrent requests), the routes and their permissions, and each screen.
- **From the platform:** the shared contracts, roles and permissions (P-7); the API shell (P-8); the database, queues and audit writer (P-9); sign-in and the permissions guard (P-10); the web shell (P-11) and common components (P-12); the generated hooks and mocks (P-26). And the event bus with its outbox (P-15, [how to use it](../architecture/domain-events.md)). And live updates, which bring an open page up to date by themselves (P-15, [what a new table or page adds](../architecture/live-updates.md)). And the worker, which runs the background jobs (P-15, [how to write one](../architecture/domain-events.md#do-slow-work-in-a-job)). And the help guide, which tells people how your pages are used, so that what you rename or move there changes in its page too ([how](../../CONTRIBUTING.md#the-help-guide)).

## What's yours to build

**Starter stories,** ready to pull on the board (planned: P-2 seeds them):

- **C-2: the state machine:** built, in [the section above](#the-state-machine-c-2).
- **C-3: SPR approval within limits:** built, in [the section above](#the-state-machine-c-2). An SPR above the approver's limit reaches Management, which may decide it within its own limit since Management's permission was settled on 8 Nov 2026 (#215, ADR 0041).
- **C-4: reminders and escalations:** built for tasks on orders the machine runs, in [the section above](#the-state-machine-c-2). Still to do: a reminder to Logistics about shipping documents, because that step creates no real task yet, and drafts to customers and vendors (Should 5). E2E #1's reminder works only on the seeded orders the machine runs, until the machine creates tasks.

**Left out of the base on purpose,** so it stays yours:

- the routes' move onto the state machine (C-2 built the machine; the steps list in `domain/sales-flow.ts` is still keys, labels and owners only);
- Spectra's sales and purchase flows;
- the SPR rules: when an SPR is raised, the limit check, escalation above the limit, vendor choice and pack-size rounding (C-3);
- the payment gate's route and screen (C-2 built its rule in the machine);
- the due dates shown in the inbox are still fixtures, because the inbox reads the mock. The stored ones and "Sent to you" follow the settings (C-4);
- area 4's real approval policy: `MockApprovalPolicy` is the stand-in, and area 4 owns the limits and substitutes;
- a Prisma-backed read model and the commands' real effects: the routes answer from the mock until you bind your own.

**The deeper work,** for the A-level depth:

- the payment gate (Should 1), with area 4's policy and Finance's confirmation;
- the PI draft for Support (Should 2), on area 1's template engine;
- AWB/BL and import-permit follow-ups (Should 4);
- notifications with drafts that the AI writes and a person sends (Should 5, with area 1);
- the purchase flow (phase 2): an SPR becomes a vendor PO draft, payment holds from area 4 block it, and a reminder fires when payment falls due;
- full test coverage: every legal transition, every illegal one refused, retries and duplicate commands, and timeouts that escalate. 100% of workflow tests pass.

## Options to consider, not built

Tools that may suit this area. None is installed, pinned or built ([ADR 0020](../adr/0020-options-left-to-the-owners.md)). If you adopt one, bring its ADR, an exact pinned version and a row in the traceability matrix with that story.

- **XState** for the order state machine's transitions. Azri's transition table as data is the plan; XState is worth it only if it makes the machine easier to test and explain. The state machine stays the only holder of order status either way.

## At the Week 7 interview

Be ready to explain, in your own code:

- why order status lives only in your state machine, and how other areas read it;
- how a transition is guarded, applied, audited and published, in one transaction;
- how idempotency keys stop a retried command from running twice;
- how SPR limits and escalations work, and where the limits come from;
- how reminders are scheduled, and what happens when the worker restarts;
- how your tests prove that illegal transitions are refused.

## Risks

| Risk                                                 | What to do                                                                   |
| ---------------------------------------------------- | ---------------------------------------------------------------------------- |
| The state machine grows tangled as Should items land | Keep it as a table; add states only through the transition table, with tests |
| Spectra's rules differ from our assumptions          | Keep every open rule in configuration; never hard-code a limit or a sequence |
| A retry or a double click moves an order twice       | Idempotency keys and the outbox; test duplicate commands                     |
| Reminders flood people                               | One reminder per task per schedule step; escalate instead of repeating       |
| Status logic leaks into other areas                  | Review other areas' pull requests that touch status; publish events instead  |

## Module requirements

| Requirement           | How area 2 covers it                                                                  |
| --------------------- | ------------------------------------------------------------------------------------- |
| M1 Design thinking    | The future journey's steps and the approver's and Support's pains (HMW-3 to HMW-5)    |
| M2 GRS by design      | Approval limits, the payment gate and audited transitions, with area 4's policy       |
| M3 AI-assisted coding | Prompts kept as `area2-NNN-…`, and rows in the AI usage log                           |
| M4 Best practices     | A tested state machine, validation at boundaries, idempotency and 100% workflow tests |
| M5 Team Git workflow  | Stories on the board, one branch and pull request each, reviews within a day          |
| M6 Deploy and monitor | Approval turnaround and overdue steps, measured from workflow events                  |
