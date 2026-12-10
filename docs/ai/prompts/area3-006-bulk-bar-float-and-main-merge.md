# Prompt area3-006: floating the bulk bar, and the merge from main

Iok Teck's prompts for the Orders workspace table
(`apps/web/src/features/directions/screens/orders`), on branch
`feat/area3-orders-exceptions-tables`, continuing area3-005, as written, in
the order sent across the session.

## 1. The bulk-action bar, off the page and onto the corner

```text
When u select orders, could u make it so that it is a sticky at the bottom
right corner instead of on the page.
```

Moved `BulkActionBar` out of the page's own flow into a `position: fixed`
wrapper over the bottom right corner, the same corner the app's Toaster
already uses, with the same breakpoint (full width, inset, under a phone;
right-anchored from a tablet up) and the popover surface and shadow tokens
in place of the bar's old, mostly-transparent accent background, so a
floating card reads clearly over whatever the page happens to be showing
underneath it.

```text
Can add print to the sticky thing also
```

```text
Export should have csv and excel option also
```

Added Print (the shared `PrintButton`, with the page's own title and
filters) and swapped the bar's CSV-only button for the shared `ExportMenu`
dropdown (CSV and Excel), both already used by the standing toolbar above
the table, rather than duplicate that logic a second time.

The new test for this bar came up with an empty render for no reason
`screen.getByText` could explain: `PrintButton` reads a `"list-page"` i18n
namespace that nothing had loaded yet, and with `useSuspense: true` and no
Suspense boundary around a bare `render()`, the first render committed
nothing at all rather than throwing anything catchable. Fixed by loading
that namespace in the test's own `beforeAll`, beside the shared one.

## 2. The merge from main, and its two conflicts

```text
There are 2 files having merge conflicts can u review them
```

A merge from `main` brought in a large, unrelated batch of work (CI,
Dockerfiles, new packages, `pnpm-lock.yaml`) that resolved cleanly on its
own, and two real conflicts in files this branch had also changed:
`StageCell.tsx` and `orderColumns.tsx`. Read both sides of each, and the
files each side's changed line called into (`heldAt.ts`, `HeldAtCell.tsx`
and its own test, `orderRow.ts`'s new `stageWordKey`), then explained what
each side did and what picking one over the other would cost, rather than
resolve either by keeping one side and discarding the other outright.

`StageCell.tsx` was not really two choices on the same lines: main still
carried the stage cell's old, single-line shape (unchanged except for a
small, real fix, `stageWordKey`, so an order entered here says "not in the
order flow" instead of "not started"), while this branch had rebuilt the
cell entirely, into the three lines area3-005 asked for. Taking main's side
outright would have undone that whole rebuild; taking this branch's side
outright would have silently dropped the `stageWordKey` fix.

```text
U can do for stagecell.tsx, i dont understand the ordercolumns.tsx one
```

Resolved `StageCell.tsx` on request: kept the three-line rebuild, and
swapped its hardcoded "not started" text for `stageWordKey(row)`. Explained
the `orderColumns.tsx` conflict again in plainer terms once asked: one
cell, "Held at", with this branch's version written inline and main's
version pulled out into a tested `HeldAtCell` component that also covers a
case this branch's inline version did not, a submitted order no team has
picked up yet.

```text
Ok
```

Resolved `orderColumns.tsx` by taking main's `HeldAtCell`. Both files
staged, and the full `orders` test slice run clean afterwards (45 files,
416 tests, once the merge's own new test files are counted).

## Review

Iok Teck asked for the bar's position, its missing actions, and the merge
conflicts one at a time, confirmed each proposed resolution before it was
written (the "ok" that closed out the StageCell choice, and the one that
closed out orderColumns once the plainer explanation was given), and asked
for lint, typecheck and the real tests to be run for real at each point
that mattered, including the state of the repository right after a merge
most of which neither side had written.
