# Prompt area3-006: floating the bulk bar, and the merge from main

Iok Teck's prompts for the Orders workspace table
(`apps/web/src/features/directions/screens/orders`), on branch
`feat/area3-orders-exceptions-tables`, continuing area3-005, as written, in
the order sent across the session. Sections 3 to 7 continue the same branch
in a later session: Richie's pull request review, the nine optional items
it raised, and the screenshots for the pull request.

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

## 3. Richie's review, the two must-change items

Richie's review of the pull request this branch opened asked for two
changes before anything else: the column widths, folding and pinning, and
the bulk-action bar's own layout. Folded Held at and the ship date under
the order number at every width rather than only the narrowest ones
(`orderFit.ts`), and kept the row checkbox and the row menu pinned to
their edges while the order number's own pin is cleared, since a fixed
left offset for it would either gap or overlap a checkbox that is a
different width on a touch screen. Dropped the bulk bar's own duplicate
Export, Print and Clear, which had briefly stood beside the standing
toolbar's copies once both were on screen at once, fixed the bar's own tab
order to come after the table and the pagination rather than cut in front
of them, and fixed a corner the floating card's shadow was clipped on.

## 4. The narrow-screen card, read as four clear lines

```text
Maybe make it 4 lines instead with the stage and the other pill on the
forth line. The document to confirm and the exception pill can put beside
the SO-xxxx
```

A screenshot at a phone width showed the row's folded facts reading as a
cramped, unlabelled block once the shared table's own phone summary row
took over. Added an `alert` prop to `OrderCell` so the Alerts fact (a pill
or, plainly, "No issues") sits beside the order number on its own first
line, moved Stage onto its own line with a small, scoped CSS rule
(`[class~="max-w-[60vw]"] > span:last-child { flex-basis: 100% }`) rather
than reordering the shared `DataTableRow.tsx`, which would have risked the
row's implicit `role=cell`, and widened the gap and the summary row's own
margin once asked, since the first result still read as squeezed. A
border meant to be gone at every width (`.od-table [class~="border-l"]`)
still showed at a phone width in a later screenshot for a reason neither
side could explain from the markup alone; left alone once called a small
issue.

## 5. The nine optional items, one at a time

```text
Lets just start on the 9 optional items.
```

Took Richie's nine optional notes in his own order, each confirmed and
committed before the next:

- **The Alerts column's false "No issues".** Added an `answered` prop to
  `DocsCell`, gated on a new `trackerMissing` flag threaded from
  `useOrdersWorkspace` through `orderColumns.tsx` and `FoldedFacts.tsx`, so
  a row the tracker has not read yet, or whose tracker call failed, shows a
  dash with its own reason rather than a false "No issues". Renamed the
  column itself from "Alerts & next action" to "Alerts", since it never
  drew a next action.
- **Two red chips for one late order.** `StageCell.tsx` already drew its
  own late chip; once the Age column folded in beside it, the row said
  late twice. Added a `hideLate` prop, computed from an `ageColumnShown`
  flag in `useOrdersWorkspace.ts`, and kept the raw `late` flag apart from
  the gated `lateChip`, so the journey rail's own dot still reads the true
  state even where the chip is hidden.
- **The past due pill's count against its own filter.** Clicking it while
  off used to add `overdue: true` on top of whatever else was set, so its
  own count and the list it produced could disagree. Changed the pill's
  API from `onFilter` to `pressed`/`onToggle`, and reset every other filter
  at the same time it turns overdue on, so the count beside the pill is
  always the count the click leads to.
- **The bulk bar's live region.** `role="status"` sat on the whole bar,
  buttons included, so a screen reader could treat Export, Print and Clear
  as part of the same announcement. Moved it onto just the count, and gave
  the bar itself `role="group"` with its own label.
- **Dead code.** `heldReasons.ts` and `heldLine()` were exported and
  tested, but a grep across the feature found no import of either outside
  their own test file: the held line they once drew moved into the stage
  cell in an earlier story and nothing called them again. Deleted the
  module, its test, and the two locale keys it alone used.
- **The mouse checkbox's corner.** The non-touch checkbox is drawn at 16 px
  against the shared table's usual 24 px promise, with its own, separate
  `4px` corner. Added a comment naming WCAG 2.5.8's spacing exception (a
  target under 24 px still passes if the next one is at least 24 px away,
  which a table row always gives it here) and a named
  `--od-checkbox-radius`, set to the shared box's own `5px`
  (`rounded-[5px]` in `SelectCells.tsx`), so the two sizes read as the same
  shape.
