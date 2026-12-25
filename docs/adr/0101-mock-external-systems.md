# ADR 0101: Mock external systems

- **Status:** Accepted
- **Date:** 2026-12-24
- **Story:** [#34](https://github.com/xiu2809xiu-rgb/orderpilot/issues/34) (P-19). It builds on [ADR 0031](0031-docker-and-the-deployment-target.md) (one image for every mock, the `mocks` profile) and [ADR 0048](0048-business-central-replaces-navision-in-our-words.md) (Business Central, in our words). The records come from [ADR 0051](0051-real-brands-in-the-synthetic-data.md)'s synthetic set.

## Context

- OrderPilot sits beside Business Central and never replaces it, and the connector that reads and writes it is P-20. Until a real connection exists, and for every test and demo after, something must answer as Business Central would.
- P-13 left a template: a service with a health check and one error envelope, built by one Dockerfile. P-19 is the first mock made from it.
- The app already reads master data through a port (`MASTER_DATA_READER`) whose only source is the synthetic set, labelled as the mock. A connector will add a second source behind the same port, so the mock's shapes should be the ones that connector will meet.
- The mock must be safe to leave running in a demo: it must refuse what it does not understand, and it must never be mistaken for the real thing.

## Decisions

1. **A mock is a service in `services/`, made from the template, and speaks the real system's wire format.** `services/mock-business-central` serves Business Central's API v2.0 (OData-style JSON, camelCase names, `/api/v2.0/companies({id})/...`), so P-20's adapter is written against the same URLs and shapes it will meet in production. It runs in the `mocks` profile, publishes no port, and is built by the same Dockerfile.
2. **The records are made from `packages/synthetic-data`, never typed by hand.** The mock is built from `createSyntheticDataset`, so it tells the story the app's own screens tell, and the same seed and date give the same records and ids. Ids are UUIDs derived from the record's number. A record API v2.0 has and the dataset does not (quotes, credit memos) is derived from the orders by a fixed rule, written down in [the mock docs](../api/mock-systems.md).
3. **Read-only, except where API v2.0 has a write path.** POST and PATCH on customers, vendors, purchase orders and purchase order lines, and the one receiving action, `receiveAndInvoice`. Receipts stay read-only, as in API v2.0, and come only from that action. A write lives in memory for one run, and a restart puts the data back as seeded. This is what P-88, P-101 and P-103 need to test a write behind a preview and an approval.
4. **A small, safe `$filter`, and everything else refused.** `eq`, `and` and `startswith`, read by a hand-written tokenizer. Another operator, function, query option or unknown field is a 400 in API v2.0's error shape: refusing is safer than ignoring, because a client that sent `$orderby` or `ne` would otherwise believe it was obeyed. A filter is never evaluated as code, and no regular expression is built from a string (Semgrep refuses that, and it is the wrong tool).
5. **A stub of OAuth client credentials in front of the API.** A token endpoint shaped like Microsoft Entra's gives a random bearer token, and the API refuses a request without one. The client id and secret are made up, set by environment variables, and protect nothing: the point is that the connector does what it would do against the real system.
6. **A change must quote the etag it read.** A PATCH without `If-Match` is a 400, and an old etag a 409. The connector must therefore handle a lost update as it will have to in production.
7. **Every answer says it is a mock.** A header `X-Mock-Label` on every response, errors included, and `@mock.label` in every successful body. A page or log that shows a mock's data says so, as the "Mock" label rule of CLAUDE.md asks.
8. **What API v2.0 does not have is ours, and marked.** `vendorBankAccounts` (the company's own `bankAccounts` is not a vendor's), `businessPartners` (customers and vendors in one list with a type and a price level), `openingBalances`, and a few extra fields. Each is listed in the docs, with the note that a real connection needs a custom API page, an extension or an export for it.
9. **Obviously fake data.** Bank details use an unassigned country code and a bank that says it is not real, tax numbers are runs of zeros, and every amount is in USD. The data is labelled "Synthetic demo data".
10. **The mock's own code is layered like the rest.** Zod parses every body and query. A record builder (`records-*.ts`) is a pure function of the dataset, a store holds the run's state and its rules, a router turns a path into a route, and handlers answer. The mock does not import from the API or the web app, only from `packages/synthetic-data`, which is what keeps one Dockerfile enough.

## Consequences

- P-20 can write its adapter and its contract tests against a service in the compose stack, and a later story can add a mock beside this one by the same steps.
- The mock is a second description of Business Central that can drift from the real one. It follows Microsoft's reference as we know it, not as we have seen it: Spectra's own Business Central may be older or customised, and every detail is an assumption until confirmed (T-2).
- A difference between the mock and the dataset is visible, not hidden: the sales quantity summed from open order lines differs from the dataset's `qtyOnSalesOrder` for some items, and the docs say so.
- Webhooks (subscriptions) are not built. They come with the stories that need them.
- Nothing in the app calls the mock yet. The mock's token and its URLs are fixed here so that P-20 does not need to change them. Note (2026-12-25): since P-20 step 2 the app reads the mock when `MASTER_DATA_SOURCE=business-central`, through the adapter of [ADR 0102](0102-hub-and-spoke-integration.md); the default is still the synthetic set.
