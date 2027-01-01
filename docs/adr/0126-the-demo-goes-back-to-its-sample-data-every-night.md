# ADR 0126: The demo goes back to its sample data every night

- **Status:** Accepted. Richie asked for it on 27 Dec 2026. It empties the demo's audit trail as well, which touches area 4, Angelyn's.
- **Date:** 2026-12-30
- **Story:** [#731](https://github.com/xiu2809xiu-rgb/orderpilot/issues/731)
- **Amends:** [ADR 0086](0086-the-deployment.md), decisions 7 and 11: the seed no longer runs once only, and the nightly copy is now also what a reset needs first.

## Context

Anybody can open the live demo and work in it as any of the nine roles. What they did stayed: orders with odd names, uploads, disabled accounts, changed task times. The sample data drifted apart as well. The sample orders are worked out for today each time somebody asks, but the tasks and steps stored with them kept the dates of the day of the seed.

Richie asked that the live demo goes back to the clean sample set every night, that orders typed in it go too, and that this only ever touches the demo's database.

The server already had a timer. At 03:30 in Singapore it copies the database into a file and into a bucket. One server runs one copy of the site.

## Decision

1. **The seed makes the clean set, as on the first day.** The reset empties the tables and runs the same seed. So there is one sample set, and a change of the seed reaches the live demo with the next night. One table keeps rows: what real AI providers were asked, because the daily limit counts from it ([ADR 0089](0089-a-daily-call-and-cost-ceiling-on-real-ai-providers.md)). The mock's rows go.
2. **The settings and the database must both say that this is the demo.** The settings must have `APP_ENV=demo`, `DEMO_MODE` on and `DATA_ORIGIN=synthetic`. A copied setting can be wrong, so the database is asked too: the seed must have started its audit trail, and it may hold no account but the demo's nine. It is asked before the site is stopped, and once more in the transaction that empties it. Nothing switches this off.
3. **No route can do it.** It is a script of its own, in the image that applies the migrations. No module of the app provides the class that empties the tables.
4. **It happens whole or not at all.** One transaction empties the tables, seeds them and writes the audit event `demo.reset`, which names the copy. If anything fails, the demo is as it was. The tables are named one by one from the generated client, without `CASCADE`, so a table that is not ours is never emptied because it points at one of ours. The transaction gives up after ten seconds behind somebody else's lock.
5. **The stored files and Redis go only after that.** Nothing points at them any more by then. If the store or Redis does not answer, the demo is reset all the same, and the script says what is left and ends with a code of its own.
6. **It works over the database's direct address.** The nightly copy is made over that one, so what is emptied is what was saved. The script first checks that it names the same database as the site's own address, which goes through Neon's pooler.
7. **No reset without a copy.** `backup.sh` hands over the name of the copy that it has just made and uploaded, and `reset-demo.sh` reads that copy to its end before anything else. A second copy of one day gets the time in its name, so it never takes the place of the first.
8. **Only at night, or when a person asks.** The timer makes up for a night on which the server was off, as soon as it runs again. So the script looks at the clock: from 03:00 to 04:59 in Singapore it resets, and at any other hour it only makes the copy. By hand it is `bash backup.sh reset`. `DEMO_RESET=off` in the server's `.env` holds it.
9. **The site is stopped for it, and starts again whether it worked or not.** The checks come before the stop, so a refusal touches nothing. Afterwards the same containers start again, also when the reset failed or was stopped. Only a script that is killed outright, on a server that goes on running, would leave the site stopped. The look from outside (13) is red then. The API and the worker have `restart: always`, because a server that restarts in that moment would leave them stopped with `unless-stopped`. In two rehearsals on GitHub machines the site was away for 7 and 8 seconds. The live server is smaller and its database is not beside it, so expect more there.
10. **A release, a copy and a reset take turns.** Each of them stops, starts or saves what another one changes. The folder on the server is the lock.
11. **An open page says what happened.** When a page renews a session from before the reset, the server answers with a code of its own, `DEMO_RESET`. A dialog then says that the demo started fresh and that what was entered before is gone. It has one button, to the sign-in page. A session that merely ran out keeps the page and what was typed. Here neither is kept: the page's records are gone, and so are this person's drafts in the browser.
12. **The sign-in page says it beforehand,** in one sentence, and only while it is true: when the last reset is less than 36 hours old.
13. **A missed night is seen.** A server on which nothing ran says nothing. So a workflow asks the live site at 04:20 when it was last reset, and is red when that night had none. No reset runs without a copy, so this watches the copy too.
14. **The test inbox is emptied too** (1 Jan 2027, [#812](https://github.com/xiu2809xiu-rgb/orderpilot/issues/812)), when the site runs again and the demo is fresh, also when the reset left something over (code 5). A restart is enough, because it empties the folder that the messages are in. If it does not restart, the script says so and ends with an error. A reset that changed nothing, or was cut off, leaves the messages. Each is gone after a day anyway.

## Consequences

- What anybody entered is gone the next morning, also what the team entered for a test. Whoever needs it longer holds the reset, as [docs/deploy.md](../deploy.md) says.
- Everybody is signed out at night.
- **The demo's audit trail is emptied too.** It starts again with the seed's events and ends with the one of the reset, which says how many events went and which copy holds them. The trigger that keeps the trail append-only is off inside that one transaction only. On a real system this would be wrong, and decision 2 is what keeps it to the demo.
- A disabled account, a changed task time and a two-step that somebody reset, which [ADR 0125](0125-a-demo-sign-in-sees-the-roles-and-never-changes-them.md) left open, are right again each morning.
- The copies stay where they were: seven days on the server, and in the bucket until somebody deletes them. The documents bucket keeps the old version of a deleted file, as before.
- Before a copy is put back by hand, the reset must be held. Otherwise the next night takes it away again.
- A new table with stored files must be named in `DemoResetRepository.fileKeys()`. A unit test reads the schema files for a field `objectKey`, which both tables with files have today, and fails until it is.
- It costs nothing extra. The nightly copy woke the database before this too. In the rehearsal a night made it send 1.5 MB and write 0.9 MB of change history, and Neon's free plan gives 5 GB of traffic a month and 1 GB of history.

## Alternatives rejected

- **A job inside the app.** The running app would hold the code that empties every table, one mistake away from a route.
- **Load a stored copy of a clean state.** It would be a second sample set, with old dates, and wrong after the next migration.
- **Build the clean state beside the live one and swap the two.** The site would be away for less time, but every connection, migration and copy would have to know two names.
- **A workflow on GitHub that signs in to the server.** A timer on the server needs no key and does not wait for GitHub.
- **Keep the audit trail.** It holds words that visitors typed, and it would tell of orders that are gone.
- **Delete only what visitors made.** They change the sample rows too, and nothing marks every such change.
- **Reset beside a running API.** Somebody's save could land between the old data and the new.
