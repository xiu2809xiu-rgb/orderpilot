# Prompt area3-007: retiring the order tracker

Iok Teck's prompts for removing the deprecated `order-tracker` web feature
(`apps/web/src/features/order-tracker/`), on branch
`feat/area3-retire-order-tracker`, as written, in the order sent across the
session.

## 1. The removal plan

```text
I want to remove the order-tracker under features.
```

Followed by a step-by-step plan: move `trackerParams.ts` and the
`order-tracker` i18n keys that directions' orders screens and `ChecksTab.tsx`
still used into `directions-orders`; drop `order-tracker` from the feature
registry; repoint the shell and home-page links at `/orders`; delete the
feature folder and its locale file; update `CODEOWNERS`, the e2e smoke
pages and two style tests; run the checks; log this prompt and open the
pull request with `Closes #269`.

Reading the actual code first (`features/orders/index.ts`'s `orders.read`
permission against `order-tracker/index.tsx`'s `tracker.read`, the real
default role-permission matrix in `packages/shared/src/permissions.ts`, and
`panelMenu.ts`'s merge of the two menu entries) found that the plan's
"point the old links at /orders" step was a bigger decision than a rename:
deleting the feature also removes the only screen `tracker.read` ever
gated, so a session holding `tracker.read` without `orders.read` would lose
every order-related home tile with no page left to send it to. That call
was not mine to make, so I stopped and asked for it before touching
`panelMenu.ts`, `homeLinks.ts` or the registry.

## 2. The call on tracker.read

```text
Recommendation is remove the /order-tracker UI feature
(apps/web/src/features/order-tracker/), update the old /order-tracker links
to /orders, and keep tracker.read as the permission for the /tracker/*
API endpoints.
```

With that decided, confirmed from `DEFAULT_ROLE_PERMISSIONS` that every
role holding `tracker.read` already holds `orders.read`, so no real role
loses a page. Moved `trackerParams.ts` and the i18n keys into
`directions-orders`; moved the tracker's five home tiles onto Orders' own
`cues`, pointed at `/orders`; and, once each cue's address was no longer a
`/order-tracker` one, removed the now-dead tracker fallback in
`homeLinks.ts`, the Orders/tracker merge in `panelMenu.ts`, and a home
tile's second, tracker-only count source in `CountTile.tsx`. Deleted the
feature folder and its locale file, and updated the registry,
`CODEOWNERS`, the e2e smoke pages, the two style tests that named its
files, `RecordLink.tsx`'s example, and the `quickActions.tracker` entry the
deleted quick action had used.

## 3. Splitting the work into separate commits

```text
Before u continue should separate the tasks so i can check then commit
instead of having one huge commit
```

Split the change into four small commits instead of one: moving
`trackerParams.ts` and the i18n keys; moving the tracker's home tiles onto
Orders; deleting the feature; and this documentation. Staged each commit's
files individually with `git add <paths>` rather than `git add -A`, so a
file's edits landed in the one commit they belonged to even though they
had already been made in a different order.

```text
What u suggest to commit cause there are 26 files
```

Listed the exact file list for each of the four commits before touching
anything further, and asked for the go-ahead on that split.

```text
ok
```

```text
Ok now do

Update Docs & AI Usage Records
docs/team/module-ownership.md: Remove order-tracker from Area 3's Web
features row (leaving exceptions and insights).
docs/team/area-3-checks-tracker-and-insights.md: Remove or update the
/order-tracker and /order-tracker/:orderNo screen bullets so docs match
what exists.
docs/ai/ai-usage-log.md & docs/ai/prompts/: Add a row and prompt file for
retiring order-tracker (required by AGENTS.md).
```

Removed `order-tracker` from area 3's row in `module-ownership.md`; in the
area 3 guide, replaced the `/order-tracker` and `/order-tracker/:orderNo`
screen bullets with a note that they were retired into Orders, since
`tracker.read` stays a real permission on the `/tracker/*` routes those
screens used to call; and added this prompt and its row in the log.

The terminal returned empty output after more than one `git commit`
instead of a real exit code or error, matching the known instability: each
time, confirmed the actual state with a plain `git log --oneline` and
`git status --short` rather than assuming the first attempt had failed or
the last one had succeeded.

## 4. Pushing, the pull request, a flaky test, and a real merge conflict

```text
Ok now do

Push feat/area3-retire-order-tracker to origin.
Open a PR against main with Closes #269 and real command results.
Request review from xiu2809xiu-rgb (Richie), MaineJermaine (Azri), and
angelynnmr (Angelyn)
```

Pushed the branch, then ran `pnpm lint`, `pnpm typecheck` and `pnpm build`
through the background process tool once the plain foreground terminal
kept losing output mid-run, confirming `pnpm build`'s result against
`apps/web/dist` and `apps/api/dist`'s own timestamps rather than trusting
the captured text alone. `pnpm test` showed a real, unrelated failure
in `apps/api` (`evidence-verifier.test.ts`, a performance-budget assertion
over by about 1%, in Richie's `documents` module, no file of which this
branch touches) and read issue #269 itself for the first time before
writing the pull request, finding it asked an explicit question this
branch had not yet answered: whether the retired `/order-tracker`
addresses should redirect. Stopped and asked rather than assume either
way.

```text
Just do (a) since no one is actually using order-tracker anymore
```

Opened [#510](https://github.com/xiu2809xiu-rgb/orderpilot/pull/510) with
that answer recorded against #269's own acceptance criteria, and the real
results of every command run, including the ones that failed or were
skipped and why. `gh pr create --reviewer` failed as a batch; added each
reviewer with a separate `gh pr edit --add-reviewer` call instead, and
confirmed all three landed with `gh pr view --json reviewRequests`.

```text
There is a merge conflict, can u fix it
```

Found one real conflict, in `menu.test.ts`'s `APPROVER` entry: `main` had
widened the Approver role's menu (ADR 0058) in the same place this branch
had emptied it of `order-tracker`. Read what each side actually changed
and showed both, rather than picking one side, since keeping either alone
would either bring the retired page's name back or silently drop the ADR
0058 widening.

```text
But order tracker should not be used anymore
```

Combined both changes (kept Exceptions, KPIs and Monitoring, dropped
Order tracker) and asked before completing the merge commit. The first
`git commit --no-edit` did not take, silently, with no trace in the
reflog and `MERGE_HEAD` gone; rather than guess why or redo it blindly,
fetched `origin/main` and `origin/feat/area3-retire-order-tracker` fresh to
rule out the conflict having moved to GitHub's side, then redid the merge,
the fix and the commit from scratch, checking each step on its own before
the next.

```text
It is fine it succeeded
```

Confirmed directly rather than only on that word: the merge commit was on
`HEAD`, the fix was in the file, `origin/main`'s tip was an ancestor, and
`git push` landed it as `9655c36c`.

## 5. Richie's three review items, and the AI log

```text
Before I approve: three small things on your side
1  README.md line 29 still lists apps/web/src/features/order-tracker/
   among area 3's paths.
2  docs/requirements-traceability.md rows 375 and 376 give the deleted
   order-tracker folder, OrderTrackerPage.test.tsx, OrderDetailPage.tsx
   and OrderDetailPage.test.tsx as evidence. The tracker's data now shows
   on Orders and the order page (features/directions/screens/orders/ and
   order/), so the rows can point there.
3  One gap to name in the description, as #269's second criterion asks.
   The old order page's matches table, which showed a look-alike name as
   a possible match (CLAUDE.md's data rule), has no place on the new
   order page. Its Checks tab says the Business Central checks replace
   it, but none shows a look-alike yet (your it.todo in
   check-rules.todo.test.ts). I agree the gap, and I'll show the matches
   on the order page in area 1: #511.

I need u to check on this and also do them 1 by 1 so i can check then
commit. Also pls update the AI logs too
```

Checked each claim against the actual files rather than taking the line
numbers as given (the content was right, the line numbers for item 2 were
375 and 376 in Richie's own view, 400 and 401 here, likely a difference
in what each of us had open) before changing anything. Did each as its
own commit: the README path (`75445be8`), the traceability rows, with the
look-alike gap named there too instead of just swapping file names
(`5565cd6e`, after a first attempt's commit message was rejected by
commitlint at 101 characters and had to be shortened), and an edit to the
pull request's own description rather than a file, since #269's second
criterion is answered there: its "nothing is missing" claim became
"nothing is missing, with one named gap", with the gap, its cause (no
check rule yet reports a look-alike) and where it lands (#511) spelled
out, not just asserted fixed. `gh pr edit --body-file` silently did
nothing on its first attempt, caught only because the body was read back
with `gh pr view` afterwards rather than assumed changed; the second
attempt showed its own "Working..." lines and took.
