# Domain events: how to publish one and how to handle one

For the owners of areas 2, 3 and 4. A domain event tells the other areas that something happened, such as "this document was confirmed". Whoever publishes it does not know who listens, and whoever listens does not import the publisher. The reasons are in [ADR 0111](../adr/0111-domain-events-leave-through-an-outbox.md). The code is `apps/api/src/events`.

An event is a row in the table `OutboxEvent`, written in the same transaction as the change it tells of. After the commit a background job hands it to every handler of its name, usually within a second.

## The events today

| Event                | Published by                                     | Its data                                                                                             | Handled by |
| -------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | ---------- |
| `document.confirmed` | `DocumentEvents` in the documents module, area 1 | The final value of every field, and each line with its Business Central item                         | nobody yet |
| `document.reopened`  | `DocumentEvents` in the documents module, area 1 | Which document and which version, with no values. What was computed from that version is out of date | nobody yet |
| `check.completed`    | nobody yet: it is area 3's to publish            | The result of one check run (`checkCompletedSchema`)                                                 | nobody yet |

The shapes are in `packages/shared/src/event-data.ts`. What a check may use of a confirmed document is in [ADR 0087](../adr/0087-the-handoff-from-a-confirmed-document-to-the-checks.md).

## Handle an event

Write a provider that registers itself. Nothing has to be imported: the events module is global.

```ts
@Injectable()
export class ConfirmedDocumentChecks
  implements EventHandler<"document.confirmed">, OnModuleInit
{
  readonly name = "checks.document-confirmed";
  readonly event = "document.confirmed";

  constructor(
    @Inject(EventHandlers) private readonly events: EventHandlers,
    @Inject(CheckRunRepository) private readonly runs: CheckRunRepository,
  ) {}

  onModuleInit(): void {
    this.events.register(this);
  }

  async handle({ data }: EventOf<"document.confirmed">): Promise<void> {
    await this.runs.start(data.documentId, data.documentVersion);
  }
}
```

`handle` runs in a transaction that is already open. What your repositories write commits together with the note that you had this event, or not at all.

What you can rely on:

- **Your effect commits once,** however often the event is tried.
- **The events of one record come in the order they happened.** Two records can overtake each other.
- **An event is never given up.** When you throw, your writes are undone and you get the event again after 1 minute, then 2, 4 and so on, up to 55 minutes. While nobody uses the site each try waits for a look that comes once an hour ([ADR 0112](../adr/0112-the-database-sleeps-while-nobody-uses-the-site.md)). The other handlers do not run again.

What we ask of you:

- **Write to our own database and do nothing slower.** You have 5 seconds. For a model, a mail or Business Central, store a row and add a job with `Database.afterCommit`.
- **Do not catch a database error and go on.** PostgreSQL has undone everything you wrote by then, so the run counts as failed. For a row that may be there already, use `upsert` or `createMany` with `skipDuplicates`.
- **Write your audit row last.** Its writer holds one lock for the whole API until your commit.
- **Never change the `name`.** It is stored with each event you handled. A new name is a new handler, which gets the waiting events again.
- **Do not count on older events.** A new handler gets what is published or still waiting from then on. Read the records once for what came before.

## Publish an event

1. Give its name a line in `PUBLISHED_EVENT_NAMES` and a schema in `event-data.ts`. The compiler then asks for a line in `EventHandlers`.
2. Publish it in the transaction of the change, while you hold the lock of the record, and before you write the audit row.

```ts
await this.database.transaction(async () => {
  const run = await this.runs.finish(id);
  await this.events.publish({
    name: "check.completed",
    subject: { type: "check-run", id: run.id },
    revision: 1,
    data: run.result,
    occurredAt: run.finishedAt,
    actorUserId: null,
    traceId,
  });
  await this.audit.record(/* ... */);
});
```

