# Every dropdown is one of our own two menus (#728)

Taken on 28 Dec 2026 by the pictures workflow from Docker builds, with the seeded synthetic data and the Mock AI. "Before" is 633adc1f, which adds only the picture set to what was there ([run 52188143742](https://github.com/xiu2809xiu-rgb/orderpilot/actions/runs/52188143742)). "After" is d58ddb0e ([run 52196474681](https://github.com/xiu2809xiu-rgb/orderpilot/actions/runs/52196474681)).

| Picture                                   | Window      | Before                                         | After                                                                                      |
| ----------------------------------------- | ----------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------ |
| The fields of a list, closed              | 1440 by 900 | [light](before-items-1440-light.png)           | [light](after-items-1440-light.png)                                                        |
| A few choices, open: the brands of Items  | 1440 by 900 |                                                | [light](after-items-brand-1440-light.png), [dark](after-items-brand-1440-dark.png)         |
| The same on a phone                       | 390 by 844  |                                                | [light](after-items-brand-390-light.png), [dark](after-items-brand-390-dark.png)           |
| A field inside More filters               | 1366 by 768 | [light](before-items-vendor-1366-light.png)    | [light](after-items-vendor-1366-light.png)                                                 |
| The tools of a list on a phone            | 390 by 844  | [light](before-items-390-light.png)            | [light](after-items-more-390-light.png)                                                    |
| The columns of a list on a phone          | 390 by 844  |                                                | [light](after-items-columns-390-light.png)                                                 |
| A list to search: the customers of Orders | 1440 by 900 | [light](before-orders-customer-1440-light.png) | [light](after-orders-customer-1440-light.png), [dark](after-orders-customer-1440-dark.png) |
| The same on a phone                       | 390 by 844  | [light](before-orders-customer-390-light.png)  | [light](after-orders-customer-390-light.png), [dark](after-orders-customer-390-dark.png)   |
| A form's list to search, on a phone       | 390 by 844  | [light](before-form-customer-390-light.png)    | [light](after-form-customer-390-light.png)                                                 |
| The audit trail's roles                   | 1440 by 900 | [light](before-audit-1440-light.png)           | [light](after-audit-role-1440-light.png)                                                   |
| The type of a payment                     | 1440 by 900 | [light](before-payment-1440-light.png)         | [light](after-payment-open-1440-light.png)                                                 |
| The type of a document                    | 1440 by 900 | [dark](before-document-type-1440-dark.png)     | [dark](after-document-type-open-1440-dark.png)                                             |
| Two versions of a PO                      | 1440 by 900 | [light](before-versions-1440-light.png)        | [light](after-versions-open-1440-light.png)                                                |
| The language of dictation                 | 1366 by 768 | [light](before-dictation-1366-light.png)       | [light](after-dictation-open-1366-light.png)                                               |
| The demo roles                            | 1366 by 768 | [light](before-demo-role-1366-light.png)       | [light](after-demo-role-1366-light.png)                                                    |

The list of a browser's own dropdown is drawn by the operating system, outside the page, so no picture can show one open. Where a field had one, "before" shows it closed.
