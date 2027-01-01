# Area 2, prompt 021: the SPR as its own record

Issue #251's point 1: "The SPR as its own record, on stock on hand, run rate and months of cover", with the coordinator's step that point 2 still misses. This is the plan, written before any code. Azri's prompt is quoted as typed, and the rest is summarised.

```text
yes draft the plan for #251 point 1
```

## What the AI found

- **Today an SPR belongs to one order.** `SprRecordRepository` finds it through the order, raising it moves the order to `AwaitingSpr`, and `SprSuggestion.fromShortfall` works out the quantity from what that order is short of. Spectra raises it from stock on hand and the last three months' run rate, and no order waits for it (ADR 0049, decisions 1 and 2).
- **No real order waits on an SPR any more.** A short order typed in here is held for a revised PO (#500). Only the seeded samples still take the SPR path, and Richie asked for that path to keep working until P-90 (#228) switches the screens.
- **The coordinator has a permission and no step.** `spr.route` is Support's, and area 4's policy already keeps whoever routed an SPR from deciding it. Nothing in area 2 calls either.
- **Drafts are area 1's.** P-60 (#155) keeps SPR drafts in an area 1 table and says the port that hands a submitted one to area 2 is agreed with Azri. P-61 (#156, the form), P-100 (#238, the coordinator's screens) and P-101 (#239, the vendor PO) all come after that port. None is built.
- **The run rate is only in the sample data.** `runRate3m` and `monthsOfCover` are in `packages/synthetic-data`. Master data does not carry them, so the form cannot read them for an item yet. That is area 1's.
- **The workflow tables can hold a second flow.** `WorkflowDefinition` has a key, `WorkflowInstance` is unique per definition and reference, and tasks, events, reminders and the version check all hang on the instance.

## The design

**An SPR gets a flow of its own.** A second definition, `stock-purchase`, beside `sales-order`. One SPR is one instance, its reference is its own number (`SPR-20261231-0001`), and its details are in its `WorkflowRecord`. Tasks, events, the reminder sweep and the version check then work for it as they are, with no change to a table. The definition's row comes with a migration and with the seed, under one fixed id (see Richie's answers). No order's status is touched.

The alternative is a new table with its own tasks. It names things more plainly, but a task and an event must belong to an instance today, so it means migrating both tables and changing the sweep.

**The rules are a table, as the order's are.** `domain/spr-state-machine.ts`, a domain class with no HTTP and no Prisma:

| Event                 | From                            | To                | Who                              | Task it opens                                       |
| --------------------- | ------------------------------- | ----------------- | -------------------------------- | --------------------------------------------------- |
| `SUBMITTED`           | new, `Rejected`                 | `WithCoordinator` | P-60's route, by `spr.raise`     | Support: route the SPR (`ROUTE_SPR`)                |
| `ROUTED`              | `WithCoordinator`               | `WithApprovers`   | area 4's policy, `spr.route`     | The approvers: `APPROVE_SPR`                        |
| `APPROVED`            | `WithApprovers`                 | `Approved`        | area 4's policy, `spr.approve`   | Support: hand it back (`HAND_BACK_SPR`)             |
| `REJECTED`            | `WithApprovers`                 | `Rejected`        | area 4's policy, with a reason   | The product manager: correct it (`RAISE_SPR`)       |
| `DECISION_UNDONE`     | `Approved`, `Rejected`          | `WithApprovers`   | only the person who decided      | `APPROVE_SPR` again                                 |
| `HANDED_BACK`         | `Approved`                      | `HandedBack`      | area 4's policy, `spr.route`     | The product manager: `PLACE_VENDOR_PO`              |
| `VENDOR_PO_PLACED`    | `HandedBack`                    | `Ordered`         | area 4's policy (A-51)           | None                                                |
| `PLACEMENT_UNDONE`    | `Ordered`                       | `HandedBack`      | area 4's policy (A-51)           | `PLACE_VENDOR_PO` again                             |
| `WITHDRAWN`           | `WithCoordinator`, `WithApprovers`, `Rejected` | `Withdrawn`     | the person who raised it, with a reason | None                                         |

