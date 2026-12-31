# ADR 0112: The database sleeps while nobody uses the site

- **Status:** Accepted for [#716](https://github.com/xiu2809xiu-rgb/orderpilot/issues/716), on 27 Dec 2026. Richie, the team lead, decides whether to pay for more hours instead.
- **Date:** 2026-12-27
- **Amended:** 31 Dec 2026 ([#719](https://github.com/xiu2809xiu-rgb/orderpilot/issues/719)): a list that rested waits until the hand is still.
- **Story:** #716 (area 1, M6). It changes how often things look by themselves in [ADR 0036](0036-the-menu-is-declared-by-entries-and-planned-features-are-hidden.md), [ADR 0042](0042-the-order-state-machine-as-a-table.md), [ADR 0076](0076-reading-the-text-of-a-stored-pdf.md) and [ADR 0111](0111-domain-events-leave-through-an-outbox.md), and how long a sign-in lives in [ADR 0012](0012-sessions-and-rbac.md).

## Context

- The live site's database is Neon on its free plan ([ADR 0086](0086-the-deployment.md), decision 2). The plan gives [100 compute hours a month](https://neon.com/docs/introduction/plans). At the smallest size, a quarter of a compute, that is 400 hours awake. A month has about 730.
- A Neon database goes to sleep when nothing has asked it for five minutes, and [wakes in a few hundred milliseconds](https://neon.com/docs/introduction/compute-lifecycle). When the hours are used up it is switched off until the next billing period begins. Nothing in it is lost.
- **Ours never slept.** Docker asked the API every ten seconds whether it was ready, and that asked the database. Three sweeps looked at it every minute. An open page asked for its counts every 30 seconds and renewed its sign-in every 14 minutes, also with nobody in front of it.
- So the live site would have lost its database after about 17 days: around the middle of January, in the week of the technical review.

## Decisions

1. **On the server Docker asks the API whether it is alive, and not whether it is ready.** `/health/live` asks nothing else. A release still waits for `/health/ready`, which asks the database, Redis and the storage. `check-deploy-files.mjs` refuses a server file that goes back. The stacks on a computer and in CI keep the old check, because their database is never switched off.
2. **A note in Redis says that somebody uses the site** (`SiteUse`). A request of a signed-in person writes it, at most once a minute, and it counts for 15 minutes. A health check, the sign-in page and a robot that tries addresses write none. It is in Redis because the worker, which reads it, is another process, and because the database is what may rest.
3. **While the note counts, the sweeps look every minute, as before. Otherwise they look once an hour** (`SweepRhythm`). It is the first minute of the hour for all of them, so they wake the database once and not three times. A look that fails is tried again: three looks in that hour at most. When Redis cannot say whether somebody is there, they look. An event whose handler keeps failing waits 55 minutes at the longest and no longer an hour, so that the next look finds it due.
4. **A page that nobody has used for half an hour stops asking** (`apps/web/src/lib/presence.ts`), and a hidden tab stops at once. That is true for everything a page asks by itself: the live updates, the look every half minute that stands in for them, the renewal of the sign-in, and what it would ask when a timer of its own ends or the network comes back. A stream that is open stays until the server ends it, a quarter of an hour at most, because an open stream asks the database nothing.
5. **Such a page says so,** over its foot: "This page stopped updating after half an hour without use." It may be in sight on a second screen, and a person who only looks at it must not take it for the latest. The pointer, a tap, a key or a screen reader's focus brings it back: it renews its sign-in and asks for everything it shows. The notice stays for 0.7 seconds more, or the tap on it would press what lies under it.
6. **Somebody who comes back to a page first learns whose it is.** All tabs of a browser share one sign-in. Until now a hidden tab noticed within 14 minutes that somebody else had signed in at another one, because it renewed the sign-in by itself. Now it checks at the moment of the return (`ApiClient.catchUp`), and asks the server only when the sign-in was renewed or replaced at another tab meanwhile. Since [#715](https://github.com/xiu2809xiu-rgb/orderpilot/issues/715) a change saved in that short moment is not sent as the new person either ([ADR 0012](0012-sessions-and-rbac.md), note of 31 Dec 2026).

## Consequences

- **Measured on 27 Dec 2026** in a running stack of this change on GitHub, with the server's health check and with every statement to the database logged for three hours. One page was used and then left open in front. The page rested after half an hour, the note counted for a quarter of an hour more, and 45 minutes after the last use the statements stopped. From then on the database was left alone for 38 and for 60 minutes, and then for 42 until the measure came back to the page. Between them was one look, in the first minute of each hour. With the old health check and nobody there, its longest pause was ten seconds.
- **What waits longer while nobody uses the site, up to an hour:** a reminder, an escalation, and work the queue has lost (a document that was not read, an event that was not handed out). Once somebody signs in, the next look is within a minute. What a person starts, such as an upload or a confirm, never waits for a sweep.
- **The hours, by calculation and not measured on Neon:** one look an hour keeps the database awake for about six minutes, so about 73 hours a month. About 327 are left for people. A visit costs its own time and about 20 minutes after it, or 50 when the page is left open in front. The real figure is in Neon's console: [deploy.md](../deploy.md), section 3, says where.
- **An open tab no longer keeps a sign-in alive.** It ends seven days after somebody last used it, and not never.
- The first request after a rest waits for the database to wake, as ADR 0086 said it would.
- **A list that rested does not change just as the hand comes back.** The return asks for it at once, and since [#719](https://github.com/xiu2809xiu-rgb/orderpilot/issues/719) its new rows wait until the hand is still.
- `REST_AFTER_MS` in `presence.ts` is the one line to change if pages should follow for longer, for example with a database whose hours are not counted.

## Alternatives rejected

- **Pay for Neon's Launch plan.** Nothing to build, and about US$19 a month for a database that is always awake at the smallest size. It stays possible at any time, and nothing here would be in the way.
- **PostgreSQL on our own server.** No hours are counted there, but 2 GB does not carry it beside the API, the worker and the PDF readers (ADR 0086).
- **Look less often, always.** Every ten minutes would still keep the database awake for half of the time, and reminders would be late while people work.
- **Plan one job for the moment each reminder is due.** Exact, and no look at all. But Redis can lose a job, so a look would still be needed, and area 2's sweep would have to change.
- **Take a stored change as the sign that somebody is there.** The live updates already tell of those (ADR 0111, decision 15). A person who only reads stores nothing, and their reminders would be late.
- **Let a page rest without a word.** Shorter, and somebody would read an old number from a second screen.
