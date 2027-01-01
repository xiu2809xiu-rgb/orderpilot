# Asking a customer for a revised PO (#228)

Taken on 1 Jan 2027 on GitHub from a Docker build of the branch `feat/area1-short-stock-request` at commit eaa26c8f8 ([run 53051117940](https://github.com/xiu2809xiu-rgb/orderpilot/actions/runs/53051117940)), on freshly seeded data, with the Mock AI. The picture set is `revised-po`. Each order was made for the pictures: 99,999 of one item on two lines, and there are 745 of it. For the old request its PO was then revised to 5,000.

| Picture                                                                                               | Window       | Light                                   | Dark                                 |
| ----------------------------------------------------------------------------------------------------- | ------------ | --------------------------------------- | ------------------------------------ |
| Home, as Support: the request is the task under Now                                                   | 1440 by 900  | [light](home-1440-light.png)            |                                      |
| The same on a phone                                                                                   | 390 by 844   |                                         | [dark](home-390-dark.png)            |
| My tasks                                                                                              | 1440 by 900  |                                         | [dark](tasks-1440-dark.png)          |
| The same on a phone                                                                                   | 390 by 844   | [light](tasks-390-light.png)            |                                      |
| The order: Ask for a revised PO, and Mark as asked for a request made in another way                  | 1440 by 900  | [light](order-1440-light.png)           |                                      |
| The same on a phone                                                                                   | 390 by 844   |                                         | [dark](order-390-dark.png)           |
| The order's steps page: the request comes before the cancel                                           | 1440 by 900  |                                         | [dark](steps-1440-dark.png)          |
| The same on a phone                                                                                   | 390 by 844   | [light](steps-390-light.png)            |                                      |
| The one question that is left: who writes the first version                                           | 1440 by 900  | [light](question-1440-light.png)        |                                      |
| The same on a phone                                                                                   | 390 by 844   |                                         | [dark](question-390-dark.png)        |
| The message. The quantities are worked out by rule: what was ordered on both lines, and what there is | 1440 by 1500 | [light](message-1440-light.png)         | [dark](message-1440-dark.png)        |
| The same on a phone                                                                                   | 390 by 2300  | [light](message-390-light.png)          |                                      |
| The question before it leaves, which says that sending also finishes the task                         | 1440 by 900  |                                         | [dark](send-1440-dark.png)           |
| The same on a phone                                                                                   | 390 by 844   | [light](send-390-light.png)             |                                      |
| Sent: the task is done, and the order stays on hold                                                   | 1440 by 1500 | [light](sent-1440-light.png)            |                                      |
| The same on a phone                                                                                   | 390 by 2300  |                                         | [dark](sent-390-dark.png)            |
| Another as the Product manager, who may read no messages: it says why it waits and offers nothing     | 1440 by 900  | [light](product-manager-1440-light.png) |                                      |
| The same on a phone                                                                                   | 390 by 844   |                                         | [dark](product-manager-390-dark.png) |
| A request from before the PO was revised: its card says which quantities are right today              | 1440 by 1500 | [light](old-1440-light.png)             |                                      |
| The same on a phone                                                                                   | 390 by 2300  |                                         | [dark](old-390-dark.png)             |
| The question before that one leaves says so too, and holds nothing back                               | 1440 by 900  |                                         | [dark](old-send-1440-dark.png)       |
| The same on a phone                                                                                   | 390 by 844   | [light](old-send-390-light.png)         |                                      |

## Entering it

Taken on 1 Jan 2027 on GitHub from a Docker build of the branch `feat/area1-revised-po-entry` at commit 87e08af88 ([run 53099474670](https://github.com/xiu2809xiu-rgb/orderpilot/actions/runs/53099474670)), on freshly seeded data, with the Mock AI. The picture set is the same one. The orders were made the same way. The one whose PI has gone out is smaller: 2 of one item at 857.00.

| Picture                                                                                          | Window      | Light                              | Dark                              |
| ------------------------------------------------------------------------------------------------ | ----------- | ---------------------------------- | --------------------------------- |
| The order waits. Nobody has a task for it, so the way to enter the revised PO stands at its head | 1440 by 900 | [light](waits-1440-light.png)      |                                   |
| The same on a phone                                                                              | 390 by 844  |                                    | [dark](waits-390-dark.png)        |
| Its steps page, as Support, once the customer has been asked                                     | 1440 by 900 |                                    | [dark](waits-steps-1440-dark.png) |
| The same on a phone                                                                              | 390 by 844  | [light](waits-steps-390-light.png) |                                   |
| The page opens with the order's own values. The button waits until something is different        | 1440 by 900 | [light](form-1440-light.png)       |                                   |
| The same on a phone                                                                              | 390 by 844  |                                    | [dark](form-390-dark.png)         |
| What changes. Nothing is saved yet                                                               | 1440 by 900 |                                    | [dark](panel-1440-dark.png)       |
| The same on a phone, the whole page                                                              | 390 by 2300 | [light](panel-whole-390-light.png) |                                   |
| Somebody else confirmed a PO version meanwhile                                                   | 1440 by 900 | [light](meanwhile-1440-light.png)  |                                   |
| The same on a phone                                                                              | 390 by 844  |                                    | [dark](meanwhile-390-dark.png)    |
| The PI has gone out, so the order takes no new PO version. What was typed stays                  | 1440 by 900 |                                    | [dark](refused-1440-dark.png)     |
| The same on a phone                                                                              | 390 by 844  | [light](refused-390-light.png)     |                                   |
| The Versions tab leads there too                                                                 | 1440 by 900 | [light](versions-1440-light.png)   |                                   |
| The same on a phone                                                                              | 390 by 844  |                                    | [dark](versions-390-dark.png)     |

The PO numbers are the test's own. Every message that was sent went to the Mailpit test inbox of that run, and the addresses are on a reserved test domain.
