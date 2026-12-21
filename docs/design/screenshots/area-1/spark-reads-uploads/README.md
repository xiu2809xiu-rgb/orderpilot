# Spark reads a person's own upload and shows the page it read (#586)

Taken on 18 Dec 2026 from a Docker build of the branch `feat/area1-spark-reads-uploads` at commit af4ea47a (the `api` and `web` images, at http://localhost:4472, on fresh data with every migration applied and the seed run, with the mock AI). Playwright drove Edge headless at 1440 by 900 and, with touch, at 390 by 844, with reduced motion. Each Support picture signs in afresh, sends a synthetic copy of the demo PO (`po-boxed-so-0102.pdf`) as "synthetic order from Spark pictures.pdf", waits for it to be read, and asks Spark "What is in my latest upload?". JPEG at quality 85.

| Picture                 | What it shows                                                                                                                           | Light                                            | Dark                                           |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------- |
| The answer and its chip | Spark's answer about the upload, and under "What Spark looked at" a document chip for page 1, with Show page 1                          | [light](after-answer-chip-1440-light.jpg)        | [dark](after-answer-chip-1440-dark.jpg)        |
| Show page               | The page Spark read, drawn in the panel from the stored file                                                                            | [light](after-show-page-1440-light.jpg)          | [dark](after-show-page-1440-dark.jpg)          |
| After following a chip  | The upload's review page behind, at page 1, Spark still open with the conversation, the chip wrapped in two lines                       | [light](after-chip-followed-1440-light.jpg)      | [dark](after-chip-followed-1440-dark.jpg)      |
| On a phone              | The answer, the chip and the drawn page at 390 px                                                                                       | [light](after-show-page-390-light.jpg)           | [dark](after-show-page-390-dark.jpg)           |
| Warehouse               | The same question from Warehouse, which is offered no document tool: the mock says what it can do, with no word of uploads, and no chip | [light](after-warehouse-no-tools-1440-light.jpg) | [dark](after-warehouse-no-tools-1440-dark.jpg) |

What the script that took these checked, in both themes:

- After pressing Show page 1, focus was still on the button.
- After following the chip at 1440 px, the address was `/upload?document=<id>&page=1`, the panel was open, and focus was on the chip.
- Warehouse had no document chip and no Show page button.

Earlier pictures showed three faults that this build fixes. On the build of 1864f9b4, the chip ran past the panel's right edge, so following it scrolled the conversation sideways (the end-to-end spec, with a longer file name, measured the chip 178 px past the edge), and the mock's answer said `NEEDS_REVIEW` and listed field ids. On the build of ca59b88e, the mock told Warehouse that Spark reads its uploads, though Warehouse is offered no document tool.
