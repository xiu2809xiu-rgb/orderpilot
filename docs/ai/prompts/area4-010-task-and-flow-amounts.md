# Prompt area4-010: task and flow amounts

Angelyn's prompts for issue [#275](https://github.com/xiu2809xiu-rgb/orderpilot/issues/275), as written. This file holds the prompt that approved the flow part. The prompts for the task part, of 15 to 24 Nov, were sent in an earlier session and are not copied here: Angelyn adds them before the pull request is opened. The result is in the [area 4 guide](../../team/area-4-controls-security-and-monitoring.md#task-and-flow-amounts-275).

## 1. The flow part's plan, approved

```text
#275 flow plan: approved, including the shared change in order-flow.ts,
with these additions:
1. Do the grep for payment.amountDue / paid.amount consumers FIRST
   (web, e2e, area 3 pages) and show me the list before touching the
   shared contract.
2. maskFlow must be pure: return a new object, never change the input.
   An unknown or missing role fails closed (masked).
3. Check who can call Finance's confirm route that returns the plain
   PaymentRecord. Confirm it's Finance-only on the server, and tell me.
4. Also grep the workflows code for any other text that could carry the
   figure (timeline, bell notices, audit summaries), not just
   running-flow.ts:134 and mock-flows.ts.
5. Commits split by owner: shared contract (Richie), area 2 domain +
   service/controller (Azri), area 2 web, generated client + OpenAPI,
   then docs. No AI co-author lines.
6. Tests first, then deliberate breaks: remove the mask in maskFlow,
   then put the figure back in the timeline text. Show me each test
   failing, then revert.
7. PR body says "Closes #275" and notes #332 covered the third
   criterion, plus a short note for Azri and Richie about the shared
   change.
Don't push until I say. Ask before any force push or reset.
```
