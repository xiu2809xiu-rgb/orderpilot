# Prompt area4-010: task and flow amounts

Angelyn's prompts for issue [#275](https://github.com/xiu2809xiu-rgb/orderpilot/issues/275). The flow part's prompt is as written. The task part's prompts, of 15 to 24 Nov, were not kept, so section 1 is a summary rebuilt from the commits and the session notes, not her wording. The result is in the [area 4 guide](../../team/area-4-controls-security-and-monitoring.md#task-and-flow-amounts-275).

## 1. The task part

**Summarised: the original prompts were not kept.**

- Mask a task's amount and expected payment on the server, with area 4's amount rule, the one the Orders page uses, so a role sees the same thing on every page. Never hide them in the web app alone.
- Mask with the role of the person asking, never the role whose inbox is read.
- Write the tests first, reading the routes as the contract once the amounts are masked, including the order's flow, whose test may fail until the flow part.
- Keep the names `WorkflowTask` and `HandedTask` for what the task routes send, and name the plain task `UnmaskedWorkflowTask`, so the files that only use the type need no change.
- Say in the pull request that Home's `usePriceAccess` is removed, and why.
- Tidy the branch into one commit per owner, with the shared contract and the generated client each in their own commit, and keep `backup/275-before-tidy` until #275 merges. Ask before any change to history.
- Start the flow part only after #346 is on `main`.

## 2. The flow part's plan, approved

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
