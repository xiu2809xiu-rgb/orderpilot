# ADR 0079: A second job reads a document's fields through the AI gateway, and the Mock AI reads by rules

- **Status:** Proposed. The job, the tables and the route are area 1's. Richie accepts or declines it in review, and Angelyn is asked to look at the origin rule (decision 5), the price gate on the fields route (decision 7) and the audit rows (decision 8).
- **Date:** 2026-12-14
- **Story:** [#503](https://github.com/xiu2809xiu-rgb/orderpilot/issues/503), step 5 of plan [#486](https://github.com/xiu2809xiu-rgb/orderpilot/issues/486) (second part), a slice of A-2 ([#65](https://github.com/xiu2809xiu-rgb/orderpilot/issues/65)), after [ADR 0076](0076-reading-the-text-of-a-stored-pdf.md) and [ADR 0078](0078-evidence-capped-confidence.md)

## Context

Step 2 reads the text of a stored PDF. Step 5's first part (ADR 0078) wrote the rules that judge a model's read of a customer PO against that text, and called no model. This part runs them: a second job takes a read document to the AI gateway, has the rules judge the answer, and stores the fields for a person to review. Nothing is confirmed here and no order is made. Four facts shape it:

- A model call can take minutes. It must not hold up the reading of other files, and it must never sit inside a database transaction (the gateway refuses to run in one).
- A job can be delivered twice, can be of an old run, and can be lost with its process. Each of those must cost at most one model call and leave no half-written document.
- The data rule (area 4) decides what may go to a provider, and it must not be steerable by whoever uploads the file.
- The default provider is the Mock AI. It needs no key, and it must read a PO by fixed rules, not by looking up the demo files, so that the whole path works and is honest offline.

## Decision

1. **The moves.** The table below is the whole of it, and the lifecycle's unit test holds every row and no other.

   | From       | To                | When                                                              |
   | ---------- | ----------------- | ----------------------------------------------------------------- |
   | READING    | EXTRACTING        | The text is read, in the transaction that stores the pages        |
   | EXTRACTING | NEEDS_REVIEW      | The fields are stored                                             |
   | EXTRACTING | UNSUPPORTED       | `too_long`, `too_many_lines`, `no_text_layer`                     |
   | EXTRACTING | BLOCKED_BY_POLICY | `ai_not_allowed`                                                  |
   | EXTRACTING | FAILED            | `ai_unavailable`, `ai_timed_out`, `ai_bad_answer`, `fields_error` |
   | FAILED     | EXTRACTING        | Try again, when the pages are stored                              |
   | FAILED     | UPLOADED          | Try again, when they are not (as before)                          |
   - **READ is passed over.** The partial unique index that returns a file sent twice covers EXTRACTING and not READ. A document resting on READ could be sent again, and moving it on would break the index. READ stays in the enum, because documents read before this step rest there, and the page goes on showing them.
   - **Whether the pages are stored is `counts !== null`.** Nothing after the reading clears `pageCount` and its three neighbours.
   - **The end of a reading** goes to EXTRACTING from READING only, through a repository method of its own, so that a late read can never revive a row the sweep has failed.
   - **Try again has two methods.** `restart` (to UPLOADED) needs `pageCount` null. `restartFields` (to EXTRACTING) needs it set, takes a new run number and one more retry, clears the reason, the trace id and the two fields times, and leaves the read times and the counts alone. Both turn the unique-index error into `DocumentAlreadyStoredError`. The rule that refuses a file whose reader crashed on a retry is about reading and does not see a fields retry.
   - **A file sent again** while its document is at NEEDS_REVIEW returns that document with its fields, which is what the index says and what a person wants. A demo sign-in has a scope of its own, so a new visitor starts fresh.

2. **A second queue and its own worker.** `document-fields`, job `read-fields`, id `<documentId>-f<runNo>`, in `document-fields.job.ts`: its own connection, concurrency 1, one attempt, started only where an HTTP server exists and reading is on. The enqueue code and its time limit are shared with the read job, not copied. After the commit that stores the pages, `DocumentTextService` adds the fields job. The read job keeps the one sweep timer, and the new class has none.
3. **One claim before one call.** The run reads the row ("skipped" if it is on another run or not EXTRACTING), then claims it with one conditional update that sets `fieldsStartedAt` where the run matches, the status is EXTRACTING and `fieldsStartedAt` is null. If no row moved, it is "skipped". So a job delivered twice, a job of an old run and a job that the sweep gave a new run all find the row moved and call nothing.
4. **No transaction around the call, and one for the result.** The call to `LlmGateway.generateObject` runs outside any transaction, with no tools, with the feature and prompt version of ADR 0078, the classification `confidential`, the origin of decision 5, no actor (a background job), the trace id and the document id. When the assembler has judged the answer, one transaction moves the row to NEEDS_REVIEW, writes the extraction and its fields and the audit row. If the row has moved on while the model answered (the sweep, or a retry), nothing is written. So a row never says NEEDS_REVIEW without its fields.
   - **How a call that failed ends.** `AiDestinationRefusedError`: BLOCKED_BY_POLICY. `AiInvalidOutputError`: `ai_bad_answer`. An `AiProviderError` whose outcome is `timeout`: `ai_timed_out`. Any other `AiProviderError`: `ai_unavailable`.
   - **Anything else thrown after the claim** (a stored page that does not parse, the assembler, the transaction) is logged by its class name only and ends the run as FAILED `fields_error`, conditional on the run and on EXTRACTING. If that write fails too, the sweep ends it.
   - **Nothing logs an answer, a prompt, a field or a file name.**
5. **The origin is decided by the server.** `domain/document-origin.ts`: the data is synthetic only when `DATA_ORIGIN` is exactly `synthetic` and the person stated that the file is. Anything else is real. Area 4's policy then refuses real data for every provider, the Mock AI too, and audits it, and the job adds `document.ai-blocked`. A header, a query or a body field named origin changes nothing. The text step keeps its own, older rule: a file nobody stated to be synthetic is never opened.
6. **The sweep has two more cases.** An EXTRACTING row never claimed, two minutes after its last change, gets a new run and a new job. A claimed row past its limit is FAILED `ai_timed_out`. The limit is `fieldsRunLimitMs`, beside the other limits in `document-lifecycle.ts`: the attempts times (the attempts times the gateway's timeout, plus 30 seconds between attempts), plus two minutes, and never under ten minutes. A longer `AI_TIMEOUT_MS` lengthens it, so a slow model is never failed under its own limit.
7. **The route, `GET /documents/:id/fields`.** The checks run in the order of the file route (ADR 0077). A role that may not see amounts gets 403 first, before any database read, audited as `document.fields-refused`. Then 404 for anyone else's document, as for an unknown id. Then 409 when no fields are stored. The fields carry prices and the model's words, and a field-by-field mask needs a screen that shows such a role a document: that is P-37. So the gate is the whole route today, and today the route only answers the uploader, in their own scope. The answer is `documentId`, `reader` (`mock`, `model`, `promptVersion`, `readAt`), `lines`, `warnings` and the fields in review order. Its shared names are `documentFoundFieldSchema` and `documentFieldsSchema`, because `DocumentField` is taken by the workflow's document config. The file route also changes: it serves any document whose pages are stored, unless it is REFUSED or BLOCKED_BY_POLICY, so a person whose fields could not be read still sees their page. A blocked document keeps its stored copy and is not served.
8. **The audit rows** are flat scalars with the job as the actor, and never a value, a name or a file name: `document.fields-read` (document, run, uploader, counts of fields, fields to check and lines, whether it was the mock, the model and the prompt version), `document.ai-blocked`, `document.fields-refused` (the person), and the existing failed and not-read rows with the new reason codes. The gateway writes its own usage row, with the document's id, and its own refusal row.
9. **What stays stored.** Two tables, in one migration. `DocumentExtraction` (one for each document: run, whether it was the mock, the model, the prompt version, the line count and the warnings) and `DocumentField` (one for each field, in review order: its id and key, the line, whether it is required, the value, the printed text, the model's claim, the evidence outcome, the cited pieces, the page and box, the confidence and the reasons). The database holds a confidence from 0 up to but not including 1, and a line and a position from 0. What is read back is parsed by the shared schema, because a JSON or text column is a boundary. The prompt, the model's answer and the document's text are not stored again: the pages already hold the text, and the answer is judged and dropped.
10. **The Mock AI reads by rules.** A script registered for the feature in `DocumentsModule.onModuleInit` finds the fenced block of the prompt, parses it with ADR 0078's parser and answers with the rules' own reading, in the shape of a model's answer, so the assembler judges it as it would judge a model's. If the block cannot be found it answers with text that is not JSON, so the gateway says the answer was not valid: the mock never invents one. The rules are pure classes (`po-rule-words.ts`, `po-rule-pieces.ts`, `po-rule-table.ts`, `po-rule-finder.ts`, `po-rule-reader.ts`) in the same import allow-list as ADR 0078's.
    - **What it does.** It finds a label (compared in lower case, without punctuation, a trailing colon or a leading clause number) from a written-out table for each header field and total, and takes the value from the rest of its own piece, the piece to its right or the piece below (up to two rows down, within a few percent of the label's left edge). It finds the item table by its heading row, takes each piece to a column and reads a line for each row with a quantity. It reads an address as the lines under its label, the customer's name from a label, a company ending or the top of page 1 (never one that names Spectra), and the currency from its label or a column heading or total.
    - **How sure it says it is.** Clear for an exact label with one candidate. Probable for a looser label or a value found without one. Unsure for two different candidates, of which the one nearer the top is given, or a reading that is ambiguous. The assembler then caps it as ADR 0078 says.
    - **What it cannot do, on purpose.** It looks nothing up: no ground truth, no file name, no order. It skips pieces marked hidden. It never takes a label or a caption as a value, nor a pointer ("See terms, page 2"). Every word in its tables is there because real POs use it, never because a demo does. It reads no scan and no picture.
    - **What it misses.** It does not split a piece that holds two cells (a printer that joins narrow columns gives it "LH-HX-4421 Cordless drill" as one piece), and it does not read an address that is a letterhead with no label, or a contact name under "Yours faithfully". Those fields come back empty or low, never invented. The tests list each miss by file and field.
11. **`AI_MAX_OUTPUT_TOKENS` is 8192 by default.** Forty lines of five fields with their quotes and ids do not fit in 4096. The schema, `.env.example` and every doc that said 4096 follow.
12. **The page is a later piece of this step.** `isStillWorking` is rewritten over `DOCUMENT_WORKING_STATUSES` (UPLOADED, READING, CLASSIFYING, EXTRACTING), the reading shows a third step "Read the fields", and NEEDS_REVIEW shows the fields beside the page. The server side of it is what this ADR records.

## Alternatives considered

- **One job for reading and fields.** A model call of minutes would hold up the reading of every other file, and a failed call would redo the reading.
- **A transaction around the call.** A transaction held open for minutes, and the gateway refuses to run inside one.
- **Resting on READ, then moving to EXTRACTING.** Between the two a file sent again would find no row in the index, and the move would then break it.
- **A new status for "fields read".** NEEDS_REVIEW already says so, and a new value needs a migration of the enum and a change in every table that lists them.
- **Trusting an origin the person sends.** Whoever uploads would then choose what the data rule is asked.
- **Masking field by field now.** No role that may not see amounts is shown a document today, so the mask would be built for nothing and tested against nothing. P-37 builds it with its first screen.
- **A mock that returns the answer stored with a demo file.** It would pass every demo and prove nothing. It would also make the mock a lookup, and the real files the team will try would read as empty.
- **Storing the model's answer.** It is judged and dropped: the stored fields hold what the page backs, and the model's words only as a short claim.

## Consequences

- **A document read before this step rests on READ** and has no fields. The page shows it as it did.
- **A run lost with its process** stays EXTRACTING until the sweep, two minutes if it was never claimed and the limit of decision 6 if it was.
- **The Mock AI is not a model.** It reads a layout its words know. A PO that lays out its labels in ways the tables do not name comes back with fewer fields, each one lower in confidence or absent. The numbers say so and a person fills the rest in step 6. Step 8 measures it.
- **The tests that need a database were written and not run on the machine that wrote them.** A later step runs them.
- **A real model gets the document's text** only when the data rule allows it. Today it does not, for any data that is not synthetic, and the default provider is the mock.

## Not built

Confirming or correcting a field (step 6), the review on the page replacing the scripted demo (step 7), the accuracy run (step 8), Gemini (step 9), telling the kinds of document apart (step 4), scans, other file types, a mask by role, and an order made from the fields.
