# Prompt area3-009: P-74 tracker and KPIs on the templates

Iok Teck's prompts for issue #169 on branch `feat/template-tracker-insights`,
in the order sent and decisions made.

## 1. The issue and its scope

```text
Can u look at [#169: P-74: Tracker and KPIs on the templates](https://github.com/xiu2809xiu-rgb/orderpilot/issues/169) (5 points, UI-only)

- InsightsPage.tsx, KpiTiles.tsx, and KpiTable.tsx already exist with the chart/table toggle.
- Remaining gap: show each KPI's target and say a miss in words (not colour alone), plus checking 1440 x 900 and 390 x 844.

And see what i have to do thank you
```

```text
What do u suggest the workflow to complete this issue?
```

```text
Ok maybe we can start. Also should stop after each step so can check then commit
```

Iok Teck wanted to review and commit between steps.

## 2. Tracker interaction

The existing tracker row opens a side peek, while its order-number link opens
the order page. Iok Teck chose to keep this behavior and count the order-number
link as satisfying the issue's page-link criterion.

## 3. Test status and screenshots

```text
set NODE_OPTIONS=--max-old-space-size=8192 && pnpm lint, typecheck, build, and docker build all passed, while pnpm test is taking too long
```

```text
I using kiro to run pnpm test. I think it is stuck
```

```text
Nah it is because i cancelled the run
```

That first full test run was cancelled, so it was incomplete.

```text
Ok both the pnpm --filter tests all passed
```

Later, Iok Teck ran the full `pnpm test`; it completed with one web test and
three API tests failing. The web failure waited for the lazy-loaded chart
images. The API failures were in PDF rendering, XLSX cap handling and the eval
CLI. A first attempt to run those API files individually still ran the full
438-file API unit suite. After switching to direct Vitest file selectors,
Iok Teck reported that the Insights page test and all three targeted API test
files passed.

```text
All passed
```

```text
Ok lets start with the screenshots
```

The screenshots covered Management and Auditor at 1440 x 900 and 390 x 844, in
light and dark themes. The 28 committed images were verified to match the
requested dimensions. Iok Teck reviewed the set and approved it.

```text
Ok good
```

## 4. Waiting for the lazy chart in the test

```text
Maybe can like make it so the things load first then test?
```

The test already used `findAllByRole`, which waits for the chart images. The
default query timeout was short, so it was raised to five seconds for that
assertion only. The focused Insights page test then passed 6/6, and Prettier
passed.

```text
ok but should i run the full test still
```

The full suite was not rerun locally. The earlier full run had completed with
failures, while the targeted reruns passed.

```text
Alright can commit then update the ai log
```

The test timeout adjustment was committed separately as `11b05927b`.
