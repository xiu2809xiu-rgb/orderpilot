# Messages to the customer on the order page (#225)

Taken on 31 Dec 2026 with the picture set `drafts` ([run 52838365596](https://github.com/xiu2809xiu-rgb/orderpilot/actions/runs/52838365596)) from a Docker build of `fix/area1-customer-words-710` at c2ca6ec0, with the seeded synthetic data and the Mock AI, as Support. The two of an order short of stock were taken again on 1 Jan 2027, when the way to the request got the same words everywhere ([run 53036420267](https://github.com/xiu2809xiu-rgb/orderpilot/actions/runs/53036420267), commit 5921c9446, #228). The window is taller than a screen, to show more of each message.

| Picture                                                                      | Window       | Light                                     | Dark                                    |
| ---------------------------------------------------------------------------- | ------------ | ----------------------------------------- | --------------------------------------- |
| The Messages tab of an order with no message yet                             | 1440 by 1300 | [light](drafts-1-tab-1440-light.png)      |                                         |
| An order short of stock: the tab offers to ask the customer for a revised PO | 1440 by 1300 | [light](drafts-7-short-1440-light.png)    |                                         |
| The same on a phone                                                          | 390 by 1600  |                                           | [dark](drafts-7-short-390-dark.png)     |
| New message: what it is about, and who writes it                             | 1440 by 1300 |                                           | [dark](drafts-2-new-1440-dark.png)      |
| The same on a phone                                                          | 390 by 1600  | [light](drafts-2-new-390-light.png)       |                                         |
| A draft by the Mock AI, marked AI draft and Requires approval                | 1440 by 1300 | [light](drafts-3-ai-draft-1440-light.png) | [dark](drafts-3-ai-draft-1440-dark.png) |
| The editor, with Send and Discard out of reach until it closes               | 1440 by 1300 |                                           | [dark](drafts-4-editor-1440-dark.png)   |
| The same on a phone                                                          | 390 by 1600  | [light](drafts-4-editor-390-light.png)    |                                         |
| The question before a send: the exact text, and where it goes                | 1440 by 1300 | [light](drafts-5-send-1440-light.png)     |                                         |
| The same on a phone                                                          | 390 by 1600  |                                           | [dark](drafts-5-send-390-dark.png)      |
| A sent message, with who drafted, edited and sent it                         | 1440 by 1300 |                                           | [dark](drafts-6-sent-1440-dark.png)     |
| The same on a phone                                                          | 390 by 1600  | [light](drafts-6-sent-390-light.png)      |                                         |

The pictures of the messages are taken one after another on one sample order, and a sent message stays, so later pictures show earlier messages below the one they are about. The two of an order short of stock are of another order. Every address is on a reserved test domain, and every message went to the Mailpit test inbox of that run.
