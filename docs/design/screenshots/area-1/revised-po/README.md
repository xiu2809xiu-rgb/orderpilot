# Asking a customer for a revised PO (#228)

Taken on 1 Jan 2027 on GitHub from a Docker build of the branch `feat/area1-short-stock-request` at commit eaa26c8f8 ([run 53051117940](https://github.com/xiu2809xiu-rgb/orderpilot/actions/runs/53051117940)), on freshly seeded data, with the Mock AI. The picture set is `revised-po`. The order was made for the pictures: it asks for 99,999 of an item on two lines, and there are 745 of it.

| Picture                                                                                                  | Window       | Light                                   | Dark                                 |
| -------------------------------------------------------------------------------------------------------- | ------------ | --------------------------------------- | ------------------------------------ |
| Home, as Support: the request is the task under Now                                                      | 1440 by 900  | [light](home-1440-light.png)            |                                      |
| The same on a phone                                                                                      | 390 by 844   |                                         | [dark](home-390-dark.png)            |
| My tasks                                                                                                 | 1440 by 900  |                                         | [dark](tasks-1440-dark.png)          |
| The same on a phone                                                                                      | 390 by 844   | [light](tasks-390-light.png)            |                                      |
| The order: Ask for a revised PO, and Mark as asked for a request made in another way                     | 1440 by 900  | [light](order-1440-light.png)           |                                      |
| The same on a phone                                                                                      | 390 by 844   |                                         | [dark](order-390-dark.png)           |
| The order's steps page: the request comes before the cancel                                              | 1440 by 900  |                                         | [dark](steps-1440-dark.png)          |
| The same on a phone                                                                                      | 390 by 844   | [light](steps-390-light.png)            |                                      |
| The one question that is left: who writes the first version                                              | 1440 by 900  | [light](question-1440-light.png)        |                                      |
| The same on a phone                                                                                      | 390 by 844   |                                         | [dark](question-390-dark.png)        |
| The message. The quantities are worked out by rule: what was ordered on both lines, and what there is    | 1440 by 1500 | [light](message-1440-light.png)         | [dark](message-1440-dark.png)        |
| The same on a phone                                                                                      | 390 by 2300  | [light](message-390-light.png)          |                                      |
| The question before it leaves, which says that sending also finishes the task                            | 1440 by 900  |                                         | [dark](send-1440-dark.png)           |
| The same on a phone                                                                                      | 390 by 844   | [light](send-390-light.png)             |                                      |
| Sent: the task is done, and the order stays on hold                                                      | 1440 by 1500 | [light](sent-1440-light.png)            |                                      |
| The same on a phone                                                                                      | 390 by 2300  |                                         | [dark](sent-390-dark.png)            |
| The same order as the Product manager, who may read no messages: it says why it waits and offers nothing | 1440 by 900  | [light](product-manager-1440-light.png) |                                      |
| The same on a phone                                                                                      | 390 by 844   |                                         | [dark](product-manager-390-dark.png) |
| A request from before the PO was revised: its card says which quantities are right today                 | 1440 by 1500 | [light](old-1440-light.png)             |                                      |
| The same on a phone                                                                                      | 390 by 2300  |                                         | [dark](old-390-dark.png)             |
| The question before that one leaves says so too, and holds nothing back                                  | 1440 by 900  |                                         | [dark](old-send-1440-dark.png)       |
| The same on a phone                                                                                      | 390 by 844   | [light](old-send-390-light.png)         |                                      |

The PO numbers are the test's own. Every message went to the Mailpit test inbox of that run, and the addresses are on a reserved test domain.
