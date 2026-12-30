# ADR 0103: Diagrams as code

- **Status:** Accepted
- **Date:** 2026-12-24
- **Story:** [#31](https://github.com/xiu2809xiu-rgb/orderpilot/issues/31) (P-16). It follows [ADR 0093](0093-extraction-accuracy-harness-with-promptfoo-and-the-app.md), which put a large tool tree outside the workspace.

## Context

- The brief asks for the architecture drawn as code: C4 context and containers, the two flows with who does what, the PO-to-approval sequence, the data model, the data flow with trust boundaries and controls, and the deployment. Slides, reports and the wiki need the pictures as files, not only as text that a page renders.
- Mermaid has a large dependency tree. It must not enter the main lockfile, the main `pnpm audit` or any image.
- A picture that nobody can check drifts. Today's repository has several of these (the status words of `CLAUDE.md` exist because documents drifted).
- Teammates change the Prisma schema often, and each of them must be able to merge a migration without the diagram tools installed.

## Decisions

1. **Mermaid lives outside the workspace**, in `tools/diagrams/`, as `tools/ai-eval/` does: its own `package.json`, `pnpm-workspace.yaml` (the main workspace's supply-chain rules, no build scripts allowed) and `pnpm-lock.yaml`. It pins `mermaid` 12.4.1 and `playwright-core` 1.66.0, the version `apps/e2e` used that day. 13.0.0 is a new major, 8 days old at the time, and 12.4.1 has been out since 1 Dec. The OSV step of `security.yml` scans the new lockfile.
2. **Rendering is local, with a browser that is already on the machine.** `scripts/build-diagrams.mjs` is plain Node with no dependency: it loads `playwright-core` from `tools/diagrams`, opens one headless page with every request refused, adds `mermaid.min.js` from disk and renders each `docs/diagrams/src/*.mmd` to `docs/diagrams/<name>.svg`. It tries Playwright's Chromium, then Microsoft Edge, then Chrome, and downloads nothing. The settings are fixed (neutral theme, Arial, `securityLevel: "strict"`, no HTML labels, so an SVG is valid XML and opens as an image anywhere).
3. **Every SVG starts with `<!-- source-sha256: <hex> -->`**, the hash of its source with LF line ends. `pnpm diagrams:check` (`scripts/check-diagrams.mjs`) fails when a source has no SVG, an SVG has no source, or a stamp differs from the hash of its source. It needs no browser, so CI runs it in the verify job ("Diagrams are current") in seconds. It cannot tell that two renderings differ in look, only that a source changed after it was drawn. That is the cheap half of the problem, and the right one for CI.
4. **The data model is generated, and it only warns.** `scripts/diagrams/prisma-erd.mjs` reads `apps/api/prisma/schema/*.prisma` as text (no Prisma, so no `db:generate` first) and writes `data-model.mmd` (every model) and one `data-model-<file>.mmd` per schema file, because the whole picture is too wide to read at once. `diagrams:check` regenerates them in memory and, when they differ from the committed sources, prints a warning that names `pnpm diagrams` and exits 0. Every other failure is an error. The trade-off: a schema change can merge with a stale data model picture, and a person who cares re-renders it. We accept that, because making every migration depend on a browser tool would slow the four owners more than a late picture costs.
5. **Content follows the status words.** What the code does today is drawn solid. What a later story brings is dashed and names the story. Where the code differs from the process Spectra described (the SPR is still suggested from an order's shortfall, and it goes straight to the approver group with no coordinator), the diagram says so. Enums are left out of the data model.

## Alternatives considered

- **GitHub's own Mermaid rendering in Markdown:** rejected as the only output. It gives no SVG for slides and reports, and it cannot be checked offline. The sources are still plain Mermaid, so a Markdown page can embed one.
- **`@mermaid-js/mermaid-cli`:** rejected. It downloads its own Chromium through Puppeteer, which the supply-chain rules and a locked-down machine both refuse.
- **A diagram service (a SaaS):** rejected. Our architecture would leave the repository, a team member's account would own it, and it could not be checked in CI.
- **Rendering in CI and failing on a byte difference:** rejected. Text widths differ between machines and browsers, so the bytes differ though the diagram is the same.
- **Making the data model check an error:** rejected, as decision 4 says.

## Consequences

- A person who changes a diagram source runs `pnpm --dir tools/diagrams install --frozen-lockfile` once and `pnpm diagrams`, and commits the sources and the SVG files together.
- Two runs on one machine give the same bytes. Another machine's fonts may move a few pixels, which the next re-render commits.
- `tools/diagrams` has its own advisories to watch. Dependabot is not set up for it yet, as with `tools/ai-eval`.
