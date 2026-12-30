# The side menu with Spectra's logo (#701)

Taken on 27 Dec 2026 by the pictures workflow ([run 51985494361](https://github.com/xiu2809xiu-rgb/orderpilot/actions/runs/51985494361)) from a Docker build of `feat/area1-spectra-logo-and-menu` at 0fc37d86, with the seeded synthetic data and the Mock AI. The commits after it change nothing that these pictures show: documents, comments, tests and, from `main`, how the kit sheet reads its colours. The menu before this story is in [the earlier folder](../side-panel-and-home-head/README.md): its "after" pictures are the "before" of these.

| Picture                                             | Window      | Light                                | Dark                                    |
| --------------------------------------------------- | ----------- | ------------------------------------ | --------------------------------------- |
| Support, eight rows                                 | 1536 by 730 | [light](menu-support-1536-light.png) | [dark](menu-support-1536-dark.png)      |
| The Auditor, ten rows, the longest menu of any role | 1536 by 730 | [light](menu-auditor-1536-light.png) |                                         |
| The System admin, six rows                          | 1536 by 730 | [light](menu-admin-1536-light.png)   |                                         |
| The management approver, the longest role           | 1366 by 768 |                                      | [dark](menu-approver-1366-dark.png)     |
| Support on a wide screen                            | 1920 by 950 | [light](menu-support-1920-light.png) |                                         |
| Support on a tablet                                 | 1024 by 768 | [light](menu-support-1024-light.png) |                                         |
| The rail, with a dot where work waits               | 1000 by 768 |                                      | [dark](menu-support-rail-1000-dark.png) |
| The phone menu                                      | 390 by 844  | [light](menu-support-390-light.png)  | [dark](menu-support-390-dark.png)       |
| The sign-in page                                    | 1440 by 900 |                                      | [dark](sign-in-1440-dark.png)           |
| The sign-in page on a phone                         | 390 by 844  | [light](sign-in-390-light.png)       |                                         |

1536 by 730 is about what a browser leaves of a 1920 by 1080 laptop at 125 percent. Measured in the pictures at that size, a row is about 42 px high for the Auditor, 61 px for Support and 72 px for the System admin. The approver's rows are about 51 px at 1366 by 768, and Support's about 65 px at 1024 by 768. Nothing scrolls. On the wide screen the rows reach their limit of 72 px and about 90 px stays empty above the signed-in person.

From 1400 px the panel is 18 rem wide, and below that 16 rem, where the small arrows beside the person's name step aside so that the longest role shows whole.

The numbers beside My tasks and Exceptions come from the seeded data, samples included. This story does not change what they count.
