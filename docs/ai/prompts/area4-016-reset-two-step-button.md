# Prompt area4-016: the Reset two-step button

Angelyn's prompts for issue [#388](https://github.com/xiu2809xiu-rgb/orderpilot/issues/388), as written. Lines about other stories in the same messages are left out and marked `[...]`. The result is in the [area 4 guide](../../team/area-4-controls-security-and-monitoring.md#reset-two-step-on-the-users-tab-388).

## 1. The decision on production (9 Dec)

```text
#388: hide the button in production, with the small "unavailable until
the notice ships" note. But the server must tell the web whether reset
is available (e.g. a flag in the response). Don't check the environment
in the web build. The server refusal stays. Also tell me what the server
does if an admin resets another admin's two-step, but don't change it.
Plan only; I'll approve after #275.
```

## 2. The plan approved (10 Dec)

```text
#388: plan approved. Note text: "Unavailable until the person can be
told about the reset (#390)". Don't change who the server lets reset
whom. [...] Don't start coding #388 until #275's PR is open.
```

## 3. The start (14 Dec)

```text
#483 is merged. Start #388 with the approved plan:
- New branch from the fresh main: feat/area4-reset-two-step-button
- Server tells the web whether reset is available (resetAvailable on
  the users list) and each row's twoStepOn. The web checks no
  environment.
- Button shows only when canManage && !self && twoStepOn &&
  resetAvailable. Note when unavailable: "Unavailable until the person
  can be told about the reset (#390)".
- Don't change who the server lets reset whom.
- Tests first, then deliberate breaks. Commits split by owner.
Plan the test list first and show me before coding.
```

## 4. The test list approved, with two decisions (14 Dec)

```text
Plan approved. Decisions:
1. twoStepOn: send it only to people with users.manage, null to
   everyone else. Make 9b an API integration test (a reader without
   users.manage gets null), not just a component test.
2. E2E: stop at the dialog and cancel, as in test 16. The real reset
   stays in the API and component tests.

One check before coding: while test 16 has Logistics' two-step on, can
another spec running in parallel sign in as Logistics and get asked for
a code? If yes, use the account the two-step spec already uses, or
make this test run serially. Tell me which.
```

The answer was no: the demo sign-in never asks for a code, turning two-step on ends no demo session, and no other spec signs in as Logistics by password. So the test kept Logistics and runs in parallel.
