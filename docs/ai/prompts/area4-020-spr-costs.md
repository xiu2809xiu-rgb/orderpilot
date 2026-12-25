# Prompt area4-020: an SPR's cost and amount, masked

Angelyn's prompts for issue [#382](https://github.com/xiu2809xiu-rgb/orderpilot/issues/382), as written. The result is in the [area 4 guide](../../team/area-4-controls-security-and-monitoring.md#an-sprs-cost-and-amount-382) and [ADR 0106](../../adr/0106-an-sprs-cost-follows-the-item-costs-rule.md).

## 1. The check and the plan asked for (25 Dec)

```text
While #679 is in review: check #382 (SPR page sends item cost unmasked).
Read-only first:
1. Is it still blocked by #363 or anything else? What's #363's state?
2. Which routes and fields send the SPR's unitCost and amount, which
   roles can read them, and who calls them (web, e2e, Spark, other
   areas)?
3. Whose files would it touch?
Then plan it the same way as #291: mask on the server by the asking
role through maskAmount or the right masking rule (it's a cost, not a
selling price, so check which rule applies), fail closed, no figure in
any text, and check for side channels (sort, search). Tests first,
deliberate breaks, commits split by owner.
Branch from a fresh main, not from the #291 branches. Plan only; don't
code until I approve.
```

The check found nothing blocking it: #363 had merged on 16 Dec, putting the approver on the item cost's rule. The figures left the server on the SPR route and on the SPR tasks, which #275 had put on the selling price's rule, so Support and the Auditor read them. No SPR text held a figure, and there was no sort or search to leak them, since the SPR list is planned (P-60). The policy's refusal rows in the audit trail kept the amount too. The plan chose the item cost's rule, with a new `maskCost` beside `maskAmount`, and put two decisions to her: whether the Auditor loses an SPR's cost, and whether the refusal rows belong to #480.

## 2. The approval, the part of a longer message about #382 (25 Dec)

```text
#382: plan approved, with both decisions (the Auditor loses SPR costs;
the audit refusal rows go to #480, so add a comment there). Start it
after #679's fixes are done. Branch fix/area4-spr-costs from a fresh
main.
```
