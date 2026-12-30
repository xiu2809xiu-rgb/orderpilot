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

**An SPR gets a flow of its own.** A second definition, `stock-purchase`, beside `sales-order`. One SPR is one instance, its reference is its own number (`SPR-20261231-0001`), and its details are in its `WorkflowRecord`. Tasks, events, the reminder sweep and the version check then work for it as they are, with no migration. The definition's row comes with the seed, as the sales flow's does. No order's status is touched.

The alternative is a new table with its own tasks. It names things more plainly, but a task and an event must belong to an instance today, so it means migrating both tables and changing the sweep.

**The rules are a table, as the order's are.** `domain/spr-state-machine.ts`, a domain class with no HTTP and no Prisma:

| Event                 | From                            | To                | Who                              | Task it opens                                       |
| --------------------- | ------------------------------- | ----------------- | -------------------------------- | --------------------------------------------------- |
| `SUBMITTED`           | new, `Rejected`                 | `WithCoordinator` | `PRODUCT_MANAGER`                | Support: route the SPR (`ROUTE_SPR`)                |
| `ROUTED`              | `WithCoordinator`               | `WithApprovers`   | area 4's policy, `spr.route`     | The approvers: `APPROVE_SPR`                        |
| `APPROVED`            | `WithApprovers`                 | `Approved`        | area 4's policy, `spr.approve`   | Support: hand it back (`HAND_BACK_SPR`)             |
| `REJECTED`            | `WithApprovers`                 | `Rejected`        | area 4's policy, with a reason   | The product manager: correct it (`RAISE_SPR`)       |
| `DECISION_UNDONE`     | `Approved`, `Rejected`          | `WithApprovers`   | only the person who decided      | `APPROVE_SPR` again                                 |
| `HANDED_BACK`         | `Approved`                      | `HandedBack`      | area 4's policy, `spr.route`     | The product manager: `PLACE_VENDOR_PO`              |
| `VENDOR_PO_PLACED`    | `HandedBack`                    | `Ordered`         | `PRODUCT_MANAGER`                | None                                                |
| `PLACEMENT_UNDONE`    | `Ordered`                       | `HandedBack`      | `PRODUCT_MANAGER`                | `PLACE_VENDOR_PO` again                             |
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

## The plan

### First pull request: the flow

1. **The state machine.** `domain/spr-state-machine.ts` and its tests: every legal move, every illegal one refused.
2. **The record.** `SprRecordRepository` also stores an SPR with no order: the item, the vendor, the quantity, the unit cost, the reason, the date needed, the stock figures, who raised it and who routed it. The amount is the quantity times the unit cost, worked out here. `ordered` and `shortfall` in the shared `sprBasisSchema` become nullable, null when no order is behind the SPR. `SPR_STAGES` gets a value for each new step, such as with the coordinator and handed back, because its three (suggested, with approvers, decided) cannot say them. The samples keep those three.
3. **The port.** `SprHandoff.submitted(...)`, shaped like area 1's `OrderHandoff`: called inside the caller's transaction, a repeat changes nothing, a refusal rolls the caller's write back, and no refusal names a cost. It comes with a contract test that Richie's side can run. The same call sends a corrected SPR again after a rejection.
4. **The commands.** `SprFlowService` runs the machine in one transaction with the record, the tasks and the audit row. New routes, each with a `.http` request:
   - `POST /workflows/sprs/:recordNo/route` and `.../hand-back` (`spr.route`);
   - `POST /workflows/sprs/:recordNo/withdraw`, with a reason.

   Approve, reject and undo look at the record: an SPR with its own flow goes to the new service, a sample's goes the way it goes today. Who routed it is passed to area 4's policy, which refuses them the decision.

5. **Tasks and timing.** Two new kinds, `ROUTE_SPR` and `HAND_BACK_SPR`, with draft due times beside the others (A-37), and "cost" in `task-amounts.ts` so that their amounts are masked. The sweep then reminds and escalates them, and calls #372's email port for `APPROVE_SPR`.
6. **Who holds each SPR.** `GET /workflows/sprs`, paged: each SPR's step, who holds it, since when and when it is due. P-60's list and P-100's stuck list read it.

### Second pull request: what people see

7. **The SPR page without an order.** It shows the stock on hand, the run rate and the months of cover, hides the order's lines, names the step and who holds it, and gives Support its one button (Route, then Hand back). My tasks and Home word the two new tasks. Home is area 1's, so Richie reviews that part.
8. **The seed and the pictures.** Two sample items low on cover become the two seeded SPRs, read from the sample data without changing it. One is walked from route to placed on a Docker build, with screenshots.

Each pull request brings its docs: an ADR for the second flow, the area 2 guide, the traceability matrix, A-36 and the AI usage log.

## How it will be tested

- **Unit:** the machine's table, and the suggestion with and without a target, with no sales, and with stock above the target.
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
- **Richie** to agree the port in step 3, since P-60 calls it, and the shared contract in step 2.
- **Angelyn** only to know: `spr.route` and its duty rule are used as they are. Nothing in area 4 changes.
