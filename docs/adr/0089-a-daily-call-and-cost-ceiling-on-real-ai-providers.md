# ADR 0089: A daily call and cost ceiling on real AI providers

- **Status:** Accepted on 26 Dec 2026: Richie asked for the recommendation to be followed on each open question. Richie's own Claude key is set, so Spark, the fields job and the reading of photos and scans spend real money. The two defaults below are the lead's and Richie may change them. Angelyn may look at it, since the check sits in the gateway beside her destination check.
- **Date:** 2026-12-17
- **Amended:** 30 Dec 2026 ([#733](https://github.com/xiu2809xiu-rgb/orderpilot/issues/733)): what the System admin reads of the day also holds the two prices of a call that reads text (decision 9), so that the run of Spark's test questions can say what it may cost before it starts.
- **Story:** [#573](https://github.com/xiu2809xiu-rgb/orderpilot/issues/573), step 9 of [#486](https://github.com/xiu2809xiu-rgb/orderpilot/issues/486), after [ADR 0059](0059-the-ai-gateway-and-the-person-in-the-loop.md) (the gateway, its usage record and its destination check), [ADR 0081](0081-claude-as-a-provider-of-the-ai-gateway.md) (the prices `pnpm ai:key` sets) and [ADR 0085](0085-a-vision-model-reads-a-photo-or-a-scan.md) (the vision prices).

## Context

The gateway writes an estimated cost on every call (`AiUsageRecord.costUsd`), and nothing read it back. A loop, a call retried by a job, or a busy demo day could spend more than anyone meant. Spark already caps each person's questions, and the document uploads have their own hourly and daily limits, but none of them counts what the provider is actually asked.

Facts the design rests on:

- A call is one `generateText`, `generateObject` or `streamText`. Retries, tool steps and asks for a valid answer inside it make many provider requests, but one row, written at the end of the call.
- A refusal before the provider writes a row with 0 requests and 0 tokens. A call that was refused cost nothing.
- The mock is `provider.mock`. A mock row costs "0.0000" and is stored with `provider = mock`, with no flag of its own.
- Prices are configuration (default 0), so the cost is an estimate, and it is only as good as the prices.
- `AiUsageTracker.record` never throws, by design: a failure to write a usage row must not fail a call that already happened.

## Decisions

1. **Two limits per Singapore day** on calls to a real provider: `AI_DAILY_CALL_LIMIT` (default **200**) and `AI_DAILY_COST_LIMIT_USD` (default **5.00**). The day is `[00:00, 24:00)` Singapore time, a fixed UTC+8 offset because Singapore has no daylight saving. `singaporeDayStart` is in `packages/shared` beside `recordDay`, which shares the same offset.
2. **Why those numbers.** Spark is capped per person already, and a class demo plus the vision job on a few scans is dozens of calls. At the Claude Opus prices of `pnpm ai:key` (4 and 20 USD per million tokens) a typical call of 5,000 tokens in and 1,000 out costs about 0.04 USD, so 5.00 USD is about 125 such calls and stops a loop within a day. It cannot use more than about 150 USD in a month even if it is reached every day. With Opus the cost limit trips first. With a free tier, where the cost is 0, only the call limit holds.
3. **A call is counted when it reached a provider.** The count is the rows with `provider <> 'mock'` and `attempts > 0`, since the start of the Singapore day, by `occurredAt` (the call's start). Rows with status `ok`, `error` and `timeout` count, because a failed call still reached the provider. A refused row has `attempts = 0` and is not counted, so a storm of refused calls cannot eat the limit and lock everyone out. The cost is the sum of `costUsd` over the same rows.
4. **0 blocks every real call, and there is no unlimited value.** Whoever wants more raises the number. A blank value falls back to the default, never to 0. A value that is not a count or dollars with up to two decimals fails the start of the API, naming the variable and showing an example ("5.00").
5. **The check is in the gateway, once per call, after the destination check.** It is in `prepare`, so `generateText`, `generateObject` and `streamText` are all covered, and a stream is refused before its first chunk. A destination refusal never costs a query. The mock is never checked: the gateway returns before any query when `provider.mock` is true.
6. **It fails closed.** When today's use cannot be read (the database is down, a value is not a number), a real-provider call is refused with the reason `daily-usage-unreadable`. The provider is never reached. A failed audit write still refuses, as it does for the destination check.
7. **A refusal is a refusal like the others.** `AiDailyLimitError` is a `DomainError` on the API's own code `RATE_LIMITED` (429), so no code is added, and the web client does not retry a 4xx. Its reasons are `daily-call-limit`, `daily-cost-limit` and `daily-usage-unreadable`. The gateway records a `refused` usage row with 0 attempts and the reason, and the auditor writes one `ai.limit.refused` event per refused call with the limit, the figure used and the maximum. The probe writes its own `ai.probe` event besides it. The figures are private fields of the error and never in `details`, because the exception filter copies `details` into every response. A person who is not the System admin is told only that the limit was reached.
8. **What each caller says.** The probe reports `refused` with the reason, in a 200, as for any refusal. Spark stores a failed answer with the new code `daily-limit` and still answers 201. The fields job and the vision job end `FAILED` with the new reason `ai_daily_limit`, retryable: not `BLOCKED_BY_POLICY`, whose words speak of a data rule, and a retry the next day finds the text already read. The profile picture check records `NOT_RUN` with the reason `daily-limit`, and does not log it as a fault. Each has its words in the locale files.
9. **The System admin sees the day.** `GET /ai/usage-today`, guarded by `settings.manage`, returns the day, the calls and cost against their limits, whether the cost is estimated at all (some price is above 0), the two prices of a call that reads text, and whether the use could be read. `GET /ai/status` stays open to every signed-in role and carries no figure. The settings page shows two meters, says "No limit applies" for the mock, says real calls are paused when the use cannot be read, and says cost is not estimated when no prices are set, so a cost of 0.0000 is not read as comfort.
10. **No migration and no index.** `AiUsageRecord` has an index on `occurredAt`, and a day holds at most hundreds to thousands of rows. One aggregate reads them.

## What it does not do

- **It is a budget guard, not a hard cap.** A row is written when a call ends, so a check sees only finished calls. Calls already in flight, and the later requests of a tool loop, are never cut. The overshoot is bounded by the calls running when the limit is reached, and a provider that hangs lets every new call through until the slow ones finish. Never describe the limit as exact spend control.
- **With the default price of 0 the cost limit never trips.** Free tiers and an unpriced model are held by the call limit only. `pnpm ai:key` sets prices for Claude, so the dollar limit means something there. No fallback price is added.
- **A usage row that is lost is not counted.** The tracker swallows write failures, so a lost row undercounts. Failing a call because its log could not be written would be worse, so the tracker is unchanged.
- **A call that starts before midnight and ends after it** counts in the earlier day, by its start time.
- **A provider switched in the middle of a day** still counts the earlier real rows of that day.

## Alternatives rejected

- **Counting provider requests** (a check inside `ProviderRequests`). A call that retries would burn the limit, and cost is only known when the call ends.
- **A reservation** (a ledger table or Redis counters, reconciled when a call ends), which would make the limit hard. It is more state and more failure modes than a soft guard needs. Add one if the limit ever becomes a contractual budget.
- **A rolling 24 hours.** "Since midnight Singapore" is what a person reads on the page and what the other daily limits in the product do.
- **A new API error code**, and **a mock flag on the usage row.** `RATE_LIMITED` already means "not now"; `provider = mock` already tells a mock row.
- **Putting the figures in the error's `details`.** The filter would copy them to every caller.

## Consequences

- The area 4 table of AI usage is unchanged and does not show the reason code of a refused row. A later change may.
- Spark's retry button is still offered after a limit. It is harmless: the retry is refused the same way.
- A document that failed on the limit takes one retry count for each attempt, so the words say "try again tomorrow" and do not invite immediate retries.
- A job that ends `FAILED` is not retried by the queue: the refusal is the job's answer, and it does not throw.
