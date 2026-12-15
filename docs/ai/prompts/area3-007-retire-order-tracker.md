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
