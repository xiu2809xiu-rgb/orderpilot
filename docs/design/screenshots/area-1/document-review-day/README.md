# The Upload screens: kinds, fields, confirm and sheets (#535, #509, #542)

Taken on 17 Dec 2026 from a Docker build of `main` at commit 403885a8 (the `api` and `web` images, at http://localhost:4472, on fresh data with every migration applied and the seed run), with Playwright driving the installed Microsoft Edge, headless, with reduced motion. The viewer is Support, signed in through the demo. The reader is the Mock AI: no AI model is connected. Every file is synthetic: the demo PDF `po-boxed-so-0102.pdf`, and a small workbook, CSV and PNG made for these pictures with made-up rows. The analytics banner was dismissed before each picture so that it does not cover the page.

Three pull requests are shown: #535 (five file kinds, each checked by name, size and bytes), #509 (a PO's fields read by the Mock AI, with a box on the page for each) and #542 (confirm and correct each field, confirm the document, reopen). The sheet summary of a workbook or CSV came with #535 and #509 together.

| Group           | What it shows                                                                                                                                                                                               | Pull request | Files                                                                                                                       |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------- |
| upload-kinds    | The Upload screen with the five kinds and their limits in one line: PDF 10 MB, PNG or JPEG 8 MB, XLSX 5 MB, CSV 2 MB, up to 5 files.                                                                        | #535         | [1440 light](upload-kinds-1440-light.png), [1440 dark](upload-kinds-1440-dark.png), [390 light](upload-kinds-390-light.png) |
| reading         | The first moment of a read, caught by holding the server's answers back for four seconds: the file is chosen and checked, and "Sending ... to be stored" is shown.                                          | #535, #509   | [1440 light](reading-1440-light.png), [1440 dark](reading-1440-dark.png)                                                    |
| fields-found    | The PO's fields: "To check" first with "Requires approval", then the rest, beside the page with a box on each field.                                                                                        | #509         | [1440 light](fields-found-1440-light.png), [1440 dark](fields-found-1440-dark.png), [390 light](fields-found-390-light.png) |
| decided         | One field confirmed ("Confirmed by you, ...") and one corrected ("Corrected by you, ..." with the "Read as:" line), and "2 of 10 decided".                                                                  | #542         | [1440 light](decided-1440-light.png), [1440 dark](decided-1440-dark.png), [390 light](decided-390-light.png)                |
| confirmed       | The document confirmed: who and when, "No order has been made from it yet.", the final values read only, and Reopen.                                                                                        | #542         | [1440 light](confirmed-1440-light.png), [1440 dark](confirmed-1440-dark.png), [390 light](confirmed-390-light.png)          |
| sheet           | An XLSX of two sheets: the sheet summary ("Sheet 1: 23 cells, in 8 rows and 5 columns") stands where the page would be, with its fields in the list and no box.                                             | #535, #509   | [1440 light](sheet-1440-light.png), [1440 dark](sheet-1440-dark.png), [390 light](sheet-390-light.png)                      |
| refused         | A CSV with a cell that starts like a formula: it passes the browser check, and the server refuses it with its words. Nothing is stored. The trace id sits just below the window at 1440, and is cut at 390. | #535         | [1440 light](refused-1440-light.png), [1440 dark](refused-1440-dark.png), [390 light](refused-390-light.png)                |
| refused-renamed | A text file named `photo.png`: the browser check reads its bytes and says it is not a PNG, before anything is sent.                                                                                         | #535         | [1440 light](refused-renamed-1440-light.png), [1440 dark](refused-renamed-1440-dark.png)                                    |
| image-stored    | A real PNG: stored, then "Stored and not read", because a photo needs a vision model and the review site has none.                                                                                          | #535         | [1440 light](image-stored-1440-light.png), [1440 dark](image-stored-1440-dark.png)                                          |

## How

A script outside the repository signs in through `POST /api/v1/auth/demo-login`, sets the theme in `localStorage` ("op-theme"), chooses each file with the page's own file input, ticks "Synthetic demo data: I made this file", presses "Read with Spark", and follows the flow of `apps/e2e/tests/document-upload.spec.ts` and `document-review.spec.ts`. The pictures of the page are scrolled to the fields so that the page and the list show; the viewport is the screen, not the whole page, except at 390 where the whole page is taken.

## Not shown, and why

- On the phone (390) each picture shows the part of the group that fits the window: the field list without the page for fields-found, the banner and the page for confirmed, and the two summary lines above the list for sheet.

- A PNG or JPEG being read: the review site has no vision model. Only the stored file and its first state are shown, for the PNG. A JPEG goes the same way and was not photographed.
- The reading steps part way through ("Read the text", "Read the fields" running): the Mock AI is fast, so only the first moment could be caught. The finished steps are in the fields-found and sheet pictures.
- A CSV upload read as a sheet: it follows the XLSX path, so only the XLSX is shown.
- Every other refusal code (an oversize file, a macro, a ZIP bomb, a wrong type): the unit and end-to-end tests hold them.
- The phone in dark: the 390 pictures show the layout and the 1440 dark pictures the colours.

## What looked wrong

- The page's introduction still says "Demo: a PDF you read here is sent to the server and stored ... Spark reads two synthetic sample documents only", on every picture, although five kinds are now accepted and the page reads a person's own file.
- The workbook's "PO number" is "Not found on the page" at 0% although its first sheet holds a "Purchase Order" label beside a PO number: the Mock AI's rules look for other labels. This is the reader, not the page.
- The CSV with a formula cell shows "Ready, Checked in your browser" before the server refuses it, because the browser's check does not look for formulas in a CSV the same way.
