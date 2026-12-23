# Area 2, prompt 019: the order handoff and the stock check

Issue #251's points 4 and 5, and the port that area 1 declared for area 2 in #413 (ADR 0072). This is the plan, written and committed before any code, for the first of two pull requests. Azri's prompt is quoted as typed, and the rest is summarised.

```text
hi lets work on the next thing because i think im way behind my schedule
```

## What the AI found

- Area 1's side is merged: the port `OrderHandoff` (#413), submitting an order (#422) and PO versions (#425). The port is still bound to the stand-in `LoggingOrderHandoff`, which changes nothing, so a submitted order starts no workflow.
- Nothing outside the seed starts a workflow or records a stock check. So once an order starts, nobody has a task that takes it past `Confirmed`.
- `OrderStateMachine.start` refuses anyone but Support, and a product manager may submit an order. So the handoff starts the workflow as a system actor and records the submitter as the person who raised it (ADR 0072, "For Azri").
- `AuthorisationService.enforce` throws inside a transaction, and the handoff runs inside area 1's. So nothing on this path may ask area 4's policy.
- P-90 (asking the customer for a revised PO) is not built, so the screens still offer "Raise the SPR" for a short order.

## Azri's decisions

Asked four questions, Azri chose:

1. **Short stock:** both paths, and a setting picks. The hold (held until a revised PO or a cancel) is built beside today's SPR path, and the setting stays on the SPR path until P-90 lands.
2. **Where a typed order starts:** with its fields confirmed. The person who submitted typed every field, so there is no field review, and the next step is the product manager's stock check.
3. **A PO version after the PI went out:** refused, saying the PI must be reversed first. Before the PI goes out, a new version sends the order back to the stock check.
4. **Two pull requests:** first the handoff and the stock check (this plan), then the short-stock hold and its cancel (prompt 020, planned before its code).

**Revised the same day, before any code was committed.** Writing the service showed that raising an SPR needs a suggested SPR for the order, and only the seeded samples have one: since ADR 0049 an SPR comes from stock on hand and the run rate, not from one order. So a submitted order that is short would have had no next task. Asked, Azri chose to move the hold into this pull request. That replaces decisions 1 and 4:

- **Short stock:** the order's data picks, so no setting is needed yet. An order with a suggested SPR (the samples) keeps today's SPR path, so the screens and the end-to-end tests still work. An order without one, which is every submitted order, is held for the customer's revised PO (ADR 0049), and a confirmed PO version clears the hold.
- **Two pull requests:** this one has the handoff, the stock check and the hold. Prompt 020 adds Support's cancel of a held order, and moves the samples to the hold when P-90 lands.

**Revised again during the build, after the state machine commit.** Area 2's read side (Home, My tasks and the steps page) knows only the synthetic samples, so a submitted order's tasks would not show on any screen. Asked, Azri chose to keep this pull request to the API, proven by integration tests, and to move the read side for stored orders, the stock-check panel (step 7 below) and Support's cancel to prompt 020. The web has one language, English (ADR 0014), so there are no 中文 strings to add.

## The plan for this pull request

1. **The class.** `WorkflowOrderHandoff` in `modules/workflows`, extending `OrderHandoff`, bound in `orders.module.ts` in place of the stand-in: the one line ADR 0072 allows. No other area 1 file changes.
2. **`submitted`.** If the order already has a workflow, answer `none`. It reads first, so a repeat never hits the unique key inside area 1's transaction. Otherwise it starts the workflow as the system actor `order-handoff`, with the submitter as `raisedByUserId`, the total, and the prepayment due worked out from the total and the percent as the seed does (none at 0 percent). The state machine gains a start with confirmed fields: `ORDER_STARTED` goes straight to `Confirmed`, and its data says the fields came from the order form. It opens the product manager's new `CHECK_STOCK` task and answers `applied`.
3. **The stock check.** A new task kind `CHECK_STOCK` (shared, additive) and a command, `POST /workflows/orders/:orderNo/stock-check` with `{ stockCoversOrder }`, for the product manager on an order the machine runs. It applies `STOCK_CHECKED`, closes the task and opens the next one in the same commit:
   - The stock covers the order: Support's `SEND_PI`.
   - Short, with a suggested SPR and the SPR rule on: the product manager's `RAISE_SPR`, as today.
   - Short, with no suggested SPR: the hold below.

   Its undo, `STOCK_CHECK_UNDONE`, is allowed only while nothing has followed, and it also lifts a hold the check itself raised. Each refusal is audited, as for the other commands.
