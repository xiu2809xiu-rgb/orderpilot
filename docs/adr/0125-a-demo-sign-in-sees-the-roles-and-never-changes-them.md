# ADR 0125: A demo sign-in sees the roles and never changes them

- **Status:** Accepted. Richie asked for it on 27 Dec 2026. The rule stands in the policy of area 4, which is Angelyn's, so GitHub asks them for a review of the pull request.
- **Date:** 2026-12-29
- **Story:** [#730](https://github.com/xiu2809xiu-rgb/orderpilot/issues/730)

## Context

The live demo has one button for each role and asks for no password. One of the nine is the System admin, whose role holds `roles.manage`. So any visitor could take a right away from a role, or copy one role over another, and whoever came next would find a demo in which Support, for example, opens no order.

Richie asked that the demo's System admin can see the roles and the permissions and cannot change them.

A session knows how it began: the demo flag is one of the claims of its access token ([ADR 0012](0012-sessions-and-rbac.md), decision 2). The account behind a demo button is the same one that a person on a laptop signs in to with a password.

## Decision

1. **A demo sign-in never holds `roles.manage`, whatever its role holds.** `NEVER_IN_A_DEMO_SESSION` in `packages/shared` names the permission in one place. The role keeps it in the matrix, where that cell stays locked on, and a person who signs in with a password changes the roles as before.
2. **How a person signed in decides, not the environment.** A laptop has both kinds of sign-in side by side, and the name of the environment says nothing about who is asking.
3. **Area 4's policy refuses it.** `DemoSessionRule` is the last rule of the policy that the permissions guard asks about a route. It comes after the role's own permission, so a role without the right is still refused for that reason. The refusal is a 403 like every other, and the audit trail keeps it with the reason "a demo sign-in never holds this permission". It covers the three routes that change the matrix: one cell, a data scope and a copy.
4. **Whoever does not say how the person signed in is refused.** The guard says it from the session. A caller that leaves it out gets a no, so that a forgotten field opens nothing.
5. **The actions that an area asks about itself are not covered.** They know a person and not a session. One of them needs this right, the change of an approval setup, and it has no route yet. Its route will ask for `roles.manage`, and is covered then.
6. **The session does not list the right.** The server leaves it out at a sign-in, at a refresh and at `GET /auth/me`. The web app draws what a person may do from that list, so the button, the switches and the line in Settings go by themselves.
7. **The page says why in one line.** Under the title, whoever may change the roles reads what a change does. The System admin of a demo sign-in reads "View only: a demo sign-in cannot change roles and permissions.", and everybody else that their role cannot. The large box that said "Read only" is gone.
8. **Whoever only reads sees a tick or nothing, not a switch.** A table of grey switches that do not move reads as broken, and a tick is found faster. A screen reader hears Yes or No. The padlocks stay with their reasons, because they tell the rule, and a padlock no longer moves the tick or the switch beside it out of the column's line.

## Consequences

- On the live site nobody can change the roles. Its compose file passes no `DEMO_PASSWORD`, so the demo accounts have no password there ([ADR 0086](0086-the-deployment.md), decision 6). The default in `.env.example` is public, so it must never be set on a server that others can reach.
- On 29 Dec 2026, before this was merged, the live site's matrix was compared with the defaults, and they were the same.
- On a laptop, whoever wants to change a role signs in with the email address and the password of the System admin.
- The browser tests can do so too: `signInAs(page, role, { by: "password" })`.
- The System admin of a demo sign-in can still disable an account, reset somebody's two-step, decide about profile pictures and, with a direct call, change how long a task may take. The nightly reset ([#731](https://github.com/xiu2809xiu-rgb/orderpilot/issues/731)) is meant to put these back.

## Alternatives rejected

- **Take the right from the System admin.** Then nobody could change a role any more, on a laptop either, and nobody could give the right back.
- **Decide by `DEMO_MODE` or `APP_ENV`.** On a laptop with the demo buttons on, a person with a password would be refused as well.
- **Hide the page from a demo sign-in.** Who may do what is part of what the demo is there to show.
- **Leave the switches and refuse at the press.** That is a button that fails.
