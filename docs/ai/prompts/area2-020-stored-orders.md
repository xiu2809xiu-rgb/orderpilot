# Area 2, prompt 020: stored orders on area 2's screens, the stock-check panel and the cancel

Issue #251's points 4 and 5, second of two pull requests. Prompt 019 (#500) bound area 1's `OrderHandoff`, so a submitted order now starts its workflow, but only through the API. This is the plan, written and committed before any code. Azri's prompt is quoted as typed, and the rest is summarised.

```text
lets start prompt 020
```

## What the AI found

- **#500's end-to-end test fails, and this pull request is what fixes it.** The order page shows "Submitted. No team has a task for it" only while a submitted stored order has no workflow status (`isTypedHere`). Since #500 it has one, so the notice goes, and the page asks the tracker and area 2's flow route about the order (ADR 0073, consequences). Both answer 404, because both know only the samples. Two tests in `apps/e2e/tests/order-form.spec.ts` look for the notice and fail.
- **Area 2's read side knows only the samples.** `MockWorkflowReadModel.flowOf` and `describe` look the order up in the synthetic dataset, so a stored order's flow is a 404, and its open tasks are dropped from Home and My tasks because `describe` answers null.
- **The tracker is area 3's.** It also knows only the samples. The order page already falls back to the order's own facts when the tracker answers 404, but "Held at" then reads "Not set", and the journey has no steps.
- **A cancel exists in the machine, not on a route.** `CANCELLED` is allowed for Support from every status before release and from `OnHold`, and needs a reason. No route calls it.
- **P-90 (#228) and P-50 (#145) are open**, both Richie's. So the samples stay on the SPR path, and a general cancel stays with P-50.
- **Docker images fails on #500 too**, for a reason outside this work: a MinIO CVE that main fixed in #502. Merging main into #500 clears it.

## Azri's decisions

Asked four questions, Azri chose:

1. **#500 goes green through this pull request.** This branch is stacked on #500's. Its read side and the updated end-to-end test make CI pass, and the two merge back to back. #500's description says why it is red until then.
2. **Area 2's flow route answers for a stored order.** It builds the order's steps from the order's facts and the state machine, and the order page takes "Held at", the steps and the timeline from it when the tracker does not know the order. The tracker learning stored orders is area 3's, handed to Iok Teck as an idea, not built here.
3. **Support cancels only a short-stock hold.** With a reason, when the customer will not revise the PO. A general cancel is P-50's.
4. **Orders submitted before the binding get a one-off script** (ADR 0073, decision 14). It calls the handoff again for each submitted stored order with no workflow. A repeat changes nothing, so running it twice is safe. Richie confirms in review.

## The plan for this pull request

1. **A read model for stored orders.** `StoredWorkflowReadModel` in `modules/workflows`, beside the mock, reading the order's facts through area 1's `ORDER_DIRECTORY` (read only).
   - `flowOf(orderNo)`: for a stored order, a base `OrderFlow` from its facts (customer, lines, total, PO number, dates, the prepayment percent), with every step upcoming. `WorkflowsService.flow` then lays the machine's view over it with `runningFlowOf`, as it does for a sample. A stored order the machine does not run is still a 404.
   - `describe(task)`: the customer, the amount (the order's total) and the priority "normal" from the facts, so the task joins Home and My tasks.
   - A composite in front of the two: a sample number goes to the mock, a stored number (`parseRecordNumber`) to the new model, as area 1's `CompositeOrderDirectory` does.
2. **The order page uses area 2's flow when the tracker does not know the order.** In area 1's `directions/screens/order`, each change in a pull request Richie reviews:
   - "Held at" comes from the flow's current step's owner when the tracker answers 404 and the flow answers.
   - The status card, the list, the peek and the board column show the workflow's label, as the list already does through ADR 0073 decision 8.
   - The notice keeps its words for an order with no workflow (the orphans of decision 14), and is not shown once a team holds the order.
   - The journey says the tracker follows only the demo orders for now, and the steps page link shows the order's steps.
3. **The stock-check panel.** On area 2's steps page (`OrderStepsPage`), beside the PI, payment and SPR panels. For a product manager with the order's open `CHECK_STOCK` task: the order's lines with what each asks for, a question ("Does the stock on hand cover this order?"), two buttons, Yes and No, and an Undo in the toast while nothing has followed. Every state: loading, refused (403 with the trace id), already answered (409, with a reload), and a role that may not answer reads the answer only.
4. **The task links.** `CHECK_STOCK` and `REQUEST_PO_REVISION` on Home's `NeedRow`, My tasks' `TaskCard` and the order page's `OrderAction` open the order's steps page. Support's task is done from its card as other tasks are, and its wording says the hold stays until the revised PO arrives.
5. **Support's cancel of a short-stock hold.** `POST /workflows/orders/:orderNo/cancel` with `{ reason }`, for Support, only while the order's hold has the source `stock`. Any other status, or a hold of another source, is refused and audited, and the words name no figure. It applies `CANCELLED`, closes the open tasks and keeps the reason in the event's data. On the steps page, a Cancel order button in a dialog that asks for the reason, with focus on "Keep the order" and no Undo, because a cancel cannot be undone here.
6. **The one-off script.** `hand-over-submitted-orders` in `apps/api/scripts/`, run by hand with a `pnpm` script. It lists submitted stored orders with no workflow through the directory and calls `OrderHandoff.submitted` for each, one transaction each, and prints how many it started and how many answered `none`. It writes nothing else.
7. **#500's end-to-end test.** `order-form.spec.ts`'s two failing tests now expect what is true: the order says "Fields confirmed", it is held by the Product Manager, and the product manager has "Check the stock". The rest of each test stays.
8. **The handover to Iok Teck.** A short note in area 3's guide is not mine to write, so the idea goes in this pull request's description: the tracker can read a stored order's status through `WorkflowOrderStatusReader` and its facts through the directory.

## How it will be tested

- **Unit:** the stored read model's `flowOf` and `describe` from typed facts, and the composite sending each number to the right model.
- **Integration (Supertest):**
  - A submitted order's flow answers 200 with the stock check as the current step, held by the Product Manager. A stored order with no workflow is still a 404.
  - The product manager's My tasks lists "Check the stock" with the customer and the amount, and Support's lists "Ask the customer to revise the PO" after a short answer.
  - The cancel: Support cancels a short-stock hold with a reason (200, tasks closed, audited). It is refused with no reason, on an order not held, on a hold of another source, and for a product manager (403 with an audit row).
  - The script starts an orphan's workflow, and a second run starts nothing.
- **Web (Vitest and Testing Library):** the panel's states and its Undo, the cancel dialog's focus and refusal, the order page's "Held at" from the flow, and the task links. axe on the panel and the dialog.
- **End-to-end:** #500's two tests as amended, and one new test: submit, answer the stock check as short, and Support sees the request task.
- **Deliberate breaks:** each rule broken on purpose, to show the tests catch it.

## Not done here

- The tracker reading stored orders (area 3, Iok Teck).
- Moving the samples to the hold, once P-90 lands.
- A general cancel (P-50).
- Reminders for stored tasks: the reminder list reads the samples' reminders, and the SLA sweep already sends notices for stored tasks.

## As built

All eight steps are in, with step 7 built before step 3 so the submit tests could be seen passing early. What differs from the plan:

- **Who holds a stored order is on the Orders API, not read from the flow** (step 2). Area 1's list and page already read area 2's status in one query, so `workflowOwnerRole` travels with the label, and the list, the peek, the board and the page name the same team without a request each. It is null when no team holds the order.
- **A held notice follows a submit** (step 7). Once the old notice went, focus had nowhere to land after the submit. Azri chose a short notice, shown only straight after it, that names the team holding the order and says it is not approved.
- **The available stock is beside each line** (step 3), from master data's `StockLookup`, so the product manager answers from figures and not from memory. A person still answers. The panel sits at the top of the steps page's left column.
- **The steps page could not open for a stored order.** Its steps have no due date, and the list tried to format one. A test now opens that page with none.
- **The task links needed little** (step 4). My tasks and the order page already opened the steps page, so only Home's row changed, and Support's toast now says that the hold stays.
- **A cancelled order keeps where it stopped** (step 5). A cancelled order waits on no step, so the first version drew every step as done. The state machine now keeps the step and the reason, and the later steps read "Not done: cancelled". The reason is the event's own reason, not part of its data.
- **The role is checked before the hold** (step 5), so a role that may not cancel learns nothing about why the order is held.
- **The script is in `src/modules/workflows/hand-over/`, not `scripts/`** (step 6), because the Docker image holds only the built code. It prints a third count, the orders it left, names each with its reason, and then exits with 1.
- **The submitter is read from the audit trail, never guessed** (step 6). An order has no submitted-by field. One with no `order.submitted` row is left, because a wrong name could let a person approve their own order.
- **An old order's stock check opens already overdue** (step 6). Its time counts from the real submit, since the order has been waiting since then.

Three faults were found in the browser while taking the pictures, and fixed:

- A cancelled order still said "Held at Support", and the Orders list counted it as open. It now says "Nobody".
- The payment card said "None outstanding" on an unpaid order that asks for 100% prepayment. It now says "Not due yet" until the order reaches the payment step, for the samples too.
- The steps card said that its steps come from sample data.

**Tests.** Unit tests for the read model, the composite, the stock-check reader, the state machine and the running flow; HTTP tests for the flow, the task rows, the stock check, the cancel and the script; page tests with axe for the panel, the cancel dialog and the order page. 37 rules broken on purpose were each caught. The pictures, light and dark, are `stock-check-*` and `cancel-*` in `docs/design/screenshots/area-2`.

**End-to-end.** The whole suite passed on a local Docker build after step 7 (14 Dec, 130 tests), including the four that fail on #500 alone. It has to run again on the finished branch before the pull request. The extra test in the plan (submit, answer short, Support sees the request) is not written; the HTTP tests cover that path.

**For Richie to review,** in area 1's folders: the Orders API's new field, the order page, list and Home changes above, the two Spark test samples that gained the field, and the script (ADR 0073, decision 14). The script has run on the test database only.

## Review fixes: the plan

Richie's review of #616 (22 Dec) and Angelyn's (23 Dec), both at `ae5a356f`, asked for changes. This plan was written and committed before the fixes. Azri asked for a long task to run while away from the keyboard, and the fixes of this pull request had been named as the next step.

**Richie's**

1. **The tracker is not asked about a stored order, in the flow or not (must fix).** `isUntracked` is true for an `isInFlowHere` row too, so its Docs cell reads as not read, never "No issues", and the page and the peek send the tracker no request that could only answer 404. The order page still asks area 2's flow route about it, because that route does know it, so "asks the tracker" and "asks the flow" become two questions there.
2. **Tests that would have caught it (should fix).** The Docs cell of such a row in the list, no tracker request from the page and the peek, and the Docs cell in `order-form.spec.ts`. The held notice's paragraph gets its own test, for a role that edits orders and for one that only reads.
3. **The held notice's words (nit).** It said that OrderPilot cannot cancel the order, while Support can cancel one held for short stock on the steps page. The held notice gets a sentence of its own that says so. The notice for an order no team holds keeps its words.
4. **The steps link (nit).** `NoJourney` uses `stepsHref`, and an order in the flow gets its steps link before the "refused" branch is looked at.
5. **The gap between two reads in the cancel (nit).** The rule "held for short stock alone" moves into the state machine's own guard, as a condition the cancel command carries. It is then judged on the same read that the version check protects, so an order that has just left the hold cannot be cancelled.

**Angelyn's**

6. **The cancel refuses the role first, audited, for any order.** `ShortStockCancelService` no longer reads the order itself. `transition` refuses a wrong role with an audited 403, then an unknown order with 404, then a sample with an audited 409, exactly as the stock check does since #500's review.
7. **The hand-over script names itself.** For each order it starts, one more audit row in the same transaction: the actor `operator script hand-over-submitted-orders`, the action `workflow.handed-over`, and a summary that names the script and the order. Area 1's port stays as it is, and the submitter stays the person behind the workflow (ADR 0080 set the pattern).
8. **`workflows.http`** gains the stock check, its undo and the cancel.

Then `main` is merged into #500's branch, and that branch into this one. Conflicts keep both sides, and generated files are generated again, never merged by hand.

**Tests:** each fix gets a test that fails before it, and each rule is broken on purpose once to show that a test catches it.

## Review fixes: as built

All eight points are built as planned, with these notes:

- **A sample's cancel now answers an audited 409, not 404.** That follows from point 6: the cancel goes through `transition`, so it treats a sample exactly as the stock check does. An unknown order still answers 404.
- **A regression found after `main` was merged in.** `main` had moved the task links into one shared place, which sent the two stock tasks on My tasks to the order page, where there is no stock-check panel. Two page tests failed on it. The card opens the steps page for them again.
- **Seven rules broken on purpose,** each caught by a test: the tracker question for a row in the flow, the held notice's words, the hold guard, the script's audit row, a 404 before the role in the cancel, "refused" before "in the flow", and the page not asking the flow route.
- **In a browser (26 Dec),** against this branch's build running outside Docker, because the MinIO image could not be built on this PC. The full run of 209 tests was not clean: 174 passed, 18 failed and 17 did not run. The first tests hung while the pages would not load, and others stopped on a slow page or on the focus below. Run again, 34 of those 35 passed. The last one passed 5 times in 6: after an item is picked in the new order form, the quantity box sometimes does not take the focus. This branch changes neither that form nor that step of the test. CI's run on the Docker build is the check that counts.
