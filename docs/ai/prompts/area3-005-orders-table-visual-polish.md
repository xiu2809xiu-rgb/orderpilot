# Prompt area3-005: the Orders table's visual polish

Iok Teck's prompts for the Orders workspace table
(`apps/web/src/features/directions/screens/orders`), on branch
`feat/area3-orders-exceptions-tables`, as written, in the order sent
across the session.

## 1. Matching the Orders page to a screenshot

The opening ask, with two screenshots of a target layout for the Orders
and Exceptions pages, asked for:

- a clickable, red past-due pill beside the title in place of the plain
  "N past due" words in the one-line intro;
- the redundant exception badge beside the order number and the "N open
  exception" line under the stage removed, with every alert said once,
  in the Alerts & next action column only;
- the customer column wide enough that a full company name does not
  truncate mid-word, with a shortage pill of its own line under a
  "Short on stock" stage;
- a bulk-action bar shown only while a row is ticked.

```text
Order-tracker is deprecated do not use that. Also i want to start with
the order page first
```

Redirected the work from the deprecated `order-tracker` feature to the
real merged Orders workspace (`features/directions/screens/orders`),
and scoped this round to the Orders page only.

Built `PastDueBadge.tsx` (a destructive pill reusing the kit's own badge
variant, not a raw colour), added an optional `meta` slot to
`components/parts/PageHeader.tsx` so it can sit beside the title, removed
the exception badge from `OrderCell.tsx` and the exception line from
`heldReasons.ts`/`StageCell.tsx`, replaced the Documents column's dash
with a "Docs clear" pill and renamed its header to "Alerts & next
action", widened the customer column and let its name wrap instead of
truncating, and added `BulkActionBar.tsx`, shown only while
`selection.selected.length > 0`.

## 2. Two tests broken by the redesign, two bulk-selection bugs found

```text
Test Files 2 failed 23 passed (24) FAIL ... Found multiple elements
with the text: Short 6
```

The new shortage pill under the stage duplicated the separate, opt-in
Stock column's own pill whenever both were on screen. Fixed by sharing
one `useTablePrefs` instance between the Stage cell and the table's
column settings, so the Stage cell can tell the Stock column is already
showing and say nothing more.

## 3. A second round of layout feedback

```text
Passed tho few things to change: SO-xxxx whitespace between the order
and PO nnumber field too large. Stage too cramp, make it so the dots
above, second line is the stage name and the day, third line is days
late, shortage etc. alerts and next exception just say x exceptions, no
need for word open
```

Shrank the order column to fit the short sample numbers instead of the
rare long entered-here one, restructured the Stage cell into the three
lines asked for, and dropped "open" from the exceptions wording
(`cells.exceptions`), updating every test that pinned the old words.

## 4. A screenshot of the result, and the real overlap it showed

```text
Fix the Orders table layout and status labels shown in the attached
screenshot while preserving the existing color system, typography, and
data logic: [widen Stage with whitespace-nowrap and side-by-side pills;
replace "Docs clear" with muted "No issues"; nowrap Held at; padding
between Value and the alerts column]
```

Widened the Stage column and set its label to `nowrap`, replaced the
green "Docs clear" pill with muted `text-muted-foreground` words ("No
issues", not a raw Tailwind grey, to keep the app's own palette), set
Held at to `nowrap` at a width that fits "Product manager", and added
`pr-5`/`pl-4` padding between the Value and Alerts cells.

```text
[a screenshot of "O-AE-4653" with its leading P hidden under the order
column]
```

Traced this to the shared table's pinned first column: at the order
column's new, tighter width, its sticky cell was bleeding over the PO
number beside it. Widened it back out with real spare room as the
immediate fix.

```text
I feel whole table should move instead of leaving order not movable
```

The real fix: turned off the shared table's pinned column for this one
table only (`orders.css` clears the `left`/`right` offset on the sticky
cells it would otherwise inherit, leaving the header's own vertical
`top-0` stickiness untouched), so the whole row scrolls together and
nothing stays pinned while the rest slides under it.

## 5. A last round of spacing

```text
Can make the checkboxes smaller? Also i feel gap between stage and held
at a bit too big, similar to order and PO
```

Shrank the row and header checkboxes for a mouse only
(`@media not (pointer: coarse)`), leaving the touch screen's 44 px
target untouched, and eased the Stage column back down from the extra
width added to fit Spectra's single longest status, letting that one
rare case wrap to a second line instead of widening every row's gap
before Held at.

## Review

Iok Teck supplied every screenshot, named each remaining rough edge in
plain language round after round, caught the duplicated shortage pill
and the real pinned-column overlap from the rendered result rather than
the code, and chose the fix (move the whole table, not patch around the
pin) once it was explained. The real tests were run after every round
through `control_pwsh_process`/`get_process_output`, since a plain
foreground shell call kept losing vitest's output mid-run; one failure
midway through a full 24-file run was shown to be a timing flake by
rerunning that one file alone, clean, before it was called settled.
