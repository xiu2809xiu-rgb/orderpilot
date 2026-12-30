# ADR 0111: Domain events leave through an outbox

- **Status:** Accepted for P-15, on 27 Dec 2026. All three steps are built: the outbox, its delivery and the first two events, live updates in the browser, and the worker, which runs the background jobs.
- **Date:** 2026-12-27
- **Amended:** 31 Dec 2026 ([#719](https://github.com/xiu2809xiu-rgb/orderpilot/issues/719)): decisions 16, 18 and 19. A list waits for the person however the news came, and while its stream is open a page asks for no list by the clock.
- **Story:** [P-15](https://github.com/xiu2809xiu-rgb/orderpilot/issues/30) (#30, area 1, M4). It publishes the two document events of [ADR 0087](0087-the-handoff-from-a-confirmed-document-to-the-checks.md), to which Iok Teck agreed for area 3 on 30 Dec 2026. Azri (area 2) can still change it. How to use it: [domain-events.md](../architecture/domain-events.md) for events, [live-updates.md](../architecture/live-updates.md) for pages.

## Context

- Areas 2, 3 and 4 wait for events. Until now a confirmed document wrote an audit row and nothing else, so no rule could start by itself.
- A change and the message about it live in two stores, PostgreSQL and Redis. A message sent before the commit can tell of a change that is then rolled back. One sent after the commit is lost when the process stops between the two.
- BullMQ already carries the reading of documents and the workflow sweep. Its default is "at least once", so whoever listens must bear a repeat.
- The data of `document.confirmed` names the Business Central item of each line. Finding it asks master data, which can be a slow or absent Business Central, and a person who presses Confirm must not wait for that.
- Several people work on one order, and a page showed what was true when it was opened. Since #703 the counts ask again every 30 seconds. Everything else stayed old until somebody loaded the page again.

## Decisions

### Step 1: the outbox

1. **An event is a row, written in the transaction of its change.** `EventPublisher.publish` refuses to run outside a transaction. A rollback takes the event with it, and after a commit it cannot be lost. The row (`OutboxEvent`) holds the envelope of `domainEventSchema` and the state of its delivery.
2. **One shape for each event, in `packages/shared/src/event-data.ts`.** A name can be published once it has a line there, so a publisher and its consumers read the same type. The data is parsed on the way in and again on the way out. Three names have a line: `document.confirmed`, `document.reopened`, and `check.completed`, which is area 3's and which nobody publishes yet.
3. **A key drops a repeat.** The key is the name, the record's id and the record's revision, and it is unique. The same event published twice is stored once, for as long as the first one is kept.
4. **Redis only wakes the delivery.** `Database.afterCommit` runs work once the transaction has committed, and never after a rollback. The publisher uses it to add one small job that carries no event, only a trace id. When Redis is away the event waits in PostgreSQL, and a sweep every minute delivers it. So Redis never holds the only copy. While nobody uses the site the sweep looks once an hour, and an event that waits to be tried again waits for that look ([ADR 0112](0112-the-database-sleeps-while-nobody-uses-the-site.md)).
5. **The effect of a handler commits once.** Each handler runs in a transaction of its own that first records "this handler has this event" (`EventDelivery`). A crash rolls both back and the handler runs again. Two deliveries at once cannot both do the work. The note is written again at the end, and that is a check too: PostgreSQL gives up a transaction at its first error and then undoes it at the commit without saying so. A handler that caught such an error would lose its work while the event counts as delivered.
6. **Events of one record are delivered in order.** The publisher holds the record's lock, so their sequence is the order they happened in, and a later event waits for the earlier one. An event of another record does not wait for one that failed.
7. **A failure waits and is tried again, and is never given up.** A run gives each event one try, so it ends whatever fails in it. After a failed one the event waits 1 minute, then 2, 4 and so on, up to 55 minutes. Every handler of an event is tried even when one fails, and those that finished do not run again. Each failure is logged as an error with the class of the error and never its text, which can quote the data.
8. **A handler only writes to our own database,** in 5 seconds at the most. Slow or outside work (a model, a mail, Business Central) is a row plus a job of its own, added through `afterCommit`.

### Step 1: the two events

9. **`document.confirmed` is completed before any handler sees it.** It is stored with its lines unmatched and marked incomplete. The delivery first asks the orders module to match the part numbers, outside a transaction, and stores the answer once, so that every consumer sees the same items. While master data cannot be read the event waits: 1 minute, 2, 4, then 5 each time, so that it follows soon after master data is back. After one failed look-up the run asks no more, so a Business Central that hangs does not hold up the events that need nothing from it. A line is never called unmatched because a look-up failed.
10. **The contract of ADR 0087 changes in two places.**
    - `currency`, `unitPrice` and `amount` can be null. A packing list prints none of them, and ADR 0087 left that open until areas 2 and 3 agree. The schema ties it to the type's field set: once the fields were read, a value the type always has is never null, and one it never has is always null. An AWB, a bill of lading or another type carries no currency, no lines and no fields.
    - `document.reopened` carries no values: only the document, its type, the version that was reopened, its order, when and by whom. A consumer marks what it computed from that version, or an earlier one, as stale, and needs nothing else.
11. **The version is the one after the confirm.** A consumer keeps the highest version it has seen for a document.
12. **A deleted document takes its `document.confirmed` events with it,** in the same transaction, because they hold its values. The delete first waits for a handler that is at work on one, and only then locks the document. So a handler may lock the document too, or store a row that refers to it, and the two never wait for each other. `document.reopened` holds no value and stays. Delivered events are removed after 7 days.
13. **The delivery is a background job like the others** (decision 24 says where they run), and `EVENT_DELIVERY_ENABLED` can switch it off. Events are still stored then, and wait.

### Step 2: live updates

14. **An open page is told which lists have changed, and asks for them again itself.** `GET /api/v1/live` is an answer that stays open, one for each tab, and carries server-sent events. A message names lists by their routes, such as `orders` or `drafts`, and nothing else: no record, no person and no value. The page then asks through the route it always uses, which checks the role and masks the values. A role hears only of the lists it may read.
15. **The database layer tells of a change, not the modules.** `Database` notes which tables a transaction wrote, and tells them once it has committed. `live-tables.ts` says which lists read each table. A new table does not compile until somebody decides that, and an HTTP test fails when a live route reads a table that is not named for it. So a module has nothing to publish, and cannot forget to.
16. **Redis carries the names of the tables to every API process,** and keeps none of them. A stream is open only while its process hears the others: when Redis goes away all streams end, and none opens until it is back. A page asks for everything it shows when its stream opens, so nothing that changed in between is missed. While its stream is closed nobody tells it of a change. The page then looks every 30 seconds for the lists and counts it shows, for as long as somebody is there. A page about one record waits for the next stream.
17. **A stream ends when the rights behind it may have changed:** with its access token, with a sign-out or a closed account, and with any change to the role permissions. The page then comes back through the guards.
18. **Its limits:** eight streams for one sign-in, where a ninth ends the oldest, 50 for one account and 500 for one process. The nine demo accounts are shared, so one of them can have many tabs open at once, and all nine together still leave room. Changes within a quarter of a second are one message. A page that leaves 64 KB unread is let go. A sign of life goes out every 25 seconds, because nginx ends an answer that says nothing for 60. A page looks every ten seconds whether its stream still speaks, and gives up one that has said nothing for 70. It goes by the clock on the wall, because its timers can stand still while the computer sleeps. A tab nobody looks at gives its stream up after 5 seconds.
19. **What a page does depends on what people do there.** A count in the frame changes at once. A list takes the new answer once nobody is in the middle of something: no unsaved words, no open dialog or menu, no pointer or key used in the last second. A hand that never rests holds it back for ten seconds. That holds however the news came, so nothing else asks for a list in the background, and an answer that arrives when the person has just begun something waits as well. Two things still ask by the clock, and neither moves a row: a document that is being read, and the figures beside an order's line, because nobody tells of a change in Business Central. The count of a list that the open page shows waits for that page and comes with its answer, so a number never runs ahead of the rows it stands for. The bell's lists keep their rows while the bell is open. A page about one record stays as it is and says "Something on this page has changed", with the button "Show the latest". That notice floats over the foot of the page, because the bars with Save and Approve stay at its top. It moves nothing, except a control that has the focus and would be behind it. A page that nobody has used for half an hour asks for nothing at all, and says so there ([ADR 0112](0112-the-database-sleeps-while-nobody-uses-the-site.md)).
20. **A record page does not change under a person, because people decide on it.** They confirm, approve and send there. Only a page that opened less than five seconds ago and holds no form takes a change by itself: nobody has read it yet. Several of these pages send the version they hold when the button is pressed, and the server refuses an old one. If a new answer were swapped in unseen, its version would come along, and the server could not refuse a decision about something the person never read.
21. **"Show the latest" draws the page anew.** A form copies its record when it opens and not again, so a new answer alone would never reach it. What was typed against the old record is dropped, after a second question. The form kit knows what is not saved. A small form with a state of its own, such as the one that confirms a payment, says so with `UnsentText`.
22. **The API's request limit goes from 300 to 1,200 a minute,** for each route and client address. One address is often a whole office, and each of its open pages asks again when a colleague changes something. The limit on signing in stays at 20.
23. **Live updates ask only for the person a page belongs to.** All tabs of a browser share the cookies, so somebody else may have signed in at another one, or the same person in another role. Before a page asks for what changed, it compares the CSRF cookie with the one it knows. If that is another one it first asks who is signed in, and goes over to them as it does at a change of role. Since [#715](https://github.com/xiu2809xiu-rgb/orderpilot/issues/715) a change that somebody saves in such a tab is checked the same way ([ADR 0012](0012-sessions-and-rbac.md), note of 31 Dec 2026).

### Step 3: the worker

24. **The worker does the background jobs.** It reads documents and their fields, sends reminders and escalations, and hands out events. It is the API's image with another command. It boots the same modules and serves no request, because the jobs need nearly all of them: the documents, the orders, the AI gateway, master data and the audit trail. A reader that takes all the memory it may have then ends a job, and not the requests of people at work.
25. **The file that starts a process says what it is:** an API, a worker or a script. `RunningProcess` answers from that whether it takes jobs. Until now a job looked for an HTTP server to find out, and a worker has none. A script, such as the seed, takes none. A file that does not say what it is does not compile.
26. **One base class for every job** (`QueueConsumer`). It has the connection, the sweep at the start and every minute (once an hour while nobody uses the site, ADR 0112), the check of what a job says, and an end that waits five seconds at the most. A job says what to do and what its log line may quote. Each of the five had its own copy of the rest.
27. **The API does the jobs too, unless it is told not to** (`API_RUNS_JOBS`). So `pnpm dev` and the tests need no second process. Both compose files say `false`, and `check-deploy-files.mjs` refuses the server's file without it. Two processes at work at once do no harm: a job goes to one of them, and what both sweeps find is done once.
28. **The worker is healthy for as long as Redis answers it,** and a release waits for that as it waits for the API ([ADR 0086](0086-the-deployment.md), decision 8). Without the worker nothing is read and no reminder goes out, and no page would say why. It does not ask the database, because a question every ten seconds would keep the live one awake, and its hours are counted.

## Alternatives rejected

- **Add a BullMQ job after the commit.** Simple, and it loses the event when the process stops in between, with nothing left that knows.
- **An event emitter in memory.** The same loss, and it cannot reach a second process.
- **PostgreSQL's LISTEN and NOTIFY.** A notice nobody hears is lost, and the live site's database sits behind a pooler in transaction mode, which does not carry it.
- **Redis Streams or a message broker.** A second store to keep in step with the first, for a few hundred events a day.
- **One job for each event and handler.** BullMQ would retry each one, and what is still to do would be written in two places.
- **Each consumer matches part numbers itself.** Two look-ups at two times can disagree, and the shape of ADR 0087 promises the item with the event.
- **Match the part numbers in the confirm.** A slow Business Central would hold the document's lock and the person.
- **Give up after some tries and keep a list of dead events.** Nobody would look at the list. A record whose event is stuck shows as an error in the log every hour until it is fixed.

For live updates:

- **Send the new values in the message.** Each role sees other values and other masks, so the stream would have to do that work a second time, and a mistake in it would leak.
- **WebSocket.** Nothing goes from the page to the server here. A plain answer passes the guards, the cookies and the two proxies as every other one does.
- **Tell pages with domain events.** Every module would have to publish one for each change that a page shows, and a forgotten one would show only as a page that stays old.
- **Go on asking for the counted lists every 30 seconds beside the stream,** as step 2 did until #719. That answer waited for nobody, so a row could still move just as somebody pressed it.
- **Tell pages from the audit trail.** It records refusals as well, and leaves out what is not audited by decision, such as a person's availability ([ADR 0070](0070-availability-on-the-avatar.md)).
- **Only ask every few seconds.** That is many requests that find nothing, and a page about one record would still need the notice.
- **Swap in the new answer while nothing is typed.** People decide by reading too. Decision 20 says what goes wrong.
- **Say nothing for some seconds after a person's own press.** A colleague's change in those seconds would then come in unseen.

For the worker:

- **Only the modules that a job needs.** It would start with less memory, but a module that is forgotten shows only when its job runs. The whole graph takes about 150 MB at rest, as the API does.
- **No setting: the worker does the jobs and the API never does.** Then `pnpm dev` starts two processes, and every test that waits for a job boots a second application.
- **One worker for each queue.** The server has 2 GB for everything.

## Consequences

- The outbox adds two tables and one setting, and no route or permission. No screen shows it.
- A handler that keeps failing holds back the later events of that one record. That is on purpose: a consumer that saw "reopened" before "confirmed" would keep a stale result.
- A handler added later does not get the events that were delivered before it. It reads the records once, then follows the events.
- A stored event that no longer fits its schema waits like any failure. A change to a shape must accept every event that is still waiting, however old it is.
- The outbox holds what the document's fields hold, prices included, so nothing but the delivery reads it.
- One run takes the events one after the other, so a slow handler delays the events behind it by its 5 seconds. A few hundred events a day leave room for that.
- **Going back to an older image:** it knows neither table. A document that was confirmed by the new image and is deleted while the old one runs leaves its event behind, with its values. The new image removes it once it is back and 7 days have passed since the event was delivered.

For live updates:

- One route and no table, setting or permission. A page asks again when any record of its list changed, also when it is not the one it shows. An answer that looks the same changes nothing and says nothing.
- A person with two tabs on one record gets the notice in the other tab for a change of their own.
- A row that is written through its parent, or removed with it, is told as a change of the parent only. Today every such child belongs to lists that its parent names too.
- SQL written by hand passes the database layer unseen. A repository that changes rows that way has to change the same record through the client too. The one that does so today, which confirms many fields of a document at once, does.
- The audit trail is not live. Every change writes to it, so a page that followed it would never rest.
- An end-to-end test can no longer wait for Playwright's "networkidle", because one request stays open. `untilQuiet` in `apps/e2e/src` takes its place.

For the worker:

- While the worker is away an upload stays at its first step, and reminders and events wait. All of it goes on by itself when the worker is back, and nothing is lost.
- A read that is under way when the worker stops is not taken up again. The worker waits five seconds for it. After that the page goes on saying that the document is being read, until the time limit of that step: 5 minutes for the text, and 23 for the fields with the default settings. Then it says that the time ran out, and offers another try. It was the same when the API did the jobs. With the Mock AI a read is over in a few seconds.
- The worker is a second process with connections to PostgreSQL, Redis and the storage. On the server its limit goes from 384 to 640 MB, because it reads the documents now (ADR 0086, decision 12).
- What the worker stores reaches open pages like any other change: it tells of it through Redis (decision 16).
- **Going back to an older image:** its API does not know the setting and runs the jobs itself, and its worker runs none. So a roll-back works without a change on the server.

## Not built

Left out of step 1:

- **A document confirmed first and linked to an order later.** `orderNo` is what is known at the confirm. The proposal is a small `document.linked` event, once area 3 needs it. Publishing `document.confirmed` again would need a new version of a document nobody changed.
- **A deletion told to consumers.** A consumer that keeps values of a document will need to hear that it was deleted. Nobody keeps any today.
- **Order events, and a measure of how many events wait.**

Left out of step 3:

- **A page that says when no worker listens.** BullMQ can count the consumers of a queue, so the System page could say that reading is paused. Today only the container's health and the logs say so.
- **Failed jobs in Sentry.** What such an error says can quote a document, so only the worker's log tells of it. Sentry gets the errors of requests, as before.
- **Sweeps that rest while nobody uses the site.** Each one asked the database once a minute, wherever it ran, so the live database never slept. They came with #716 ([ADR 0112](0112-the-database-sleeps-while-nobody-uses-the-site.md)).
