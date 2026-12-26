# ADR 0095: A model reads the type of a document before its fields

- **Status:** Accepted on 26 Dec 2026: Richie asked for the recommendation to be followed on each open question. Angelyn (area 4) is still asked to review the new route and the new audit actions (decision 11).
- **Date:** 2026-12-22
- **Story:** [#64](https://github.com/xiu2809xiu-rgb/orderpilot/issues/64), step 4 of plan [#486](https://github.com/xiu2809xiu-rgb/orderpilot/issues/486). It builds on [ADR 0076](0076-reading-the-text-of-a-stored-pdf.md), [ADR 0078](0078-evidence-capped-confidence.md), [ADR 0079](0079-a-second-job-reads-the-fields-through-the-ai-gateway.md), [ADR 0084](0084-a-person-decides-what-the-ai-read-from-a-document.md), [ADR 0085](0085-a-vision-model-reads-a-photo-or-a-scan.md), [ADR 0087](0087-the-handoff-from-a-confirmed-document-to-the-checks.md), [ADR 0089](0089-a-daily-call-and-cost-ceiling-on-real-ai-providers.md) and [ADR 0090](0090-deleting-an-upload-and-how-long-uploads-are-kept.md).

## Context

- Until now every read document was treated as a customer PO: the fields job sent each one to the PO reader. A proforma invoice or a packing list would have been read as a PO and shown with PO fields.
- The brief says AI classifies and a person confirms. Row A3 of the test plan says a document of no known type is "classified as unknown and sent to a person, never guessed".
- ADR 0079 gave the fields job one claim and one model call. ADR 0087 left open where a confirmed document's `documentType` comes from, and named this story.
- Reading the fields of the other types (PI, invoice, packing list, AWB/BL) is A-2 (#65) and is not decided here.

## Decisions

1. **Seven types, with no issuer.** `CUSTOMER_PO`, `PROFORMA_INVOICE`, `SALES_INVOICE`, `PACKING_LIST`, `AWB`, `BILL_OF_LADING` and `OTHER`, all in `DOCUMENT_TYPES` already. A vendor's PI is read as `PROFORMA_INVOICE` and a vendor's invoice as `SALES_INVOICE`, so the upload page words the latter "Invoice". Telling a vendor's paper from Spectra's own needs the issuer read, and that belongs to the purchase flow's intake. A document whose type nothing printed shows is `OTHER` with Requires approval, never guessed to be a PO.
2. **Inside the fields run, one claim and at most two calls.** The fields job first asks what the document is, stores the answer, and only then may read the PO's fields. `CLASSIFYING` stays in the enum and stays unwritten. ADR 0079's "one claim before one model call" becomes "one claim, at most two calls, each outside any transaction". The sweep's run limit is computed for two calls (`fieldsRunLimitMs(settings, 2)`), and a retry after a failed PO call skips the type call because the type is stored.
3. **The call.** One gateway call, `classify-document/1`, with its instructions, its label and its schema pinned by a test, and one answer shape for every provider. The model returns a type, a word for how sure it is, and the words on the page that show the type, with their piece ids. The origin is ADR 0079's decision 5: the deployment's `DATA_ORIGIN` and the uploader's statement, and nothing in the file or the request. Plan #486 also named "the demo files' hashes"; they are not used, so the two calls of one run can never disagree about what the data is.
4. **Confidence capped by evidence.** The server finds the cited words on the stored page and scores them with ADR 0078's rules (found where pointed, hidden, instruction-like, read by a model). It adds two ceilings of its own, both 0.6: the cited pieces must name exactly the type claimed (`title_does_not_name_type`), and must read as a title (`cited_words_not_a_title`). The top is 0.98, never 1. The cited words are used to score and are never stored.
5. **The Mock AI reads titles by rule.** It answers in a model's shape, from the first title on the page, with the server's own title test (`type-words.ts`), runs offline and is deterministic, and never sees a file name.
6. **What goes on to the PO reader.** A person's Customer PO decision, or an undecided Customer PO draft that is not uncertain and has none of the stopping reasons: nothing found, a hidden or instruction-like cited piece, cited words that name another type or are not a title, an unsure reader or line, a close match, or hidden or instruction-like text anywhere in the document. A page read by a vision model alone does not stop it, because that is doubt about how the text was read, not about the type. On such a page a reader that was only probably right, or cited words found away from their pieces, still stop it, as their caps would on any other page. Everything else rests at NEEDS_REVIEW with its type and no fields. A stored draft is judged again by today's rules on a retry.
7. **A person decides the type.** `PUT /documents/:id/type` takes `confirm` or `change` under `documents.review`. A type read from hidden or instruction-like text, or from a reason this build cannot read, cannot be confirmed: the person chooses the type they see (`must_be_chosen`). A decided type is never confirmed back to the AI's draft, a repeat of the same decision is a 200 with one audit row, and the reader's answer is kept beside the decision, never overwritten. A Customer PO decision on a document with no fields moves NEEDS_REVIEW to EXTRACTING once and starts the PO reader.
8. **Confirm the document needs the decision.** With a type stored and nothing decided it is refused (`type_left`). A decided type other than Customer PO has no field rule, and a decided Customer PO keeps today's rules: `not_a_po` still blocks it ([ADR 0084](0084-a-person-decides-what-the-ai-read-from-a-document.md) is unchanged). `document.confirmed` gains `documentType`.
9. **No PO fields while the type to act on is not Customer PO.** `fieldsOf` answers none, so the fields route answers 409, Spark's `get_document` lists no fields, and the field and line routes answer `not_in_review`. The stored rows stay and come back if the type is changed back.
10. **The table.** `DocumentClassification`, one row a document, with seven CHECKs that hold the lists (type, certainty, evidence, decided type, a confidence below 1 and the rest). Words are text, not a Prisma enum, which would clash with the shared `DocumentType`. A test reads the lists out of the migration and compares them with the shared ones. The row is read leniently: a reason this build does not know is dropped from what is served and treated as the worst case, so a lenient read never opens a door.
11. **The audit rows.** `document.classified`, `document.type-confirmed` and `document.type-changed` hold codes and counts only, with no cited title, no file name and no prompt. Refusals of the type route are `document.review-refused` rows, with `must_be_chosen`, `stale` and `type_left` sampled. `document.deleted` gains `classifiedErased`.
12. **Documents read before this story** have no type row. They behave as before: no type card, today's confirmation rules, and the type route answers 409 `not_classified`. Nothing is backfilled, because a type no model gave is never written.

## Alternatives rejected

- A `CLASSIFYING` status with its own queue and job: both entry points would have to move a document to it, and it needs its own claim columns, sweep rule and job id. The page shows the type as a step anyway.
- One call that returns the type and the fields: it would pay for the PO reader on every document of another type.
- Keyword rules with no model: the real providers could not be asked, and the Mock AI is the only reader that works by rule.
- All 14 types: the other seven are read as `OTHER`, because nothing downstream uses them yet.
- Telling vendor papers from Spectra's own now (decision 1).
- Confirming a clear type together with the document, as clear optional fields are: the choice is whether a PO's fields are read at all, so a person makes it first.
- Storing the cited words: they are page text, and no row, audit entry or log line holds page text.
- A Prisma enum for the type (decision 10).
- Reading every Customer PO draft's fields, whatever its evidence: a guess with no printed evidence would start the second, paid call with no person involved.
- Moving a document whose Customer PO reading failed for good back to NEEDS_REVIEW: it adds moves out of FAILED, UNSUPPORTED and BLOCKED_BY_POLICY, with their sweep and unique-index cases, for a rare case that Delete already recovers.

## Not decided here

Whether a person's Customer PO decision should lift the PO reader's `not_a_po` block. Nothing lifts it, and ADR 0084 stands. If Richie wants it lifted, a follow-up lifts it only for an explicit change to Customer PO, or for a confirm that carries an acknowledgement from a card that shows the warning, and records what was overridden.

## Consequences

- A PO that goes on costs two model calls. At the default ceiling of 200 calls a day (ADR 0089), that is 100 POs a day on a real provider. The Mock AI is never limited.
- The fields run limit doubles.
- Existing test fixtures gained a title row or title text, because a document with no title is now read as `OTHER`.
- A PO whose title carries a word the title test does not list is still a Customer PO when nothing else doubts it, and shows Requires approval.
- A PO draft whose evidence falls short waits for one more click before its fields are read.
- A Customer PO decision whose reading then fails for good (too many lines, blocked by policy, or no retries left) can only be undone by Delete and a new upload, because the type route needs NEEDS_REVIEW. The page says so before it is saved.
- A decision on the type is one more click on the sales pilot for every document.

## Amended by ADR 0096

[ADR 0096](0096-a-model-reads-the-fields-of-a-pi-an-invoice-and-a-packing-list.md) amends decisions 6, 7, 8 and 9. A customer PO's draft still goes on at once (decision 6), but a PI, an invoice and a packing list are read after a person decides their type. Decisions read a document's fields at most once, whatever its type (decision 7). A decided type that is read now cannot be confirmed with no fields, and is refused with `not_read_as_type` unless its fields were read as that type (decision 8). No fields are served while the type to act on is not the type they were read as (decision 9).
