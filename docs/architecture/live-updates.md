# Live updates: how an open page stays up to date

For the owners of areas 2, 3 and 4. When a change is stored, every open page that shows it hears of it within about a second. A module does nothing for that, and most pages do nothing either. This page says what a new table, a new route and a new page have to add. The reasons are in [ADR 0111](../adr/0111-domain-events-leave-through-an-outbox.md), decisions 14 to 23. The code is `apps/api/src/live` and `apps/web/src/lib/live`.

## What happens

1. A transaction commits. The database layer knows which tables it wrote.
2. Every API process hears the names of these tables through Redis. Each open page is told which lists read them, of those its role may read: `{"lists":["orders","workflows"]}`.
3. The page asks again for what it shows of these lists, through the routes it always uses.

| What is on the screen               | What it does with the new answer                                                                                                                                  |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A count or a mark in the frame      | It changes at once. The count of a list that the open page shows changes with that page                                                                           |
| A list, or a page that is only read | It changes once nobody is in the middle of something: unsaved words, an open dialog or menu, a pointer or a key used in the last second (for ten seconds at most) |
| A page about one record             | It stays as it is. A notice says that something on it has changed, and its button "Show the latest" draws the page anew                                           |

That holds however the news came. A page whose stream is closed cannot be told, so it looks every 30 seconds for the lists and counts it shows.

A new answer that looks like the one on the screen changes nothing and says nothing.

A page asks only while somebody is there. A hidden tab stops, and so does one in front that nobody has used for half an hour. That one says so over its foot, because it may be in sight on a second screen, and it catches up as soon as somebody moves the pointer, taps or presses a key ([ADR 0112](../adr/0112-the-database-sleeps-while-nobody-uses-the-site.md)).

## Add a table

The API does not compile until the new model has a line in `LISTS_OF_TABLE` (`apps/api/src/live/live-tables.ts`). Name each list whose `GET` routes read the table. Leave the line empty, with a word of why, when no live route reads it. An HTTP test that calls a live route fails when the route reads a table that is not named for it, and says which line to add.

Change rows through the Prisma client. SQL written by hand (`$executeRaw`) is not noticed. A row written through its parent (`lines: { create: [...] }`), or removed with it, is told as a change of the parent only, so the parent has to name the lists of both.

No table is named for the tracker yet, because it shows samples only. Area 3 adds its tables when it reads stored orders.

## Add a route

`LIVE_LISTS` in `packages/shared/src/live.ts` holds the lists by the address of their route, each with the permission that route needs. An address below a list, such as `/orders/{orderNo}/po-versions`, belongs to that list already.

## Add a page

- **A generated hook needs nothing.** Its key holds the address.
- **A query written by hand says which address it reads:** `meta: { address: "/orders" }`.
- **The address decides what the page does.** The list itself is refreshed. An address below it is about one record, so the page tells. `live-queries.ts` names the exceptions: tasks, reminders, master data, the tracker and the files of a record are refreshed, and the permission matrix and the profile pictures tell.
- **Say so where that is wrong for a new page:** `meta: { whenChanged: "refresh" }` for a page that is only read, and `"tell"` for a list with a decision in its rows. Never refresh a page by itself when it has a button that sends the version it holds, or that acts on what the person has just read.
- **Typed words belong in the form kit.** A small form that keeps them in its own state puts `<UnsentText holds={...} />` inside it, as `PaymentPanel` does. Then a list waits for them, and the notice and the sign-out ask before they are dropped.
- **A page whose size is a number in the menu calls `useCountInStep`** with its query and its size. The number then comes with the page's answer, so the two stay the same.
- **Give a live list no `refetchInterval`.** Its answer would not wait for the person, and the live updates bring the list anyway. `refetchInterval` is for what nobody tells of, such as the stock in Business Central, and for one record that a job is working on. It rests with the page. A timer of your own does what it wants through `whenHere` from `apps/web/src/lib/presence.ts`, which waits for somebody to be back. One forgotten tab would otherwise keep the live database awake, and its hours are counted.
- **A page may copy an answer into its state.** "Show the latest" draws the page anew, so the copy is made again.

## Test it

- **API:** `openLivePage` in `apps/api/test/support/live-page.ts` opens the stream of a page. `apps/api/test/http/live.test.ts` shows how.
- **Web:** in a component test the stream is open and says nothing. To send a change, answer the route with a line of your own from `apps/web/src/test/liveLine.ts`: `line.tell("orders")`.
- **Browser:** Playwright's `networkidle` never comes while the stream is open. Wait with `untilQuiet(page)` from `apps/e2e/src`. Its `setOffline` leaves the stream open: a test of a broken network uses `testWithNetwork`, whose `network.cut` ends it as well.

## When a page does not change

Look at `/api/v1/live` among the requests of the page in the browser's tools. It stays open, and its messages name the lists.

- **It answers 503:** Redis is away, or the API holds as many streams as it may: 500 in all, 50 of one account. The page tries again by itself, each time a little later, up to once a minute. Until then it looks for changes every 30 seconds.
- **It says that it stopped updating:** nobody used it for half an hour. Move the pointer.
- **No message comes:** the table is not named for the list, the change was made by hand in SQL, or the role may not read the list.
- **A message comes and the page stays the same:** its query has no address, or the new answer looks the same. A `version` or an `updatedAt` alone is nothing a person can see.
- **How many pages are open:** the gauge `orderpilot_live_streams` in the API's metrics.
