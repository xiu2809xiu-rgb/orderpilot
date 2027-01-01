# ADR 0136: An SPR has a flow and a record of its own

- **Status:** Accepted. Azri agreed the design on 31 Dec 2026, before any code, and chose points 5 and 11 among the options. Richie agreed the port (point 7) the same day, and asked for the reader as it is (point 10) on 1 Jan 2027, both on [#251](https://github.com/xiu2809xiu-rgb/orderpilot/issues/251).
- **Date:** 2027-01-01
- **Story:** #251, point 1, its first part: the API. The screens and two seeded SPRs are the second part.
- **Builds on:** [ADR 0049](0049-the-spr-process-the-client-described.md), which has the process Spectra described, and [ADR 0056](0056-the-approver-group-replaces-the-approval-chain.md), which has the approver group.

## Context

- Spectra raises an SPR from stock on hand and the last three months' run rate. No customer's order waits for it (ADR 0049, decisions 1 and 2).
- In our code an SPR belonged to one order. It was found through that order, raising it moved the order to `AwaitingSpr`, and its quantity was what that order was short of.
- An order typed in here has not used that path since the short-stock hold came in (#251, points 4 and 5). Only the seeded samples still do. Moving them off it is an issue of its own, which comes after the SPR form (P-61), so the path has to keep working until then.
- Spectra's coordinator, a Support user, sends each SPR to the approvers and hands an approved one back. Area 4's policy had the permission for it, `spr.route`, and nothing called it.
- The form that raises an SPR is area 1's (P-60 and P-61), and is not built yet.

## Decisions

1. **One SPR is one workflow.** `stock-purchase` is a second definition beside `sales-order`. Each SPR has its own `WorkflowInstance`, known by the SPR's number, and its own `WorkflowRecord`. Tasks, events, reminders and the version check work for it as they did, and no table changes.
2. **No order waits on an SPR.** Nothing in this flow reads or moves an order. `AwaitingSpr` and `SprApproved` stay in the order's machine for the samples only, and go once the samples no longer use them. Until then `navisionStatusOf` still reads `AwaitingSpr` as Pending Approval (assumption A-36).
3. **The rules are a table of their own,** in `domain/spr-state-machine.ts`, pure like the order's. It names no role. Who may try a move is a permission, which the route checks, and for the coordinator's and the approvers' moves area 4's policy too, which is asked before the transaction opens. Two moves are kept for one person: only whoever raised an SPR withdraws it, and only whoever decided it takes the decision back.
4. **Nobody decides an SPR they raised or routed.** The policy is told both people, from the SPR's record and never from the request. The approver group that the email names leaves both out too.
5. **The coordinator's hand-back is a step.** An approval waits with Support, and the product manager gets the vendor PO to place only after it.
6. **A rejected SPR keeps its number.** The corrected one comes as the next submission and goes through the coordinator again, with nobody's routing or decision on it.
7. **Area 2 declares the port, `SprHandoff`, and area 1 calls it** inside its own transaction, so the draft and the SPR are stored together or not at all. A submission that was taken before answers `none`, whatever else the call says, so a late repeat of the first is never taken for the correction. A refusal names no cost, and the caller audits it after its rollback, as [ADR 0073](0073-submitting-an-order.md) does for an order. `spr-handoff.contract.ts` has the checks that any implementation can run.
8. **The amount is worked out here,** as the quantity times the unit cost. A cost that is not above zero, or not in US dollars, is refused, because the approval limits are in US dollars and a negative amount is under every limit.
9. **One task at a time,** for whoever holds the SPR, stored with the move. `ROUTE_SPR` and `HAND_BACK_SPR` are new. Their timing is our draft (A-37). None of these tasks can be ticked off by itself, because the SPR would stay where it is. Each round opens rows of its own, since the sweep sends each reminder once for a row. Only an undo gives a row back, on the clock it had.
10. **One reader says who holds each SPR.** `WorkflowSprStatusReader` answers for many numbers at once: the stage, how it was decided, the team that holds it, since when, when that is due and whether it is still open. It reads no record, so no cost. It stands in `OrderStatusModule`, because an item's page asks it too and `WorkflowsModule` imports master data. A draft's number and a sample's get no answer.
11. **A quantity is suggested only once there is a target.** Spectra told us what an SPR is based on and not how the quantity is worked out (A-17). With `SPR_TARGET_COVER_MONTHS` set, the suggestion is that many months of the run rate, less the available stock, rounded up to a whole unit. It is unset, so nothing is suggested.
12. **Migrations bring the flow's definition and the timing of its two tasks,** as well as the seed. A release runs the migrations and not the seed ([ADR 0086](0086-the-deployment.md), decision 7), so a server that is never seeded would have neither. Tests hold the two ways together.

## Consequences

- **Nothing changes for anybody yet.** No screen and no seed makes an SPR of this kind. The SPR page has to know the new stages first: it has no answer for such an SPR today (404), and Home would offer two buttons that the server refuses. So the second part merges before the first such SPR can exist, whether seeded or submitted from P-60.
- **Two kinds of SPR live side by side** until the samples move. Approve, reject and undo look at the record and go the right way. `SprRecordRepository` and `SprRaiseService` are the samples' and leave with them.
- **No route places the vendor PO yet.** The machine has the move and its undo, and leaves who may make them to the policy. P-101 brings the permission (A-51).
- **The withdraw route asks for `tasks.complete`** until P-60 has merged. It brings `spr.raise`, and the route then asks for that.
- **Two tasks go to the product managers, whoever raised the SPR:** to correct a rejected one and to place the vendor PO. That is right while only they have `spr.raise`, and has to change if an administrator gives it to another role.
- **The record keeps the latest submission only.** Who submitted, decided and why stays in the events and the audit trail for every round. What an earlier round asked for does not, so an approver sees a corrected SPR and not what was changed in it.
- **Still with Spectra:** a third outcome, "return with remarks" (Q-30), and whether one approver is enough (Q-39). Until then a rejection carries the remarks, and the first decision closes the SPR.

## Alternatives rejected

- **A table of its own, with its own tasks and events.** The names would be plainer. A task and an event belong to a workflow instance, so both tables and the sweep would have to change, and everything they do today would be written twice.
- **Send an approval straight to the product manager,** as the samples do. That is one click fewer, and a step that Spectra described would be missing from the audit trail.
- **Pick a target ourselves, such as three months of cover.** A suggested quantity reads as advice, and this one would be our guess.
- **A route of area 2's own to raise an SPR.** It would do what P-60 and P-61 are for, and there would be two ways in.
- **A list route in area 2.** It would know submitted SPRs only. Drafts are area 1's, so P-60 has the one list and asks the reader.
