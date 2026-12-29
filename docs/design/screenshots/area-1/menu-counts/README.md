# The menu's numbers count stored records (#703)

Taken on 27 Dec 2026 by the pictures workflow ([run 51992826438](https://github.com/xiu2809xiu-rgb/orderpilot/actions/runs/51992826438)) from a Docker build of `feat/area1-menu-counts` at 9c418bb7, with the seeded synthetic data and the Mock AI. The commits after it change tests and nothing that these pictures show.

The seeded data has no stored order, so the run submits some first. The light pictures were taken after two orders and the dark ones after four, which is why their numbers differ.

| Picture                                                                   | Window       | Light                                               | Dark                                                  |
| ------------------------------------------------------------------------- | ------------ | --------------------------------------------------- | ----------------------------------------------------- |
| Home for Support: each tile has its number and names the samples below it | 1536 by 730  | [light](counts-home-support-1536-light.png)         | [dark](counts-home-support-1536-dark.png)             |
| Home for the Product manager, with work in the menu and samples apart     | 1536 by 1900 | [light](counts-home-product-manager-1536-light.png) |                                                       |
| My tasks for the Product manager: the menu, the title and the list agree  | 1536 by 1100 |                                                     | [dark](counts-my-tasks-product-manager-1536-dark.png) |
| My tasks for Support, who has only samples: no number in the menu         | 1536 by 730  | [light](counts-my-tasks-support-1536-light.png)     |                                                       |
| Reminders, where every reminder is still a sample                         | 1536 by 730  | [light](counts-reminders-support-1536-light.png)    |                                                       |
| Exceptions, where every exception is still a sample                       | 1536 by 730  | [light](counts-exceptions-support-1536-light.png)   |                                                       |
| Orders, with the samples past due named as samples                        | 1536 by 730  | [light](counts-orders-support-1536-light.png)       |                                                       |
| The bell with only samples: no number on it, and a link to them           | 1536 by 730  |                                                     | [dark](counts-bell-support-1536-dark.png)             |
| Home for the Product manager on a phone                                   | 390 by 844   | [light](counts-home-product-manager-390-light.png)  |                                                       |
| My tasks for the Product manager on a phone                               | 390 by 844   |                                                     | [dark](counts-my-tasks-product-manager-390-dark.png)  |
| Exceptions on a phone                                                     | 390 by 844   | [light](counts-exceptions-support-390-light.png)    |                                                       |

The bell and the Reminders page changed on 30 Dec 2026 (#755): [their pictures](../bell/README.md).

The tabs and filters of Orders ("All 122", "Needs me 22") still count the rows they list, samples included. The numbers beside the title say how many of them are samples.
