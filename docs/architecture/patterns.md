# Patterns

The named patterns used in the code, where each one lives, and why it earns its place. A pattern goes in when a story uses it. Each story adds its rows; planned ones are marked with the story.

| Pattern                     | Where                                                                              | Why                                                                                                                       | Story |
| --------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----- |
| Layered architecture        | every module under `apps/api/src`                                                  | Rules, I/O and HTTP stay apart, so each can be tested and changed alone                                                   | P-8   |
| Repository                  | `common/repository.ts`, `health/build-info.repository.ts`                          | The only place data is read or written; services stay testable                                                            | P-8   |
| Template method             | `BaseRepository.getById`, `toPage`                                                 | The not-found rule and the page shape are written once                                                                    | P-8   |
| Domain class                | `health/domain/readiness-report.ts`                                                | A business rule as a plain class with its own tests                                                                       | P-8   |
| Domain error                | `common/domain-error.ts`                                                           | A rule says no without knowing HTTP; the filter picks the status                                                          | P-8   |
| Static factory              | `AppConfig.fromEnv`, `ConfigModule.forRoot`, `AppModule.register`                  | A named, validated way to build the one config and the module that uses it                                                | P-8   |
| Registry                    | `health/readiness-registry.ts`                                                     | Modules add their own readiness checks without the health module knowing them                                             | P-8   |
| Pipe (validate at the edge) | `common/zod-validation.pipe.ts`                                                    | Nothing crosses a boundary before a zod schema parses it                                                                  | P-8   |
| Exception filter            | `common/all-exceptions.filter.ts`                                                  | One error envelope for every failure                                                                                      | P-8   |
| Adapter                     | `logging/app-logger.ts`                                                            | Nest's `LoggerService` on top of pino, so all logs share one format                                                       | P-8   |
| Unit of work                | `database/database.ts`                                                             | A business change and its audit event commit or roll back together                                                        | P-9   |
| Hash chain                  | `audit/domain/audit-chain.ts`, `audit/audit.service.ts`                            | Each audit event covers the one before it, so tampering shows                                                             | P-9   |
| Abstract class as a port    | `storage/object-storage.ts`, `storage/s3-object-storage.ts`                        | Services use put, get, head and delete; MinIO or AWS S3 sits behind it                                                    | P-9   |
| Seeder                      | `database/seed/seeders.ts`                                                         | Each seed step is idempotent; later stories add theirs to one list                                                        | P-9   |
| Controlled component        | `components/common/data-table/DataTable.tsx`                                       | The table holds no paging, sort or filter state: the page owns it and the server answers                                  | P-12  |
| Render prop (slot)          | `DataTable` `filterSlot`                                                           | An area adds its own filter control without the table knowing it                                                          | P-12  |
| Lazy loading                | `data-table/export/excel.ts`, the gallery route                                    | A large library or a demo page loads only when asked for, so the entry stays small                                        | P-12  |
| Barrel (one public entry)   | `components/common/index.ts`                                                       | Areas import every common component from one place                                                                        | P-12  |
| Transactional outbox        | `events/event-publisher.ts`, `events/outbox.repository.ts` (see its section)       | Events leave the system only if the business transaction commits                                                          | P-15  |
| Gateway                     | `ai/llm-gateway.ts` (see the AI gateway section)                                   | One interface over the mock, OpenAI-compatible and Bedrock providers                                                      | P-17  |
| Fake service (a mock)       | `services/mock-business-central`, `docker/mock/Dockerfile`                         | A stand-in for an outside system on its wire format (ADR 0101)                                                            |
| Domain state machine        | `modules/drafts/domain/draft-lifecycle.ts`                                         | The moves of a draft and its two final states as a class, repeated by the database (ADR 0104)                             |
| Content guard               | `modules/drafts/domain/draft-content-guard.ts`                                     | A lint on a draft's text, stricter for AI text; it says why and never holds the text (ADR 0104)                           |
| AI draft via the gateway    | `modules/drafts/draft-ai.service.ts`                                               | Facts in a fenced block, no tools, the server's origin, no way to send (ADR 0104)                                         |
| Figures a model may copy    | `modules/drafts/domain/revision-request.ts`, `draft-prompt.ts`                     | Rules write the lines with figures, and an answer that lacks one is asked for again (ADR 0104)                            | P-90  |
| Port with two adapters      | `mail/mailer.ts`, `mailpit-mailer.ts`, `refusing-mailer.ts`                        | `Mailer` takes only an `OutboundMail`; one adapter sends to Mailpit, one never opens a socket; config picks one           | P-87  |
| Lock across a slow call     | `drafts/draft-send.service.ts`, `database/database.ts` (`timeoutMs`)               | The row lock is held across the SMTP call, with its own timeout and the audit row last; refusals follow the rollback      | P-87  |
| Entry and exit check        | `mail/domain/reserved-address.ts`, `mail/domain/outbound-mail.ts`                  | One reserved-address rule reads a recipient on the way in and again just before the library, so no caller skips it        | P-87  |
| Use case with guards        | `drafts/draft-send.service.ts`                                                     | The send checks status, version, recipient, content and price masking on the locked row, never the request                | P-87  |
| Hand-written parser         | `services/mock-business-central/src/odata.ts`                                      | `$filter` is read into clauses and never evaluated                                                                        |
| Pure builder from a dataset | `services/mock-business-central/src/records-*.ts`                                  | The same seed and date give the same ids and rows                                                                         |
| Factory                     | `connectors/connector-factory.ts`                                                  | One factory builds the connector from typed settings it is given                                                          | P-20  |
| Adapter                     | `business-central/business-central-connector.ts`, plus `business-central-stock.ts` | The Business Central adapter reads API v2.0 behind `SystemConnector` and hides that system's quirks (read path only)      | P-20  |
| Gateway over `fetch`        | `connectors/http/json-client.ts` (`JsonHttpClient`)                                | One place for the time limit, the bounded body, no redirect, the retry policy and one span per call                       | P-20  |
| Strategy                    | `connectors/domain/retry-policy.ts` (`RetryPolicy`)                                | Which outcomes are retried and after how long, with no HTTP and no clock of its own                                       | P-20  |
| Anti-corruption layer       | `connectors/business-central/business-central-mapping.ts`                          | Wire schemas name only the fields used and mappers turn them into our records, so nothing else crosses                    | P-20  |
| Wrapper that cannot leak    | `common/secret.ts` (`Secret`)                                                      | A private field with a redacted `toJSON`, `toString` and inspect, so the client secret is not printed by accident         | P-20  |
| Strategy                    | `checks/domain/check-rule.ts` (the rules are planned)                              | Each check rule is a class behind one interface                                                                           | D-1   |
| Port with a mock adapter    | `checks/domain/order-status-reader.ts`                                             | Area 3 reads order status through one interface; area 2 replaces the mock                                                 | D-1   |
| Lazy-loaded chart           | `features/insights/KpiBars.tsx`                                                    | The charts load as their own chunk, so the entry stays small                                                              | D-1   |
| State machine               | planned: order and exception lifecycles                                            | Legal transitions in one place                                                                                            | C-1   |
| Port with a mock            | `workflows/workflow-read-model.ts`, `mock-workflow-read-model.ts`                  | The routes read through one abstract class; Azri binds a database-backed one                                              | C-1   |
| Port to another area        | `workflows/domain/approval-policy.ts`, `mock/mock-approval-policy.ts`              | Area 2 asks area 4's approval policy and acts on the answer; the mock stands in                                           | C-1   |
| Atomic counter              | `workflows/record-number.repository.ts`                                            | One upsert hands out each running number once, with no lock                                                               | C-1   |
| Configuration as data       | `DocumentTypeConfig`, `workflows/document-config.repository.ts`                    | A default is a row to edit, not a code change                                                                             | C-1   |
| Port with a mock adapter    | `master-data/domain/master-data-reader.ts`, `MockBusinessCentralMasterData`        | The seam for P-20: the port has its own records, so the connector replaces one class, and the controller and service stay | P-35  |
| Port with a connector       | `master-data/connector-master-data-reader.ts`                                      | The reader reaches the Business Central kinds through `SystemConnector`; the app's own kinds stay synthetic               | P-20  |
| Port with an offline spoke  | `connectors/domain/system-connector.ts`, `connectors/offline/`                     | One interface over named record kinds; the offline connector is the synthetic mapping behind it                           | P-20  |
| Decorator                   | `connectors/caching-connector.ts` (`CachingConnector`)                             | How long is a policy, kept out of the adapter: it wraps any connector and keeps only card lists                           | P-20  |
| Single flight               | `connectors/caching-connector.ts` (`flight`)                                       | Callers that arrive while a read runs share it and nothing outlives it, so stock is never old                             | P-20  |
| Environment mirror          | `connectors/status/connector-status.service.ts`                                    | A row that mirrors what a check found and never leads the environment, seen through a narrow probe                        | P-20  |
| Capability token            | `connectors/writes/domain/approved-write.ts` (`ApprovedWrite`)                     | A grant only the gate can issue, so the adapter refuses a look-alike and an edited command                                | P-20  |
| Gate                        | `connectors/writes/approval-gate.ts` (`ApprovalGate`)                              | One place spends an approval, in one conditional update, and issues the grant                                             | P-20  |
| Result type for outcomes    | `connectors/writes/write-types.ts` (`WriteReport`)                                 | Done, rejected, partial, unknown or not-sent: an exception cannot say what changed                                        | P-20  |
| Domain class                | `master-data/domain/stock-position.ts`                                             | Available stock and "short" are one tested rule; short is read from the order                                             | P-35  |
| Derived data                | `synthetic-data/src/purchase-orders.ts`                                            | Purchase orders come from approved SPRs and stock figures, so the numbers always agree                                    | P-35  |
| Keyed child streams         | `synthetic-data/src/random.ts` (`SeededRandom.child`, `hashUnit`)                  | New data draws from its own stream or a pure hash, so it never moves a live order's number, state or age                  | P-86  |
| Lazy memoised history       | `synthetic-data/src/history.ts`                                                    | 24 months are built on first use and kept per dataset, so the seed and the lists never pay for them                       | P-86  |
| A derived price             | `synthetic-data/src/last-price.ts`                                                 | A pure function of the seed, the customer and the item stands in for a price table, so nothing has to be kept in step     | P-86  |
| Test fixture                | `e2e/src/fixtures.ts`                                                              | Every page in every spec is watched and has its analytics card answered, without a line in the spec                       | P-14  |
| Facade                      | `e2e/src/index.ts`, `checkPage`                                                    | A spec calls four helpers; the axe, console, CSP and layout checks behind them change in one place                        | P-14  |
| Fail closed                 | `e2e/src/axe.ts`, `e2e/src/judged-words.ts`                                        | A word that axe gives no answer on is a fault, so a check that no longer sees it cannot pass in silence                   | #737  |
| Declared entries            | `features/define.ts` (`MenuEntry`), `features/nav.ts` (`menuFor`)                  | Each feature declares its menu lines and the shell only reads them, so a menu built twice cannot disagree with itself     | P-39  |
| Registry filter             | `features/registry.ts` (`reachableFeatures`)                                       | One place decides whether a planned feature can be reached, so the menu, routes and palette cannot drift apart            | P-39  |
| Settings row                | `components/parts/SettingRow.tsx`                                                  | A label, one plain line and a control in one shape, so every settings card reads alike                                    | #349  |
| Registry (keys)             | `app/shell/shortcutRegistry.ts`                                                    | The handlers, the Help panel and Settings read one list of keys, so what is shown is what works                           | #349  |
| Exhaustive map              | `e2e/src/help-walks/index.ts` (`HELP_WALKS`), `shared/src/help/help-asked.ts`      | A page of the help guide does not compile until it is written how people ask for it and how a browser follows it          | #732  |
| Specification               | `apps/api/eval/spark/answer-checks.ts` (`Check`, `either`)                         | What an answer must say and may never say are small named rules that combine, each tried on written examples              | #733  |
| Shared store                | `app/shell/panelCollapsedStore.ts`, `app/shell/useSignOut.tsx`                     | The bar and Settings change the side panel and sign out through one store and one hook, so they agree                     | #349  |
| Mutual exclusion            | `apps/web/src/lib/api/one-tab.ts` (`oneTabAtATime`)                                | A refresh token works once, so on https one tab of a browser renews at a time, and the next one sees that it was done     | #706  |
| Registry (kept lists)       | `apps/web/src/lib/keptLists.ts` (`onForgetKeptLists`)                              | A change of role empties lists it does not know, so the first bundle need not load them                                   | #706  |
| Observer (a tab taken over) | `lib/api/adopt-session.ts` (`onTakenOver`), `app/shell/useTakenOver.ts`            | The API client learns that a tab is somebody else's now and the shell draws it anew, and neither imports the other        | #715  |
| Release pointer, rollback   | `infra/deploy/deploy.sh`                                                           | The previous tag is started again on a failure; not blue-green                                                            | P-24  |
| Turns (a lock on a folder)  | `infra/deploy/deploy.sh`, `backup.sh` (`flock`)                                    | A release, a copy and a reset each stop, start or save what another one changes, so one waits for the other               | #731  |
| Guard with two witnesses    | `apps/api/src/database/demo-reset/demo-only.ts`                                    | Settings can be copied to the wrong server, so the database itself must also say that it is the demo's                    | #731  |

## Layers

