# ADR 0036: The menu is declared as entries in modules, and planned features are left out

- **Status:** Accepted
- **Date:** 2026-11-02
- **Amended:** 27 Dec 2026 ([#723](https://github.com/xiu2809xiu-rgb/orderpilot/issues/723)) by [ADR 0114](0114-each-part-of-a-page-shows-one-main-thing-on-a-plain-ground.md): decision 2. Home has no tiles any more. A menu entry still declares its count itself, and `useListCount` still holds the one query key for a list.
- **Amended:** 30 Dec 2026 ([#755](https://github.com/xiu2809xiu-rgb/orderpilot/issues/755)): what the bell counts, in the second amendment at the end.
- **Amended:** 31 Dec 2026 ([#719](https://github.com/xiu2809xiu-rgb/orderpilot/issues/719)): decisions 3 and 4 of the first amendment. The live updates bring a count, and it has no clock of its own any more.
- **Amended:** 1 Jan 2027 ([#155](https://github.com/xiu2809xiu-rgb/orderpilot/issues/155)) by [ADR 0135](0135-one-list-says-where-each-spr-stands.md): a count can belong to some of the roles that see its entry, and the entry then opens the rows that wait, with the samples among them named.
- **Story:** P-39, module navigation showing only what is real (issue 125). Amended by #703, at the end

## Context

The sidebar grouped one entry per feature under four headings, with Home and Settings hard-coded around them. Prompt 004 asks for the modules an ERP user expects (Sales, Purchasing, Warehouse, Finance, Documents, Master data, Reports, System), a count on every entry that holds waiting work, and several entries from one feature (Users and Roles are two tabs of one page). Prompt 003 asks that a reviewer never reaches a screen that is only a placeholder. Both touch the same list, and a menu built twice is what prompt 004 forbids.

## Decision

1. **A feature declares `menu: MenuEntry[]`**, not one group and one icon. An entry names its id, module, label, route (a `?tab=` when it is one tab of a page), icon, an optional permission on top of the feature's, and an optional count. `MODULES` holds the nine modules in reading order. `menuFor(session)` is the one function the sidebar, the mobile sheet and the palette's Go to list call, and a module with no entry for the role is dropped. Home is an entry in the Home module, not hard-coded.
2. **A count is a query the tile already makes.** `useListCount` holds the one query key for a list's `meta.total`, so a home tile and a menu entry can never disagree. A role that may not read the list makes no request. The count is part of the link's accessible name.
3. **A feature that is still a placeholder says `planned: true`.** The registry (`reachableFeatures`) leaves it out of the menu, the routes, the palette, the home page and the breadcrumbs, so its address shows the same not-found page as any unknown address. The story that builds the page deletes the line.
4. **Developers can bring planned features back** with `VITE_SHOW_PLANNED=true` in the root `.env`. It needs a development build (`import.meta.env.DEV`), it is off by default, and tests stub it. A production build does not contain the placeholder page or its text (`planned.json`): the page is imported only when `DEV` is true, and `pnpm budget` fails if any sentence of `planned.json` is in a built file.

## Consequences

- A story that adds a screen adds its entry in its own feature's `index.ts`. No shell file changes.
- Roles with few modules have a short menu (System admin sees System only). That is honest for now and grows as stories declare entries.
- The count adds one request per counted entry, refreshed on the query's stale time and when an action invalidates it. If the list grows heavy, a single summary endpoint can replace the requests without touching the menu.
- The flag is read only by the dev server (`vite.config.ts` defines it in development mode), so a preview of a production build cannot be switched on by an environment variable.

## Alternatives considered

- **Hide planned pages in each page.** Every page would repeat the check and one would be forgotten. The registry decides once.
- **Delete the placeholders.** The team still needs to see what is coming, and the stories that replace them start from their route and namespace.
- **A summary endpoint for all counts now.** More API surface for two counted entries. Left until there are more.

## Amendment, 27 Dec 2026: a count leaves the samples out and asks again by itself

Story [#703](https://github.com/xiu2809xiu-rgb/orderpilot/issues/703). Once the site was live, Richie asked for numbers that are real and update by themselves. Until then every exception the menu counted was a sample, My tasks added the samples' tasks to the stored ones, and a number could stay old until the page was loaded again.

1. **A count is of stored records.** The lists of tasks, reminders and exceptions take `source=stored` or `source=sample`, as the Orders list does ([ADR 0046](0046-orders-samples-and-stored-rows.md)). A record is as real as its order: `orderSourceOf` in `packages/shared` reads the order's number, and a task that names no order is stored. The API decides, and the screens label by the same function.
2. **The samples are named, never added.** The three lists say in `meta.samples` how many samples match the same filters. A page's head names them, and so did Home's tiles until [ADR 0114](0114-each-part-of-a-page-shows-one-main-thing-on-a-plain-ground.md), beside the number, and My tasks and Reminders list them apart, under a heading that calls them samples. The menu and the rail's dot leave them out.
3. **A count and its page are one number.** Both ask the same list. An open page writes its size into the count. While it is open nothing asks for the count separately, so the number and the rows change together (`useCountInStep`).
4. **A count updates by itself:** when something in its list was stored, which the live updates tell ([ADR 0111](0111-domain-events-leave-through-an-outbox.md), decisions 14 to 23), and after the person's own change. When they come back to a tab that was hidden, the page connects again and asks for what it missed. While the live updates are away a count is asked for every 30 seconds. A hidden tab asks nothing, and since #716 neither does one in front that nobody has used for half an hour ([ADR 0112](0112-the-database-sleeps-while-nobody-uses-the-site.md)).

What follows from it:

- Each counted list cost one small request every half minute from every tab in front. Since #719 that is so only while the live updates are away.
- A tab in front makes requests without anyone touching it, for up to half an hour after somebody last used it, and renews its session until then. An idle sign-out, if area 4 adds one, has to leave these requests out.
- When area 3 lists stored exceptions, they are counted with no change to the menu.

Two other ways were left out. One endpoint for all counts would answer apart from the lists, so a count and its page could disagree. A count that includes the samples and says so has no room in the menu, where any number reads as work.

## Amendment, 30 Dec 2026: the bell counts what has really gone out

Story [#755](https://github.com/xiu2809xiu-rgb/orderpilot/issues/755). With the change above, the bell asked for the role's list of stored reminders. No stored order is in that list yet, so the bell could never show a reminder, although the sweep sends reminders and escalations: those stood on the Reminders page only, in a part of their own. For a role with no inbox the bell asked for nothing, and by default the escalation of an SPR that nobody decided in time goes to Management, which has none.

1. **The bell and the Reminders page open with one list:** what has gone out to the person or their role, on tasks still open, newest first (`GET /workflows/reminders/for-me?source=stored`). The bell counts them and shows the newest five. The page counts them alike and lists them. What an approver has not read about the administrator's role (#383) is added on the bell, as before.
2. **It is there for every role that reads the workflows,** also for one with no inbox, because an escalation can go to any of them.
3. **A notice is as real as the order it is about.** The state machine runs some of the samples too, and the sweep really reminds people of those. The route counts them apart (`meta.samples`). The page names them under the first list, closed until somebody opens it, and the bell leaves them out. On 30 Dec all that the live demo had sent on open tasks was about samples, 38 of them to the approvers.
4. **The bell names no samples and links to the page.** Until now, with nothing else to show, it linked to the samples.
5. **The samples' plan comes last on the page:** what is due, when it is sent and where it goes next. An overseer's choice of another role changes that part and the number of samples beside the title, never what was sent to them.

Left out: a list of what is planned for stored orders. It would tell the bell what will go out, and not what did. The page can show it when area 2's read model has it.
