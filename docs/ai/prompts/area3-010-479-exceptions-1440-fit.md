# Prompt area3-010: issue #479, the Exceptions list at 1440 px

Iok Teck's prompts for the Exceptions layout fix, in the order sent.

## 1. The issue and minimal plan

```text
I want to work on issue #479. Below is the plan for it.

Only two files inside apps/web/src/features/exceptions/, no backend or i18n changes:

1. ExceptionsPage.tsx - stack customerNo under customerName instead of side by side inside inline-flex, keeping truncate so long names don't push the table wide.
2. DiscrepancyCell.tsx - move varianceOf(row) onto the second row beside detail (right-aligned with ml-auto), leaving row 1 as subject + Blocks/Warns.

Keep subject and Blocks/Warns in the same parent so the existing ExceptionsPage.test.tsx assertion remains valid. Only tighten the rule/customer max widths if Opened is still clipped at 1440 px with the side panel open.

Verify with the ExceptionsPage tests, pnpm lint, pnpm typecheck and pnpm check:dashes. At 1440 x 900, in light and dark, all seven default columns including Opened should show without clipping; at a narrower width the table should still scroll sideways.

Save light and dark 1440 x 900 screenshots in docs/design/screenshots/area-3/, add an AI usage-log row and prompt file, and open a PR with Closes #479.
```

Iok Teck asked to review after each small section and check before committing.

## 2. Review and commit

Iok Teck approved the branch and the two JSX layout changes separately. After checking the local page, he asked to commit the reviewed code before continuing, using the repository's commit-message format. The layout fix was committed as `e929dc45e` (`fix(area3): fit exceptions at 1440px`).

## 3. Validation and screenshots

The ExceptionsPage tests passed 15/15, workspace typecheck passed, and `pnpm check:dashes` passed. The full lint initially hit Node's default heap limit; it passed with `NODE_OPTIONS=--max-old-space-size=6144`.

Using a local Chromium session as Support, captured the Exceptions list at 1440 x 900 in light and dark. The table reported all seven default headers and a 1075 px scroll region with a 1075 px table, so Opened fits without horizontal clipping at that viewport.
