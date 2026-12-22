# ADR 0097: A document-type figure beside the field figure

- **Status:** Proposed on 23 Dec 2026, for Richie. The gate's 95% line, the new ADR in place of a decision 12 of ADR 0093, and the reading of "the 9 documents" for `pnpm eval:app --types` are his to change.
- **Date:** 2026-12-23
- **Story:** [#621](https://github.com/xiu2809xiu-rgb/orderpilot/issues/621). It builds on [ADR 0093](0093-extraction-accuracy-harness-with-promptfoo-and-the-app.md) (the harness and the field gate) and [ADR 0095](0095-a-model-reads-the-type-of-a-document-before-its-fields.md) (the type step and its assembler).

## Context

- ADR 0093 scores fields. It says that the 6 documents that are not POs are not scored, and it never scored the type of any document, though ADR 0095 added a type step in front of every fields job.
- The field gate has a figure that must not move: 46 documents and 984 fields, measured with `pnpm eval` on main (e20b05e4): 973 right, 98.9%, 80 s on this PC with the hold-out generated.
- The Mock AI reads a type with the title rules (`TitleRuleReader`), then the assembler of ADR 0095. Its rules were written on these templates, as the PO rules were (ADR 0093, Context). A figure it gives itself on them shows that the harness works and that nothing regressed. It does not show that a model tells real documents apart.

## Decisions

1. **A second figure with its own gate, in the same run.** `pnpm eval` runs the same promptfoo run with 70 more cases whose ids start `types/`. The field gate sees only its 46 cases and the type gate only its 70. The report keeps the field text first, byte for byte as on main, and appends a section "Document types". The exit code is 0 only when both gates pass.
2. **A separate loader and a prefix, never `loadCases`.** `loadTypeCases` (`apps/api/eval/type-catalogue.ts`) builds the 70 cases. `loadCases` feeds `cases.json`, `cases-json`, `resultsOf` and `pnpm eval:app`, so type cases there would move the field gate and could be uploaded by accident. `resultsOf` drops every row whose id starts `types/` before the output schema reads it, and `typeResultsOf` keeps only those rows. A test pins the 46 documents and 984 fields, and the golden text of the field report.
3. **The 70 cases.** 11 demo documents (the 5 PO of the field set and the 6 demo documents that have a text layer and are not POs: 3 PIs, 2 packing lists and an invoice); 55 hold-out documents (the 40 hold-out POs, and 5 PIs, 5 packing lists and 5 invoices); 4 fixtures (the Chromium PO and three new PDFs: an air waybill, a bill of lading and a quotation). That is 46 customer POs, 8 PIs, 7 packing lists, 6 invoices, 1 AWB, 1 bill of lading and 1 other. The scanned demo PO has no text layer and stays out. The truth of a case is the type that its generator wrote, never one read from the document.
4. **The hold-out rule for the three new kinds.** One rule for all three: orders that no demo file uses, that hold a document of that kind, with no planted scenario (`scenario.kind === "none"`), sorted by SO number, the lowest five. Today the no-scenario rule excludes no order, because the lowest five carry none; a test plants a scenario in a copy of the dataset to keep the rule honest. They are named `holdout-pi-`, `holdout-pl-` and `holdout-inv-`, never `holdout-po-`, because `loadCases` loads every `holdout-po-*` file as a PO. The PO hold-out is not touched: its picker, stems and bytes are the same, and a test pins a hash of them. The orders of the new documents may be the same orders as hold-out POs: a PO and a PI of one order are different documents. The only independence the hold-out has is that no demo file uses its orders (ADR 0093, decision 4), and that is all it claims. The CLI that writes the folder removes stale `holdout-(po|pi|pl|inv)-*` files first.
5. **The classifier is a path of the app's own classes, not the app's script.** `MockClassifier` reads the PDF through `PdfReaderProcess`, then `TextLayerIndexer`, `PoPromptRenderer`, `PoPromptParser`, `TitleRuleReader`, the wire schema and `TypeAssembler`. It does not go through the gateway's fence or its schema, so the fence is not tested here. It reads bytes only: it takes no file name, no metadata and no clock. The reader asks pdf.js for the text of each page and drops the document's title, subject and keywords. The reader's caps are the API's test caps (`READER_SETTINGS`), not the deployment's. A test runs `MockClassifier` and the app's own `classifyMockScript` on all 70 files and asserts the same type, confidence, uncertainty and reasons. Both paths share the same `PdfReaderProcess`, so the test does not check the reader. `MockClassifier` does not call `assertAllowedPath`: the catalogue is the allow-list for type cases, as the folder list is for the field path. A read that fails throws and is an error for the gate, never OTHER.
6. **The gate.** `TypeGate` fails on each of: no results; a count other than 70; a missing, repeated or unknown id; any error; any of the seven types with no case; a hold-out short of 40 POs and 5 of each other kind (written as numbers, so a short folder cannot lower its own bar); accuracy under 95%; any wrong type given at 0.9 confidence or more; and a result whose true type differs from the catalogue's. The truth and the set of each case are the catalogue's, so a provider cannot mark its own homework or relabel a case into the hold-out. Accuracy is counted over the results that were read: a case that errors fails on its own sentence, not through the accuracy line. The 95% line is the fields' line, kept by default. Because the Mock reader is deterministic, the line that bites is the confident wrong type, and the report counts the right types given under 0.9 confidence (reported, not gated). A person may prefer 100%.
7. **The section says what it is.** Its heading reads "Document types: the Mock AI's title rules on synthetic documents (a regression check, not a measure of a model)". It gives "n of 70 right" first, then the statement that the figure is not independent, then the gate, then a table by type with "1 document" beside each type that has one. Promptfoo's own pass flag is not the verdict: a type case passes there when the type is right, and the type gate also fails a wrong type given at 0.9 or more. The line of the field report that says the 6 other documents are not scored for fields stays as it is, because it is true for fields, and the new section says their type is scored.
8. **Time.** A budget of 30 s over the baseline's 80 s. The run measured 91 s on this PC after the story's seventh commit, with the same load: 116 cases, one reader process for each type case.
9. **Not in this decision.** A real model's type figure is a person's alone, through `pnpm eval:app --types`, which is built in the last commit of the same story and has run only against a stand-in for the app. It fails when its results file asks for a document the catalogue does not know. CI and `pnpm eval` never call a real provider.

## What it does not do

- It does not measure how well a model tells real documents apart, and it does not claim the 95% target is met by a real model.
- The 15 new hold-out documents share one layout, so they differ by data only: the figure says the rules read these three titles.
- It does not score a scan (no text layer: the vision step).
- It does not change a rule of the Mock AI. If one of the 70 had been read at the wrong type, the story would have stopped and reported it. All 70 read at their true type, and the app's script agrees on each.

## Alternatives rejected

- **The new documents in `generateHoldoutFiles`.** Its output is pinned (4 PDFs for one per layout, 40 POs with a hash), and a PI named `holdout-po-` would add fields to the 984.
- **A second promptfoo run.** Twice the start-up, and two files to read; the prefix keeps one run and one results file.
- **Caching the reader for the classifier and the extractor of the same file.** The run is inside the budget without it.
- **Editing ADR 0093.** It holds numbered decisions that the field gate cites. A pointer is added to its "What it does not do" list instead.

## Consequences

- `pnpm eval` takes about 91 s instead of 80 s on this PC, and writes 55 more hold-out PDFs and their truth files.
- Three PDFs of the fixtures folder are committed: they carry fixed dates, and a test regenerates them byte for byte.
- On 23 Dec 2026 the 70 documents all read at their true type, and the field part of the report is byte for byte main's.
