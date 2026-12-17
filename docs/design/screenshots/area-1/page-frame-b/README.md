# One head and one toolbar on the list pages, before and after (#541, part B)

Taken on 17 Dec 2026 from two Docker builds (the `api` and `web` images, at http://localhost:4472, one build at a time, on fresh data with every migration applied and the seed run). Playwright drove the installed Microsoft Edge, headless, with reduced motion. The pictures are JPEG at quality 85, to keep the repository small.

- **Before:** `main` at commit e9b747fa.
- **After:** the branch `feat/area1-page-frame-b` at commit 371b7747, which is e9b747fa plus the commits of this pull request. Two later commits change nothing shown here: the Orders page loads the text its rows use before it first shows, and the room kept under the list while a row is ticked.
- Sizes: 1440 by 900 and 390 by 844, each in light and dark. The 390 pictures have touch on. Every picture is the visible window, not the whole page.

## The eight list pages

| Page                     | Viewer       | Before                                                                                                                                                                            | After                                                                                                                                                                         |
| ------------------------ | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Orders                   | Support      | [1440 light](before-orders-1440-light.jpg), [dark](before-orders-1440-dark.jpg), [390 light](before-orders-390-light.jpg), [dark](before-orders-390-dark.jpg)                     | [1440 light](after-orders-1440-light.jpg), [dark](after-orders-1440-dark.jpg), [390 light](after-orders-390-light.jpg), [dark](after-orders-390-dark.jpg)                     |
| Customers                | Support      | [1440 light](before-customers-1440-light.jpg), [dark](before-customers-1440-dark.jpg), [390 light](before-customers-390-light.jpg), [dark](before-customers-390-dark.jpg)         | [1440 light](after-customers-1440-light.jpg), [dark](after-customers-1440-dark.jpg), [390 light](after-customers-390-light.jpg), [dark](after-customers-390-dark.jpg)         |
| Items                    | Support      | [1440 light](before-items-1440-light.jpg), [dark](before-items-1440-dark.jpg), [390 light](before-items-390-light.jpg), [dark](before-items-390-dark.jpg)                         | [1440 light](after-items-1440-light.jpg), [dark](after-items-1440-dark.jpg), [390 light](after-items-390-light.jpg), [dark](after-items-390-dark.jpg)                         |
| Vendors                  | Support      | [1440 light](before-vendors-1440-light.jpg), [dark](before-vendors-1440-dark.jpg), [390 light](before-vendors-390-light.jpg), [dark](before-vendors-390-dark.jpg)                 | [1440 light](after-vendors-1440-light.jpg), [dark](after-vendors-1440-dark.jpg), [390 light](after-vendors-390-light.jpg), [dark](after-vendors-390-dark.jpg)                 |
| Exceptions               | Support      | [1440 light](before-exceptions-1440-light.jpg), [dark](before-exceptions-1440-dark.jpg), [390 light](before-exceptions-390-light.jpg), [dark](before-exceptions-390-dark.jpg)     | [1440 light](after-exceptions-1440-light.jpg), [dark](after-exceptions-1440-dark.jpg), [390 light](after-exceptions-390-light.jpg), [dark](after-exceptions-390-dark.jpg)     |
| My tasks                 | Support      | [1440 light](before-my-tasks-1440-light.jpg), [dark](before-my-tasks-1440-dark.jpg), [390 light](before-my-tasks-390-light.jpg), [dark](before-my-tasks-390-dark.jpg)             | [1440 light](after-my-tasks-1440-light.jpg), [dark](after-my-tasks-1440-dark.jpg), [390 light](after-my-tasks-390-light.jpg), [dark](after-my-tasks-390-dark.jpg)             |
| Audit log                | System admin | [1440 light](before-audit-1440-light.jpg), [dark](before-audit-1440-dark.jpg), [390 light](before-audit-390-light.jpg), [dark](before-audit-390-dark.jpg)                         | [1440 light](after-audit-1440-light.jpg), [dark](after-audit-1440-dark.jpg), [390 light](after-audit-390-light.jpg), [dark](after-audit-390-dark.jpg)                         |
| Role matrix (Governance) | System admin | [1440 light](before-role-matrix-1440-light.jpg), [dark](before-role-matrix-1440-dark.jpg), [390 light](before-role-matrix-390-light.jpg), [dark](before-role-matrix-390-dark.jpg) | [1440 light](after-role-matrix-1440-light.jpg), [dark](after-role-matrix-1440-dark.jpg), [390 light](after-role-matrix-390-light.jpg), [dark](after-role-matrix-390-dark.jpg) |

## Between the two sizes

The head's buttons stay on the title's row while the head is at least 40rem wide, then go under the title.

| View                         | Before                                          | After                                         |
| ---------------------------- | ----------------------------------------------- | --------------------------------------------- |
| Orders, 768 by 1024          | [before](before-orders-768-light.jpg)           | [after](after-orders-768-light.jpg)           |
| Orders, 1024 by 768          | [before](before-orders-1024-light.jpg)          | [after](after-orders-1024-light.jpg)          |
| Customer C-0001, 768 by 1024 | [before](before-customer-record-768-light.jpg)  | [after](after-customer-record-768-light.jpg)  |
| Customer C-0001, 1024 by 768 | [before](before-customer-record-1024-light.jpg) | [after](after-customer-record-1024-light.jpg) |

## The More menu, open

| Page   | Pictures                                                                                                                                               | The note at the top                            |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| Orders | [1440 light](after-orders-more-open-1440-light.jpg), [390 light](after-orders-more-open-390-light.jpg)                                                 | Says it exports the rows on this page          |
| Items  | [1440 light](after-items-more-open-1440-light.jpg), [1440 dark](after-items-more-open-1440-dark.jpg), [390 light](after-items-more-open-390-light.jpg) | Exports every row the filter shows, so no note |

## Not shown, and why

- Point 5 of the issue (one left edge): it waits for a decision, as part A's pull request says.
- A blocked More menu (while Orders loads): the end-to-end spec opens it and checks its contrast instead.
- The data and the demo line are synthetic ("Synthetic demo data").
