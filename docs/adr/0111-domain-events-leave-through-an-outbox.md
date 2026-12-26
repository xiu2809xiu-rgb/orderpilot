# ADR 0111: Domain events leave through an outbox

- **Status:** Accepted for P-15, on 27 Dec 2026. Step 1 of 3 is built: the outbox, its delivery and the first two events. Live updates (step 2) and the worker (step 3) add their decisions here.
- **Date:** 2026-12-27
- **Story:** [P-15](https://github.com/xiu2809xiu-rgb/orderpilot/issues/30) (#30, area 1, M4). It publishes the two document events of [ADR 0087](0087-the-handoff-from-a-confirmed-document-to-the-checks.md), which is still a proposal that Iok Teck (area 3) and Azri (area 2) can change. How to use it: [domain-events.md](../architecture/domain-events.md).

## Context

- Areas 2, 3 and 4 wait for events. Until now a confirmed document wrote an audit row and nothing else, so no rule could start by itself.
- A change and the message about it live in two stores, PostgreSQL and Redis. A message sent before the commit can tell of a change that is then rolled back. One sent after the commit is lost when the process stops between the two.
- BullMQ already carries the reading of documents and the workflow sweep. Its default is "at least once", so whoever listens must bear a repeat.
- The data of `document.confirmed` names the Business Central item of each line. Finding it asks master data, which can be a slow or absent Business Central, and a person who presses Confirm must not wait for that.

## Decisions

### Step 1: the outbox

1. **An event is a row, written in the transaction of its change.** `EventPublisher.publish` refuses to run outside a transaction. A rollback takes the event with it, and after a commit it cannot be lost. The row (`OutboxEvent`) holds the envelope of `domainEventSchema` and the state of its delivery.
2. **One shape for each event, in `packages/shared/src/event-data.ts`.** A name can be published once it has a line there, so a publisher and its consumers read the same type. The data is parsed on the way in and again on the way out. Three names have a line: `document.confirmed`, `document.reopened`, and `check.completed`, which is area 3's and which nobody publishes yet.
3. **A key drops a repeat.** The key is the name, the record's id and the record's revision, and it is unique. The same event published twice is stored once, for as long as the first one is kept.
4. **Redis only wakes the delivery.** `Database.afterCommit` runs work once the transaction has committed, and never after a rollback. The publisher uses it to add one small job that carries no event, only a trace id. When Redis is away the event waits in PostgreSQL, and a sweep every minute delivers it. So Redis never holds the only copy.
5. **The effect of a handler commits once.** Each handler runs in a transaction of its own that first records "this handler has this event" (`EventDelivery`). A crash rolls both back and the handler runs again. Two deliveries at once cannot both do the work. The note is written again at the end, and that is a check too: PostgreSQL gives up a transaction at its first error and then undoes it at the commit without saying so. A handler that caught such an error would lose its work while the event counts as delivered.
6. **Events of one record are delivered in order.** The publisher holds the record's lock, so their sequence is the order they happened in, and a later event waits for the earlier one. An event of another record does not wait for one that failed.
7. **A failure waits and is tried again, and is never given up.** A run gives each event one try, so it ends whatever fails in it. After a failed one the event waits 1 minute, then 2, 4 and so on, up to an hour. Every handler of an event is tried even when one fails, and those that finished do not run again. Each failure is logged as an error with the class of the error and never its text, which can quote the data.
8. **A handler only writes to our own database,** in 5 seconds at the most. Slow or outside work (a model, a mail, Business Central) is a row plus a job of its own, added through `afterCommit`.

### Step 1: the two events

9. **`document.confirmed` is completed before any handler sees it.** It is stored with its lines unmatched and marked incomplete. The delivery first asks the orders module to match the part numbers, outside a transaction, and stores the answer once, so that every consumer sees the same items. While master data cannot be read the event waits: 1 minute, 2, 4, then 5 each time, so that it follows soon after master data is back. After one failed look-up the run asks no more, so a Business Central that hangs does not hold up the events that need nothing from it. A line is never called unmatched because a look-up failed.
10. **The contract of ADR 0087 changes in two places.**
    - `currency`, `unitPrice` and `amount` can be null. A packing list prints none of them, and ADR 0087 left that open until areas 2 and 3 agree. The schema ties it to the type's field set: once the fields were read, a value the type always has is never null, and one it never has is always null. An AWB, a bill of lading or another type carries no currency, no lines and no fields.
    - `document.reopened` carries no values: only the document, its type, the version that was reopened, its order, when and by whom. A consumer marks what it computed from that version, or an earlier one, as stale, and needs nothing else.
11. **The version is the one after the confirm.** A consumer keeps the highest version it has seen for a document.
12. **A deleted document takes its `document.confirmed` events with it,** in the same transaction, because they hold its values. The delete first waits for a handler that is at work on one, and only then locks the document. So a handler may lock the document too, or store a row that refers to it, and the two never wait for each other. `document.reopened` holds no value and stays. Delivered events are removed after 7 days.
13. **The delivery runs in the API process that serves requests,** as the other jobs do today, and `EVENT_DELIVERY_ENABLED` can switch it off. Events are still stored then, and wait. Step 3 moves all jobs to the worker.

## Alternatives rejected

- **Add a BullMQ job after the commit.** Simple, and it loses the event when the process stops in between, with nothing left that knows.
- **An event emitter in memory.** The same loss, and it cannot reach a second process.
- **PostgreSQL's LISTEN and NOTIFY.** A notice nobody hears is lost, and the live site's database sits behind a pooler in transaction mode, which does not carry it.
- **Redis Streams or a message broker.** A second store to keep in step with the first, for a few hundred events a day.
- **One job for each event and handler.** BullMQ would retry each one, and what is still to do would be written in two places.
- **Each consumer matches part numbers itself.** Two look-ups at two times can disagree, and the shape of ADR 0087 promises the item with the event.
- **Match the part numbers in the confirm.** A slow Business Central would hold the document's lock and the person.
- **Give up after some tries and keep a list of dead events.** Nobody would look at the list. A record whose event is stuck shows as an error in the log every hour until it is fixed.

## Consequences

- Two tables, one setting and no new route or permission. No screen shows the outbox.
- A handler that keeps failing holds back the later events of that one record. That is on purpose: a consumer that saw "reopened" before "confirmed" would keep a stale result.
- A handler added later does not get the events that were delivered before it. It reads the records once, then follows the events.
- A stored event that no longer fits its schema waits like any failure. A change to a shape must accept every event that is still waiting, however old it is.
- The outbox holds what the document's fields hold, prices included, so nothing but the delivery reads it.
- One run takes the events one after the other, so a slow handler delays the events behind it by its 5 seconds. A few hundred events a day leave room for that.
- **Going back to an older image:** it knows neither table. A document that was confirmed by the new image and is deleted while the old one runs leaves its event behind, with its values. The new image removes it once it is back and 7 days have passed since the event was delivered.

## Not in step 1

- **A document confirmed first and linked to an order later.** `orderNo` is what is known at the confirm. The proposal is a small `document.linked` event, once area 3 needs it. Publishing `document.confirmed` again would need a new version of a document nobody changed.
- **A deletion told to consumers.** A consumer that keeps values of a document will need to hear that it was deleted. Nobody keeps any today.
- **Order events, and a measure of how many events wait.**
