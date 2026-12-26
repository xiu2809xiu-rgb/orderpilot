# Prompt area4-017: the notice of a two-step reset

Angelyn's prompts for issue [#390](https://github.com/xiu2809xiu-rgb/orderpilot/issues/390), as written. Lines about other stories in the same messages are left out and marked `[...]`. The result is in the [area 4 guide](../../team/area-4-controls-security-and-monitoring.md#the-notice-of-a-two-step-reset-390).

## 1. A comment for the issue (10 Dec)

```text
[...] Draft a comment for #390 saying that resets on admin accounts
must notify the target too, and save it to ~/comment-390.md. I'll post
it. [...]
```

## 2. The plan asked for (14 Dec)

```text
New story: #390. Sync first (fetch, switch main, pull --ff-only,
pnpm install, pnpm db:migrate), then branch feat/area4-two-step-reset-notice
from main.
Before you plan, here's my plan: [paste your 3 lines]
Read #390 and the bell notice code from #386/#401, then show me your
plan compared with mine. Tests first and commits split by owner, as
usual. Don't code until I approve.
```

The three lines did not come through: the message still held its placeholder. So the plan was drawn from the issue and the bell's notices of #386 and #401 alone, and Angelyn decided on it point by point.

## 3. The decisions (21 Dec)

```text
Decisions:
1. Keep the production refusal in this story. Follow-up after #508.
2. No bell line in this story, but open a follow-up issue "Show the
   two-step reset notice in the bell", assigned to me, area 4, should.
   In the production-refusal follow-up, note that lifting the refusal
   waits for the bell line, because the Account page alone may not
   reach the person. List it under Known limits in the PR.
3. No e2e test. Agreed.
4. Name the role ("A System admin"). Agreed.

Don't start coding until #508 merges, because both touch the reset in
users.service.ts. Then branch from the fresh main.
Plan approved otherwise.
```

## 4. The operator script (23 Dec)

```text
[...]
#390 and the operator script: read-only, tell me how the ADR 0080
script resets two-step. If it goes through the users.service reset,
the notice is covered; confirm that with a test in #390. If it writes
directly, don't add it to #390; open a follow-up issue, list it under
Known limits, and note that lifting the production refusal waits for
it too.
```

The script writes from the repositories and never calls the route's reset. So the follow-up is #649, and #615 waits for it too.

## 5. The start (23 Dec)

```text
Go: start #390 from a fresh main (fetch, switch main, pull --ff-only,
pnpm install, pnpm db:migrate), branch feat/area4-two-step-reset-notice.

Decisions as agreed: production refusal stays, no bell line (#614), no
e2e, name the role. Known limits list #614 and #649.

One addition: put the code that writes the notice in its own small
function in area 4 (e.g. in the AccountNotice repository), not inline
in users.service, so #649 can call the same function from the operator
script later.

Tests first, then the deliberate breaks. Commits split by owner, no AI
co-author lines. Check for conflict markers before any merge commit.
Don't push until I say.
```
