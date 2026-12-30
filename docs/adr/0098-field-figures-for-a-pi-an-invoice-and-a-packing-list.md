# ADR 0098: Field figures for a PI, an invoice and a packing list, each with its own gate

- **Status:** Accepted on 26 Dec 2026: Richie asked for the recommendation to be followed on each open question. The line stays at 95% for each type, with the six demo files of `--fields-by-type` and the committed PDFs.
- **Date:** 2026-12-23
- **Story:** [#632](https://github.com/xiu2809xiu-rgb/orderpilot/issues/632). It builds on [ADR 0093](0093-extraction-accuracy-harness-with-promptfoo-and-the-app.md) (the harness and the field gate), [ADR 0096](0096-a-model-reads-the-fields-of-a-pi-an-invoice-and-a-packing-list.md) (the fields of these three types) and [ADR 0097](0097-a-document-type-figure-beside-the-field-figure.md) (the type figure, whose pattern this follows).

## Context

- ADR 0093 scores the fields of customer POs only, and says that the 6 documents that are not POs are not scored. ADR 0096 then made the app read the fields of a PI, an invoice and a packing list, and nothing measured them.
- Two figures must not move: the PO's (46 documents, 984 fields) and the type figure's (70 documents). On untouched main `pnpm eval` gave 973 of 984 fields and 70 of 70 types, in 116 cases, and its report is a byte-for-byte prefix of this branch's.
- The Mock AI reads these types with word lists and assemblers written on these templates, as the PO rules were. A figure it gives itself on them shows that the harness works and that nothing has regressed. It does not show that a model reads real papers.

## Decisions

1. **Three more figures in the same run, each with its own gate.** `pnpm eval` has 140 cases: 46 POs, 70 types and 24 typed-field cases. A case's id starts `typed-fields/<pi|inv|pl>/<demo|holdout|chromium>/`, a prefix that no other figure's id has, and the prefix is matched with its slash. The PO side keeps every id that starts with neither `types/` nor `typed-fields/`, so an unknown id still fails the PO gate. The report keeps the PO text and the type text byte for byte and appends a section for a PI, one for an invoice and one for a packing list. The exit code is 0 only when all five gates pass.
2. **A separate loader, never `loadCases`.** `loadTypedFieldCases` builds the 24: the 6 demo documents that are not POs (3 PIs, 1 invoice, 2 packing lists), the 15 hold-out documents that ADR 0097 already writes (5 of each type), and 3 pages printed by Chromium. Their number is written as numbers (PI 9, invoice 7, packing list 8), so a short folder cannot lower its own bar. The type of each is its truth file's `documentType`.
3. **A profile for each type.** The scorer takes a field profile (the keys, which of them are lines, which are match-critical). The PO's profile is the default and a PO case scores as before, so the existing scorer tests pass untouched. A PI and an invoice are match-critical on part number, quantity, unit price and currency; a packing list on part number and quantity.
4. **Keys that are not read are set aside, by reason and by type.** A PI's four bank keys are dropped from the truth side only, so they are never scored as missed, and a value given for one is an invented value, which fails the gate at 0.9 confidence or more: a bank detail is never a field. A packing list's carton and weight keys are dropped from the truth side, and a value given for one is listed as read but not scored. A truth key that is neither in the type's set nor in its own not-read list throws. The section says which keys and how many truth entries were set aside (PI 36, packing list 54 of this run).
5. **The gate of a type.** It fails on each of: no results; a count other than the catalogue's; a missing, repeated or unknown case; any error; a hold-out other than 5; a demo or Chromium count other than the written number; accuracy under 95% on the generated documents or on the Chromium page; any wrong or invented value at 0.9 confidence or more; any wrong match-critical value; and a result that claims another type or set than the catalogue's. The silent-pass checks live in one function shared by the new gate. `AccuracyGate` and `TypeGate` are not edited, so the PO and type text cannot move. The 95% line is kept by default, as for the type; with 6 to 9 documents it is loose, and the match-critical and confident-wrong rules do the work. A person may prefer 100%.
6. **The offline reader is the app's, not a copy.** `MockTypedExtractor` reads the PDF through the reader process, the indexer, the renderer, the type's rule reader and its assembler. A test reads all 24 documents through the app's own mock script path (the fence, the script, the wire schema and the assembler) and asserts the same fields in the same order with the same confidence.
7. **Three pages that our generator did not make.** A PI, an invoice and a packing list were written by hand as plain commercial documents, each with a made-up customer that is not Spectra, and printed by Chromium. Their truth is written by hand and holds every field the page prints, the not-read keys included. Bill to is the address rows under the customer's name, without the name, which is the convention of the generated documents. The PDFs are committed. A test reads each as committed and never prints again, and the README of the fixtures folder says how to print them (`--executable` for a Chromium that Playwright did not install).
8. **The PO section's sentence stays.** The line "Not scored: ... the 6 documents that are not POs" stays byte for byte, and means not scored for the PO's gate: those six are scored in the new sections. Each new section says so in its first lines.
9. **`pnpm eval:app --fields-by-type`.** A running app is the only way to try a real model on these types. The command uploads the 6 demo documents, decides the type of each as a Support user would (the app reads the fields only after a person decides the type), waits for the fields, and scores the stored fields with the typed gates, with no hold-out rule and no Chromium rule. It cannot be combined with `--types` or `--holdout`, because 9 plus 6 uploads is over the 10 an hour. Its tests run it against a stand-in for the app. On 23 Dec it ran twice against a Docker build of this branch whose app used the Mock AI, with no key: each run read 64 of 64 PI fields in 3 documents, 26 of 26 invoice fields and 27 of 27 packing-list fields, confirmed each type as Support, and deleted its uploads. No real model has run it.
10. **No rule of the Mock AI changes here.** The first read of the three pages showed gaps in the rules, and #652 fixed them first, in pull request #653, with its own tests. This story changed no rule.

## What it does not do

- It does not measure how well a model reads real PIs, invoices and packing lists, and it does not claim the 95% target is met by a real model. The figure is a regression check of the Mock AI's rules on synthetic documents.
- The 21 generated documents share one layout for each type, so they differ by data only. The three printed pages differ in layout, not only in data, and are the only independent documents.
- It does not read a scan, a carton count or a weight, or a bank detail.
- It does not add `eval:compare` for these types, and no real-model figure is recorded.

## Alternatives rejected

- **The new documents in `loadCases`.** They would add fields to the 984 and could be uploaded by `pnpm eval:app` by accident.
- **Editing `AccuracyGate` and `TypeGate`.** Their text is pinned by goldens. A new gate that calls one shared function for the silent-pass checks cannot move them.
- **Printing the pages at test time.** It needs Chromium in CI, which the required job does not install.
- **Only amending ADR 0093.** It holds numbered decisions that the field gate cites, so this story takes its own ADR and adds a pointer from 0093.

## Consequences

- On 23 Dec 2026 `pnpm eval` ran 140 cases and exited 0 with all five gates passing: 208 of 208 PI fields in 9 documents, 169 of 169 invoice fields in 7, and 105 of 105 packing-list fields in 8, and the PO and type parts as on main.
- The first read of the three printed pages, before #652 changed the rules, was the packing list 15 of 15 fields, the PI 27 of 30 and the invoice 15 of 33, against their truth as first written. With Bill to scored without the customer's name, the convention the committed truth follows, the PI read 28 of 30 and the invoice 16 of 33. After #652 every page reads 100%. That first read is the reason #652 exists: the generated documents had read at 100% for rules written on them.
- Run back to back twice on this PC with the build warm, `pnpm eval` took 48.5 and 46.7 s on this branch and 43.2 and 40.7 s on main: about 6 s more for the 24 cases.
- Three PDFs and their HTML and truth are committed binaries in `apps/api/test/fixtures/documents`. A new print differs in a few bytes and reads the same.
