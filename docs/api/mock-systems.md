# Mock external systems

The mocks stand in for the systems OrderPilot sits beside, so the app, the tests and the demo never touch a real one. Every mock is labelled "Mock" wherever it is used, serves synthetic data only ("Synthetic demo data"), and starts only when asked for.

| Mock                             | Folder                           | Status                                                                                       |
| -------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------- |
| The template every mock copies   | `services/mock-template`         | Today (P-13)                                                                                 |
| Mock Business Central (API v2.0) | `services/mock-business-central` | Today (P-19). The app reads it only when `MASTER_DATA_SOURCE=business-central` (P-20 step 2) |

[ADR 0101](../adr/0101-mock-external-systems.md) records how mocks are made.

## What is not here yet

- **The app calls this mock only when told to.** P-20 (#35) brought the connector framework and, in step 2, the Business Central adapter that reads through it ([ADR 0102](../adr/0102-hub-and-spoke-integration.md)). With the default `MASTER_DATA_SOURCE=synthetic` the app's master data still reads the synthetic set directly, through the same port, labelled as the mock ([ADR 0048](../adr/0048-business-central-replaces-navision-in-our-words.md) names the product). Step 3a added a cache for card lists and the connectors page. Step 3b adds writes through the adapter: it creates a customer, creates a purchase order with its lines and receives and invoices an order, each only for a grant that a second person's approval made, with one attempt, sent once more only after a 401. There is no route to them yet, and the offline source takes no writes. The mock has no DELETE, so a purchase order whose header was made and whose line was refused stays in the mock (reported as partial).
- **Webhooks (subscriptions) come later.** The mock has no `subscriptions` resource and sends no notification.
- **No price tables.** A price is agreed per customer, per order, so the mock has none. The price check is that the documents agree.

## Mock Business Central

An in-memory stand-in for the standard API v2.0 of Microsoft Dynamics 365 Business Central. The names and JSON shapes follow Microsoft's reference as we know it, and [the domain notes](../research/domain-notes.md#the-mock-business-centrals-names-p-19) map them to the names in [the data formats](../data-formats.md). Spectra's own Business Central may be older or customised, so every detail is an assumption to confirm with them (T-2).

### How to start it

```bash
# In Docker: only on the compose network, no port is published.
docker compose --profile mocks up -d --build mock-business-central
docker compose --profile mocks rm -sf mock-business-central

# From a checkout, on port 8090 (the packages build first).
pnpm build
pnpm --filter @orderpilot/mock-business-central start
```

| Variable                | Default                         | What it does                                            |
| ----------------------- | ------------------------------- | ------------------------------------------------------- |
| `PORT`                  | `8090`                          | The port it listens on                                  |
| `MOCK_BC_CLIENT_ID`     | `orderpilot-mock-client`        | The client id its token endpoint accepts. Made up       |
| `MOCK_BC_CLIENT_SECRET` | `mock-secret-not-a-real-secret` | The client secret it accepts. Made up, protects nothing |
| `MOCK_SEED`             | the dataset's own seed          | The seed of `packages/synthetic-data`                   |
| `MOCK_AS_OF`            | today in Singapore              | "Today" for every date in the data, as `YYYY-MM-DD`     |

From another container it is `http://mock-business-central:8090`. Its health check is `GET /health`, which the image's `HEALTHCHECK` uses.

### Where the records come from

Every record is made from `packages/synthetic-data`, never typed by hand, so the mock and the app's own screens tell one story. The dataset is date-relative and seeded: the same seed and date give the same records and the same ids. Ids are UUIDs derived from the record's number.

Changes made through the write paths live in memory for one run. A restart puts everything back as seeded.

### The label

Every answer carries `X-Mock-Service: mock-business-central` and `X-Mock-Label: Mock Business Central (Synthetic demo data)` as headers, errors and refusals included. Every successful JSON body also holds `"@mock.label"`.

### Signing in: a stub of OAuth client credentials

`POST /oauth2/v2.0/token` (also under a tenant, `/<tenant>/oauth2/v2.0/token`) takes a form with `grant_type=client_credentials`, `client_id` and `client_secret` and answers `{ token_type, expires_in, access_token }`. Send the token as `Authorization: Bearer <token>`. Tokens are random, last for the run, and are the only thing the API checks. No scope, tenant or audience is checked.

A missing or unknown token is a 401 `Authentication_InvalidCredentials`. A wrong client is a 401 `invalid_client`, and another grant type a 400, in OAuth's own shape.

### The resources

All paths are `/api/v2.0/companies({id})/...`, with one company, "Spectra Innovations (Mock)". A record is named by its id: `customers({id})`. Lines are reached under their document (`salesOrders({id})/salesOrderLines`) or directly (`salesOrderLines`, filtered on `documentId`).

| Resource                                   | Source in the dataset                                             | Writes                                |
| ------------------------------------------ | ----------------------------------------------------------------- | ------------------------------------- |
| `companies`                                | One fixed company                                                 | None                                  |
| `customers`                                | `customers`                                                       | POST, PATCH                           |
| `vendors`                                  | `vendors`                                                         | POST, PATCH                           |
| `items`                                    | `items`, with `inventory`                                         | None                                  |
| `salesQuotes`, `salesQuoteLines`           | One for every third order, at the order's prices (derived)        | None                                  |
| `salesOrders`, `salesOrderLines`           | Orders Business Central has and has not invoiced                  | None                                  |
| `salesInvoices`, `salesInvoiceLines`       | Orders with a sales invoice document                              | None                                  |
| `salesCreditMemos`, `salesCreditMemoLines` | One closed invoice in five is part-credited by one unit (derived) | None                                  |
| `purchaseOrders`, `purchaseOrderLines`     | Purchase orders still open                                        | POST, PATCH, and the receiving action |
| `purchaseReceipts`, `purchaseReceiptLines` | Received purchase orders, and each `receiveAndInvoice`            | None (read-only, as in API v2.0)      |
| `purchaseInvoices`, `purchaseInvoiceLines` | Received purchase orders, and each `receiveAndInvoice`            | None                                  |
| `vendorBankAccounts`                       | `vendorBankAccounts`. **Ours**                                    | None                                  |
| `businessPartners`                         | Customers and vendors in one list. **Ours**                       | None                                  |
| `openingBalances`                          | `openingBalances`. **Ours**                                       | None                                  |

POST and PATCH are served on `customers`, `vendors`, `purchaseOrders` and `purchaseOrderLines` (a line is created under its order: `purchaseOrders({id})/purchaseOrderLines`). Anything else that is not a GET is a 405 in API v2.0's error shape. There is no DELETE.

- **Bodies** are parsed with a strict schema: an unknown field, a wrong type, a currency other than USD or a text that is too long is a 400 that names the field. A body over 100 KiB is a 413.
- **Numbers** are assigned by the mock after the last one (`C-0065`, `V-0013`, `PO-0107`). A body may name its own number, which must be new.
- **PATCH needs `If-Match`.** Send the `@odata.etag` you read, or `*`. A missing header is a 400 and an old etag a 409 `Request_EntityChanged`. A PATCH may not change a number, a balance or a total.
- **A purchase order** needs a vendor, by `vendorNumber` or `vendorId`. A blocked vendor, an unknown vendor and a blocked or unknown item are refused. Lines price themselves: `directUnitCost` defaults to the item's unit cost, and the order's totals follow its lines.
- **`receiveAndInvoice`** is the one receiving action API v2.0 lists on purchase orders: `POST purchaseOrders({id})/Microsoft.NAV.receiveAndInvoice` answers 204. It posts a receipt (`PR-` and the order's running number) and an invoice (`PI-`), takes the order off the list, adds the quantities to the items' `inventory`, and adds the total to the vendor's `balance`. An order with no lines is a 400. A receipt cannot be created any other way, which is why `purchaseReceipts` stays read-only.

### Paging and `$filter`

- A list is cut at 100 rows (the page size of API v2.0). When more follow, `@odata.nextLink` is the full URL of the next page, made of `$skip`, and `$top` when one was asked for.
- `$top` (up to 20000) and `$skip` are whole numbers. Anything else is a 400.
- `$filter` is a small, safe subset, read by a hand-written tokenizer and never evaluated: `field eq literal`, `startswith(field,'text')`, and conditions joined with `and` (at most 10, 1000 characters). Literals are `'text'` (a quote doubled inside), numbers, `true`, `false`, `null`, and ids and dates written bare.
- Anything else is a 400 `BadRequest`: `ne`, `gt`, `lt`, `or`, `not`, brackets, `contains`, `endswith`, other functions, and a field the resource does not have. So are the options `$select`, `$orderby`, `$expand`, `$count` and `$skiptoken`: they are refused, never ignored, so a client never believes it was obeyed.

### Errors

An API error is `{ "error": { "code", "message" } }`, as API v2.0 answers: `BadRequest`, `Request_ResourceNotFound`, `Authentication_InvalidCredentials`, `Request_EntityChanged`, `BadRequest_MethodNotAllowed`. A path that is not Business Central's at all (outside `/api/v2.0` and the token endpoint) gets the template's own envelope, `{ error: { code, message, details, traceId } }`.

### What is ours, and not API v2.0

Marked here so nobody reads them as Business Central's.

- **`vendorBankAccounts`.** API v2.0's `bankAccounts` is the company's own, and no resource holds a vendor's bank details, so the mock adds one (`vendorNumber`, `code`, `name`, `bankAccountNumber`, `swiftCode`, `iban`). Obviously fake: an unassigned `ZZ` country code, a bank that says it is not real. **A real connection needs a custom API page or an export.** Read-only.
- **`businessPartners`.** Customers and vendors in one list, each with a `type` ("Customer" or "Vendor") and a `priceLevel`, for the master-data screens. Business Central keeps them apart. The price level is `TIER-A`, `TIER-B` or `TIER-C` from a customer's credit limit, and `VENDOR-STANDARD` for a vendor. It is a label, not a price table.
- **`openingBalances`.** One row: the receivables, the payables and the stock value the books began with.
- **Extra fields.** On customers and vendors: `paymentTermsCode`. On customers: `creditLimit` and `customerPriceGroup`. On items, custom fields a real connection would add in an extension: `brand`, `partNumber`, `vendorNumber` and `vendorItemNumber`. On sales orders: `businessCentralStatus`, `prepaymentPercent`, `shipmentMethodCode`, `shippingAgentCode` and `packageTrackingNumber`. On purchase orders: `expectedReceiptDate`.
- **Status.** A sales order's `status` is API v2.0's `Draft`, `In Review` or `Open`. Business Central's own `Open`, `Released`, `Pending Approval` and `Pending Prepayment` stay in `businessCentralStatus`.
- **Quotes and credit memos** have no source in the dataset, so they are derived from the orders by a fixed rule.
- **Quantities on order.** `items` has `inventory` and nothing else, as in API v2.0. The quantity on sales orders is summed from the open lines of `salesOrderLines` (`quantity - shippedQuantity`), and the quantity on purchase orders from `purchaseOrderLines` (`quantity - receivedQuantity`). At the default seed and date the purchase sum equals the dataset's own `qtyOnPurchOrder` for all 300 items, but the sales sum differs from `qtyOnSalesOrder` for 36 of them, because the dataset sets that base figure apart from its orders. P-20 decided ([ADR 0102](../adr/0102-hub-and-spoke-integration.md), decision 11): in Business Central mode the app reads the sum of the lines, as Business Central's own flowfield does, so the adapter's figure differs from the offline one for 36 items, which its parity test checks.

### Tests

`pnpm --filter @orderpilot/mock-business-central test` starts the server on a free port with the dataset's default seed and date, and checks every resource against the dataset, paging, each `$filter` form and each refusal, the write paths and their validation, `receiveAndInvoice`, the sign-in stub and the "Mock" label. Each safety test was seen failing against a deliberate break of the code it guards.

## How the app reads it

- **Variables.** In the root `.env`: `MASTER_DATA_SOURCE=business-central`, `BC_API_URL=http://mock-business-central:8090/api/v2.0`, `BC_TOKEN_URL=http://mock-business-central:8090/oauth2/v2.0/token`, `BC_COMPANY=SPECTRA-MOCK`, `BC_IS_MOCK=true`, and the mock's stub client id and secret as `.env.example` shows them (`BC_CLIENT_ID`, `BC_CLIENT_SECRET`).
- **Where it works.** The two addresses work only inside the compose network. The mock publishes no port, so an API started with `pnpm dev` on the host cannot reach it. Start the mock with `docker compose --profile mocks up -d --build mock-business-central`; running the API itself in compose with these variables was not run in this step.
- **What is still synthetic.** Items, customers, vendors, vendor bank accounts and stock come through the adapter. Sales orders, purchase orders, SPRs, last agreed prices and the units each item sold in a month stay on the synthetic set, and the API logs a warning that says so at start. Where an SPR stands is asked of area 2's workflow ([ADR 0135](../adr/0135-one-list-says-where-each-spr-stands.md)).
- **What is cached, and what is not.** A list of items, customers or vendors asked with no query is kept for `BC_CACHE_SECONDS` (default 30, 0 turns it off). Stock and bank accounts are read fresh each time, and callers that arrive while one read runs share it. The item list is not cached, because it joins the cards with stock from one look. The stock of up to five items (the order form's edit) is read one by one, three requests an item, and more than five reads the whole company.
- **Where to look.** The System admin's page at `/connectors` says whether the connector answers, when it last answered, and which records come through it and which stay synthetic. It shows no address, key or company. `GET /api/v1/connectors` and `POST /api/v1/connectors/:key/check` are the routes behind it (`apps/api/requests/connectors.http`).
- **The kill switch.** Set `MASTER_DATA_SOURCE=synthetic` and restart the API.
- **Production refuses it.** `APP_ENV=production` with `MASTER_DATA_SOURCE=business-central` does not start, whatever the addresses.
- **The midnight note.** The mock fixes its date when it starts, and the offline connector reads the date each time. After midnight in Singapore, restart the mock so the two agree.
