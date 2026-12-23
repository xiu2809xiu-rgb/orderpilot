# Document fixtures for the API tests

Synthetic demo data. Every company, person, address, part number and price here
is made up, and none comes from Spectra or from any real company.

| File                         | What it is                                                      |
| ---------------------------- | --------------------------------------------------------------- |
| `synthetic-po-chromium.html` | A customer purchase order written as HTML                       |
| `synthetic-po-chromium.pdf`  | That page printed by Chromium through Playwright's `page.pdf()` |
| `print-synthetic-po.mjs`     | The script that prints the first into the second                |
| `type-awb.pdf`               | An air waybill, one page of text, for the document-type figure  |
| `type-bill-of-lading.pdf`    | A bill of lading, made the same way                             |
| `type-other.pdf`             | A quotation, which is none of the six types the app names       |
| `type-*.truth.json`          | The type of each of the three, which the figure reads           |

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
