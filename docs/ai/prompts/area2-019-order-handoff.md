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

## The plan for this pull request

1. **The class.** `WorkflowOrderHandoff` in `modules/workflows`, extending `OrderHandoff`, bound in `orders.module.ts` in place of the stand-in: the one line ADR 0072 allows. No other area 1 file changes.
2. **`submitted`.** If the order already has a workflow, answer `none`. It reads first, so a repeat never hits the unique key inside area 1's transaction. Otherwise it starts the workflow as the system actor `order-handoff`, with the submitter as `raisedByUserId`, the total, and the prepayment due worked out from the total and the percent as the seed does (none at 0 percent). The state machine gains a start with confirmed fields: `ORDER_STARTED` goes straight to `Confirmed`, and its data says the fields came from the order form. It opens the product manager's new `CHECK_STOCK` task and answers `applied`.
3. **The stock check.** A new task kind `CHECK_STOCK` (shared, additive) and a command, `POST /workflows/orders/:orderNo/stock-check` with `{ stockCoversOrder }`, for the product manager on an order the machine runs. It applies `STOCK_CHECKED`, closes the task and opens the next one in the same commit, as the flow already does after a stock check: `RAISE_SPR` when the stock is short and the SPR rule is on, else `SEND_PI`. Its undo, `STOCK_CHECK_UNDONE`, is allowed only while nothing has followed. Each refusal is audited, as for the other commands.
4. **`poVersionConfirmed`.**
   - No workflow: `none`.
   - The same `poVersionNo` again: `none`. The order's facts keep its `poVersionNo`, which needs no migration because the facts are JSON.
   - The PI has gone (`AwaitingPayment` or later): refused with "The PI has gone out. Reverse and reissue it before confirming a new PO version."
   - On hold: refused with "The order is on hold. Clear its hold before confirming a new PO version." Prompt 020 lets a revised PO clear the short-stock hold.
   - Otherwise a new event, `PO_REVISED`, moves the order back to `Confirmed` from `Confirmed`, `StockChecked`, `AwaitingSpr` or `SprApproved`. It keeps the new total and prepayment due, closes the open tasks of the steps it undoes, opens `CHECK_STOCK` again and answers `applied`. An SPR already raised stays as it is and is named in the event's data, because whether a revised PO keeps it is not settled (#251, point 5).
5. **Messages.** No refusal names a price, a total or a bank detail, because the person who confirmed may not see prices (ADR 0072, decision 6).
6. **Web.** The product manager's task "Check the stock" opens the order's steps page. A small panel there asks whether the stock covers the order, with two buttons and an undo, the EN and 中文 strings, and every state.

## How it will be tested

- **The state machine:** the start with confirmed fields, and `PO_REVISED` and `STOCK_CHECK_UNDONE` allowed from each status they name and refused from every other, in the table's existing case lists.
- **The contract:** `describeOrderHandoffContract` run against `WorkflowOrderHandoff` on the real database, with `within` as `database.transaction`, `hasWorkflow` and its refusals.
- **Integration:**
  - A submit starts the workflow with a stock-check task, and a repeat answers `none`.
  - The stock check opens the right next task for both answers and both rules.
  - A PO version before the PI reopens the stock check. After the PI it is refused, and area 1's write rolls back.
  - The wrong role gets 403 with an audit row.
- **Deliberate breaks:** each rule broken on purpose, to show the tests catch it.

## Not done here

- The short-stock hold, its cancel and the setting that picks it (prompt 020).
- Cancelling a submitted order from area 1 (P-50).
- What a revised PO does to checks already run: area 3's checks read the order and run again.
