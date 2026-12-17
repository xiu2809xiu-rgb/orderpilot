# The review page's last gaps (#73)

Taken on 17 Dec 2026 from a Docker build of the branch `feat/area1-review-page-gaps` at commit 900c5c76 (the `api` and `web` images, at http://localhost:4472, on fresh data with every migration applied and the seed run, with the mock AI). Playwright drove the Chromium headless shell at 1440 by 900, as Support, after uploading a renamed copy of `po-table-so-0115.pdf` with the synthetic origin. JPEG at quality 85.

| Picture             | What it shows                                                                    | Light                                            | Dark                                           |
| ------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------- |
| The saved note      | The head of the fields says each decision is saved as soon as it is made         | [light](after-fields-saved-note-1440-light.jpg)  | [dark](after-fields-saved-note-1440-dark.jpg)  |
| A field with no box | Payment terms keeps its value but has no box, and says "Not located on the page" | [light](after-field-no-box-1440-light.jpg)       | [dark](after-field-no-box-1440-dark.jpg)       |
| A failed read       | The fields read fails: the trace id with its Copy button, and Try again          | [light](after-fields-failed-copy-1440-light.jpg) | [dark](after-fields-failed-copy-1440-dark.jpg) |

The mock reads every field of this PO with a box, so for the second picture the browser took the box (and page) off Payment terms in the server's answer, as a model's answer without evidence would have it. The third picture's failure is the browser answering the fields request with the API's error envelope, as the end-to-end test does.
