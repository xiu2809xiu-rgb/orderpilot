# ADR 0096: A model reads the fields of a PI, an invoice and a packing list

- **Status:** Accepted on 26 Dec 2026: Richie asked for the recommendation to be followed on each open question. Angelyn (area 4) is still asked to review decisions 4, 8, 9, 10 and 11.
- **Date:** 2026-12-22
- **Amended:** 30 Dec 2026 ([#633](https://github.com/xiu2809xiu-rgb/orderpilot/issues/633)): a vendor's proforma invoice no longer gets the note of decision 8 ([ADR 0113](0113-a-person-says-who-a-proforma-invoice-asks-to-be-paid.md), decision 14).
- **Story:** [#65](https://github.com/xiu2809xiu-rgb/orderpilot/issues/65), A-2. It builds on [ADR 0078](0078-evidence-capped-confidence.md), [ADR 0079](0079-a-second-job-reads-the-fields-through-the-ai-gateway.md), [ADR 0084](0084-a-person-decides-what-the-ai-read-from-a-document.md), [ADR 0087](0087-the-handoff-from-a-confirmed-document-to-the-checks.md), [ADR 0089](0089-a-daily-call-and-cost-ceiling-on-real-ai-providers.md) and [ADR 0095](0095-a-model-reads-the-type-of-a-document-before-its-fields.md).

## Context

- ADR 0095 left the fields of every type but a customer PO to this story: a PI, an invoice and a packing list rested at NEEDS_REVIEW with a type and no fields.
- The sales pilot needs the packing list's quantity next to the PO's, so that the planted mismatch (line 1 packs 108 where the PO says 120) can be checked. The PI's amounts and the invoice's lines are what the four exact checks (part number, quantity, unit price, currency) compare.
- ADR 0078 says how confidence is capped by evidence, and ADR 0095 says a person decides the type. Both stand.

## Decisions

1. **Four readable types, one field set each,** with the PO's key names where the meaning is the same. No new value kind. A packing list's cartons and gross weights are not read: no check needs them and a weight needs a kind of its own (open question 11).
2. **A clear PO draft goes on at once,** as ADR 0095 has it. A PI, an invoice and a packing list are read only after a person decides their type, so a wrong type costs no reading and leaves no dead end. An AWB, a bill of lading and OTHER stay unread.
3. **One call for each type,** pinned, issuer-neutral, inside Claude's limits (answer schemas under `$defs`), with the lines all four share. A PI and an invoice read at most 30 lines, so that a full answer, written compactly, stays under 15,000 characters: about a quarter under the output cap by an estimate that no paid call has measured yet (#635). The PO keeps 40 and its own exposure.
4. **Evidence and confidence by ADR 0078.** The checks of a document against itself go by type, with two new reasons: `due_does_not_add_up` caps a PI's amount due now and balance at 0.6 when they do not add up to the total, and `due_not_checked` caps them at 0.85 when they cannot be checked. A PI's amount due now and balance are a person's decision whenever they are read, whatever their confidence (`DOCUMENT_KEYS_A_PERSON_DECIDES`).
5. **The Mock AI reads each type by rule,** with a vocabulary made from the PO's tables and a few words of its own. The PO's readings did not move, and `pnpm eval` held its figures (973 of 984, the same report as main) at the final head of the story.
6. **One extraction for each document,** with `readAs`. Fields are served and decided only while the type to act on is the type they were read as.
7. **Decisions read a document's fields at most once,** whatever the order of the decisions. This is ADR 0095's decision 6 for every readable type.
8. **Confirm the document applies the rules of `readAs`,** and refuses a readable type whose fields were not read as that type (`not_read_as_type`, written to the audit trail every time, never sampled). This reverses ADR 0095's decision 8 for the readable types: a document of a type that is read now can no longer be confirmed with no fields. An AWB, a bill of lading and OTHER still confirm with none.
9. **The handoff by type.** A packing list would hand over no unit price, no amount and no currency. This is a proposal to ADR 0087, which is still Proposed, and nothing publishes `document.confirmed` until the outbox (P-15). The shared handoff schema is not changed by this story: its prices and `currency` stay required there until areas 2 and 3 agree. Consumers mask amounts with `maskAmount`.
10. **Prices stay behind the whole-route gate,** the packing list's route included: a role that may not see prices is refused before anything is read. **Bank details are never a field.** The payment box that a PI prints is still part of the page text, and that text is stored with the pages, sent to the model in the type call and in a PI's field call, and given to Spark by `get_document`. This is allowed today only because every one of those paths refuses real data: the origin is synthetic only when the deployment says so and the uploader stated it. The box must be dealt with before area 4's policy lets real data reach any model: removed from the text before the call, or PIs kept closed. Two tests pin today's behaviour, so that whoever adds a filter changes them on purpose: the HTTP test of the demo PI holds the box in the stored page text and out of every field, and `pi-rule-reader.test.ts` holds it in the text of the field call. The text given to Spark is not pinned. **Settled on 27 Dec 2026** ([ADR 0113](0113-a-person-says-who-a-proforma-invoice-asks-to-be-paid.md), decisions 11 and 12): nothing is removed from the text. The jobs that read a document send a page that may print the box as `restricted`, and area 4's policy refuses real data of that class for every provider. Spark sends a person's own upload as `confidential`, and only a synthetic one.
11. **The audit rows gain `readAs`** (`document.fields-read`, `document.confirmed`) and `not_read_as_type` is a refusal row. They hold codes and counts, never a value, a printed text, a page text or a file name.

## Open questions, and the default the build follows

1. **A clear PI, invoice or packing list read at once?** No. They wait for a person's type decision. A yes needs a type change that replaces a reading nobody has decided, each replacement counted as one of the three retries, and the new fields stored one version above the old ones of the same id.
2. **Are the keys a person decides right?** As designed: 13 decisions for the demo PI of two lines.
3. **Should the bank details a PI prints be read as fields?** No: a follow-up with Angelyn (decision 10, #633). ADR 0113 finds them by rule, and they are still no fields.
4. **Should a PI and an invoice read 40 lines?** 30, until a full answer is measured on the configured model. That needs one paid call of each type on Richie's key, so it waits for his yes (#635).
5. **Reading a document again as another readable type after its fields were read?** No. Confirm answers `not_read_as_type` and the page says why. See "The dead end of open question 5" below.
6. **For Angelyn:** `not_read_as_type` written every time, `readAs` in two audit rows, the money a person decides, the payment box in page text, and the masking rule for the handoff's consumers.
7. **Should the warehouse see a packing list's fields,** which hold no price? No change: the price gate stays whole, and area 4 decides with P-37.
8. **Sales-side papers only?** Yes. The prompts are issuer-neutral and the checks are sales-side. On a vendor's PI or invoice Spectra is the customer, so `customerName` is capped at 0.5 with "It names the supplier, not a customer." A person can still confirm it. Vendor papers wait for the purchase flow's intake. _Amended by #633:_ a PI that is a vendor's by its page's own words keeps the name without the cap and the note. A vendor's invoice still gets both.
9. **Two calls for each readable document** halve what the ceiling of 200 calls a day allows. Keep 200: it is a budget guard, and the Mock AI is never limited.
10. **One story or two?** One, built packing list first, so the branch is coherent after the packing list's commit.
11. **A packing list's cartons and gross weights:** a follow-up issue, with the weight's value kind (#634).

## The deploy order the migration needs

- The migration adds `DocumentExtraction.readAs` as `NOT NULL DEFAULT 'CUSTOMER_PO'` and drops the default at once. Every extraction stored before it was read by the PO reader, because the fields job had one caller, so the default is a fact and not a guess.
- A `CHECK` holds the four words. A test compares them with `READABLE_DOCUMENT_TYPES`, and a replay test runs the migration's own SQL over an old row.
- Compose starts `api` and `worker` only after `migrate` has finished. An old API still running while the migration runs would fail its next insert, because the column has no default: that run ends FAILED with `fields_error`, and Try again reads it. Keeping the default for a release was weighed. A new row that silently says `CUSTOMER_PO` is the worse failure, so the default goes.
- Deploy the migration and the new API and worker together, with no old API or worker left running.

## The dead end of open question 5

- A clear PO draft is read at once, so it has an extraction read as `CUSTOMER_PO`. If a person then decides the document is a PI, an invoice or a packing list, no reader starts: one extraction a document, and decisions read at most once. The fields are not served, and Confirm answers `not_read_as_type`. Changing the type to another readable type and back does not help while the extraction is there. The way out is the type the fields were read as, or OTHER, an AWB or a bill of lading, which confirm with no fields.
- This is the same case for every existing row that has a PO extraction and a decided packing list (or PI or invoice): before this story such a row confirmed with no field rule, and now it is refused. Nothing is backfilled and nothing is deleted: no reading is made up for a document that was never read.
- The page says it cannot be read again as another type yet, and an HTTP test holds the path: no second reading, fields 409, Confirm 409 `not_read_as_type`.
- A person who knows the document is a packing list can delete the upload and send it again. Replacing a reading that no field decision depends on is the "yes" path of open question 1, with the pieces written out there.

## Decision 8 of ADR 0095, reversed for the readable types

ADR 0095 let a document of a type that is not a customer PO be confirmed with no fields. For a PI, an invoice and a packing list that is no longer so: Confirm the document is refused with `not_read_as_type` until the fields were read as that type, and then only once the fields that need a person are decided. Rows that A-1 confirmed with no fields stay CONFIRMED with none, and the page says they were confirmed before their fields were read. Reopen moves one back to NEEDS_REVIEW, and a change of type and back starts its reader.

## What the payment box means, plainly

- A PI prints a box headed "PAYMENT DETAILS" with the beneficiary, the bank, the account number and the SWIFT code. Spectra's demo PI prints obviously fake ones.
- The renderer sends every row of every page to the model, with no filter, and one render serves both calls of a run. So the box goes to the model in the type call, since ADR 0095, and in a PI's field call, from this story. Spark can read it too.
- It is never a field: the PI's set, prompt and schema have no bank key, the prompt says the seller's bank details are never a field, and the rule reader treats the box's words as captions. No field, audit row or handoff holds it.
- Synthetic data only. Every path refuses real data (decision 10), and no claim of PDPA compliance is made.
- Since 27 Dec 2026 a person also says who a PI asks to be paid, and a vendor's account is compared with its record (ADR 0113).

## Alternatives rejected

- One call for every type, and a generic key-value reader.
- Several extractions for each document.
- Reading a clear PI, invoice or packing list at once, with a replacement on a type change (open question 1).
- Removing the payment box from the text now: the type call runs before the type is known, a filter by rule gives false assurance on real layouts, and it would move `classify-document/1` and `extract-po/3`.
- Reading the bank box now, and opening the packing list to price-blind roles now.
- A "not this type" warning for each type.
- A `CHECK` on `DocumentField.key`: a CHECK sees one row, so it cannot hold that a key belongs to its extraction's set.
- A full vocabulary for each type, written apart from the PO's.
- Confirming a readable type with no fields, as A-1 did.
- Cartons and weights now, and 40 lines for a PI and an invoice now.

## Not decided here

Open questions 1, 3, 4, 5 and 6.

## Consequences

- Two calls for each readable document, and a wait after Confirm type on a PI, an invoice or a packing list.
- More decisions on the sales pilot's papers: 13 on the demo PI.
- A document whose type is changed to another readable type after its reading cannot be confirmed as the new type.
- Rows that A-1 decided with no fields and no extraction need a change of type and back to be read. For a row that already has a PO extraction, a change of type and back does not help: see the dead end of open question 5.
- The payment box goes to the model in page text, for synthetic data only.
- The PO keeps its 40-line output exposure until the follow-up (#635), and `pnpm eval` still scores POs only (#632).
- A vendor's paper names Spectra as its customer and is flagged.