4. **The short-stock hold.** A new hold source, `stock` (shared, additive), raised by the stock check in the same commit as `STOCK_CHECKED`. The order waits on Support, who gets a new task kind, `REQUEST_PO_REVISION`: ask the customer to revise the PO to the available quantity at the PO's price. Marking it done only records that the request went; the hold stays until the revised PO arrives. P-90 will draft the request itself.
5. **`poVersionConfirmed`.**
   - No workflow: `none`.
   - The same `poVersionNo` again: `none`. The order's facts keep its `poVersionNo`, which needs no migration because the facts are JSON.
   - The PI has gone (`AwaitingPayment` or later): refused with "The PI has gone out. Reverse and reissue it before confirming a new PO version."
   - Held by a check or a payment: refused with "The order is on hold. Clear its hold before confirming a new PO version."
   - Otherwise a new event, `PO_REVISED`, moves the order back to `Confirmed` from `Confirmed`, `StockChecked`, `AwaitingSpr` or `SprApproved`, or from the short-stock hold, which it clears. It keeps the new total and prepayment due, closes the open tasks of the steps it undoes, opens `CHECK_STOCK` again and answers `applied`. An SPR already raised stays as it is and is named in the event's data, because whether a revised PO keeps it is not settled (#251, point 5).
6. **Messages.** No refusal names a price, a total or a bank detail, because the person who confirmed may not see prices (ADR 0072, decision 6).
7. **Web.** The product manager's task "Check the stock" opens the order's steps page. A small panel there asks whether the stock covers the order, with two buttons and an undo, the EN and 中文 strings, and every state. Support's new task and the `stock` hold get their wording in both languages.

## How it will be tested

- **The state machine:** the start with confirmed fields, and `PO_REVISED` and `STOCK_CHECK_UNDONE` allowed from each status they name and refused from every other, in the table's existing case lists.
- **The contract:** `describeOrderHandoffContract` run against `WorkflowOrderHandoff` on the real database, with `within` as `database.transaction`, `hasWorkflow` and its refusals.
- **Integration:**
  - A submit starts the workflow with a stock-check task, and a repeat answers `none`.
  - The stock check opens the right next task for each answer: the PI, the SPR, or the hold with Support's task.
  - A revised PO clears the short-stock hold and reopens the stock check.
  - A PO version before the PI reopens the stock check. After the PI it is refused, and area 1's write rolls back.
  - The wrong role gets 403 with an audit row.
- **Deliberate breaks:** each rule broken on purpose, to show the tests catch it.

## Not done here

- Support's cancel of a held order, and moving the samples to the hold once P-90 lands (prompt 020).
- Cancelling a submitted order from area 1 (P-50).
- What a revised PO does to checks already run: area 3's checks read the order and run again.

## As built

- **Three refusals beyond the plan.** A PO version of a finished order is refused, and so is a submitted order whose number a sample already uses, or whose total is not a number. None of the messages names a figure.
- **`closeIfOpen`.** The task repository's `setOpen` rewrites the completion time of a task already done (#402), so the stock check and a revised PO close tasks with a new method that touches only open ones. A test keeps the time Support asked for the revised PO.
- **A bug the integration tests found.** The workflow repository stores only the facts it names, so the PO version number was lost on every save, and a repeated PO version was applied twice. It now stores it.
- **Area 1's own test.** `test/http/order-handoff.test.ts` expected the logging stand-in; it now expects area 2's class and checks that a call starts the workflow. The stand-in is no longer bound, and whether to delete it is area 1's choice.
- **The web.** Only the English wording of the two new task kinds, and the timeline step they belong to. The panel and the read side are prompt 020.
- **Results.** The state machine tests, area 1's contract run against the real class on the test database (with a transaction, a rollback probe and five refusals), and ten HTTP tests pass. Five rules broken on purpose were each caught: a PO version after the PI allowed (2 tests fail), a repeat submit starting again (9), a short order not held (3), a done task's time rewritten (1), and the PO version not stored (6).

