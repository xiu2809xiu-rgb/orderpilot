# Prompt area4-021: role cut step 5, area 4's tests

Angelyn's prompts for issue [#682](https://github.com/xiu2809xiu-rgb/orderpilot/issues/682), step 5 of the role cut ([#293](https://github.com/xiu2809xiu-rgb/orderpilot/issues/293), [ADR 0058](../../adr/0058-seven-roles-six-teams-and-an-administrator.md)), as written. Lines about other stories in the same messages are left out and marked `[...]`.

It refreshes a plan of 24 Nov, whose approach she approved then: the trail's reader becomes the system admin, a masked or read-only reader is a role given the permission for the test, AI usage reads go to the management approver, and the old approval chain's tests go with #280.

## 1. The question (26 Dec)

```text
Read-only on the repo, no code changes. We have a technical review in
week 13.
1. Role cut: status of #293, and is step 5 (moving test sign-ins off
   Management and Auditor) still open? What's left before Auditor is
   gone?
[...]
```

## 2. The plan asked for (26 Dec)

```text
No push, and no repo changes until I approve.

[...]

B. Role cut step 5, area 4 only. Plan only:
1. Refresh the 24 Nov plan against today's main: each test, its old
   sign-in and its new one. Include any test in #679 or #681 that uses
   the Auditor.
2. Every moved test must still fail when its rule is broken.
3. Give me the size and any overlap with open PRs.
```

The plan listed 11 test files on `main` and 4 in open pull requests, each test with its old and new sign-in, a break for each rule, and five decisions.

## 3. The approval (26 Dec)

```text
Step 5 plan approved, with one change: start now with the 11 files on
main. Branch test/area4-roles-step5 from a fresh main. The other 4
files go in a second small PR after #679, #681 and part 2 merge.
Decisions 2-5 as recommended.

Open the issue: "Part of #293", assigned to me, area 4, type: task,
with both sets of files as a checklist. Only the second PR closes it.
Run every break that applies to these 11 files. No AI co-author lines,
ask before any git reset, and don't push.

[...]
```

Decisions 2 to 5 were: an issue of its own (#682); the loops over every role wait for step 6, where they shrink; the end-to-end read-only matrix test becomes Warehouse's refusal by a direct call; and the old approval chain's tests stay with #280.

## What changed from the plan on the way

- **Break E1** was to take `roles.manage` off the copy route. The permissions guard refuses a route that has no rule, so Warehouse would still have been refused and the test would have passed. The break gives the route a permission Warehouse holds instead.
- **The spec's copy** now goes from Warehouse to Logistics, which hold the same defaults. That break lets the copy through, and with this body it changes nothing for the specs beside it.
- **Two web breaks** were replaced. Counting losses as gains changes nothing when a copy loses nothing, so the copy note was broken twice instead: it always names the losses, and the count swaps gains and losses. The matrix page's tabs test got a break of its own, the Users tab needing no permission.
- **The copy note's words** are "Warehouse gains 4 permissions.", not 7: the test's matrix gives Warehouse nothing, as it gave the auditor.
- **The audit page's tests read no session.** The page is guarded at its route, which a component test does not go through. Signed in as Warehouse, every one of them still passed apart from the operation log's. So no break of a role rule can reach them, and their sign-in moves only because step 6 takes the auditor out of the role type.
