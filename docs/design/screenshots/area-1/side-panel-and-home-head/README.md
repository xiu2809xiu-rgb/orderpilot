# The side panel and Home's head (#588)

Taken on 17 Dec 2026 from two Docker builds on the review site (http://localhost:4472, the `api` and `web` images, fresh data with every migration applied and the seed run, the mock AI): "before" is main at c3b55751, "after" is the branch `feat/area1-side-panel-and-home-head` at 3d47e0f0. Playwright drove Edge headless with reduced motion, as Support unless the name says otherwise. JPEG at quality 85.

| Picture            | Before                                                                                   | After                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Home at 1440       | [light](before-home-support-1440-light.jpg), [dark](before-home-support-1440-dark.jpg)   | [light](after-home-support-1440-light.jpg), [dark](after-home-support-1440-dark.jpg)   |
| Home at 1024       | [light](before-home-support-1024-light.jpg)                                              | [light](after-home-support-1024-light.jpg)                                             |
| The rail at 1000   | [light](before-home-support-rail-1000-light.jpg)                                         | [light](after-home-support-rail-1000-light.jpg)                                        |
| Management at 1440 | [light](before-home-management-1440-light.jpg)                                           | [light](after-home-management-1440-light.jpg)                                          |
| Home on a phone    | [light](before-home-support-390-light.jpg), [dark](before-home-support-390-dark.jpg)     | [light](after-home-support-390-light.jpg), [dark](after-home-support-390-dark.jpg)     |
| The phone menu     | [light](before-drawer-support-390-light.jpg), [dark](before-drawer-support-390-dark.jpg) | [light](after-drawer-support-390-light.jpg), [dark](after-drawer-support-390-dark.jpg) |
| Help and words     | (Help opened over the page from the panel)                                               | [light](after-settings-help-1440-light.jpg), [dark](after-settings-help-1440-dark.jpg) |
| The gear's tooltip | (Settings was a row of the panel)                                                        | [light](after-gear-tooltip-1440-light.jpg), [dark](after-gear-tooltip-1440-dark.jpg)   |

Measured on the same builds at 1440 by 900, light: the menu rows were 40 px and are now 56 px for every role, each 238 px wide (the panel's inner width). Below the last row the panel still has 250 px empty for Support, Warehouse, Finance and Logistics (7 rows), 370 px for the System admin (5 rows), 74 px for Management, 14 px for the Approver and 4 px for the Auditor (10 rows). Home's head is 195 px tall for Support at 1440: the greeting 132 px beside one row of five numbers. Below 66 rem of page (1280 with the panel open, or 1024) the numbers stand in two columns beside the greeting, as the 1024 picture shows.
