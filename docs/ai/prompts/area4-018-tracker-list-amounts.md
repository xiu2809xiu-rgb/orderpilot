# Prompt area4-018: the tracker list's order values, masked

Angelyn's prompts for issue [#291](https://github.com/xiu2809xiu-rgb/orderpilot/issues/291), part 1, as written. The result is in the [area 4 guide](../../team/area-4-controls-security-and-monitoring.md#the-tracker-lists-order-values-291-part-1) and [ADR 0105](../../adr/0105-money-leaves-the-tracker-and-the-exceptions-queue-only-in-masked-fields.md).

## 1. The plan asked for (24 Dec)

```text
#390 is merged. Next: #291, my half only (the server still sends prices
in the tracker and exceptions answers).

My plan first:

1. The tracker and exceptions routes send prices and costs in their
   answers.
2. Mask on the server when the answer is sent, by the asking user's
   role, using maskAmount (missing role = masked). The database keeps
   the real figure.
3. Risk: a price field (or a figure inside text) gets missed, the wrong
   role is used, or it's only hidden on the web.

Read-only first, then plan:
- Read #291 and its comments. Area 3 retired the separate tracker pages
  in #510, so first check which tracker and exceptions routes still
  exist on main, who calls them (web, e2e, other areas), and which
  fields carry a price or cost.
- Plan the fix the same way as #483: mask on the server by the asking
  user's role with maskAmount, fail closed for a missing role, and no
  figure left in any text field or summary.
- Compare your plan with mine.
- List whose files it touches (area 3's owner needs a heads-up).
Tests first, deliberate breaks, commits split by owner, as usual.
Branch fix/area4-tracker-prices from a fresh main. Don't code until I
approve the plan.
```

The plan found figures in three routes (the tracker list, an order's timeline and the exceptions queue), in two summaries, and in two side channels: a sort by value and a search over the summaries. It put five decisions to her: no figure in any summary, for any role; no ranking by a value the person cannot see; the credit word ("Over limit" or "Within limit") left visible; the web drawing the server's mask in place of its own guesses; and an ADR.

## 2. The decisions and the split (24 Dec)

```text
Approved, decisions 1–5 as recommended. But split #291 into three PRs,
each "Part of #291":
1. Tracker list: the row amount, sort=amount fallback, no-store, the
   view pattern, and the ADR.
2. Exceptions: the price rule's values, search after masking, the
   summary without figures (synthetic data), Exceptions page + export.
3. Checks: the order page's Checks tab and its builders.
Each PR gets its own tests first, deliberate breaks, and commits split
by owner. Start PR 1 now: update local main, delete the merged
feat/area4-two-step-reset-notice with git branch -d, and branch
fix/area4-tracker-prices-list. Don't push until I say.
```

## 3. The sort, asked again (24 Dec)

Starting part 1 turned up two things the plan had not weighed: the Orders list already answers a sort on a hidden value as no sort (`order-sorter.ts`), and Home's overdue block asks the tracker for `sort=amount`, highest first. Asked whether the tracker should follow the Orders list or keep the order-number order of decision 2, she chose the Orders list's default order: late orders first, then the newest, whichever direction is asked.