Controllers call services. Services call repositories and domain classes. Repositories are the only place Prisma is called; a lint rule fails the build if a service or controller imports it. Domain classes know no HTTP and no Prisma. See [README](README.md#where-things-live-and-what-may-call-what).

## Repository

`Repository<TEntity, TId>` is what a service may ask of a data source: `findById` and a paged `list`. `BaseRepository` adds `getById`, which throws `NotFoundError` so the 404 rule is written once, and `toPage`, which builds the `{ items, meta }` the API returns. `InMemoryRepository` implements it over a `Map`, for service tests and for pieces with no table yet.

`AuditEventRepository` is the first Prisma repository and extends `BaseRepository`. A service never imports Prisma, so a service test uses an `InMemoryRepository` and needs no database. A repository gets its client from `Database.client`, which is the open transaction when there is one.

`BuildInfoRepository` shows that a repository need not be a database: it is the one place the build's name and version are read.

## Typed configuration

`env.schema.ts` is the list of every variable, with its zod type and its safe default. A variable with no default is required. `AppConfig.fromEnv(env, hints)` parses the environment into a class with typed, grouped, read-only fields, and throws a `ConfigError` that names every problem and the file to create. It never repeats a value, because the value could be a secret.

`loadEnvFiles` fills `process.env` before that, in this order of strength:

1. what the shell, CI or Docker already set (never overridden, even by an empty value);
2. `apps/api/.env`;
3. the root `.env`.

A missing file is skipped without a word. Values may use `${NAME}` (dotenv-expand), also across files, so P-9 can build `DATABASE_URL` from `POSTGRES_PORT`.

Safety rules read `config.appEnv`, never `NODE_ENV`. Today `APP_ENV=production` refuses `DEMO_MODE=true` and `http://` origins, and turns Swagger off unless asked.

A test checks that `.env.example` is a valid environment and documents every variable in the schema.

## The error envelope

`renderError(exception, traceId)` is a pure function that returns the status and the `{ error: { code, message, details, traceId } }` body. The `AllExceptionsFilter` uses it for everything Nest catches, and the last-resort 404 handler uses it for paths no route took. Rules:

- a `DomainError` keeps its code and message, and `details` if it has them;
- an HTTP exception or a body-parser error maps by status (400, 413 and other 4xx to `VALIDATION_FAILED`; 401, 403, 404, 409 and 429 to their own codes). The message is a fixed text, because an exception's own message can hold a path or a header value;
- anything else is `INTERNAL_ERROR` with a generic message. The cause is logged against the trace id and never sent.

## Validation

```ts
@Get("checks")
checks(@Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery) { ... }
```

The pipe returns the parsed value, so defaults and coercions apply. A failure throws `ValidationFailedError` with one `{ path, message }` per field (dotted paths for nested fields).

## Readiness checks

`DatabaseModule`, `RedisModule` and `StorageModule` each register their check in `onModuleInit`:

```ts
onModuleInit(): void {
  this.readiness.register({
    name: "database",
    check: () => this.database.ping(),
  });
}
```

`/health/ready` runs all checks at once with a two-second limit each and answers 503 if any is down.

## Logging

Every log call goes to one pino instance. A call made while a request is handled carries that request's `requestId`, through an async-local store set by the request logger. Nest's `Logger` works as usual: `new Logger(MyService.name)`; pass fields first for structured data: `this.logger.warn({ orderId }, "Mismatch found")`.

## Transactions and the audit trail

A service wraps a business change in `Database.transaction(...)`. Every repository call inside it, and the audit writer, use that one transaction through `Database.client` (an async-local store carries it), so nothing is passed around:

```ts
await this.database.transaction(async () => {
  await this.users.disable(id);
  await this.audit.record({
    actor,
    action: "user.disabled",
    entityType: "User",
    entityId: id,
    summary: "User disabled",
    traceId,
  });
});
```

A throw rolls both back, so the trail never records work that did not happen. `AuditService.record` takes a Postgres advisory lock for the rest of the transaction, reads the last hash, and writes the new event with a hash over its fields and that one. A trigger refuses `UPDATE`, `DELETE` and `TRUNCATE`. `AuditService.verify` walks the trail and names the first event that does not fit. See [ADR 0010](../adr/0010-prisma-with-postgresql.md).

## Seeding

`pnpm db:seed` runs every `Seeder` in `database/seed/seeders.ts`, in order, through the same modules the API uses. Each one looks before it writes, so running it again changes nothing, and says in one line what it did. The test set-up runs the same seed. P-10 added the role-permission matrix and the nine users (with `DEMO_PASSWORD` as their password and one `user.created` audit event each); later stories load the synthetic dataset (`packages/synthetic-data`) into their tables. The dataset is generated orders first, with documents, payments, SPRs, tasks, reminders and exceptions derived from each order's fixture state, from a seed and a reference date (today in Asia/Singapore at run time). The live demo is seeded again every night on emptied tables ([ADR 0126](../adr/0126-the-demo-goes-back-to-its-sample-data-every-night.md)), so a new step reaches it with the next night, and nobody runs it there by hand.

## Guards: who may call a route

Four global guards run on every request, in this order (`app.module.ts`): the rate limiter, `AuthGuard` (reads the `op_access` cookie, verifies the JWT, loads the user and checks the sign-in is live), `CsrfGuard` (unsafe methods need the `X-CSRF-Token` header to match the `op_csrf` cookie) and `PermissionsGuard`. A route says what it needs with one decorator from `auth/decorators.ts`, and a route with none is refused:

```ts
@Controller("users")
export class UsersController {
  @Get()
  @RequirePermission("users.read") // or @Authenticated(), or @Public()
  list(@Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery) {
    /* ... */
  }

  @Post(":id/disable")
  @RequirePermission("users.manage")
  disable(@Param(idParam) p: { id: string }, @Auth() auth: AuthContext) {
    /* ... */
  }
}
```

`@Auth()` hands the handler the caller (`auth.user.id`, `auth.user.role`, `auth.demo`). The guards write the 401 and 403 answers in the error envelope and the audit event for each refusal; a controller never does.

The permission check is `PermissionPolicy.decide(request)`. `MatrixPermissionPolicy` is the plain one: it looks the role up in the `RolePermission` table. The app provides area 4's `GovernancePermissionPolicy` under the `PermissionPolicy` token, which asks the same table and runs area 4's rules over the answer. The request a policy receives holds the user, whether they came in through the demo sign-in, the permission, the method, the path and the route parameters. `test/http/auth-guards.test.ts` swaps one in as the example.

A service that changes something on behalf of a user takes the `AuthContext` and writes its audit event in the same transaction (`UsersService.disable` is the example), as in the previous section.

## Governance: the matrix, masking and the rule for AI

`apps/api/src/modules/governance/` follows the layers. The controllers (`matrix`, `policy`) validate and call a service; the services (`MatrixService`, `PolicyService`) write the change and its audit event in one transaction; `RolePermissionRepository` and `DataScopeRepository` are the only code that touches the tables; `domain/` holds the rules as plain functions with their own tests.

| Pattern              | Where                                              | Why                                                                                             | Story |
| -------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ----- |
| Domain rules, no I/O | `governance/domain/matrix-rules.ts`, `masking.ts`  | The locked cells, the copy plan and masking are tested without a database or HTTP               | F-1   |
| Policy as a function | `domain/ai-destination-policy.ts`                  | One place answers what data may go to which provider; the gateway calls it, the owner widens it | F-1   |
| Mask on the server   | `domain/masking.ts`, `PolicyService.maskingSample` | A hidden value is null in the response, so it cannot be read from the page                      | F-1   |
| Shared contract      | `packages/shared/src/governance`                   | The web app and the API read one set of schemas; the owner's policy returns `PolicyDecision`    | F-1   |
| Chain of rules       | `domain/authorisation-policy.ts`, `policies.ts`    | One class per rule, and the first refusal wins with its reason, so a rule is tested alone       | F-3   |
| Policy behind a port | `GovernancePermissionPolicy`, `PermissionPolicy`   | The guard asks area 4's rules and no controller changes; the area calls `enforce` for the rest  | F-3   |
| Rule in the table    | `ApprovalUserSetup` CHECKs in its migration        | A row from any other route cannot break the rules `ApprovalSetupService.save` checks            | F-3   |
| Duties as data       | `SEGREGATED_DUTIES` in `segregation-of-duties.ts`  | The pairs kept apart are one table, so Spectra's answer changes a row, not the rule             | F-4   |
| Unprintable value    | `domain/bank-details.ts`                           | Full numbers sit in private fields and every way of printing them is redacted                   | F-5   |
| Narrow interface     | `BankDetailHoldService`                            | Areas 1 and 2 get a few calls; verifying and clearing stay area 4's own routes                  | F-5   |

## Monitoring: telemetry, errors and the clickstream

`apps/api/src/telemetry/` holds the wiring (OpenTelemetry, prom-client, Sentry) and `apps/api/src/modules/monitoring` and `analytics` hold the routes. Everything that leaves the process is off unless its setting is present.

| Pattern                   | Where                                                         | Why                                                                                                                                                        | Story |
| ------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| Off unless configured     | `telemetry.ts`, `sentry.ts`, `lib/monitoring/sentry.ts`       | No endpoint or DSN means no export, no client and no network call; a test proves it                                                                        | G-1   |
| Scrub twice               | `scrubSentryEvent`, `scrubBrowserEvent`                       | The SDK is told not to collect personal data, and `beforeSend` removes it again                                                                            | G-1   |
| Route pattern, not URL    | `routePatternOf`, `routePattern`, `routePatternSchema`        | Metrics, spans and clickstream events carry `/orders/:id`, never an id or a query string                                                                   | G-1   |
| Consent first             | `AnalyticsTracker`                                            | Nothing is queued before a yes, and Do Not Track or Global Privacy Control wins over it                                                                    | G-1   |
| Strict schema             | `clickstreamBatchSchema`                                      | A field nobody planned, such as a user id, is refused rather than dropped                                                                                  | G-1   |
| Token-guarded scrape      | `MetricsController`                                           | `/metrics` answers only to a bearer token and does not exist without one (ADR 0028)                                                                        | G-1   |
| Pattern                   | Where                                                         | Why                                                                                                                                                        | Story |
| -----------------------   | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------                                                        | ----- |
| Domain rules, no I/O      | `governance/domain/matrix-rules.ts`, `masking.ts`             | The locked cells, the copy plan and masking are tested without a database or HTTP                                                                          | F-1   |
| Policy as a function      | `domain/ai-destination-policy.ts`                             | One place answers what data may go to which provider; the gateway calls it, the owner widens it                                                            | F-1   |
| Mask on the server        | `domain/masking.ts`, `PolicyService.maskingSample`            | A hidden value is null in the response, so it cannot be read from the page                                                                                 | F-1   |
| Shared contract           | `packages/shared/src/governance`                              | The web app and the API read one set of schemas; the owner's policy returns `PolicyDecision`                                                               | F-1   |
| Read-only viewer          | `apps/api/src/modules/audit`                                  | A controller with only `GET` routes over P-9's repository, so nothing can write an event through it                                                        | F-2   |
| Validated filters         | `auditEventQuerySchema` in `packages/shared/src/audit-viewer` | One zod schema validates the list's filters for the API and types them for the web app                                                                     | F-2   |
| Feed a common component   | `EntityOperationLog`, `toOperationRows`                       | One hook and one mapper turn the audit list into P-12's `OperationLog`, so any page can add it                                                             | F-2   |
| Registry                  | `lib/actions/registry.ts`                                     | A feature declares an action in one call; the palette lists those the session may run                                                                      | P-40  |
| Observer (store)          | `toast.ts`, `primaryAction.ts`                                | Any code reports a result or declares a page's main action; the shell's `Toaster` and the N key react                                                      | P-40  |
| Declarative route handle  | `lib/records.ts`, `handle.record` on record routes            | A route says in one line that it is a record; the tab strip, the crumbs and `RecordLink` all read it                                                       | P-43  |
| Display list              | `Canvas` in `packages/synthetic-documents`                    | A layout records what to draw once, and a text writer and a scan writer each turn it into a PDF; a field's box comes from the same measurement as its text | P-52  |
| Strategy                  | `layouts/` in `packages/synthetic-documents`                  | Four PO layouts and Spectra's house style place the same built fields; the customer number picks one, and a test checks that each places every field       | P-52  |
| Scorer with a gate        | `apps/api/eval/accuracy-scorer.ts`, `accuracy-report.ts`      | One pure class says what is right and one gate says what fails a run, so a test, promptfoo and the run against the app share a single rule                 | E-2   |
| Adapter                   | `eval/mock-classifier.ts` (`MockClassifier`)                  | The app's own reader and title rules run offline on a PDF's bytes; a test sets it beside the app's script on 70 files                                      | #621  |
| Scorer with a gate        | `eval/type-scorer.ts` (`TypeScorer`), `type-gate.ts`          | The type figure's own scorer and gate, beside the fields' (no shared interface); the true type is the catalogue's, never the result's                      | #621  |
| Catalogue with a prefix   | `eval/type-catalogue.ts` (`loadTypeCases`)                    | The 70 type cases have their own loader and ids start `types/`, so the field gate's 46 cases cannot move                                                   | #621  |
| Scorer with a gate        | `eval/typed-fields-gate.ts`, `silent-pass.ts`                 | One gate for the three types. `AccuracyGate` and `TypeGate` keep their own copy of its checks, on purpose, so their text stays pinned                      | #632  |
| Strategy by profile       | `eval/field-profile.ts` (`profileOf`)                         | The scorer takes a type's keys, lines and match-critical keys as a profile, with the PO's as the default, so a PO scores as before                         | #632  |
| Catalogue with a prefix   | `eval/typed-fields-catalogue.ts`                              | The 24 typed-field cases have their own loader and ids start `typed-fields/`; the PO and type figures cannot see them                                      | #632  |
| Overlay over a read model | `workflows/mock/mock-decision-overlay.ts`                     | A mock keeps what people did in memory, so a task leaves and Undo works, until the state machine replaces it                                               | P-33  |
| Lookup table              | `checks/domain/mock-sales-flow.ts`                            | One named table maps the sample states onto the nine sales steps, so the steps add up to the open orders                                                   | P-33  |
| Memento (draft store)     | `lib/draft-store.ts`, `components/form/useDraft.ts`           | A form's unsaved state is saved and restored outside it, keyed by viewer and record, versioned and aged, with masked fields left out                       | P-46  |
| Adapter (server errors)   | `components/form/serverErrors.ts`                             | One function turns the API's error envelope into field errors and a form-level error, so no form reads `details` itself                                    | P-46  |
| Declarative columns       | `LineColumn[]` in `components/lines-grid/types.ts`            | A screen lists the columns it wants and the grid draws, widens and reads them, so an order and an SPR share one grid                                       | P-48  |
| Derived value             | `lineMath.ts`, `useLineTotals.ts`                             | A line's amount and the totals are worked out from the strings on every change, so nothing is stored that could disagree or leak a masked price            | P-48  |
| Event delegation          | `useGridKeys.ts`, `gridNav.ts`                                | One key handler finds the line and cell from data attributes, so 200 lines carry no handlers or refs of their own                                          | P-48  |

## The entry chunk: what the shell may import

The first screen (the sign-in page or a role's home page) waits for the entry chunk, which `pnpm budget` holds at 250 KB gzip or less. Since #818 it is two files, the packages and our own code, 232 KB together ([ADR 0137](../adr/0137-the-first-load-comes-in-two-files.md)). The rule that keeps it there, checked by the `orderpilot-web/entry-chunk` lint rule in `apps/web/eslint.config.js`:

- **The shell, the router, the stores, `lib/api` and each feature's `index.ts` and `routes.tsx` import only what the first paint shows.** A page, a dialog or anything opened by a click is a lazy chunk.
- **No barrel.** Import `@/components/common/skeletons`, never `@/components/common`, which brings every common component. Home's folder keeps to this as well: with the barrel it needed 55 KB more, and the test in `app/pageWords.test.ts` finds it in the parts that Home takes from other folders too.
- **No generated client.** The entry calls `apiClient`; a hook from `@/lib/api/generated` brings a whole area's endpoints.
- **Overlays through the facades.** A menu, popover or sheet in the shell comes from `@/app/shell/overlays/*`, never from `@/components/ui/*` ([ADR 0035](../adr/0035-the-shell-loads-its-overlays-after-the-first-paint.md)). A dialog, the palette or a tooltip is lazy-loaded where it is used.
- **pdf.js is a lazy chunk.** `pdfjs-dist` is a restricted import of the lint rule (types only are allowed), its one importing file (`upload/pdf/pdfjs.ts`) is reached through `deferredModule`, the `orderpilot-web/upload-pdfjs` lint rule refuses a value import of that file or of `pdfjs-dist` from the rest of the upload folder, and `pnpm budget` fails when an initial file holds `GlobalWorkerOptions.workerSrc` or when `dist` holds an `.mjs` file ([ADR 0077](../adr/0077-the-browser-draws-the-pdf.md)).
- **Two files, cut by who changes them.** `codeSplitting.groups` in `vite.config.ts` puts the packages into one file and our own code with the icons into the other. `pnpm budget` fails above six files, when a file holds both kinds, and when the build left no report to look into. A package that the entry newly imports, or a part of one that nothing used before, gives both files a new name, and every browser fetches them again.
- **Look before you add.** `pnpm budget` prints the five largest modules in the entry and the five largest of our own code. If your story grows the entry, the pull request says by how much and why.

| Pattern                         | Where                                                                                         | Why                                                                                                                                                                                                 | Story |
| ------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| Module loaded on demand         | `deferredModule`, `useDeferredModule` in `lib/deferred`; pdf.js: `pdf/pdfjsModule.ts`         | A module is fetched once, a failed fetch is tried again on the next click, and components re-render when it arrives                                                                                 | P-78  |
| Facade with a stand-in trigger  | `app/shell/overlays/`                                                                         | The shell keeps shadcn's names and props; until Radix arrives the trigger is a plain button that looks the same and opens it                                                                        | P-78  |
| Prefetch on idle                | `whenIdle`, `DeferredRoot`, `AppShell`                                                        | The menus, the palette and the session dialog arrive after the first paint, so a click or Control K never waits                                                                                     | P-78  |
| Build report                    | `apps/web/bundle-report.ts`, `pnpm budget`                                                    | The build records each chunk's modules, so the budget names what fills the entry instead of a bare total                                                                                            | P-78  |
| Cut by who changes it           | `codeSplitting.groups` in `apps/web/vite.config.ts`                                           | A change of our code seldom touches the packages, so a browser that comes back after a release fetches ours alone. Two large files also pack better than 54 small ones                              | #818  |
| Declaration over drawing        | `components/list-page/ListPage.tsx`, `types.ts`                                               | A list declares its columns, filters and actions; the template draws the bars, checks the role's permissions and keeps every state, so no list builds its own toolbar                               | P-44  |
| Registry (one place to extend)  | `components/list-page/rowMenuItems.ts`, `RowMenu.tsx`                                         | A feature registers an item once and every list's row menu shows it between Edit and Copy: My work's three actions (P-57) need no change to any list                                                | P-45  |
| Resolver on a guard             | `apps/api/src/auth/decorators.ts` (`RequirePermissionOf`), `auth/guards/permissions.guard.ts` | A route whose permission depends on what it is asked about (a record's log) names it from its params; the guard asks area 4's policy and audits a refusal, and a request that names none is refused | P-45  |
| Stream, not hold                | `components/list-page/printDocument.ts`, `useUrlQuery.ts` (`rowPages`)                        | A print writes each page of rows into its own frame as it arrives, so the app never holds a long list in its page                                                                                   | P-45  |
| Named variant (status family)   | `components/common/StatusChip.tsx`                                                            | A status is drawn by one of five families with one colour and one icon each; the screen supplies the word, so no status code is listed in the web app                                               | P-44  |
| Declaration over drawing (form) | `components/document-form/DocumentForm.tsx`, `types.ts`                                       | A document declares its header, lines, status, actions and tabs; the template draws the page and checks each action's permission, so four CRUD screens share one bar                                | P-47  |
| Registry (shared form actions)  | `components/document-form/registry.ts`, `ExtraActions.tsx`                                    | One registration puts an action in every document form's More menu, as `registerRowMenuItem` does for row menus; P-57 uses both                                                                     | P-47  |
| One number draws the part       | `components/kit/day-night-switch/` (`dayNightSwitch.css`, `knobDrag.ts`)                      | The style works out every colour and place of the theme switch from `--dn-day`, which `aria-checked` or a drag sets. The rules of a drag stand in a class that knows no screen                      | #689  |

## Area 2's state machine (C-2)

| Pattern                | Where                                                           | Why                                                                                                                                    | Story |
| ---------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| State machine, as data | `workflows/domain/order-state-machine.ts`                       | One table says what can follow what and who may do it, so the routes, the jobs and the screens cannot disagree about an order's status | C-2   |
| Rule for every status  | `goodsLeftOf` in `workflows/domain/order-state-machine.ts`      | A table says what is left to do with an order's goods at a status, so a new status does not compile before somebody has decided it     | #738  |
| Rule for every move    | `STEPS_OF_MOVE` in `workflows/domain/finishing-moves.ts`        | A table says which step a move finishes or opens again, so a new kind of move does not compile before somebody has decided it          | #803  |
| Small shared module    | `workflows/order-status.module.ts`                              | Master data asks where an order stands, and area 2's module imports master data. A module that imports neither keeps out a cycle       | #773  |
| Optimistic lock        | `workflows/order-workflow.repository.ts`                        | A save counts only if nobody moved the order since it was read, so two decisions at one moment cannot both win                         | C-2   |
| Idempotency key        | `workflows/command-replay.service.ts`                           | A command sent twice with one key runs once, and the repeat gets the first answer instead of an error                                  | C-2   |
| Adapter over a port    | `workflow-order-status-reader.ts`, `workflow-check-reporter.ts` | Area 3's ports are answered from the machine, and area 3 stays free of any status logic                                                | C-2   |

## Orders: one directory over two sources (P-36)

| Pattern                 | Where                                                                               | Why                                                                                                                                                 | Story |
| ----------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| Port and composite      | `orders/domain/order-directory.ts`, `orders/directory/composite-order-directory.ts` | Whatever needs an order's facts asks one `OrderDirectory`, which answers for the samples and the stored rows alike, so a new order shows everywhere | P-36  |
| Repository              | `orders/sales-order.repository.ts`                                                  | The only place Prisma is called for orders; it refuses to read past a hard bound instead of cutting the list silently                               | P-36  |
| Domain classes          | `orders/domain/sales-order.ts`, `orders/domain/shortage-calculator.ts`              | The rules for an order's entry and for what it is short of, with no HTTP and no Prisma, so they are tested on their own                             | P-36  |
| Pure filter, sort, mask | `orders/domain/order-filter.ts`, `order-sorter.ts`, `order-masking.ts`              | Functions rather than static-only classes, which the lint rule refuses; a masked sort falls back to the default so no ranking leaks                 | P-36  |
| Parity test             | `master-data/master-data.parity.test.ts`                                            | Master data now reads orders through the directory, and a test proves all 120 samples map to exactly what the mock of Business Central reported     | P-36  |
| Lookup by number        | `master-data/customer-lookup.ts`                                                    | Orders ask master data for a stored order's customer name by its number, never by name, and only for the rows on the page                           | P-36  |

## Orders: drafts and the duplicate rule (P-49)

| Pattern                   | Where                                                                               | Why                                                                                                                                                                                                                         |
| ------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The index decides         | `prisma/migrations/20261109090000_order_drafts`, `orders/sales-order.repository.ts` | One live order per customer and PO number is a partial unique index, so two parallel saves cannot both win. The service checks first only to answer early and kindly, and the index is the authority when two requests race |
| Re-read after the refusal | `orders/orders-write.service.ts`                                                    | Postgres aborts a transaction on a unique violation, so the service names the existing order in a new read after the rollback, never inside it                                                                              |
| Guarded update            | `orders/sales-order.repository.ts` (`update`, `markVoid`)                           | The write names the order, its version and the draft state in one `updateMany`, as the workflow repository does, and a count of 0 is a refusal                                                                              |
| Domain rules on the draft | `orders/domain/sales-order.ts`, `draft-lines.ts`, `po-number.ts`, `order-errors.ts` | A draft can be edited or voided and nothing else can; the lines, the prices a role may set and the PO number are rules that run without HTTP or Prisma                                                                      |
| Lookup by number          | `master-data/item-lookup.ts`                                                        | Orders ask master data for items by Business Central number, as they do for customers, and never match on a name                                                                                                            |
| One formula for stock     | `master-data/master-data.service.ts` (`availableStock`)                             | The figure beside an order line is built from the same `StockPosition` as the item page, so the two cannot disagree                                                                                                         |
| A leaf that polls         | `apps/web/src/features/orders/LineAvailability.tsx`                                 | It draws nothing and writes only changed figures into the form without marking it changed, so a refresh never re-renders the lines being typed in                                                                           |
| Consumer-declared port    | `orders/domain/order-handoff.ts`, `orders/mock/logging-order-handoff.ts`            | Area 1 declares the call it needs from area 2 and binds a stand-in that logs and changes nothing; area 2 swaps its class in with one line, and `order-handoff.contract.ts` is the test it runs                              |

## The shell: the panel, the page change and the theme (P-107)

| Pattern                        | Where                                                  | Why                                                                                                                                                              |
| ------------------------------ | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A menu built from a menu       | `apps/web/src/app/shell/panelMenu.ts`                  | The panel's four groups are made from the role's own menu, and Orders and the order tracker become one row, so the panel never offers what a role cannot open    |
| A page change keyed by path    | `app/shell/PageRegion.tsx`, `app/shell/pageKey.ts`     | The page region runs its view transition only when the pathname changes, so a filter, a tab or a sort in the query string and an open panel leave the page still |
| A transition that stands aside | `lib/themeSwitch.ts`, `app/shell/useThemeSwitching.ts` | A theme change owns the view transition for its length, and a page change inside it swaps at once, so neither ends the other early                               |
| One skin for many controls     | `components/ui/controlSkin.ts`                         | Input, Textarea and SelectTrigger take one rest, hover, focus, read-only, disabled and invalid look from one constant                                            |

## Orders: an order's panel and the Filters panel (#726)

The decision is recorded in [ADR 0116](../adr/0116-an-orders-side-panel-leads-with-its-problem-and-the-list-keeps-one-filters-button.md). The paths are under `apps/web/src`, and those that start with `order` are in `features/directions/screens`.

| Pattern                        | Where                                                               | Why                                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One frame for a side panel     | `components/common/SideSheet.tsx`                                   | The gap, the corners, the way in and out and the keyboard's place are in one part, so an order's panel and the Filters panel cannot drift apart                           |
| A rule without a screen        | `orders/peek/peekLead.ts`                                           | What the panel says first is worked out from the row by one function with no React in it, so every state of an order is a unit test and the panel only draws the answer   |
| The last value while it leaves | `orders/peek/OrderPeek.tsx`, `components/common/useLeavingChips.ts` | The panel and a pill keep what they last said until they are gone, so nothing turns empty while a person watches it leave                                                 |
| One reader of the record       | `order/recordPosition.ts`                                           | Which of the nine steps an order entered here is at is read from the workflow's record in one place, and a step the page does not know gives no answer instead of a guess |

## The pages of customers, vendors and items (#727)

The decision is recorded in [ADR 0117](../adr/0117-a-record-page-leads-with-what-needs-a-look-in-three-layers.md).

| Pattern                             | Where                                                                        | Why                                                                                                                       |
| ----------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| A rule without a screen             | `features/master-data/customerLead.ts`, `vendorLead.ts`, `itemLead.ts` (web) | What a record's page says first is worked out by a function with no React in it, so every case of it is a unit test       |
| One judge of lateness               | `checks/domain/mock-samples.ts`, `master-data/domain/lateness.ts` (API)      | An order's lateness comes from the tracker's functions and a delivery's from one of its own, so two pages cannot disagree |
| An order until somebody chooses one | `components/common/data-table/useUrlQuery.ts` (`apiParams`)                  | A list asks for its own order only while the address has no sort, so the viewer's choice always wins                      |

## Every dropdown is ours (#728)

The decision is recorded in [ADR 0118](../adr/0118-every-dropdown-is-one-of-our-own-two-menus.md). The paths are under `apps/web`.

| Pattern                           | Where                                            | Why                                                                                                                                                                 |
| --------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One skin for every menu           | `src/components/ui/menuSkin.ts`                  | The card, the gap it keeps to the window's edge and the height of a row stand in one file, so a dropdown, a menu of actions and a list to search cannot drift apart |
| A name for the empty value        | `src/components/common/SelectMenu.tsx` (`EMPTY`) | Radix reads an empty value as no choice at all, so "All brands" goes in under a name that no option has and comes out as the empty value again                      |
| The widest choice sizes the field | `src/components/common/select-menu.css`          | All the choices stand unseen in the place of the chosen one, so what is beside a field stays where it is when another choice is made                                |
| The page knows what was used last | `src/lib/pointing.ts`                            | To a browser, a focus that a script moves after a press can look like the keyboard's. A mark on the page says that a pointer was used last, and no line is drawn    |
| A rule where the code is typed    | `eslint.config.js` (`noNativeDropdown`)          | The browser's dropdown is refused in the editor, with the name of the part to use instead                                                                           |

## Spark's orb: one GPU program for the page (#326)

The decision is recorded in [ADR 0057](../adr/0057-sparks-orb-is-prepared-once-and-ahead.md).

| Pattern                               | Where                                                   | Why                                                                                                                                                        |
| ------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One promise per page                  | `features/directions/spark/orb/orbGpu.ts`               | The device and the compiled program are made once, whoever asks first, so closing and opening Spark costs nothing and the compile never repeats            |
| Borrow, never own                     | `LiquidOrb.ts`, `useLiquidOrb.ts`                       | An orb frees only its canvas context, buffer and bind group, so several orbs share one device and one going away cannot stop another                       |
| A placeholder that hands over         | `SparkOrb.tsx`, `spark.css`                             | The CSS orb is there from the first render and the drawn orb fades in over it on its first frame, so there is never an empty square                        |
| Observer of loss                      | `orbGpu.ts` (`onOrbGpuLoss`)                            | A lost device is forgotten and every orb that borrowed it is told once, so each falls back to WebGL and the page does not try WebGPU again                 |
| A trigger that stays out of the entry | `spark/orb/prepareAhead.ts`, `app/shell/sparkPanel.tsx` | The entry bundle holds only the scheduling; the GPU module and its shader are fetched at an idle moment, and never in a hidden tab or under reduced motion |

## Where Spark's panel stands (#728)

The decision is recorded in [ADR 0119](../adr/0119-sparks-panel-stands-under-the-top-bar-and-its-place-is-measured.md). The paths are under `apps/web/src`.

| Pattern                        | Where                                                     | Why                                                                                                                                                                                  |
| ------------------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A place that is measured       | `features/directions/spark/usePanelPlace.ts`, `spark.css` | The shell's own boxes say where the panel may stand, so a bar that is taller on a touch screen, a strip that comes and goes and a card at the foot need no number written down twice |
| One spring for both panels     | `components/kit/spring.ts` (`tokenSpring`)                | CSS cannot work a spring out, so the panel of an order and Spark's take its curve and its time from the same tokens                                                                  |
| Words for a screen reader only | `components/kit/PromptBar.tsx` (`wordsHidden`)            | The field keeps its name and its help where its hint already says the name on the screen                                                                                             |
| A hint that a press puts away  | `components/common/useHoverTip.ts`, `lib/pointing.ts`     | It says what a button does before it is pressed. The mark of the pointer tells the focus that a press gives a button from the focus that the keys give it                            |
| A highlight on its way         | `components/ui/glide.ts`, `components/ui/useGlide.ts`     | The picked entry draws it with its own `::before`, so it ends where that entry stands whatever the page does meanwhile, and at rest there is nothing to keep in step                 |
| One button for all work        | `components/common/ProgressButton.tsx`, `useProgress.ts`  | A page says only that it works, and whether that failed. The button alone decides how it looks and what a screen reader hears, so no page needs a look or words of its own           |
| Wait for the page              | `lib/onThePage.ts`                                        | React Query puts an answer on the page a moment after the request has ended. A note kept in another component is cleared only then, so the old state does not show in between        |
| Work that outlives its page    | `components/common/longWork.ts`, `workStatus.ts`          | An export belongs to whoever started it, not to a page. Its card is kept in a small store, so it stands on the next page too, and it goes when that person signs out                 |
| One shape for two senders      | `lib/api/send-with-progress.ts`, `client.ts`              | Only an XMLHttpRequest says how much of a file has left. It is put behind the shape of fetch, and the client takes it for one call, so errors and sessions are handled in one place  |
| What a wait is, worked out     | `features/directions/screens/upload/readingWait.ts`       | Two functions without a page turn a file on its way, or the server's own steps, into one shape. The card draws only that shape, so its bar never says more than is known             |
| The keyboard keeps its place   | `lib/useKeepFocus.ts`                                     | A button that goes with its step would leave the keyboard at the top of the page. Its card notes where the focus is, and its title takes it once that button has left the page       |
| A ref that sees a block go     | `components/ui/placeholderRef.ts`, `melt.ts`              | React calls the clean-up of a ref while its element is still in the page. So the first block that goes notes where all of them stood, and no page needs code of its own to fade      |
| What waits for its place       | `styles/motion.css` (`.dx-late`)                          | CSS itself sees whether anything before a part still holds a grey block. A part needs one class; only the foot of a table, which decides for itself, is told by its code             |
| A wait that ends once          | `lib/useFirstWait.ts`                                     | A question that failed with no answer yet counts as pending when it is asked again. A page that was seen must not go back to its blocks then, so the end of its first wait is noted  |
| A page's words, from its code  | `app/pageWords.test.ts`                                   | A word file that a part asks for late takes the whole page away. The test follows the imports of each page, gathers its word files and names those that the page does not ask for    |
| A press judged by its own time | `components/common/useHold.ts`, `HoldButton.tsx`          | One rule for a mouse, a finger and a key. It times a press by the times that the events carry themselves, so a page that was busy meanwhile never takes a tap for a hold             |
| One size for all that it says  | `components/common/hold-button.css`                       | The words a button changes between lie in one place, and only one of them is seen. The widest decides its width, so nothing beside it moves                                          |

## The AI gateway (P-17)

The decision is recorded in [ADR 0059](../adr/0059-the-ai-gateway-and-the-person-in-the-loop.md). Everything is under `apps/api/src/modules/ai/`.

| Pattern                        | Where                                                                           | Why                                                                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gateway (facade)               | `llm-gateway.ts`                                                                | The one way a feature reaches a model, so the destination check, the fence, the tool loop, the answer check and the usage record cannot be left out by one caller    |
| Abstract class as a port       | `domain/llm-provider.ts`                                                        | One model request in plain data, with no zod or SDK type across it, so the mock and a real provider are interchangeable and a change of SDK touches the adapters     |
| Adapter                        | `providers/openai-compatible-llm-provider.ts`, `bedrock-llm-provider.ts`        | Each turns the port's request into an SDK call and the answer back into plain data. Gemini and Groq are presets of the first, and Bedrock loads its package on use   |
| Adapter over the SDK           | `providers/ai-sdk-translator.ts`                                                | The only file that meets the Vercel AI SDK: its retries are off and no tool has an `execute`, so the gateway, not the SDK, decides what runs and what is tried again |
| Factory                        | `providers/provider-factory.ts`                                                 | Chooses the provider once at start-up from `AI_PROVIDER`, and an incomplete setting stops the API instead of quietly answering from the mock                         |
| Test double as the default     | `providers/mock-llm-provider.ts`, `mock-scripts.ts`                             | The mock plays a script a feature registers, is deterministic and offline, and fails loudly for a feature with no script, so a screen never invents an answer        |
| Port to another area           | `ai-destination.policy.ts`                                                      | The gateway asks area 4's policy whether this data may go to this kind of provider and adds nothing to the answer, so the rules stay theirs                          |
| Scope of one call              | `ai-call-scope.ts`, `domain/ai-call-meter.ts`                                   | One scope per call holds its meter and clock and writes its one usage record at most once, whichever path ends it, a stream that is stopped early included           |
| Guard                          | `domain/prompt-guard.ts`, `domain/output-guard.ts`                              | Documents go in a block fenced by a fresh nonce and are told to be data; an answer is text until zod has parsed it, and its extra keys are dropped                   |
| Bounded loop                   | `domain/tool-loop.ts`, `domain/read-only-tool.ts`                               | A model may only name a read-only tool given to this call, its arguments are parsed by zod, it runs as the person asking, and the rounds are capped                  |
| Policy asked as the person     | `ai-tool-permission.asker.ts`                                                   | A tool a model requested is not a route, so no guard covers it: the same permission policy is asked about the person the call runs for                               |
| Retry, random source passed in | `domain/retry-policy.ts`, `domain/provider-requests.ts`                         | Only a failure that may pass is tried again, after a wait the random source of a test can fix, and a timeout is not tried again                                      |
| Estimate from configuration    | `domain/ai-pricing.ts`                                                          | Cost is tokens times the prices in settings, in whole 1/10,000 USD, with no price table in code that could go stale                                                  |
| Recorder that never throws     | `ai-usage.tracker.ts`, `ai-usage-record.repository.ts`, `ai-refusal.auditor.ts` | A call that worked does not fail because a cost row could not be saved, and a refusal is audited on its own, outside any business transaction                        |
| An import allow-list as test   | `ai-imports.test.ts`                                                            | The module may reach only the files it lists, and only `providers/` may import the SDK, so a new reach fails until a person decides it is read-only                  |

## Spark's server side: a run and a tool factory (P-95)

The decision is recorded in [ADR 0060](../adr/0060-spark-and-its-read-only-tools.md). Everything is under `apps/api/src/modules/spark/`.

| Pattern                | Where                                           | Why                                                                                                                                                                                                   |
| ---------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Run collector          | `spark-run.ts`                                  | One object for one question gathers what its tools looked at and what the gateway says each tool call did, so the answer's sources and steps are built by the server and never from the model's words |
| Tool factory           | `spark-toolset.ts`, `tools/*.tool.ts`           | Each question gets tools made for it and bound to its own run, so what one person's question read cannot land in another's answer, and a tool has no way to write: `defineReadOnlyTool` has none      |
| Projection by naming   | `tools/spark-tool-results.ts`                   | A tool's result lists the fields it keeps one by one and never spreads a service's row, so a field added to a service later reaches a model only when a reviewer sees it added                        |
| Two transactions       | `spark.service.ts`                              | The gateway refuses to run inside a transaction, so the question and the answer are stored apart. A question with no answer after it is the pending state, held by a unique key                       |
| Server-built history   | `domain/spark-history.ts`                       | An earlier answer goes back to the model only as a sentence the server writes, so text that came out of a record cannot return as the assistant's own voice                                           |
| Fails closed           | `domain/spark-origin.ts`                        | Inside Spark only the exact word `synthetic` is synthetic, so a setting nobody can read counts as real data and the destination check refuses (the config reads an unset line as synthetic)           |
| Script from the result | `spark.mock-script.ts`, `spark-mock-answers.ts` | The offline mock reads the last user message and the tool result through its own zod schema and builds its sentence from it, so no figure is written in the script                                    |
| An import allow-list   | `spark-imports.test.ts`                         | The module may reach only the files it lists, and the orders module exports its reader and never its writer                                                                                           |

## Spark's answers on the web: a small AST, then a text-only renderer (#585)

The decision is recorded in [ADR 0091](../adr/0091-spark-answers-draw-a-built-in-markdown-subset.md). Everything is under `apps/web/src/features/directions/spark/`.

| Pattern                    | Where                                                      | Why                                                                                                                                             |
| -------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Small AST, then a renderer | `sparkMarkdown.ts`, `SparkRichText.tsx`, `SparkInline.tsx` | The text is read into plain data first and drawn as React text nodes, so no string can become markup, and the writing in cuts data and not text |
| Vouched links              | `sparkInlineLinks.ts`, `sparkWords.ts`                     | A link is made only from a source the server recorded, so a model cannot point a person anywhere                                                |
| Context for a side effect  | `sparkNavigation.ts`, `SparkLink.tsx`                      | The panel learns that a link was followed without the thread, the turn and the answer passing a callback down                                   |

## Seven roles: a parallel change (#335)

The decision is recorded in [ADR 0058](../adr/0058-seven-roles-six-teams-and-an-administrator.md).

| Pattern                                     | Where                                                           | Why                                                                                                                                                                                                   |
| ------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parallel change (expand, migrate, contract) | `packages/shared/src/roles.ts`, and the seven steps of ADR 0058 | The retired values get a wider stored type first, references move off them while they still work, and only then does the role list shrink, so `main` stays green at every step                        |
| Read wide, write narrow                     | `packages/shared/src/audit.ts`, `apps/api/src/audit/`           | An event read back may name a retired role for ever, because its hash covers the role. A new event names a current one, so once the list shrinks the type checker refuses a write with a retired role |
| Marker for the audit trail                  | `MigrationMarker`, `migration-marker.auditor.ts`                | A migration cannot write an audit event, so it leaves a marker. `db:markers` writes the event after the migration, with no seed, and stamps it in one transaction; the seed's last step does too      |

## Two-step sign-in (#380)

The decision is recorded in [ADR 0068](../adr/0068-two-step-sign-in-with-an-authenticator-app.md).

| Pattern                                | Where                                                          | Why                                                                                                                                              |
| -------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Clock as a port                        | `apps/api/src/common/clock.ts`                                 | Every rule takes the moment as an argument, and a test passes one fixed moment, so no test sleeps and none depends on the hour it runs           |
| Sealed value with bound context        | `apps/api/src/two-step/domain/secret-box.ts`                   | The secret is sealed with the person's id as associated data, so a ciphertext copied to another person's row cannot be opened                    |
| Outcome returned, thrown after save    | `apps/api/src/auth/two-step-sign-in.service.ts`                | A wrong code must be counted and audited even though the call fails, so the service returns the outcome, commits, and only then throws the error |
| Row lock to serialise a counter        | `apps/api/src/two-step/two-step.repository.ts`                 | Two codes at once for one person queue on the person's own row, so a code cannot be used twice and the tries cannot be counted short             |
| Challenge, then verify, with a channel | `apps/api/src/two-step/two-step-challenge.repository.ts`       | A sign-in that needs a second step is a stored challenge with a channel column, so another channel can join without changing the flow            |
| Controlled field, parent owns timers   | `components/kit/code-field/`, `app/two-step/useCodeAttempt.ts` | The field draws the state it is given and times nothing. The hook holds the three waits, so they hold under reduced motion and in jsdom          |

## Profile pictures (#381)

The decision is recorded in [ADR 0069](../adr/0069-profile-pictures-a-person-approves.md). The API is under `apps/api/src/modules/profile-pictures/`.

| Pattern                                                | Where                                                               | Why                                                                                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| A cleaner that rewrites from allowed parts             | `domain/jpeg-cleaner.ts`                                            | The stored file is built from the segments the walk checked, so metadata and trailing bytes cannot ride along. It repairs nothing |
| A bounded body reader                                  | `apps/api/src/common/read-bounded-body.ts`, `discard-rest.ts`       | The size limit holds for chunked and lying bodies, and the reader runs after the guards, so a refused caller costs nothing        |
| An owner-row lock for one person's state               | `profile-picture.repository.ts`                                     | Upload, withdraw and every decision take turns on one person, and two reviewers at once give one decision and one 409             |
| An ask-first method on a gateway                       | `LlmGateway.mayReceive` in `apps/api/src/modules/ai/llm-gateway.ts` | A feature learns whether the data rule allows a call without writing an audit row, and nothing is sent when it does not           |
| A deadline race around a call that cannot be cancelled | `apps/api/src/common/deadline.ts`                                   | A slow check never holds an upload for more than five seconds, and its late answer is thrown away                                 |
| Delete after commit, with a sweep                      | `picture-store.ts`                                                  | A rollback never destroys a live picture, and a failed delete is retried and audited                                              |
| A one-in-flight guard kept in Redis                    | `picture-upload-guard.ts`                                           | A second upload of one person is refused before any AI call or storage write, and a Redis outage lets the upload go on            |

## Document upload (#487)

The decision is recorded in [ADR 0075](../adr/0075-uploading-a-persons-own-pdf.md). The API is under `apps/api/src/modules/documents/`.

| Pattern                                                  | Where                                                           | Why                                                                                                                                                                       |
| -------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A table of allowed types, one sniffer each               | `domain/allowed-types.ts`, `domain/pdf-sniffer.ts`              | PNG, JPEG, XLSX and CSV become rows with a sniffer of their own, and the upload does not change. The sniffer looks at the bytes and never at the name or the claimed type |
| A whole-name match on a byte scan                        | `domain/pdf-sniffer.ts`                                         | `/JSON` is not `/JS`, and random bytes in a compressed image do not set it off. It is a first filter: the reader of the next step is the real check                       |
| One scope string for three rules                         | `domain/document-scope.ts`                                      | The duplicate check, the upload limits and who may read a document cannot disagree, and two demo visitors of one account never share a scope                              |
| A partial unique index over the unfinished statuses      | `migrations/20261210090000_documents`, `document.repository.ts` | Two uploads of one file at the same moment cannot both be stored: the loser deletes its object and returns the winner's row                                               |
| Object first, row second, delete on any path with no row | `document-upload.service.ts`, `document-store.ts`               | A refused or failed upload leaves no object behind, and a row never points at nothing                                                                                     |
| Per-call options on the API client                       | `apps/web/src/lib/api/client.ts`                                | A call may name its headers and its timeout, and can never replace the content type, the CSRF header or the request id                                                    |

## Reading a stored PDF (#488)

The decision is recorded in [ADR 0076](../adr/0076-reading-the-text-of-a-stored-pdf.md). The API is under `apps/api/src/modules/documents/`.

| Pattern                                                                                  | Where                                                                           | Why                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A child process for untrusted parsing, one at a time, killed at a deadline               | `reader/pdf-reader-process.ts`, `reader/pdf-reader-child.mjs`                   | A stream that inflates to gigabytes is outside the V8 heap, which a thread limit does not bound. A dead child costs one read. Its one message is checked with a schema, and anything else kills it    |
| A plain .mjs entry that the build copies                                                 | `apps/api/scripts/prepare.mjs` (`ensureReaderFiles`)                            | The child runs from its own file, which `tsc` does not emit. The same file runs under Vitest and in the image                                                                                         |
| Two layers for active content, their findings joined                                     | `reader/pdf-active-content.mjs`, `reader/pdf-structure.mjs`                     | pdf.js reports scripts and attachments and not Launch, SubmitForm or XFA, and the scan of the decompressed structure finds names pdf.js does not report. A test shows each find what the other cannot |
| A domain class that turns text items into rows and segments                              | `domain/text-layer-indexer.ts`                                                  | The layout rules are tested on their own, with no PDF and no process                                                                                                                                  |
| Flag and keep, never drop                                                                | `domain/hidden-text.ts`                                                         | A value nobody can see must never look certain, and a later step must tell "not there" from "there and hidden"                                                                                        |
| A conditional update takes a run, and the job id carries the run number                  | `document.repository.ts` (`claimRun`, `endRun`), `domain/document-lifecycle.ts` | BullMQ ignores an add whose id still exists, and a job of an older run or a second delivery finds the row has moved and does nothing                                                                  |
| A sweep for a job that was lost, a read that was lost and an object that was not deleted | `document-sweep.service.ts`                                                     | The job is added after the commit: a crash between the two, or during a read, would strand a row                                                                                                      |

## Drawing a stored PDF (#490)

The decision is recorded in [ADR 0077](../adr/0077-the-browser-draws-the-pdf.md). The API is under `apps/api/src/modules/documents/` and the page view is `apps/web/src/features/directions/screens/upload/pdf/`.

| Pattern                                                         | Where                                                     | Why                                                                                                                                                                           |
| --------------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checks in a fixed order, the cheapest and most closed first     | `document-file.service.ts`                                | The price rule runs before any read, so an unknown id gets the same 403 and says nothing about what exists; the scope, the state and the hash follow                          |
| A pure gate over every status                                   | `domain/document-file-gate.ts`                            | A table test places each status of `DOCUMENT_STATUSES`, so a new status is refused until someone decides it                                                                   |
| A binary answer on the one client's road                        | `apps/web/src/lib/api/client.ts` (`download`)             | A file's bytes get the refresh after a 401, the request id and the typed errors with a trace id, and a proxy's page or an oversized body never reaches pdf.js                 |
| One module imports the library, and the rest reach it on demand | `upload/pdf/pdfjs.ts`, `pdfjsModule.ts`                   | The options are one constant a test asserts whole, and two lint rules and the budget script keep pdf.js out of the first load                                                 |
| What is drawn is derived at render from what it was drawn for   | `upload/pdf/useDrawnPage.ts`, `usePdfDocument.ts`         | The document, page and width a drawing was made for are kept with it, so a page change or a new person hides the old page and its outlines in the same render                 |
| A stand-in for a library, steered by the test                   | `apps/web/src/test/fakePdfjs.ts`, `fakeResizeObserver.ts` | jsdom cannot run pdf.js or lay anything out: the page view is tested for what it asks of pdf.js, and a stand-in destroyed document shows a draw from a document that was gone |

## Uploading more kinds (#523)

The decision is recorded in [ADR 0082](../adr/0082-uploading-png-jpeg-xlsx-and-csv.md). The API is under `apps/api/src/modules/documents/`.

| Pattern                                         | Where                                                                | Why                                                                                                                                                          |
| ----------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| One table of kinds that both sides read         | `packages/shared/src/documents.ts` (`DOCUMENT_KINDS`)                | What the page offers and what the server takes cannot drift: the media type, the extensions and the default limit are written once                           |
| A sniffer for each kind, with one result type   | `domain/sniff-result.ts`, `domain/png-sniffer.ts`, `jpeg-sniffer.ts` | A refusal that belongs to the body cannot be returned from a sniffer, and each kind adds a class and a row, nothing else                                     |
| Judge a container before unpacking it           | `reader/zip-directory.mjs`, `domain/xlsx-sniffer.ts`                 | The central directory is read with every offset bounds-checked, and the caps on entries, sizes, ratio, names and macros are decided before any byte inflates |
| One parser for the check and the read           | `reader/csv-parse.mjs` (with its `.d.mts`)                           | The sniffer and the spreadsheet child agree on what a record is, because they are the same file, which the child can run from its own path                   |
| A second reader process of the same shape       | `reader/sheet-reader-process.ts`, `sheet-reader-child.mjs`           | A workbook that declares small and unpacks large costs one killed process, and the child re-checks each entry against the size the directory declared        |
| A grid position in the PDF's coordinates        | `domain/grid-layer.ts`                                               | A sheet is a page and a cell is a segment with a fractional box, so the next steps read a sheet and a PDF the same way, with no column or schema changed     |
| A name checked against the kind before the body | `domain/file-name.ts`, `documents.controller.ts`                     | A name that says another kind is refused as cheaply as a wrong content type, and a name with no extension still passes                                       |
| Limits for each kind, set in configuration      | `config/env.schema.ts`, `documents.controller.ts`                    | A CSV and a photo are not held to one size, and the body reader gets the limit of the kind it is about to read                                               |

## The extraction rules (#496)

The decision is recorded in [ADR 0078](../adr/0078-evidence-capped-confidence.md). Everything is under `apps/api/src/modules/documents/domain/extraction/`, with the vocabulary in `packages/shared/src/document-fields.ts`.

| Pattern                                                   | Where                                                   | Why                                                                                                                                                 |
| --------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| The model points, the server reads                        | `evidence-verifier.ts`                                  | The value comes from the page's own text at the cited pieces and the box from the server's segments, so neither is the model's invention            |
| A ceiling table: confidence is a minimum                  | `confidence-scorer.ts`                                  | Each check can only lower the reader's word, so a document cannot talk a score up, and nothing reaches 1.0                                          |
| A document-wide ceiling                                   | `po-extraction.ts`                                      | Hidden or instruction-like text anywhere caps every field, because the certainty words come from a model the document can steer                     |
| A check that cannot run is not a pass                     | `cross-checks.ts`, `po-extraction.ts`                   | A missing amount or a sum too large to hold caps what the check guards instead of leaving it certain                                                |
| Escape one for one, with an inverse parser                | `prompt-text.ts`, `po-prompt.ts`, `po-prompt-parser.ts` | Offsets stay true for the box, and a round trip proves no document text becomes a tag                                                               |
| One function builds the whole call                        | `po-prompt.ts` (`poExtractionCall`)                     | The fingerprint covers what is sent (the instructions, the document and the schema, with no tools), so a usage row's prompt version names one call  |
| A reader for each kind of value that refuses two readings | `read-date.ts`, `read-number.ts`, `value-normaliser.ts` | Rules turn printed text into a stored value, and a date or amount that reads two ways is left for a person                                          |
| A work budget that fails closed                           | `text-match.ts`, `evidence-verifier.ts`                 | Approximate matching and a search of every segment grow with the size of the document; past the budget a field is absent, which only lowers a score |
| An import allow-list for a domain folder                  | `extraction-imports.test.ts`                            | The rules reach only zod, the shared package and the text-layer types, so nothing a model says reaches a writer through them                        |

## The fields job (#503)

The decision is recorded in [ADR 0079](../adr/0079-a-second-job-reads-the-fields-through-the-ai-gateway.md). The job and its service are under `apps/api/src/modules/documents/`, and the Mock AI's rules are in `domain/extraction/`.

| Pattern                                                   | Where                                                                  | Why                                                                                                                                                                                             |
| --------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One claim before one call                                 | `document.repository.ts` (`claimFields`), `document-fields.service.ts` | One conditional update sets `fieldsStartedAt`, so a job delivered twice, a job of an old run and a job the sweep re-queued find the row moved and call the model once                           |
| No transaction around a model call, one for its result    | `document-fields.service.ts`                                           | A call can take minutes and the gateway refuses to run inside a transaction. The status, the fields and the audit row are written together, so a row never says NEEDS_REVIEW without its fields |
| A second queue and worker for a slow job                  | `document-fields.job.ts`, `document-queue.ts`                          | A model call must not hold up the reading of other files. The enqueue code and its time limit are shared with the read job                                                                      |
| A move table that the repository's updates are built from | `domain/document-lifecycle.ts`                                         | READ is passed over, because it is outside the partial unique index and EXTRACTING is inside it. The test holds every move and no other                                                         |
| The server decides the origin                             | `domain/document-origin.ts`                                            | The data is synthetic only when the deployment says so and the uploader stated it. A header, a query or a body field cannot change what the data rule is asked                                  |
| A limit computed from the settings, in one named function | `domain/document-lifecycle.ts` (`fieldsRunLimitMs`)                    | A longer `AI_TIMEOUT_MS` lengthens the sweep's limit, so a slow model is never failed under its own timeout                                                                                     |
| A mock script that reads by rules and never invents       | `po-rule-mock-script.ts`, `domain/extraction/po-rule-*.ts`             | The default provider answers in the shape of a model's answer, so the same assembler judges it. It finds nothing by file name, and an unreadable request is an invalid answer                   |
| A gate on the whole route in place of a field mask        | `document-fields-read.service.ts`                                      | The fields carry prices, and no role that may not see them is shown a document today. The mask waits for the screen that needs it (P-37)                                                        |
| A layer over the drawn page that replaces the outlines    | `FieldBoxes.tsx`, `pdf/PageView.tsx`, `pdf/OutlineLayer.tsx`           | The boxes of the fields are what the eye should find, so under them only the outline of hidden text stays. A box is out of the tab order, because the list is the keyboard's way.               |
| One selection for two views, revealed once                | `useFieldSelection.ts`                                                 | The list and the boxes light together. A choice brings its twin into view when the twin exists, and a box only exists once its page is drawn, so turning back to a page does not scroll again.  |
| An outcome for each kind of ending                        | `ReadingOutcome.tsx`, `ReadingNotRead.tsx`, `ReadingFailed.tsx`        | A document that is too long or held by the data rule is no fault, so it has a neutral icon and no Try again; a failure keeps both. The page stays drawn wherever the pages are stored.          |

## A person's decisions about a document's fields (#520)

The decision is recorded in [ADR 0084](../adr/0084-a-person-decides-what-the-ai-read-from-a-document.md). The code is under `apps/api/src/modules/documents/`.

| Pattern                                                            | Where                                                                  | Why                                                                                                                                                                  |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A refusal returned out of the transaction, thrown after it         | `document-fields-review.service.ts`                                    | A throw rolls back the transaction and its audit row with it. The work returns a refusal, the audit row is written outside, and the answer is thrown after           |
| The document row's lock before any check                           | `document.repository.ts` (`lock`), `document-fields-review.service.ts` | A confirm and a reopen take turns, so a document is never CONFIRMED with an undecided field. The conditional updates on the versions stay as a second layer          |
| A decision beside the reading, never over it                       | `DocumentField` (`reviewStatus`, `finalValue`), `review-view.ts`       | The AI's value and confidence stay as read, so step 8 can measure them against what people decided                                                                   |
| A domain class for what a person may decide                        | `field-review.ts`, `document-confirmation.ts`, `type-decision.ts`      | The rules (must be typed, nothing to confirm, a second delivery, what Confirm the document needs, a type to choose) are testable with no HTTP and no database        |
| A value judged by a schema of its kind, then by the reader's rules | `document-review.ts` (shared), `domain/extraction/correction-value.ts` | The page's form and the server share the shape check. A typed date or amount is stored the way a read one is, and one that reads two ways is refused                 |
| A rerun of the pure checks over the decided values                 | `domain/review/decided-checks.ts`                                      | A correction that fixes a line is answered as clearing the reasons it held, and the reasons of the first reading stay as they were                                   |
| Refusals sampled by kind                                           | `document-review-auditor.ts`                                           | A bad value, a stale version and fields left are one row a minute for a person and a reason. A probe, a price-blind role and a state conflict leave a row every time |

## Pictures read by a vision model (#525)

The decision is recorded in [ADR 0085](../adr/0085-a-vision-model-reads-a-photo-or-a-scan.md). The code is under `apps/api/src/modules/documents/`, `apps/api/src/modules/ai/` and `apps/web/src/features/directions/screens/upload/`.

| Pattern                                                      | Where                                                                                     | Why                                                                                                                                                                                               |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A third job with its own queue, claim and limit              | `document-vision.job.ts`, `document-vision.service.ts`, `claimVision`, `visionRunLimitMs` | A run is one model call a picture, so it is longer than the fields run. Putting two calls under one claim would risk the sweep ending a healthy run as lost                                       |
| A status that stays READING, with columns that say why       | `visionQueuedAt`, `visionStartedAt`, `document.repository.ts`                             | No new status touches the enum, the unique index or the lifecycle table. The sweep tells a vision run from a lost read by the queued time                                                         |
| A pure sizer from the API's published rule                   | `reader/model-image-sizer.mjs`                                                            | The model's pixel boxes are then pixels of the picture we sent, so no rescaling can shift a box. Never upscales, and the tier comes from the model id                                             |
| A child process that decodes, turns, strips and re-encodes   | `reader/page-image-child.mjs`, `page-image-process.ts`                                    | An upload's bytes are decoded in a process with an empty environment, a heap limit and a deadline. What leaves is a new JPEG with no metadata                                                     |
| A pure assembler that drops what has no place and never cuts | `domain/extraction/page-read-assembler.ts`                                                | A line with no honest box is left out and counted. An answer past the limits, or with more than 30 percent dropped, is not trusted at all                                                         |
| A ceiling set by a word, never by a number                   | `confidence-scorer.ts`, `DOCUMENT_LEGIBILITIES`                                           | The model says clear, faint or unsure and the server maps it to 0.85, 0.70 or 0.45. A model writes 0.9 for anything, and an exact match against its own transcript proves nothing about the paper |
| One page, one transaction, guarded by the row's lock         | `document-vision.service.ts` (`storePage`), `insertModelPage`                             | A retry reads and pays only for the pages not yet stored, and a run that lost its claim writes nothing                                                                                            |
| A per-call override beside the provider's setting            | `llm-gateway.ts` (`effort`, `readsPictures`), `ai-pricing.ts`                             | A transcription copies what it sees and needs little thinking. A call with images is costed at the vision prices when there are any                                                               |
| A padded box for a box a model placed                        | `boxPadding.ts`, `FieldBoxes.tsx`, `PictureCanvas.tsx`                                    | The box of a PDF is exact and is never padded. The box of a picture is approximate, so it is grown a little and the page says so                                                                  |
| One function opens a PDF for both children                   | `reader/pdf-open.mjs` (`openCheckedPdf`)                                                  | The picture child can never open a file the text reader would have refused: the checks and the pdf.js options sit in one place, in the order they must run                                        |
| A warning read as a fact pdf.js does not give                | `reader/pdf-image-watch.mjs` (`watchImages`)                                              | An image pdf.js leaves out leaves a page that looks blank, and its only trace is a warning: the count of dropped images is read from the warnings of one page                                     |
| Two passes over an operator list                             | `reader/pdf-page-compose.mjs`                                                             | The first says what is drawn and where, so that the picture is sized by the best scan and never larger. The second places each image, reduced by area averaging                                   |
| Pages to read worked out from what is stored                 | `document-vision.service.ts` (`pagesToRead`)                                              | A run keeps no page list: the text pages are stored first, so pages with none stored are the scans, and a retry pays only for the rest                                                            |

## Availability (#385)

The decision is recorded in [ADR 0070](../adr/0070-availability-on-the-avatar.md). The API is under `apps/api/src/modules/availability/` and the part is `apps/web/src/components/kit/availability-picker/`.

| Pattern                                                                       | Where                                                          | Why                                                                                                                                             |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| An absent row is the default                                                  | `UserAvailability`, `availability.repository.ts`               | Available leaves no row, so nothing is kept of when a person was not available, and there is no history to clean                                |
| Expiry worked out on read, with an injected clock                             | `domain/availability-rules.ts`, `common/clock.ts`              | No job and no write on a read, and a test passes one fixed moment, so a service that reads the real time fails it                               |
| A lookup that answers every id alike                                          | `availability.service.ts`                                      | An unknown, a disabled and an expired id give one body, so the route tells a caller nothing about which ids exist                               |
| A source scan that keeps a feature from steering rules                        | `availability-isolation.test.ts` in the API and in the web app | "No code outside the feature reads it" is a promise about future code, so a test fails when the names, the route or the client appear elsewhere |
| A menu of `menuitemradio` in a portal, with a stand-in trigger while it loads | `kit/availability-picker/`                                     | The pill cannot be clipped, a choice is one write and not one per arrow, and the first screen carries only a button                             |
| A button laid over a corner beside another button                             | `UserMenu.tsx`, `shell.css`                                    | A button inside a button is invalid, so the second control is a sibling placed by CSS, and on a touch screen it leaves the first its avatar     |
| A growth on a spring written as a CSS easing                                  | `pickerMotion.ts`, `availabilityPicker.css`                    | `scale` and `opacity` only, on a `linear()` curve a test checks against the tokens: the pop pair on a fine pointer, the calm pair on a finger   |

## Orders: submit and the handoff (P-114)

The decision is recorded in [ADR 0073](../adr/0073-submitting-an-order.md).

| Pattern                                      | Where                                                                                     | Why                                                                                                                                                 |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Port called inside the transaction           | `orders/orders-write.service.ts` (`submitDraft`), `orders/domain/order-handoff.ts`        | The write and the handoff commit or roll back together, so an order is never submitted without the workflow having heard of it                      |
| Guarded state move                           | `orders/sales-order.repository.ts` (`markSubmitted`)                                      | One update that names the state and the version it read, so two submits, or a submit over a save, cannot both win                                   |
| Refusal row after the rollback               | `orders/orders-write.service.ts`, `orders/domain/order-errors.ts` (`HandoffRefusedError`) | A row written inside the transaction would roll back with it, so the refusal is audited afterwards, by its code and the version and with no message |
| Read-side overlay from another area's reader | `orders/orders.service.ts` (`withWorkflow`)                                               | The label of a submitted order is area 2's: it is read after paging, for the page only, and never written                                           |
| Pure function for the fact                   | `orders/domain/order-submission.ts`                                                       | The fact the workflow gets is built from the stored order and the request alone, so a test can show that it holds no line and no unit price         |
| Failure sorted by what it proves             | `apps/web/src/features/orders/submitFailure.ts`                                           | The dialog says "still a draft" only for an answer that proves the rollback, and a 409 or an unknown result gets a reload instead                   |
| Confirmation with a focus rule               | `apps/web/src/features/orders/SubmitOrderDialog.tsx`, `useSubmitOrder.tsx`                | Focus starts on the safe button, no shortcut confirms, a press is ignored while a request is in flight, and the viewer is checked at the press      |

## Orders: PO versions (P-89)

The decision is recorded in [ADR 0074](../adr/0074-po-versions.md).

| Pattern                                         | Where                                                                                      | Why                                                                                                                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Insert-only snapshot with row triggers          | `apps/api/prisma/migrations/20261126214900_po_versions`, `orders/po-version.repository.ts` | A version that a later one replaces is copied out once and never modified. Restrict keys and deferred constraint triggers keep the copies, their lines and head in step. |
| Lock, read, then guarded move                   | `orders/po-version.repository.ts` (`supersede`)                                            | The copy is read from the locked row, so it is what the table held, and the move repeats the guard in its WHERE. Two confirmations at once give one 201 and one 409.     |
| Stable read by number re-check                  | `orders/po-version.repository.ts` (`headOf`, `historyOf`)                                  | The number only grows, so equal numbers before and after prove that no revision committed between the statements.                                                        |
| One pure differences class and one view builder | `orders/domain/po-version-diff.ts`, `orders/domain/po-version-view.ts`                     | Preview, confirm and read all call it, so the differences a person previewed are the ones stored.                                                                        |
| Masking by a flag the builder owns              | `orders/domain/po-version-view.ts`                                                         | A role that may not see prices gets a mask and no price, because the view builds its own diff and a caller cannot hand it a full one.                                    |
| Refusal row after the rollback                  | `orders/po-revision.service.ts`                                                            | As in P-114: a row written inside the transaction would roll back with the refusal.                                                                                      |
| Consumer-declared port with a stand-in          | `orders/domain/order-handoff.ts` (P-113)                                                   | The second call of the port has its first caller here, and nothing changes in area 2.                                                                                    |
| Offer that belongs to the body that was refused | `apps/web/src/features/orders/usePoRevision.tsx`, `useRevisionWatch.ts`, `formKey.ts`      | The panel goes if the form changes after the refusal, by a key of the typed fields and not by a watch of the whole form.                                                 |
| Plain calls for preview and confirm             | `apps/web/src/features/orders/revisionCalls.ts`                                            | A query hook on a POST is sent again by a refetch elsewhere, which a confirmation must never be.                                                                         |
| Failure sorted by what it proves                | `apps/web/src/features/orders/revisionFailure.ts`                                          | The panel says "nothing was saved" only for an answer that proves it, and not after a 500.                                                                               |

## A person's decisions on the review page (#521)

The page is under `apps/web/src/features/directions/screens/upload/`. The server side is above, and [ADR 0084](../adr/0084-a-person-decides-what-the-ai-read-from-a-document.md) records the decision.

| Pattern                                         | Where                                                    | Why                                                                                                                                                                                                                                 |
| ----------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One decision at a time over the generated calls | `useFieldReview.ts`                                      | TanStack Query mutations call the generated functions. A second press while one is on its way is dropped, the list the page holds is patched with the answer, and every 409 asks the server again, so the page never argues with it |
| Focus named by id, applied once it is drawn     | `useFoundDecisions.tsx`, `reviewState.ts` (`nextTarget`) | A decision removes the button that was pressed. The page names the next control that needs a person and focuses it after the render, so focus never falls to the page body                                                          |
| The rules of the list as pure functions         | `reviewState.ts`                                         | What needs a person, what is left and why Confirm the document is off are one tested set of functions, the same rule as the server's, not conditions spread over components                                                         |
| Refusal words chosen by code                    | `ReviewRefusal.tsx`, `refusalCode.ts`                    | The server's English is never shown. The code in `details` picks the page's own words, and a fault with no code gets the app's usual error with its trace id                                                                        |
| An edit that starts from what the person owns   | `FoundFieldEdit.tsx` (`editStart`)                       | A field read from hidden or instruction-like text starts empty, so the text it was read from is never one Enter away from being saved as the person's own                                                                           |

## A daily ceiling on real AI providers (#573)

The decision is recorded in [ADR 0089](../adr/0089-a-daily-call-and-cost-ceiling-on-real-ai-providers.md). The code is under `apps/api/src/modules/ai/`.

| Pattern                                                 | Where                                                                | Why                                                                                                                          |
| ------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| A pure domain guard, handed the usage and deciding      | `domain/ai-daily-ceiling.ts`                                         | The limits, the boundary at the limit and the cost in millionths of a dollar are tested with no database and no clock        |
| A read port shared by the check and the admin's view    | `ai-daily-usage.reader.ts`, `ai-usage-today.service.ts`              | The refusal and the figures on the settings page come from one query, so they cannot disagree about what today is            |
| A check that fails closed, beside the destination check | `llm-gateway.ts` (`checkDailyLimits`)                                | An unreadable day refuses the call instead of lifting the limit. The mock returns before any query                           |
| Figures kept off the error, handed to the auditor       | `domain/ai-errors.ts` (`AiDailyLimitError`), `ai-refusal.auditor.ts` | The exception filter copies `details` into every response, so the spend is a private field and only the audit row carries it |

## Deleting an upload, and retention (#581)

The decision is recorded in [ADR 0090](../adr/0090-deleting-an-upload-and-how-long-uploads-are-kept.md). The code is under `apps/api/src/modules/documents/`.

| Pattern                                                        | Where                                                                                     | Why                                                                                                                                     |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| A tombstone: the content goes, a row with no name stays a day  | `document.repository.ts` (`eraseContent`, `removeTombstones`)                             | The upload limits count rows, so deleting must not free them; the row goes once the limits no longer look back                          |
| One erase service for a person and for the sweep               | `document-erase.service.ts`                                                               | One code path, one lock, one audit row, so retention cannot behave differently from a person's delete                                   |
| The file goes after the commit, and the sweep finishes the job | `document-erase.service.ts` (`removeObject`), `document-sweep.service.ts`                 | A rolled-back delete never loses a file whose row is still there; a failed removal leaves a row the sweep can find                      |
| A domain class that places every status                        | `domain/document-erasure.ts`                                                              | A `Record` over the statuses: a new status fails the type until someone decides what a delete does with it                              |
| A pure rule of age with the boundary in a test                 | `domain/document-retention.ts`                                                            | "Older than" is strict, 0 means off, and the shorter life of a real upload is one argument, all tested at the millisecond with no clock |
| A guard on the write of content, not only on the end of a job  | `document-text.service.ts` (`queueScanPages`), `document-vision.service.ts` (`storePage`) | A job that lands after a delete must not re-create the text the person was told was removed                                             |

## Spark reads a person's own uploads (#586)

The decision is recorded in [ADR 0092](../adr/0092-spark-reads-a-persons-own-uploads.md). The code is under `apps/api/src/modules/documents/` and `apps/api/src/modules/spark/`.

| Pattern                                     | Where                                            | Why                                                                                                                                                 |
| ------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| One read gate shared by the tools           | `document-spark-read.service.ts`                 | Price rule, scope, origin and status are checked in one order in one place, so a tool file that shapes an answer cannot leave one out               |
| A required scope, not a default             | `find-documents.tool.ts`, `get-document.tool.ts` | The tool context cannot tell two demo visitors of a role apart, so a tool made without the person's whole scope does not compile                    |
| A tool factory that offers by permission    | `spark-toolset.ts`                               | A role that may not upload is never shown the two tools, so it is never refused one and never gets a document chip                                  |
| A fatal row and a best effort row           | `document-spark-auditor.ts`                      | A read that the trail cannot show is not made, and a refusal still reaches the model when its row cannot be written                                 |
| Fit the result to the JSON, not to the text | `tools/spark-tool-results.ts` (`fitDocument`)    | A quote costs two characters as JSON, so the cut measures the string the loop will fence, and the loop's own cut never breaks it                    |
| A lazy chunk behind a button                | `SparkPageButton.tsx`, `SparkPagePreview.tsx`    | Drawing a chip asks for nothing: pdf.js and the file load on the press, one download for one press, and the file is dropped when the page is hidden |
| An `aria-disabled` button while it loads    | `SparkPageButton.tsx`                            | A disabled button drops focus in some browsers, and focus must never move on its own                                                                |

## Spark finds documents (P-97)

The decision is recorded in [ADR 0133](../adr/0133-spark-searches-a-persons-documents-as-the-documents-page-does.md). The code is under `apps/api/src/modules/spark/`, `apps/api/src/modules/documents/` and `apps/web/src/features/directions/spark/`.

| Pattern                                             | Where                                                                           | Why                                                                                                                                                              |
| --------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One search, asked from two places                   | `document-spark-read.service.ts` (`find`), `document-cabinet.service.ts`        | Spark goes through the page's own search with one more condition, so the two cannot list other papers, or the same ones in another order                         |
| The server's record beside the model's words        | `spark-findings.ts`, `spark-run.ts`                                             | The lists, what each was searched by, "only come close" and the number on the button come from what the searches returned. A model that claims more changes none |
| A strict input, and a refusal that has to be mended | `find-documents.tool.ts`, `SparkRun.hasUnresolvedRefusal`                       | A filter that does not exist would bring every paper as if it matched. The model reads the refusal, and an answer that never mended it is not kept as one        |
| How far a value fits, and not the value             | `spark-tool-results.ts` (`poNumberMatch`)                                       | The model learns whether the words are an order's whole PO number or a part of it, and never the number, as ADR 0060 has it                                      |
| A question taken apart by small readers             | `mock-question/`: `kinds.ts`, `dates.ts`, `numbers.ts`, `names.ts`, `states.ts` | Each marks the words that it understood and leaves the rest to the next, so a month is never searched for as a company                                           |
| What nobody understood is said                      | `mock-question/left-over.ts`, `spark-mock-found.ts`                             | The words that are left unmarked are what no search followed. The answer names them, so no list of such words has to be kept, and none can be forgotten          |
| Right answers written before the rules              | `apps/api/eval/spark/questions/finding.ts`                                      | Questions and wordings that stood before the Mock AI's rules show how far those carry, and not how well they were fitted                                         |
| Questions built from parts                          | `mock-question/built-questions.test.ts`                                         | Each part says one thing, so the test knows what is right for more than 2,000 questions. Most of what was wrong was wrong where two parts meet                   |

## The Documents page (#524)

The decision is recorded in [ADR 0094](../adr/0094-the-documents-page-lists-a-persons-own-uploads.md), and what a row says and how it is searched in [ADR 0130](../adr/0130-how-the-document-cabinet-is-searched.md) (#230).

| Pattern                                               | Where                                                  | Why                                                                                                            |
| ----------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| A table that places every status in a state           | `packages/shared/src/documents.ts`                     | A new status fails the type until someone decides how a person sees it; the list and its filter read one table |
| One read rule for one document and for a page of them | `document-read.service.ts`, `domain/document-scope.ts` | The list filters on the same scope string and tombstone rule as `GET /:id`, so the two cannot disagree         |
| A link only where the page opens                      | `DocumentsPage.tsx`, `demoParts.ts`                    | Never a link to a refusal or a missing page, and never a record row for a page that is not a record            |
| A delete forgets every cached page that showed it     | `DeleteUpload.tsx`                                     | One key prefix removes the list's pages and no other document's                                                |
| A name worked out in one place                        | `documentNames.ts`                                     | The row, its menu and an export say the same of a document, and none knows how it is found out                 |
| Words that stay with the rows they are about          | `useNearNotice.ts`, `ListNotice.tsx`                   | The rows of the last answer show until the next is there. A new question draws the words anew, to be heard     |

## The type of a document (#64)

The decision is recorded in [ADR 0095](../adr/0095-a-model-reads-the-type-of-a-document-before-its-fields.md). The code is under `apps/api/src/modules/documents/` and `apps/web/src/features/directions/screens/upload/`.

| Pattern                                                                          | Where                                                                                 | Why                                                                                                                                                                                    |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two model calls under one claim, the first stored before the second              | `document-fields.service.ts`, `document-type-reader.ts`                               | A retry after a failed PO call pays only for the fields, the page can say "type done, fields reading", and no new status, queue or job is needed. Each call is outside any transaction |
| A title rule reader as the Mock AI's classifier, sharing the server's title test | `title-rule-reader.ts`, `type-words.ts`, `classify-mock-script.ts`                    | The mock answers in a model's shape, so the same assembler judges it and the title test is written once. It reads no file name                                                         |
| Confidence capped by evidence, with two ceilings of its own                      | `type-assembler.ts`, `confidence-scorer.ts` (`CEILINGS`)                              | The cited words must name exactly the type and read as a title, so a hidden, instruction-like or mislabelled title cannot look clear                                                   |
| One pure routing rule for three callers                                          | `type-routing.ts` (`readsPoFields`, `mustBeChosen`)                                   | The fields job, the person's decision and the view cannot disagree about what goes on to the PO reader and what a person must choose                                                   |
| A decision beside the reader's answer, never over it                             | `DocumentClassification` (`decidedType`), `type-decision.ts`                          | The AI's type, confidence and reasons stay as read, so a later step can measure them against what people decided                                                                       |
| A lenient read that fails closed                                                 | `document-classification.repository.ts`                                               | An unknown reason is dropped from what is served and counts as the worst case, so a row from a newer build never opens a door                                                          |
| Lists held twice, and compared                                                   | `20261222030000_document_classification`, `document-classification-migration.test.ts` | The CHECKs and the shared lists are read against each other, so the two cannot drift                                                                                                   |
| A type card with one hook per place it shows                                     | `DocumentTypeCard.tsx`, `TypeFound.tsx`, `useTypeDecision.ts`                         | The review page and the page of a document with no fields decide the type the same way, and a decision that swaps the page hands its focus to the next card                            |

## The fields of four types (#65)

The decision is recorded in [ADR 0096](../adr/0096-a-model-reads-the-fields-of-a-pi-an-invoice-and-a-packing-list.md). The code is under `apps/api/src/modules/documents/` and `apps/web/src/features/directions/screens/upload/`.

| Pattern                                          | Where                                                            | Why                                                                                                                                     |
| ------------------------------------------------ | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| A person's type decision chooses the reader      | `domain/extraction/type-routing.ts`, `document-fields-reader.ts` | A PI, an invoice or a packing list is read only after a person decides its type, so model output never picks which of four prompts runs |
| One assembler over a field set                   | `domain/extraction/fields-assembler.ts`                          | The evidence, the confidence caps and the checks are written once, and each type brings its set and its own checks                      |
| A vocabulary made from the PO's tables           | `domain/extraction/rule-vocabulary.ts`, `priced-rule-reader.ts`  | The Mock AI reads a PI and an invoice with the PO's words plus a few of their own, so the PO's readings cannot drift                    |
| One switch list that every reader and note reads | `DOCUMENT_TYPES_READ_NOW` in `packages/shared`                   | The routing, the type decision, the confirm rule and the web's notes read the same list, so a reader is never half on                   |

## An order from a confirmed PO (P-55)

The decision is recorded in [ADR 0099](../adr/0099-an-order-from-a-confirmed-po.md). The code is under `apps/api/src/modules/orders/`, `apps/api/src/modules/documents/` and `apps/web/src/features/orders/`.

| Pattern                         | Where                                                                                   | Why                                                                                                                                         |
| ------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain class                    | `orders/domain/po-master-match.ts` (`PoMasterMatcher`)                                  | Matching on Business Central numbers is a rule with no HTTP and no Prisma, so a test can show that a name is never a key                    |
| Builder                         | `orders/domain/order-seed-builder.ts` (`OrderSeedBuilder`)                              | The seed is built from confirmed values and the matches in one place, and a figure the order cannot hold is left empty, never rounded       |
| Collaborator of a write service | `orders/order-source.gate.ts` (`OrderSourceGate`)                                       | The checks and document calls of a sourced save live in their own class, so `OrdersWriteService.create` stays readable                      |
| One door into another module    | `documents/document-order-source.service.ts` (`DocumentOrderSource`)                    | The orders module reads, claims, marks and releases a document through four methods, so the documents module keeps owning its row           |
| Projection of a port            | `master-data/po-master-lists.ts` (`PoMasterLists`)                                      | The matcher is given a customer's No. and name and an item's identifiers, and the raw reader that serves costs and balances is not exported |
| One lock order                  | `orders/orders-write.service.ts`, `orders/order-source.gate.ts`, `DocumentOrderSource`  | The document row, then the order row, then the audit chain on every path, so a void and an edit of one draft cannot deadlock                |
| Claim under a lock              | `DocumentOrderSource.claimForOrder`, `markOrdered`                                      | The document is locked and re-checked inside the save's transaction, so two saves from one document give one order                          |
| Refusal row after the rollback  | `orders/order-source.gate.ts`, `orders/domain/order-source-refusal.ts`                  | `order.create.refused` is written once, after the rollback, with a fixed code and no PO number (the pattern of ADR 0073)                    |
| Partial unique index            | `prisma/migrations/20261224100000_order_from_document`                                  | One live order per source document and per source file, and a void frees both                                                               |
| Shared rule                     | `packages/shared/src/close-names.ts`                                                    | The order form and the API judge a look-alike name by one rule                                                                              |
| Seed, then a person's save      | `apps/web/src/features/orders/SeededOrderPage.tsx`, `useSeededOrder.ts`                 | The page asks for a seed and writes nothing, and the person's save is the only write                                                        |
| Picks that set fields           | `apps/web/src/features/orders/seededPicks.ts`, `PoCustomerMatch.tsx`, `PoLineMatch.tsx` | A possible match is offered by a button that sets the field, and the chosen button keeps its focus and says it is chosen                    |
| Link only where the page opens  | `apps/web/src/features/orders/useOrderSourceView.tsx`, `OrderSourceRow.tsx`             | A link to the document is offered only to a session whose Upload page is open, and is plain text elsewhere                                  |
| Link table, plain ids           | `orders/order-attachment.repository.ts`                                                 | An attachment links two ids with no relation into documents; a unique index makes one document one link, and a void deletes them            |
| Two requests, one audited step  | `orders/order-attachment.service.ts`, `useAttachFile.ts`                                | The upload keeps its rules; the attach only links, under the document's lock then the order's; a stored file is never uploaded twice        |
| Name for the owner only         | `order-attachment.service.ts`, `attachmentModel.ts`                                     | The server gives the id and name to the uploader only, and the web draws a link only for them                                               |

## The filing record of a document (P-92)

The decisions are recorded in [ADR 0109](../adr/0109-a-filing-record-for-every-document.md) (the record) and [ADR 0130](../adr/0130-how-the-document-cabinet-is-searched.md) (its search). The code is under `apps/api/src/modules/documents/`.

| Pattern                                | Where                                                                     | Why                                                                                                                                           |
| -------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Read model with one writer             | `document-filing.service.ts`, `document-filing.repository.ts`             | A table made to be searched is rebuilt from the field rows in the transaction of each change, by one class, and never trusted on its own      |
| Pure record class, private constructor | `domain/document-filing-record.ts`                                        | `DocumentFilingRecord.of(facts)` holds every rule (type, keys, dates, amounts, parts) with no Nest and no Prisma, so a test computes it fresh |
| Join the open transaction              | `Database.client` in `document-filing.repository.ts`                      | The service passes no transaction: a rollback of the change takes its filing with it                                                          |
| Write only when different              | `DocumentFilingRepository.save`                                           | A rebuild changes no row that is already right, so `updatedAt` means the facts changed and the refile script is safe to run again             |
| Drift test from scratch                | `test/support/document-filing-drift.ts`, `documents-filing-drift.test.ts` | Facts are read through the repositories, not the writer's loader, and each flow also states literal values                                    |
| Trigram index declared in the schema   | `DocumentFiling` and `DocumentFilingPart` in `ai.prisma`                  | `ops: raw("gin_trgm_ops")` keeps the index in Prisma's own model, so `migrate dev` never drops it                                             |
| Rule as data, apart from the database  | `searchWays` in `domain/cabinet-search.ts`                                | What was typed becomes lists of terms with no SQL in them, so every rule about words is tested in a millisecond                               |
| Exact first, near only after           | `DocumentCabinetService.find`                                             | The total of one step decides about the next, so a near hit never stands beside a real one and the answer can say which it is                 |
| Hand-written SQL in one class          | `document-close.repository.ts`                                            | Prisma has no words for trigrams: its statements stand apart from the typed reads, and documents are only looked for in one scope             |
| A `SELECT` for each way                | `documentsCloseTo` in `document-close.repository.ts`                      | Each way to come close is a branch of a `UNION ALL` and can use the index of its column. One condition over all of them could use none        |
| One rule, two searches                 | `common/word-forms.ts`                                                    | The lists of master data and the cabinet read a plural in the same way                                                                        |

## Audit packs (P-94)

The decision is recorded in [ADR 0131](../adr/0131-an-audit-pack-is-made-while-it-is-sent.md). The code is under `apps/api/src/modules/audit-packs/` and `apps/web/src/features/audit-packs/`, and the stored papers come from `document-pack.service.ts` in `apps/api/src/modules/documents/`.

| Pattern                                  | Where                                                               | Why                                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Plan first, then make                    | `pack-planner.ts`, `pack-build.ts`                                  | What a pack holds is worked out before a file is read, and the question and the download ask the same planner         |
| A generator as a stream                  | `PackBuild.pieces()`                                                | A piece is made when the last one was taken, so one stored file is held at a time, and only what was taken is counted |
| The record before the last piece         | `pack-build.ts`                                                     | A pack that arrives whole always has its audit row, and so has one that broke off after something had left            |
| A place that comes with its return       | `domain/pack-slots.ts`                                              | `take` answers with the function that gives the place back, so nobody can give back one that they do not have         |
| A list that must be complete             | `domain/pack-history.ts`, `documents/domain/vendor-account-rule.ts` | A new move of the workflow or a new kind of paper does not compile until somebody gives it its words or its rule      |
| A narrow reader of another area's record | `OrderRecordReader` in `modules/workflows`                          | The pack gets an order's moves as data, and area 2's tables stay area 2's                                             |
| A cache that goes with its source        | `sample-papers.ts`                                                  | The drawings hang on the day's set in a `WeakMap`: when the set changes, they go with it                              |
| A file that says whether it is whole     | `arrivingFiles.ts`                                                  | The archive names the length of each file, so the page can count them as they come and never saves one that broke off |
| A limit on silence, none on the whole    | `ApiClient.take` in `apps/web/src/lib/api/client.ts`                | Nobody knows before how long a pack takes, so the time limit is on silence: 65 seconds without a byte                 |
| A signal that goes with the person       | `gone` of `startWork` in `components/common/longWork.ts`            | What somebody asked for ends when they sign out, and never reaches whoever comes next                                 |

## Who a proforma invoice asks to be paid (#633)

The decision is recorded in [ADR 0113](../adr/0113-a-person-says-who-a-proforma-invoice-asks-to-be-paid.md). The code is under `apps/api/src/modules/documents/`, `apps/api/src/modules/governance/` and `apps/web/src/features/directions/screens/upload/`.

| Pattern                             | Where                                                       | Why                                                                                                              |
| ----------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| A decision of its own, not a field  | `document-payee.service.ts`, `DocumentPayee` in `ai.prisma` | A field's value is stored, shown, filed and handed on, and a bank detail may be none of those                    |
| Unprintable value                   | `PaymentBox` in `domain/payee/payment-box.ts`               | The numbers found on a page are in a private field, so no log, error or JSON of the object shows one             |
| Both readings, never a guess        | `domain/payee/printed-numbers.ts`                           | A number that could end in two places is given twice, so the answer is "several" and a person types it           |
| Three answers instead of two        | `domain/payee/payment-box-scan.ts`                          | "None" and "cannot tell" are not the same: a detail that may be printed is `unclear`, and a person answers       |
| One schema for sealed details       | `governance/domain/sealed-bank-details.ts`                  | Every table that keeps bank details writes and reads them through a shape that has no place for a number         |
| Decide now, report in the confirm   | `DocumentPayeeService.reportConfirmed`                      | A decision can be changed and a hold cannot, and no vendor's PI is confirmed without its hold                    |
| One runner for review decisions     | `document-review-runner.ts`                                 | The lock, the refusal after the rollback and its audit row are written once, for fields, lines, types and payees |
| A list that must be complete        | `domain/document-sensitivity.ts`                            | A new readable type does not compile until somebody says how sensitive its page is                               |
| Codes on the way, words on the page | `payeeForm.ts` (`wordedRefusal`)                            | The server names what is wrong with a detail by a code, so it never repeats the number                           |

## Domain events (#30)

The decision is recorded in [ADR 0111](../adr/0111-domain-events-leave-through-an-outbox.md), and how to use it in [domain-events.md](domain-events.md). The code is under `apps/api/src/events/`.

| Pattern                    | Where                                                                      | Why                                                                                                                   |
| -------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Transactional outbox       | `event-publisher.ts`, `outbox.repository.ts`                               | An event is a row in the transaction of its change, so neither exists without the other                               |
| Observer with a registry   | `event-handlers.ts`                                                        | A module registers its handler, and the publisher knows none of them                                                  |
| Idempotent consumer        | `event-delivery.service.ts` (`hand`), `EventDelivery`                      | The note "this handler has this event" commits with the handler's own writes, so a repeat does nothing                |
| Claim by a due time        | `outbox.repository.ts` (`claimNext`)                                       | A run takes an event by moving its next try a minute on: no transaction stays open, and a run that dies gives it back |
| After-commit hook          | `database/database.ts` (`afterCommit`)                                     | Work that must not happen for a change that rolls back, such as adding a job, waits for the commit                    |
| Content enricher           | `event-types.ts` (`EventCompleter`), `orders/confirmed-lines.completer.ts` | What only a slow system knows is added once, after the commit and before the first handler                            |
| A wake-up that may be lost | `event-wake-up.ts`, `event-delivery.job.ts`                                | The queue says only "look", and the outbox says what is due, so losing Redis delays an event and loses none           |

## Live updates (#30)

The decisions are in [ADR 0111](../adr/0111-domain-events-leave-through-an-outbox.md), step 2. What a new table or page has to add is in [live-updates.md](live-updates.md). The code is under `apps/api/src/live/` and `apps/web/src/lib/live/`.

| Pattern                     | Where                                                                             | Why                                                                                                                             |
| --------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Change capture in one place | `database/prisma.service.ts` (`noteWrites`), `database/database.ts` (`onWritten`) | The database layer says which tables a commit wrote, so no module can forget to tell the open pages                             |
| Exhaustive map              | `live/live-tables.ts` (`LISTS_OF_TABLE`)                                          | A new table does not compile until somebody says which lists read it, and the HTTP tests hold that against the SQL              |
| Publish and subscribe       | `live/live-channel.ts`                                                            | Every process with open pages hears of a change that another one stored. Nothing is kept: a page that opens asks for everything |
| Invalidate, do not push     | `live/live-streams.ts`, `packages/shared/src/live.ts`                             | The stream names lists and never a value, so the routes stay the one place that checks the role and masks                       |
| Hold and tell               | `lib/live/live-refresher.ts`, `lib/live/held-changes.ts`                          | A page about one record never takes a new version unseen, so the server can still refuse a decision about an old one            |
| One way in                  | `lib/live/live-refresher.ts`, `lib/live/regular-look.ts`                          | Nothing else asks for a list in the background, so the rule that a list waits for the person has one place to be kept in        |
| One rule by address         | `lib/live/live-queries.ts` (`whenChanged`)                                        | What a page does with a change follows from the address it reads, and a query can say otherwise in its `meta`                   |
| Token bucket                | `lib/live/live-refresher.ts` (`ROUNDS_AT_ONCE`)                                   | A few changes show at once, and a stream of them no more often than every ten seconds                                           |

## The worker (#30)

The decisions are in [ADR 0111](../adr/0111-domain-events-leave-through-an-outbox.md), step 3. How to write a job is in [domain-events.md](domain-events.md#do-slow-work-in-a-job).

| Pattern                                     | Where                                                      | Why                                                                                                                                                                    |
| ------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Template method                             | `queue/queue-consumer.ts` (`QueueConsumer`)                | The connection, the sweep, the check of a job's data and the end are written once. A job says what to do and what its log may quote                                    |
| Competing consumers                         | the five jobs that extend `QueueConsumer`                  | A job goes to one of the processes that work through its queue, so the worker, the API under `pnpm dev` and an older image after a roll-back need no word between them |
| Role of a process, given by its entry point | `config/running-process.ts`, `main.ts`, `worker/worker.ts` | What must not happen everywhere asks one class, and does not guess from a server that is there or not                                                                  |
| Heartbeat                                   | `worker/heartbeat.ts`, `worker/healthcheck.ts`             | A process with no port says that it is well with the age of a file, and only while Redis answers it                                                                    |

## Masked answers in the tracker (#291)

The decision is recorded in [ADR 0105](../adr/0105-money-leaves-the-tracker-and-the-exceptions-queue-only-in-masked-fields.md). Part 1, the tracker list, is under `apps/api/src/modules/checks/`, `packages/shared/src/checks.ts` and `apps/web/src/features/directions/screens/`.

| Pattern                    | Where                                                                                | Why                                                                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| View for the person asking | `checks/domain/tracker-view.ts` (`toTrackerOrderView`)                               | A row's value leaves the server only through one function that masks it with area 4's `maskAmount` for the role asking, and an unknown role sees nothing |
| Mask, then the list        | `checks/tracker.service.ts` (`TrackerService.list`)                                  | Rows are masked before the search, the filter, the sort and the page, so none of them can read a figure the person asking cannot see                     |
| Fallback on a hidden sort  | `tracker.service.ts`, `amountHiddenFrom` in `tracker-view.ts`                        | A sort by a value the person cannot see answers as no sort, as on the Orders list, so the order of the rows gives no ranking away                        |
| Two shapes of one row      | `packages/shared/src/checks.ts` (`unmaskedTrackerOrderSchema`, `trackerOrderSchema`) | The server builds the plain shape and sends the masked one, so a plain figure fails the typecheck and the contract test                                  |
| No shared copy             | `checks/tracker.controller.ts` (`Cache-Control: no-store`)                           | The answer depends on who asks, so no cache may keep one person's copy for another                                                                       |
| Draw the server's mask     | `home/OverdueBlock.tsx`, `kit/TableSection.tsx`                                      | The web reuses the Orders page's `Amount` and makes no guess of its own                                                                                  |

## Where an SPR stands (#155)

The decision is recorded in [ADR 0135](../adr/0135-one-list-says-where-each-spr-stands.md). The code is under `apps/api/src/modules/sprs/`, `packages/shared/src/sprs.ts`, `apps/web/src/features/sprs/` and `apps/web/src/lib/`.

| Pattern                        | Where                                                         | Why                                                                                                                                                                                                      |
| ------------------------------ | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One directory for every reader | `sprs/directory/spr-directory.ts` (`SprDirectory`)            | The list, the number in the menu and an item's page read the same SPRs, so they cannot disagree. The stored ones join there, and nobody who asks has to change                                           |
| Ask the owner, once            | `sprs/directory/spr-standings.ts` (`SprStandings`)            | Area 2's workflow knows where each SPR stands. One class asks it, with one question for all of them, and a second source later is one more question in that class                                        |
| A module with no way back      | `sprs/directory/spr-directory.module.ts`                      | Master data asks the directory, so the directory's module imports nothing that leads back to master data. The list, which asks master data for names, is a module of its own                             |
| A table for each status        | `sprs/domain/sample-standing.ts` (`STATE_AT`)                 | Every status of an order says where the SPR of a sample stands, so a new status does not compile before somebody has decided it                                                                          |
| Mask, then the list            | `sprs/domain/spr-row.ts` (`sprRowOf`), `sprs/sprs.service.ts` | Rows are masked before the search, the filters, the sort and the page, so none of them can use a figure that the role may not see                                                                        |
| The source in the number       | `packages/shared/src/order-source.ts` (`sprSourceOf`)         | A sample SPR is told from a stored one by its number alone. Tasks are counted and labelled by it, in the API and on the screens                                                                          |
| A moved address                | `lib/movedRoute.ts` (`movedRoute`)                            | An old link opens the page where it is now. The route itself says where that is, so a Ctrl+click and a tab left open go right too. `lib/leadOn.ts` lets the old address give up its place, so Back works |

## An SPR's cost, masked for the person asking (#382)

The decision is recorded in [ADR 0129](../adr/0129-an-sprs-cost-follows-the-item-costs-rule.md). The code is under `apps/api/src/modules/workflows/`, `apps/api/src/modules/governance/domain/masking.ts`, `packages/shared/src/workflows/spr.ts` and `apps/web/src/features/workflows/`.

| Pattern                     | Where                                                                                 | Why                                                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| View for the person asking  | `workflows/domain/spr-view.ts` (`toSprView`)                                          | An SPR's cost and amount leave the server only through one function that masks them with area 4's `maskCost` for the role asking, and an unknown role sees nothing |
| One function per rule       | `governance/domain/masking.ts` (`maskCost`, `maskAmount`)                             | A cost and a price each follow one rule in one place, so the Items page, the SPR page and the tasks cannot disagree                                                |
| A map that names every kind | `workflows/domain/task-amounts.ts` (`TASK_AMOUNT_BASIS`, `SPR_TASK_KINDS`)            | Every task kind says whether its amount is a cost or a price, so a new kind cannot fall to the wrong rule, and the read model's SPR kinds are read from it         |
| Two shapes of one record    | `packages/shared/src/workflows/spr.ts` (`unmaskedSprDetailSchema`, `sprDetailSchema`) | The server builds the plain shape and sends the masked one, so a plain figure fails the typecheck and the contract test                                            |
| Mask last                   | `workflows.service.ts` (`WorkflowsService.spr`)                                       | The figures are masked as the answer leaves the service, so nothing in it reads a masked figure, and a decision reads the stored SPR                               |
| No shared copy              | `workflows.controller.ts` (`Cache-Control: no-store`)                                 | The answer depends on who asks, so no cache may keep one person's copy for another                                                                                 |
| Draw the server's mask      | `features/workflows/SprMoney.tsx`                                                     | The page draws a figure only when the server shows it, and the lock with its reason otherwise                                                                      |