- **An `h1` inside a `span`.** `components/parts/PageHeader.tsx`, the
  shared head every screen but Orders' own common layout also uses, wrapped
  its title and its badge in a `span`, which cannot legally hold a heading.
  This file sits outside area 3 under the shared-files rule
  (`docs/team/module-ownership.md`), so the change was flagged and held for
  a decision rather than made on the spot.

  ```text
  Ok u try for me first
  ```

  then, once the choice was put to him directly:

  ```text
  Number 2. since he did say I could fix them
  ```

  Swapped the `span` for a `div`, which costs nothing (the classes on it
  are flex layout, not anything a `span` alone could give), and added the
  one test the component had no coverage for, a badge beside the title.
- **Pinned cell colour in light and dark.** A git log of `orders.css`
  found that a rule the pinned cells once had, an opaque `--background`
  layer under the same `--panel-strong` gradient the rest of the table's
  card reads, was removed when the table dropped every column's pin, and
  never came back once the checkbox and row menu's own pin returned for
  the must-change item above. Restored it, scoped to `[class~="sticky"]` as
  it was before, so a column sliding under a pinned cell never shows
  through it, in either theme.
- **Raw sizes against the project's own spacing tokens.** `0.5rem`,
  `0.875rem` and `0.0625rem` appear across `orders.css`, but scattered
  through what the token file itself calls "the fine detail inside
  controls", which its own comment keeps off the `--space-*` scale on
  purpose; neither `0.875rem` nor `0.0625rem` matches an existing token at
  all. Reported this rather than guess at a sweep across lines the pull
  request's own diff did not touch, and asked whether to leave it.

  ```text
  I think best to treat as not actionable and leave it.
  ```

## 6. Two bugs the end-to-end suite caught, that the unit suite had missed

```text
Also jn the e2e test:
  2 failed
    list-grid.spec.ts … a ticked order is counted and opens its operation log
    order-form.spec.ts … Support submits a draft …
  1 flaky
    page-scroller.spec.ts …
```

Checked the failing run's own commit first (`gh run view`), which named a
commit from before this session's own changes, so neither failure was
something just written. `FoldedFacts.tsx`'s folded "Held at" fact only
ever drew a word for a team that holds the order; a submitted order no
team holds, or one marked done, drew nothing at all under its number
instead of "Nobody" or "Done", the words the dedicated `HeldAtCell.tsx`
already said correctly. Fixed the folded fact to use the same
`heldAtOf`/`heldAtWords` pair, and added the two unit tests that would
have caught it. The second failure was the end-to-end spec's own: it asked
for a button named "Clear", which Playwright matches by a case-insensitive
substring unless told `exact`, and `?source=sample` is itself the orders
list's own `source` filter, so the filters' "Clear all" button sat beside
the bulk bar's "Clear" at the same time and the locator matched both.
Fixed with `exact: true`.

## 7. Screenshots from the Docker build

```text
How do i do the screenshots
```

Explained the two ways: by hand against a Docker build, or driven by
Playwright, which `apps/e2e` already carries along with a `signInAs`
helper that signs in through the demo route and stores the session's
cookies. Asked which, then:

```text
Ok u try for me first
```

Built and started the full compose stack, installed Chromium for
Playwright locally, and wrote a throwaway spec (not a real test, deleted
once its pictures were saved) that signs in as Support, ticks a row, and
opens its row menu to copy the order number, which answers with a toast
while the bulk bar is still showing. The first run timed out waiting for
the toast: Chromium's own clipboard permission is not granted to a fresh
context by default, so the copy failed silently and the bar's own toast
for a failed copy never matched the text the spec waited for. Granted
`clipboard-read` and `clipboard-write` on the context and waited for the
menu itself to open before clicking its item, which fixed both runs.
Four pictures came out of it, a plain list and the bulk bar with its
toast, each in light and dark, shown to Iok Teck before anything moved
into the repository.

```text
Yup looks right, move them to area 3 and then clean up and commit.
```

## Review of the later session

Iok Teck set the pace of the whole session: which of Richie's items to do
first, when to defer a small, cosmetic one (the stray border, the pill's
text alignment) rather than chase it further, and when a fix touched a
file outside area 3 and needed a decision before it was made rather than
after. Confirmed every commit by checking the real `git status` and
`git log`, through a run of tool failures that needed the same check
retried more than once, and asked for the real test and typecheck results
rather than take a clean exit code on faith. The two end-to-end failures
were investigated against the run's own commit before either was called a
regression, and the raw-size question was left for him to decide once the
token file's own rule made a sweep look wrong rather than merely untidy.