- `publish` throws outside a transaction, and when the data does not fit its schema. Your change then rolls back.
- `revision` tells this event from an earlier one of the same name about the same record, such as the version the change gave it. The same three published twice are one event, for as long as the first is kept: until 7 days after it was delivered.
- An event is not a log. Put in what a listener needs and leave the rest where it is. If it holds values of a record that can be deleted, delete it with the record, as `DocumentEraseService` does: `EventPublisher.waitForHandlers` before you lock the record, `EventPublisher.forget` after.

## Do slow work in a job

A model, a mail, Business Central or a large file takes longer than a handler or a request may. Store what is to be done as a row, and add a job once that is stored. The job then does the work and stores the result:

```ts
const drawInvoiceSchema = z.object({ invoiceId: z.uuid() });

@Injectable()
export class DrawInvoiceJob extends QueueConsumer {
  constructor(
    @Inject(RunningProcess) running: RunningProcess,
    @Inject(RedisService) redis: RedisService,
    @Inject(InvoiceDrawings) private readonly drawings: InvoiceDrawings,
  ) {
    super(running, redis, { queue: "invoice-drawings", enabled: true });
  }

  async handle(job: Job): Promise<void> {
    const { invoiceId } = this.dataOf(job, drawInvoiceSchema);
    await this.drawings.draw(invoiceId);
  }

  /** By the clock: what was stored and has no drawing, because its job was lost. */
  protected override async sweep(): Promise<void> {
    await this.drawings.addWhatIsMissing();
  }

  protected failed(error: unknown): void {
    this.logger.error(
      { errorName: errorNameOf(error) },
      "An invoice could not be drawn",
    );
  }
}
```

- **The job runs in the worker** in both Docker stacks, and in the API under `pnpm dev`. You do nothing for that: `QueueConsumer` starts it where jobs run ([ADR 0111](../adr/0111-domain-events-leave-through-an-outbox.md), decisions 24 to 27).
- **Add it with `Database.afterCommit`,** `QueueService` and `takenInTime`, as `EventWakeUp` does. Redis can lose a job or be away, so the row says what is still to do, and the sweep finds it. It looks at start-up, then every minute, or once an hour while nobody uses the site.
- **Start no timer of your own that asks the database.** It would keep the live one awake, and its hours are counted. `sweep` knows when to rest.
- **A job can run twice.** Claim the row with a conditional update before you start, as `DocumentTextService` does.
- **A job carries ids, never values,** and `failed` writes no text that can quote one.

## Test it

`EVENT_DELIVERY_ENABLED` is `false` in the API tests, so nothing is delivered behind your back. Ask for it: `await t.app.get(EventDeliveryService).deliverDue()`. Then look at what your handler wrote. `apps/api/test/http/documents-events.test.ts` does this from the press of Confirm to a handler, and `apps/api/test/infrastructure/event-outbox.test.ts` shows the rules above on a real PostgreSQL.

## When an event does not arrive

The worker, or the API under `pnpm dev`, logs an error with the event's id, its name and the class of the error, and with the handler when it is a handler that failed. It never logs the data. The waiting events, oldest first:

```sql
SELECT "sequence", "name", "subjectId", "completedAt", "attempts", "lastError", "nextAttemptAt"
FROM "OutboxEvent" WHERE "deliveredAt" IS NULL ORDER BY "sequence";
```

- `completedAt` is null and `attempts` grows: master data did not answer, so the lines have no items yet. The event arrives by itself, within about 6 minutes of master data being back, or within the hour while nobody uses the site. If `lastError` is `ZodError`, the data does not fit its schema, and somebody has to repair that first.
- `completedAt` is set and `attempts` grows: a handler throws, or the data no longer fits its schema. Repair it, and the event arrives by itself, within about an hour.
- `attempts` is 0: the event waits its turn. An older event of the same record is still waiting, or master data failed for another event a moment ago.
- Nothing is delivered at all: the worker is not running, or `EVENT_DELIVERY_ENABLED` is `false`. Events are still stored, and go out once it is back or switched on.

An event is not what brings an open page up to date. That happens by itself for every stored change: see [live-updates.md](live-updates.md).
