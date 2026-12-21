# Deleting an upload (#581)

Taken on 17 Dec 2026 from a Docker build of the branch `feat/area1-delete-uploads` at commit a401de9a (the `api` and `web` images, at http://localhost:4472, on fresh data with every migration applied and the seed run, with the mock AI). Playwright drove Edge headless at 1440 by 900 and at 390 by 844, with reduced motion, as Support, after uploading a copy of `po-boxed-so-0102.pdf` with the synthetic origin. JPEG at quality 85.

| Picture             | What it shows                                                                                 | Light                                         | Dark                                        |
| ------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------- |
| The button          | Delete upload beside Add another file, under the stored upload's pages                        | [light](after-delete-button-1440-light.jpg)   | [dark](after-delete-button-1440-dark.jpg)   |
| The question        | What goes at once, what stays in the audit trail and what goes a day later, with Cancel first | [light](after-delete-dialog-1440-light.jpg)   | [dark](after-delete-dialog-1440-dark.jpg)   |
| A failed delete     | Why it failed and its trace id, in the dialog, with Try again                                 | [light](after-delete-failed-1440-light.jpg)   | [dark](after-delete-failed-1440-dark.jpg)   |
| After the delete    | The add form again, without the deleted file                                                  | [light](after-deleted-1440-light.jpg)         | [dark](after-deleted-1440-dark.jpg)         |
| The old address     | The deleted upload's address, said as a notice with its trace id and Add another file         | [light](after-deleted-address-1440-light.jpg) | [dark](after-deleted-address-1440-dark.jpg) |
| The button, phone   | The same button at 390 px                                                                     | [light](after-delete-button-390-light.jpg)    | [dark](after-delete-button-390-dark.jpg)    |
| The question, phone | The dialog at 390 px, its buttons stacked                                                     | [light](after-delete-dialog-390-light.jpg)    | [dark](after-delete-dialog-390-dark.jpg)    |
| What Support can do | Settings, Account: Documents now reads "View, upload, check what was read from and delete"    | [light](after-access-support-1440-light.jpg)  | [dark](after-access-support-1440-dark.jpg)  |

The failed delete is the browser answering that one DELETE with the API's error envelope (500, trace id `review-pictures-0001`); Try again then sent the real request, which deleted the upload for the next picture.
