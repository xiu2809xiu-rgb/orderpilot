# Prompt area3-008: P-73 exceptions on the templates

Iok Teck's prompts for issue #168 on branch `feat/issue-168-exceptions`,
recorded in the order sent and decided.

## 1. The issue and its scope

```text
I want you to do issue #168: P-73: Exceptions on the templates.

- No backend, Prisma, OpenAPI, or cross-area changes (everything stays inside
  apps/web/src/features/exceptions/).
- Most of it is already built from your earlier PR #274: the list is on the
  template, assign/resolve are hidden, and DiscrepancyCell.tsx already shows
  expected and found side by side.
- Only 2 small things remain to finish it:
1. Add a Blocks / Warns label/badge beside expected and found in
   DiscrepancyCell.tsx (+ tests in ExceptionsPage.test.tsx).
2. Verify the columns fit at 1440 x 900 (this also fixes #479, the clipped
   Opened column at 1440 px) and still scroll cleanly at 390 x 844.

Then need to screenshots and also do ai log. But do all of these separately
cause i want check then commit.

Please plan out first so i can see what u gonna do
```

After the plan, Iok Teck approved implementation. When the English labels were
found to require `apps/web/src/locales/en/exceptions.json`, he explicitly
approved that directly related locale change.

## 2. Local setup troubleshooting

During the work, Iok Teck shared local setup failures from Prisma, environment
validation, Redis URL expansion and MinIO. The assistant helped compare the
effective configuration without recording credential values; Iok Teck later
reported that `pnpm local:setup` appeared to succeed in Kiro.

## 3. Choosing the impact-pill placement

After seeing the first layout in the app, Iok Teck asked:

```text
The warns and blocks pills are very badly postitioned however, where do u
suggest to put
```

The assistant recommended placing each impact pill beside the bold
discrepancy name. Iok Teck asked for that change and wanted the current work
committed first as a recovery point. The assistant made the separate placement
change, added assertions that Blocks and Warns share the subject line, and
committed it after Iok Teck checked it.

## 4. Branch and screenshots

After noticing the initial commits were on `main`, Iok Teck asked to move the
unpushed changes to a feature branch. With his approval, both code commits
were kept on `feat/issue-168-exceptions` and local `main` was restored to
`origin/main`.

Iok Teck asked that the screenshots be saved in
`docs/design/screenshots/area-3/`. Four light and dark screenshots at 1440 by
900 and 390 by 844 were added and committed separately. They were captured
from the local app, not from the Docker screenshot workflow described in
`CONTRIBUTING.md`; this was stated before the screenshot commit.

Afterward, Iok Teck asked to complete the Docker screenshots first. With his
approval, a temporary picture set covered all seven roles with
`exceptions.read` (Support, Warehouse, Finance, Logistics, Approver,
Management and Auditor) at 1440 by 900 and 390 by 844, in light and dark. All
28 Playwright cases passed; two extra Support captures show the mobile table
after horizontal scrolling. The 30 images were dimension-checked, saved in the
Area 3 folder, and the temporary picture spec was removed. The four generic
Support screenshots now come from the Docker build; six other role-specific
sets and the two scrolled Support images were added. This screenshot update
was committed separately as `d28de728`. Iok Teck then asked to stop the stack;
`docker compose down` removed its containers and network without removing
volumes.

## 5. Verification and result

The focused Exceptions page test file passed all 15 tests, the web typecheck
passed, and Prettier passed for the changed code. The screenshot images'
dimensions were checked after capture. The user's requested code, pill
placement and screenshot changes were committed in separate commits; the
AI usage log was requested after those commits.
