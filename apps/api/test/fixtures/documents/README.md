# Document fixtures for the API tests

Synthetic demo data. Every company, person, address, part number and price here
is made up, and none comes from Spectra or from any real company.

| File                            | What it is                                                                                                              |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `synthetic-po-chromium.html`    | A customer purchase order written as HTML                                                                               |
| `synthetic-po-chromium.pdf`     | That page printed by Chromium through Playwright's `page.pdf()`                                                         |
| `print-synthetic-po.mjs`        | The script that prints the first into the second                                                                        |
| `synthetic-pi-chromium.*`       | A proforma invoice as HTML, its PDF and its hand-written truth                                                          |
| `synthetic-invoice-chromium.*`  | A sales invoice, made the same way                                                                                      |
| `synthetic-pl-chromium.*`       | A packing list, made the same way                                                                                       |
| `print-synthetic-documents.mjs` | The script that prints the three pages above, with `--executable <path>` for a Chromium that Playwright did not install |
| `type-awb.pdf`                  | An air waybill, one page of text, for the document-type figure                                                          |
| `type-bill-of-lading.pdf`       | A bill of lading, made the same way                                                                                     |
| `type-other.pdf`                | A quotation, which is none of the six types the app names                                                               |
| `type-*.truth.json`             | The type of each of the three, which the figure reads                                                                   |

The PDF is here so that the rule reader of the Mock AI is tried on text that a
browser's print engine laid out, and not only on the PDFs that the generator of
the demo documents writes. To print it again, install Playwright's Chromium once
(`pnpm --filter @orderpilot/e2e exec playwright install chromium`) and run
`node apps/api/test/fixtures/documents/print-synthetic-po.mjs`. The PDF carries
the date it was printed, so a new print differs in a few bytes and reads the same.

The table has wide gutters between its columns on purpose. The text reader cuts a
row into pieces at a gap wider than one and a half font sizes, and two cells with
a narrower gap come out as one piece, which the rule reader does not split.

The three `type-` PDFs are made by `pnpm --filter @orderpilot/synthetic-documents run generate:type-fixtures`
(after a build) and carry the line "Synthetic demo data". Their dates are fixed, so
a new run gives the same bytes, and a test compares them with these files.

They are three of the 70 documents of the document-type figure that `pnpm eval` scores
(ADR 0097), with the Chromium PO. The truth file of each names the type.

The proforma invoice, the invoice and the packing list are three of the 24 documents of the
field figures of those types that `pnpm eval` scores (#632, ADR 0098). They are not among
the 70 documents of the document-type figure. Each carries the line "Synthetic demo data",
a made-up customer that is not Spectra, and three or four lines. The PI has a box of
obviously fake bank details, which the figure never reads. The truth of each was written by
hand from the page and holds every field the page prints, the ones not read included.

Bill to, in the PI and the invoice, is the address rows under the customer's name without the
name, which is the convention of the generated documents, where the name is its own field.

They were printed with the Chromium headless shell of build 1248 (`node
apps/api/test/fixtures/documents/print-synthetic-documents.mjs --executable <path>`), and the
test reads the PDFs as they are committed and never prints again. The gutters between the
columns were widened once, before any rule was changed, and that changed nothing in what was
read. First read of the three pages, before the rules of #652 were fixed: the packing list 15
of 15 fields, the PI 27 of 30 and the invoice 15 of 33 against their truth as first written,
or 28 and 16 with Bill to scored without the customer's name, as the truth here now has it.
After #652 every page reads 100%
(PI 30 of 30, invoice 33 of 33, packing list 15 of 15).
