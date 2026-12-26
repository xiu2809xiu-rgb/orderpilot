# ADR 0080: An operator script resets two-step for a locked-out administrator

- **Status:** Accepted on 16 Dec 2026: Richie left the call to the lead, who takes it as written. Angelyn, who co-owns the two-step code, may still look at decisions 3, 5 and 6.
- **Date:** 2026-12-16
- **Story:** [#389](https://github.com/xiu2809xiu-rgb/orderpilot/issues/389)

## Context

An administrator's reset (`POST /users/:id/two-step/reset`, ADR 0068 decision 9) cannot reach the administrator's own account, because a second person has to do it, and the demo data has one administrator. A sole administrator who turned two-step on with a password and then lost both the phone and the recovery codes has no way back in through the app. In production the route also refuses until the person is told (issue 390), so there it is no way back for anyone.

Someone who can run a command on the server and reach its database can already do far more than clear a second step: they can read every table and change a password hash directly. A script gives that person the one narrow thing they need, with a record, instead of hand-written SQL.

## Decision

1. **An operator script, not a route.** `pnpm --filter @orderpilot/api two-step:reset -- <email>` is built like `db:seed` (`prepare`, `tsc -p tsconfig.build.json`, then `node dist/users/operator/two-step-reset.js`). Nothing in the web app or the API's routes reaches it.
2. **Same effect as the route, from the same repositories.** In one transaction it takes the row lock (`lockForUse`), deletes the row (its challenges, recovery codes and lock go with it), and for an active two-step ends every session with `revokeAllForUser(id, "two-step-reset", at)`. A pending setup is removed and the sessions stay, as in the route, because a pending setup guards nothing. No row means nothing changes and no event is written. An unknown email changes nothing. The email is matched in lower case through `UserRepository.findByEmail`, as sign-in does.
3. **One audit event, by a system actor.** It goes through `AuditService.record` in the same transaction, so a failure leaves no half-done reset and the chain still verifies. The actor is `{ kind: "system", name: "operator script two-step:reset" }`, the action is `user.two-step-reset` (the route's, so the person's own history shows every reset in one place and the actor tells the two apart), the entity is the `User`, `ip` is null and the trace id is `operator-` and a fresh UUID. The summary names the script. `changes` carries `{ sessionsEnded }` or `{ wasOn: false, pendingRemoved: true }` as the route's do, never a secret and never the key `reason`, which the audit view masks for everyone but the unmasked readers (ADR 0075 decision 11).
4. **It works in production, on purpose.** It never calls `assertResetAllowedHere`. Running it already needs the server and the database, which give more power than the script adds, so refusing in production would only send the operator to raw SQL with no audit row.
5. **It tells the person, as the route does.** _Amended on 24 Dec 2026 (#649); it first said that nobody is told until the notice of #390 exists._ When the script turns off an active two-step, it writes the same notice as an administrator's reset, in the same transaction as the delete, the session end and the audit event, so all of them commit or none do. The notice keeps the role that did it, and the script has no role, so the notice says an operator did it: `AccountNotice` has a `byOperator` flag, `byRole` may be empty, and a CHECK makes exactly one of the two set. The person's page reads "An operator turned off your two-step verification on ...", and Got it marks it seen as for an administrator's. A pending setup is removed with no notice, as in the route, because nothing was taken away. An unknown email or no row writes nothing.
6. **Plain output.** It prints the email, what it found (two-step on, a pending setup, or none) and how many sessions ended. It never prints a secret, a setup key, a recovery code, a hash or an environment value. A failure prints only a configuration message, which names the file to create, or the error's name, because other messages can carry a connection string.
7. **Exit codes, said in the usage line.** 0 done or nothing to do, 1 no account has that email, 2 usage error (no email, extra argument, not an email), 3 could not run. The arguments are parsed with a zod email schema before any file is read or connection made, and a leading `--` from pnpm is dropped.
8. **Built by hand, from repositories.** The use case is a class (`TwoStepOperatorReset`) that takes the repositories, the audit writer and the database in its constructor, and the entry file takes them from the application context. No module changes, no Prisma outside repositories.

## Alternatives considered

- **Let an administrator reset their own account.** It removes the second person the rule exists to require.
- **A second administrator in the demo data.** It fixes the demo and nothing else: a real sole administrator is still stranded.
- **A route for it.** A route is reachable by a stolen session. A script needs the server.
- **A new audit action such as `user.two-step-reset-by-operator`.** It would tell the two apart by name, but the actor already does, and one action keeps a person's history in one place.
- **Raw SQL by hand.** No audit event and no session end, and it is easy to get wrong in a hurry.

## Consequences

- A locked-out sole administrator has a documented way back, which leaves one audit event and ends their sessions.
- Anyone who can run the script can clear anyone's two-step, and the person is told that an operator did it (decision 5, amended on 24 Dec 2026 by #649; before that nobody was told). The control is access to the server and the database.
- A change to the route's reset (for example a notice) has to be made here too, or the two drift apart. The script takes `AccountNoticeRepository` in its constructor, and calls `recordTwoStepResetByOperator`, the route's `recordTwoStepReset` for a role.