## Review fixes: the plan

Angelyn's review of #500 (13 Dec, at `3f6d935a`) asked for changes. This plan was written and committed before the fixes. Azri's prompt, as typed:

```text
fix Angelyn's review points on #500
```

Her points 1 and 2 need no code here. Point 1, the end-to-end test that looks for the old notice, is fixed by prompt 020, which is stacked on this branch so the two merge back to back (Azri's choice, 13 Dec). Point 2, the conflict in `workflows.msw.ts`, went with the merge of `main` on 14 Dec. The rest, one change each:

3. **No stock-check undo once an SPR is raised.** The order gains one fact, `sprRaised`: set by `SPR_RAISED`, kept through the decision, cleared by `SPR_RAISE_WITHDRAWN` and by `PO_REVISED`. `STOCK_CHECK_UNDONE` is refused while it is set. `SPR_DECISION_UNDONE` from StockChecked is refused when the order is covered or its SPR was cleared, so a revised PO cannot bring an old decision back. The seeded orders that wait on an SPR get the fact too.
4. **Any hold that includes `stock` waits on Support's revised PO.** `waitingOnOf` asks whether the holds include `stock`, not whether it is the only one. The revised PO and the undo still need the other holds cleared first.
5. **"Ask the customer to revise the PO" lives only while the order is held for stock.** The task repository counts it as open only on an order held for `stock`, so no reminder or escalation runs on it otherwise. Marking it done or undoing it is refused, and audited, unless the order is held for stock.
6. **No 500 for a very large total.** `prepaymentDueOf` scales the percent first. A figure that is not a number, or a due amount too large to hold, now throws a `ConflictError` (the handoff's audited refusal) instead of answering null, which also meant "nothing due". Null now means only a percent of 0.
7. **The stock check's refusals are the transition's.** `StockCheckService` no longer answers a sample with its own 404. The transition checks the role first, with `mayMake` (the same method as prompt 020's), and then refuses a sample with an audited 409. A role that may not act gets the same 403 for any order.
8. **The trail names the person.** A system actor may say whom it acts for. The handoff's actor names the person who submitted the order or confirmed the PO version. The event's data and the audit row carry their id and name, and the summary reads "order handoff for <name>".

Tests: the state machine's unit tests for 3, 4 and 8; the payment gate's for 6; and HTTP tests for 3, 5, 7 and 8 in `workflow-stock-check.test.ts`. Each rule is broken on purpose once to show a test catches it. Her points "for later" stay later, listed in the reply on the pull request.

## Review fixes: as built

All six fixes went in as planned, in one commit. What differs from the plan, or was found on the way:

- **`SPR_DECISION_UNDONE` keeps working for older orders.** An order saved before `sprRaised` existed has no value for it, so the undo is refused only when the fact is `false` (a withdrawal or a revised PO cleared it) or the order is covered, never when it is absent.
- **The role comes before the not-found answer too.** `transition` asks `mayMake` before it looks at the order, so a role that may not act gets 403 for an unknown order as well. The audit row still records the status when there is one.
- **The due amount is checked twice.** Scaling the percent first keeps the product within the total up to 100%, but a percent above 100, or rounding up from `.9999`, can still pass 15 whole digits. Both are refused before `roundToCents` could throw.
- **The handoff's own `dueOf` went.** The payment gate now refuses a bad figure itself, with the same words, and area 1 audits it as `order.submit.refused`.
- **One unit test's fixture was wrong, not the rule.** The table test undid an SPR decision on a covered order at StockChecked, which the fix now refuses. Its case now uses a short order with an SPR raised, the only one a decision can be undone on there.

**Results.** State machine tests 640 passed, the new payment gate tests 7, the stock-check HTTP tests 41 (seven new), and the whole integration project 1257 passed (94 files). After the merge of `main`: typecheck and lint exit 0, API unit tests 3216 and web tests 5123 passed. Eleven rules broken on purpose were each caught: the undo under an SPR (1 test failed), a decision undone on a covered order (2), only a lone stock hold waiting on Support (3), the total multiplied before the percent (2), a bad figure read as nothing due (3), no person in the event (1), the request open on any hold (1), its undo allowed off the hold (1), a sample refused before the role (1), `sprRaised` not stored (1), and the started summary without the person (1).
