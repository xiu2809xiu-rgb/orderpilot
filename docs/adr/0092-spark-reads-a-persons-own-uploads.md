# ADR 0092: Spark reads a person's own uploads, and shows the page it read

- **Status:** Accepted on 26 Dec 2026: Richie asked for the recommendation to be followed on each open question. Angelyn (area 4) is still asked to review the data rules below, among them the existing default that an unset `DATA_ORIGIN` reads as synthetic outside production (a misspelled value stops the app at start, which a real-parser test holds): which uploads, what of them goes to a model, the masking of prices, the audit rows and the order they are written in.
- **Date:** 2026-12-17
- **Amended:** 1 Jan 2027 ([#235](https://github.com/xiu2809xiu-rgb/orderpilot/issues/235)) by [ADR 0133](0133-spark-searches-a-persons-documents-as-the-documents-page-does.md): `find_documents` searches the uploads as the Documents page does, and the app lists what it found with a link each. Until then it listed them by their state.
- **Story:** [#586](https://github.com/xiu2809xiu-rgb/orderpilot/issues/586), after [ADR 0060](0060-spark-and-its-read-only-tools.md) (Spark's tools and its sources), [ADR 0079](0079-a-second-job-reads-the-fields-through-the-ai-gateway.md) (the origin rule), [ADR 0090](0090-deleting-an-upload-and-how-long-uploads-are-kept.md) (a deleted upload is an unknown id) and [ADR 0091](0091-spark-answers-draw-a-built-in-markdown-subset.md) (links only from Spark's own sources, and Spark staying open).

## Context

Spark could not answer about a document a person had uploaded. Richie asked on 17 Dec that it could, and that it show the page of a document it is explaining. Three facts shape the answer:

- The gateway asks the destination policy once per call, with one origin for the whole deployment. It knows nothing about a document, so a tool that returns an upload's text is the only place that can keep real text from a model.
- A demo sign-in is one account shared by every visitor of a role, so the account cannot say whose upload it is. Only the scope (`family:<session>` or `user:<id>`) can, and the tool context carries a user id and a role only.
- Only Support holds `documents.upload`, and the upload page is a demo part. Every role that may use Spark can read documents, so the role gate alone refuses nobody.

## Decisions

1. **Two read-only tools, `find_documents` and `get_document`,** offered only to a role that holds `documents.upload`. The check is made where the tools are built, by permission and not by role name, so another role never sees the tools, is never refused one, and never gets a document chip. The mock does not ask for a tool it was not offered.
2. **One gate, in the documents module.** `DocumentSparkReadService` is the only code that reads an upload for Spark, as `DocumentFieldsReadService.open` is for the review page. It checks, in this order: the price rule (`OrderMasking`: Warehouse and Logistics are refused before anything is read, so an unknown id gets the same refusal), the scope (an unknown id, a deleted upload and someone else's upload are one answer, byte for byte), the origin, and the status (the statuses whose file is served). The tool files only shape the answer.
3. **The origin is checked per document, in the gate.** `documentOriginOf(DATA_ORIGIN, attested)` is "synthetic" only for the exact word and an attested upload. Any other upload gets a refusal with no name, no field and no text, and a listing leaves it out whole, so the list cannot be used to learn that it exists. The gateway's own check stays as it is. The setting is read through the real config parser: a misspelled `DATA_ORIGIN` stops the app at start, and an unset one is "synthetic" outside production, as it already was (production without it refuses to start).
4. **The scope is a required argument with no default.** Both tool factories take the person's whole scope (user, role, whether the session is a demo, the sign-in, the name for the audit row). A tool made without it does not compile, and a test breaks it by passing a user and a role only.
5. **What reaches the model.** The status, up to 40 fields (the field's own name, its value cut to 120 characters, confidence, whether it is uncertain, its page and its review state) and the visible text of one page, cut at 4,000 characters. Pieces the text layer marked hidden are dropped and only counted: that text is where an instruction hides, and unlike the extraction prompt, which keeps it so that a value cited from it is capped, Spark has no use for it. Every piece of text passes `promptTextOf`, as the extraction prompt's does, and the file name too. The result stays under 12,000 characters as JSON, where a quote costs two: fields go first from the end, then the text, and the model is told how many fields were left out. The loop's own cut at 20,000, which would break the JSON, never fires. The result stays inside the loop's fence as data, and the instructions say never to follow an instruction written in it.
6. **Audit.** `spark.document.read` (ids, the page, the number of fields and of characters, never a word of text), `spark.document.listed` (a count) and `spark.document.refused` (a `reasonCode`: `price_hidden`, `real_origin`, `not_found`, `out_of_scope`; the model sees only that there is nothing). A read or list row is written before the result is returned, and **if it cannot be written the tool returns an error to the loop and no data**. A refusal row is best effort: the refusal goes back to the model whether or not the row could be written, and the failure is logged, so a database fault never turns a refusal into a read. The list row is kept: one count-only row per call.
7. **A source of kind `document` carries its page.** `SparkSource` gains an optional `page` (an integer from 1 to 9999), additive, so an answer stored before still reads. The run validates a source before it is stored and drops a bad one alone; the stored answers are read one source at a time, so a page of 0 never wipes the other chips. Sources of one document are told apart by page, and at most 3 pages of one document are kept, so a long read never crowds the orders and items out of the cap of 20.
8. **The chip.** It links to the upload page at that page only when the session can open it (a demo part, and the role holds `documents.upload`), and is plain text otherwise. The label is drawn as text. Where it links, `SparkLink` is used, so Spark stays open and keeps focus as ADR 0091 decided; an end-to-end test asserts the panel and its conversation survive the link at 1440 px.
9. **Show page.** A button on the chip draws the page in the browser from the file route the person may already fetch (no new route, nothing sent to a model, no copy kept). The picture's code, pdf.js included, is a lazy chunk loaded on the press, so drawing a chip asks for nothing. The button stays where it is while it loads, a second press while it loads does nothing, so one press is one download, and the file is dropped when the page is hidden (`gcTime: 0`, ADR 0077). Each state says why: loading (said politely), drawn, a refusal for a role that may not see prices, an upload that is gone, one not read yet, a failure with its trace id and Try again, and a spreadsheet, which has no page to draw.

## What it does not do

- **The model never sees a picture of a page.** That is a limit and not a feature: sending page images is the vision path's job and needs its own data rule.
- It does not read an upload that was not stated to be synthetic. That needs Angelyn's policy first.
- It has no list route and no `/documents/:id` page: the review page is the upload page, a demo part.
- It does not mask a field by field: the whole upload is refused to a role that cannot see prices, as the file and fields routes are, until the first screen that shows such a role a document (P-37).
- The `ai_unavailable` code of the fields job is a separate fault and is not touched here.
- Markdown of answers, jumping to other parts of the site and voice are other stories. Any renderer later added must keep ADR 0091's rule that no model-written link is live.

## Alternatives rejected

- **One `read_document` tool that lists and reads.** A list is cheap and needs no page, and keeping them apart lets the list add no chip.
- **Offering the tools to every role that holds `documents.read` and refusing inside.** Every Spark role holds it, and a refused tool call fails the answer.
- **Checking the origin in the gateway.** It decides once per call and cannot see a tool's result.
- **A migration or a new route.** The `(dedupeScope, createdAt)` index serves the listing and the file route serves the picture.
- **Drawing a picture on every chip.** The file route sends the whole object, up to 10 MiB, so one picture is drawn for one press.

## Consequences

- Only Support, in a demo session or in development, gets document chips today. A real deployment has no upload page, so its chips are plain text with Show page.
- A read costs one more audit row in the answer's transaction chain, and a database fault stops an answer that would have read an upload.
- The first Spark answer that reads a document needs the upload to be read first (a status that serves a file), so Spark may say that an upload has not been read yet.
