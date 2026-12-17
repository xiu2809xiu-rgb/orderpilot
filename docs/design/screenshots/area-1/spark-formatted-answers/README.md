# Spark's formatted answers (#585)

Taken on 17 Dec 2026 from a Docker build of the branch `feat/area1-spark-formatted-answers` at commit 62e5ea41 (the `api` and `web` images, at http://localhost:4472, on fresh data with every migration applied and the seed run, with the mock AI). Playwright drove Edge headless at 1440 by 900 and, with touch, at 390 by 844, with reduced motion, as Support. JPEG at quality 85.

| Picture                | What it shows                                                                               | Light                                       | Dark                                      |
| ---------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------- |
| A stock answer         | A list with bold figures, and the item number in the text as a link from Spark's own source | [light](after-answer-list-1440-light.jpg)   | [dark](after-answer-list-1440-dark.jpg)   |
| An orders answer       | Ten orders as a list, each order number bold and a link from the lookup's sources           | [light](after-answer-orders-1440-light.jpg) | [dark](after-answer-orders-1440-dark.jpg) |
| After following a link | The item's page behind, Spark still open with the conversation, focus still on the link     | [light](after-link-followed-1440-light.jpg) | [dark](after-link-followed-1440-dark.jpg) |
| On a phone             | The same answer at 390 px, with the line saying Spark closes when a record is opened        | [light](after-answer-390-light.jpg)         | [dark](after-answer-390-dark.jpg)         |
| On a phone, after      | The item's page after the link; the panel closed and focus on the page's main region        | [light](after-link-closed-390-light.jpg)    | [dark](after-link-closed-390-dark.jpg)    |

Contrast, measured on the drawn pixels at twice the size (the commonest colour in each element's box as its background, the pixel furthest from it in luminance as its text, by the WCAG formula):

| Element                   | Light   | Dark    |
| ------------------------- | ------- | ------- |
| A bold figure             | 15.99:1 | 16.61:1 |
| The item link in the text | 15.99:1 | 16.53:1 |
| A list item               | 15.99:1 | 16.61:1 |
| A bold order link         | 15.88:1 | 16.61:1 |

The script that took these also checked where focus went: at 1440 px it stayed on the link after the page moved, and at 390 px it was on `#main` after the panel closed.
