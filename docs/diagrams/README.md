# Diagrams

The architecture as code (P-16, [ADR 0103](../adr/0103-diagrams-as-code.md)). The sources are Mermaid text in [`src/`](src/), each rendered to the SVG beside it. In the flows and the context, a solid blue box is in the code today, a dashed grey one is planned and names its story, and a green-grey one is a party outside OrderPilot (customers and vendors). In the purchase flow an amber box marks where the code differs from the process Spectra described; the sales flow says its one difference in words.

| Diagram                                                                                                                                                                                                                                                                   | What it shows                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| [C4 context](c4-context.svg)                                                                                                                                                                                                                                              | Staff by role, OrderPilot, Business Central (a mock today), customers and vendors who never log in, AI, Mailpit |
| [C4 containers](c4-containers.svg)                                                                                                                                                                                                                                        | The compose services, their profiles, and how they talk                                                         |
| [Sales flow](sales-flow.svg)                                                                                                                                                                                                                                              | The nine sales steps, who does each, and which are supported today                                              |
| [Purchase flow](purchase-flow.svg)                                                                                                                                                                                                                                        | The nine purchase steps as Spectra described them, and where the code differs                                   |
| [PO to approval](po-to-approval.svg)                                                                                                                                                                                                                                      | Upload, reading, confirming, the order, the stock check and an SPR decision, with the audit rows                |
| [Data flow](data-flow.svg)                                                                                                                                                                                                                                                | Trust boundaries and the control on each crossing                                                               |
| [Deployment](deployment.svg)                                                                                                                                                                                                                                              | Docker Compose locally, and Lightsail with Neon and S3 (written, not live)                                      |
| [Data model](data-model.svg)                                                                                                                                                                                                                                              | Every table, generated from the Prisma schema (very wide)                                                       |
| Data model by file: [ai](data-model-ai.svg), [analytics](data-model-analytics.svg), [checks](data-model-checks.svg), [governance](data-model-governance.svg), [orders](data-model-orders.svg), [platform](data-model-platform.svg), [workflows](data-model-workflows.svg) | The same, one picture per schema file, readable                                                                 |

## Rendering

Install the tool once, then render. It uses a browser that is already on your machine (Playwright's Chromium, Edge or Chrome) and downloads nothing.

```sh
pnpm --dir tools/diagrams install --frozen-lockfile
pnpm diagrams
```

`pnpm diagrams` first rewrites the data model sources from `apps/api/prisma/schema/`, then renders every source. Commit the sources and the SVG files together.

## How CI checks it

`pnpm diagrams:check` runs in the verify job, with no browser. It fails when a source has no SVG, an SVG has no source, or the hash on the first line of an SVG is not the hash of its source. A data model that no longer matches the Prisma schema only prints a warning, so a migration never waits for these tools.
