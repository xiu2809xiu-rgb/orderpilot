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