`Withdrawn` is final, and nothing follows `Ordered` here. Every move and every refusal is audited, a refusal outside the transaction so that its row is kept (#402).

**What it keeps from today.** Any one approver decides, never the requester. The first decision closes it, and a second is a 409. The decision keeps the group it was judged against, and the approve, reject and undo routes keep their addresses and their `Idempotency-Key`.

**An order never waits on an SPR.** So `AwaitingSpr` and `SprApproved` stay in the order machine for the samples only, with a comment that says so, and `navisionStatusOf` keeps its line for them. Both go when P-90 moves the samples to the hold. This answers the issue's question and A-36.

## Azri's decisions

Azri read the plan on 31 Dec 2026 and chose the recommended answer to all four, before any code.

```text
yes to all four, commit the plan on its own
```

1. **How does an SPR get in before Richie's form exists?**
   - _Chosen:_ the port, and two seeded SPRs, one with the coordinator and one with the approvers. The flow can be shown and tested now, and P-60 calls the port later.
   - _Not chosen:_ also a raise route of area 2's own. It is quicker to try by hand, but it overlaps P-60 and P-61.
2. **Is the coordinator's hand-back a step?**
   - _Chosen:_ yes, as Spectra described it and as P-100 expects.
   - _Not chosen:_ an approval goes straight to the product manager, as the samples' does today. One click fewer, and one step missing from the audit trail.
3. **Does OrderPilot suggest a quantity?**
   - _Chosen:_ only once a target is set. Spectra told us the basis and not its formula (A-17). So the SPR shows the stock, the run rate and the months of cover, and `SPR_TARGET_COVER_MONTHS` is unset by default. With a target set, the suggestion is the target times the run rate, less available stock.
   - _Not chosen:_ pick a target such as three months now, marked as our assumption.
4. **One pull request or two?**
   - _Chosen:_ two, as for prompts 019 and 020. The first is steps 1 to 6, the API. The second is steps 7 and 8, what people see.

## Richie's answers

Richie answered on #251 on 31 Dec 2026, after step 1 and before any code of step 2. Both questions got a yes, with additions. This section was written before that code. The steps below are changed to match.

1. **The port is area 2's.** `SprHandoff` is declared here, bound in `WorkflowsModule` and exported from it, because P-60's module will import ours and never the other way round. It reuses `HandoffPerson`, `HandoffRequest` and `HandoffAnswer` from area 1's `order-handoff.ts`.
2. **The call carries more than the plan listed:**
   - a submission number, 1 the first time and one higher for each correction, so that a late repeat of the first is never taken for the correction;
   - when the stock figures were read, because the approvers decide on them a day or more later;
   - where the vendor, the quantity and the date needed came from (`FIELD_ORIGINS`). The unit cost stays out of `fields`, since only `unitCost` and `amount` are masked;
   - the currency of the unit cost, and the request (`ip` and `traceId`).

   It carries no order number: a short order is only a hint beside the item (A-52).

3. **Area 1 reads back** for many SPR numbers at once: the step, who holds it, since when, when it is due, and whether it is still open.
4. **`ordered` and `shortfall`** are null together or given together, held by a test.
5. **Each new stage needs its own answer on the SPR page** before anybody can open such an SPR. Today the page shows every SPR that is not `suggested` as with the approvers or decided. So step 7 merges before the first SPR can exist, whether seeded or submitted by P-60.
6. **Step 1 let only the product manager place the vendor PO.** The team assumes that Support may too, by permission (A-51). The machine now leaves it to the policy, and P-101 brings the permission. Until then no route calls it. The task still goes to the product manager.
7. **The definition's row cannot come with the seed alone.** A release runs the migrations and not the seed (ADR 0086, decision 7), so the live site would have no definition until its nightly reset, and a server without that reset would never get one. A migration adds the row, under the fixed id that the seed uses, because the seeded SPRs point at it.

Three points the answers left open, and what this plan does:

- **A cost that is not above zero, or not in US dollars, is refused** when the SPR is submitted, without naming it. The approval limits are in US dollars, so a negative cost, or one in another currency, would be judged against the wrong figure.
- **The new record has a repository of its own,** `StockSprRepository`, instead of a second half of `SprRecordRepository`. The old one is then deleted whole when the samples leave with P-90.
- **`SPR_TARGET_COVER_MONTHS` was decided (point 3 above) and had no step.** It is in step 6 now, with what area 1 reads, since P-61's form is what shows a suggestion.

## Richie's second note

Richie wrote again on #251 on 1 Jan 2027, while building P-60's list of SPRs, and Azri agreed to every point the same day. This section was written before any code of step 6, and that step is changed to match.

1. **The reader lives in `OrderStatusModule`.** The list and the item page both ask it, and the item page is master data's. `WorkflowsModule` imports master data, so a reader that only it offers would make a cycle.
2. **Approved and rejected are told apart.** Both are the stage `decided`, and one waits for its hand-back while the other waits for its correction. The reader gives the decision beside the stage. `SPR_STAGES` stays as it is.
3. **No role is asked for submitting or withdrawing.** P-60 brings the permission `spr.raise`, which an administrator may give to another role. Its route checks that, and the port takes whoever it names. Withdrawing stays with the person who raised the SPR. Its route asks for `tasks.complete` until P-60 has merged, and for `spr.raise` after that.
4. **No `GET /workflows/sprs`.** P-60's list says who holds each SPR and since when, and P-100 can use that for the ones that are stuck.
5. **For step 8:** the seeded SPRs are numbered from 9001, clear of the samples' numbers, and Richie gives a function that adds their rows to the list.

With no role left in any row, the machine's table no longer has a column for one. It says what can follow what, and which moves are kept for one person. The route's permission and area 4's policy say who may try.

One limit, which Richie has been told: the tasks to correct a rejected SPR and to place its vendor PO go to the product managers, whoever raised it. That holds while only they have `spr.raise`.

## The plan

### First pull request: the flow

1. **The state machine.** `domain/spr-state-machine.ts` and its tests: every legal move, every illegal one refused.
2. **The record.** `StockSprRepository` stores an SPR with no order: the item, the vendor, the quantity, the unit cost and its currency, the reason, the date needed, the stock figures and when they were read, where each field came from, the submission number, who raised it and who routed it. The amount is the quantity times the unit cost, worked out here. The migration and the seed add the flow's definition. `ordered` and `shortfall` in the shared `sprBasisSchema` become nullable, null when no order is behind the SPR. `SPR_STAGES` gets a value for each new step, such as with the coordinator and handed back, because its three (suggested, with approvers, decided) cannot say them. The samples keep those three.
3. **The port.** `SprHandoff.submitted(...)`, shaped like area 1's `OrderHandoff`: called inside the caller's transaction, a repeat changes nothing, a refusal rolls the caller's write back, and no refusal names a cost. It comes with a contract test that Richie's side can run. The same call sends a corrected SPR again after a rejection, under the next submission number.
4. **The commands.** `SprFlowService` runs the machine in one transaction with the record, the tasks and the audit row. New routes, each with a `.http` request:
   - `POST /workflows/sprs/:recordNo/route` and `.../hand-back` (`spr.route`);
   - `POST /workflows/sprs/:recordNo/withdraw`, with a reason.

   Approve, reject and undo look at the record: an SPR with its own flow goes to the new service, a sample's goes the way it goes today. Who routed it is passed to area 4's policy, which refuses them the decision.

5. **Tasks and timing.** Two new kinds, `ROUTE_SPR` and `HAND_BACK_SPR`, with draft due times beside the others (A-37), and "cost" in `task-amounts.ts` so that their amounts are masked. The sweep then reminds and escalates them, and calls #372's email port for `APPROVE_SPR`.
6. **Who holds each SPR.** First, the machine and the port stop asking for a role. Then a reader in `OrderStatusModule`, which P-60 asks for many SPR numbers at once: the stage, the decision, the role that holds it, since when, when it is due and whether it is open. A number that nobody submitted, or a sample's, gets no answer. The suggested quantity is exported beside it for P-61: the target times the run rate, less available stock, rounded up to a whole unit, and only with `SPR_TARGET_COVER_MONTHS` set to a whole number of months.

### Second pull request: what people see

7. **The SPR page without an order.** It shows the stock on hand, the run rate and the months of cover, hides the order's lines, names the step and who holds it, with an answer of its own for each new stage on the page, its decision form and its history, and gives Support its one button (Route, then Hand back). My tasks and Home word the two new tasks. Home is area 1's, so Richie reviews that part.
8. **The seed and the pictures.** Two sample items low on cover become the two seeded SPRs, read from the sample data without changing it. One is walked from route to placed on a Docker build, with screenshots.

Each pull request brings its docs: an ADR for the second flow, the area 2 guide, the traceability matrix, A-36 and the AI usage log.

## How it will be tested

- **Unit:** the machine's table, the amount and what a submission is refused for, and the suggestion with and without a target, with no sales, and with stock above the target.
- **The database:** the record written, corrected and read back, a stale write refused, and the migration's definition the same as the seed's.
- **Integration (Supertest):**
  - submitted, routed, approved, handed back and placed, with the right team's task open at each step and only that one;
  - rejected, corrected and sent again; withdrawn; a decision undone;
  - a second decision is a 409, and two at the same moment keep one;
  - 401, 403, 404 and validation on each new route, and one audit row for each refusal;
  - whoever raised it, and whoever routed it, cannot decide it;
  - Support reads the SPR with its cost masked;
  - the sweep reminds the coordinator, and a run twice sends once;
  - no order's status changes at any step.
- **The samples:** today's SPR, payment and stock-check tests pass unchanged.
- **Web, in the second pull request:** the page's states, its one primary button for each role, keyboard use and axe.
- **Deliberate breaks:** each rule broken on purpose, to show that a test catches it.

## Not done here

- The SPR form, drafts and the list's screen (P-60 and P-61), the coordinator's and the stuck screens (P-100), and the vendor PO's own record (P-101).
- The run rate in master data, which P-61 needs: for Richie.
- Moving the samples off the order's SPR path, which waits for P-90.
- A third outcome, "return with remarks", and what happens when two approvers disagree. Both are with Spectra (Q-30, Q-39). Until then a rejection carries the remarks.

## What it waits on

- **#784** changes the same task repository, and **#372** adds the email port to the sweep. Both should merge first. If one has not, its branch is merged in and the pull request says so.
- **Richie** agreed the port and the shared contract on 31 Dec (see Richie's answers).
- **Angelyn** only to know: `spr.route` and its duty rule are used as they are. Nothing in area 4 changes.

## As built: the first pull request

Steps 1 to 6 are in, each with its tests written first. [ADR 0136](../../adr/0136-an-spr-has-a-flow-and-a-record-of-its-own.md) has the decisions, and the [area 2 guide](../../team/area-2-order-workflows-and-approvals.md#an-sprs-own-flow-251-point-1) says how to use it. What differs from the plan, or was settled while building:

- **The tasks each move opens came with step 5, not step 4.** Both new kinds of task are step 5's, and #784 changes the same repository. So step 4's commands moved the SPR and opened nothing yet.
- **The port writes no audit row for a refusal.** It would roll back with the caller's transaction. P-60 writes it after the rollback, as an order's submit does. Richie was told.
- **A submission that skips a number is refused,** because the one before it is missing. Nobody had said what should happen.
- **A repeat is known by its number alone.** What it says is not compared: a retry reads the stock again, so its figures can differ.
- **The three new routes take no `Idempotency-Key`.** A repeat answers 409.
- **Whoever raised an SPR may route it,** if they hold `spr.route`. Routing decides nothing, and area 4's rules do not keep those two apart.
- **The machine lost its column for a role.** Richie was told that submitting becomes `POLICY`, as the vendor PO is. Once it did, every row said the same. What the machine allows is as agreed.
- **An unknown number answers 404 on a withdrawal,** for everybody with the route's permission. Before, another role got a 403.
- **None of these tasks can be marked as done by its id.** That would close the task and leave the SPR where it is.
- **The bell and the Reminders page changed already.** A reminder of such an SPR names no order, so `orderNo` may be null and the SPR is in `ref`. That touches `Notifications.tsx` and the words on Home, which are area 1's.
- **The samples do not leave with P-90.** Richie wrote on 1 Jan that moving them off the order's SPR path is an issue of its own, after the SPR form (#156). Where this plan says P-90, read that.

**Found, and left alone.** An order's own tasks use one row for each kind, so nobody is reminded again in a second round of an order's SPR. These SPRs do not have that fault. It needs an issue of its own.

**Tests.** Between 11 and 24 rules were broken on purpose at each of steps 2 to 6, 91 in all, and a test catches every one. Two things came out of doing it. In step 4 most breaks were never applied at first, because Vitest had kept its old copies of the files on disk. In step 5 one test read the first round's reminders as the second's. Step 6 ran the API's whole unit project (6,668 passed), the shared package (497 passed) and 61 database test files (784 passed; one of area 1's timed out with five groups running at once, and passed each time after). The web project ran whole at step 5 (7,354 passed), and nothing in it has changed since. Docker and the end-to-end tests have not run on this branch: that is for CI on the pull request.

**For Richie to review,** in area 1's folders: `Notifications.tsx`, `directions-home.json`, the setting in `app-config.ts`, `env.schema.ts` and `.env.example`, and the shared contract's nullable fields. The compose files pass `SPR_TARGET_COVER_MONTHS` to no container yet.

**What is merged in.** #372 and #784, because step 5 builds on both. Until they are on `main`, the pull request shows their changes too.
