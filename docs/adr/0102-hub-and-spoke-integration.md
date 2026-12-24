# ADR 0102: Hub-and-spoke integration

- **Status:** Accepted for the framework and the offline connector (P-20 step 1). The Business Central adapter, the write path, the connectors page and the `Connector` model are later steps of the same story and are not decided here.
- **Date:** 2026-12-24
- **Story:** [#35](https://github.com/xiu2809xiu-rgb/orderpilot/issues/35) (P-20). It builds on [ADR 0008](0008-nestjs-layered-modules.md) (layers), [ADR 0048](0048-business-central-replaces-navision-in-our-words.md) (Business Central, in our words) and [ADR 0101](0101-mock-external-systems.md) (the mock service).

## Context

- OrderPilot sits beside Business Central. The app reads items, customers, vendors, bank accounts and stock through one port, `MASTER_DATA_READER`, whose only source is the synthetic set.
- P-19 added a mock service that speaks Business Central's wire format. Something between the app and any system must hold the quirks of that system, so the rest of the app never learns them.
- The design for the whole story was reviewed and found too large for one pull request. It is built in three parts, and this is the first: no network, no HTTP client, no adapter, no new variable.

## Decisions

1. **One `SystemConnector` interface over named record kinds, one spoke per system.** The kinds are `items`, `customers`, `vendors`, `vendorBankAccounts` and `stockLevels`. The app depends on the port and never on a vendor's API. A kind is added with the story that needs it: there is no mail kind yet.
2. **Records are minimised and checked.** Each kind has a strict zod schema in `connectors/domain/records.ts`, so a connector returns the record's keys and no others. Amounts and quantities are decimal strings, as master data shows them. Stock is its own kind, because in Business Central it is derived and changes far more often than a card.
3. **Credentials and settings come only from typed configuration.** `ConnectorFactory.create(settings, deps)` builds a connector from a settings object it is given. Nothing under `connectors/` reads the environment, and a static test fails on `process.env`, `process["env"]`, a destructured `env`, `import.meta.env` and the env loader. `AppConfig` stays the one place that reads it. Step 1 adds no variable.
4. **The offline connector is today's mapping behind the interface.** It reads the synthetic source once per call, keeps its order, and is labelled "Mock Business Central (Synthetic demo data)". `readTogether` gives several kinds from one look at the source, so a card and its stock can never come from two dates when the set turns over at midnight in Singapore.
5. **`ConnectorMasterDataReader` is the one binding of the port.** It gives the app the Business Central kinds through the connector. Sales orders, purchase orders, SPRs and last agreed prices are OrderPilot's own concepts and stay on the synthetic source: the source is a hybrid by design, and the code says so. `MASTER_DATA_READER` is still never exported, because it serves costs, balances and bank details with no role check. `meta.mock` stays `true`: the shared schema allows nothing else, and the hybrid makes it honest. Lifting that literal is for the step that removes the hybrid.
6. **A connector failure is a typed `ConnectorError`.** It carries a reason and a `retryable` flag, is always 503 `UPSTREAM_UNAVAILABLE` in the one envelope with no details, and has a fixed message. The P-55 order source gate already fails closed (the error reaches the caller), and now logs an outage as unavailable. It writes no `order.create.refused` row, because nobody was refused.

## Alternatives

- **An integration platform or message broker:** too heavy for one ERP.
- **Each module calling Business Central itself:** scatters credentials and quirks.
- **A mirrored database copy of the catalogue:** right at scale, and a later option.

## Consequences

- Nothing a person sees changes: the same screens, the same numbers, the same masking. A test shows the new reader equals the old one for every method, order included.
- The later adapter is one more class behind the same interface, built by the same factory from the same kind of settings.
- Still to come in P-20: the Business Central adapter and its contract tests against the mock, the write path (a preview and an approval, audited), the connectors page and the `Connector` model, and the removal of the hybrid.
