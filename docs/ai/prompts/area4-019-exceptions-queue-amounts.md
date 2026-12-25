# Prompt area4-019: the exceptions queue's values, masked

Angelyn's prompts for issue [#291](https://github.com/xiu2809xiu-rgb/orderpilot/issues/291), part 2, as written. The result is in the [area 4 guide](../../team/area-4-controls-security-and-monitoring.md#the-exceptions-queues-values-291-part-2) and [ADR 0105](../../adr/0105-money-leaves-the-tracker-and-the-exceptions-queue-only-in-masked-fields.md). Part 1 is [prompt area4-018](area4-018-tracker-list-amounts.md). The prompts name the ADR by its first number, 0103: it is 0105 since `main` took 0103 and 0104 first.

## 1. The view files, checked first (25 Dec)

```text
Read-only, change nothing:
1. Give me the exact name and path of every new view file PR 1 created,
   and the ones planned for PRs 2 and 3.
2. Check origin/main with git ls-files: confirm nothing existed at those
   paths before, and list any files in that domain/ folder with "view"
   or "mask" in the name.
3. Confirm which of the 3 PRs touch packages/shared/src/checks.ts.
```

Part 1 had created `apps/api/src/modules/checks/domain/tracker-view.ts` and its test. Neither that path nor the suggested `exception-view.ts` existed on `main` or in its history, the folder held no other file with "view" or "mask" in its name, and all three parts change `packages/shared/src/checks.ts`.

## 2. Part 2 started (25 Dec)

```text
Start #291 PR 2 (exceptions) while PR 1 waits for Iok Teck's OK. Branch
fix/area4-tracker-prices-exceptions from fix/area4-tracker-prices-list
(not main), because it builds on PR 1's pattern and ADR 0103. Scope as
approved: exceptionSchema's expected/actual/difference as masked fields,
an unknown rule masked by default, search after masking, the price
exception's summary without figures (synthetic data), and the Exceptions
page's discrepancy cell + export. New view file:
apps/api/src/modules/checks/domain/exception-view.ts. Tests first,
deliberate breaks, commits split by owner, no AI co-author lines. Don't
push, and don't open a PR: PR 2 opens only after PR 1 merges.
```

## 3. The search, asked (25 Dec)

Reading the queue showed that its search read only the order, the customer, the check's label and the summary, which no mask touches, so masking before the search could not be seen by any test. Asked whether the search should also read the expected, found and difference values where the person asking may see them, or stay as it was, she chose the first: Support finds the price exception by its price, Warehouse finds nothing, and a search moved before the mask is caught by a test. It changes area 3's search, for Iok Teck to review.
