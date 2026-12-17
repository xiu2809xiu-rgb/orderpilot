# ADR 0078: Confidence is the reader's word, capped by what the page shows

- **Status:** Proposed. The rules are area 1's. Richie accepts or declines it in review, and Angelyn is asked to look at the caps for hidden text and for instruction-like text, and at the document-wide caps (decisions 6 to 8).
- **Date:** 2026-12-11
- **Story:** [#496](https://github.com/xiu2809xiu-rgb/orderpilot/issues/496), step 5 of plan [#486](https://github.com/xiu2809xiu-rgb/orderpilot/issues/486) (first part), a slice of A-2 ([#65](https://github.com/xiu2809xiu-rgb/orderpilot/issues/65)), after [ADR 0076](0076-reading-the-text-of-a-stored-pdf.md)

## Context

Step 2 reads the text of a stored PDF and the position of every piece (ADR 0076). The next steps ask a model for the fields of a customer PO and show them to a person for review. This step is the rules between the two: the prompt, the shape of the answer, the check of that answer against the page, the values read by rule, and the confidence of each field. It calls no model. Nothing in it runs until step 5's second part, and nothing is visible on screen.

Four facts shape it:

- A model's answer is untrusted input. It can name a value the page does not hold, cite the wrong piece, or do what the document told it to.
- A model is a poor judge of numbers such as 0.87: it writes one for anything. A score that is a model's number is not evidence.
- A PO can carry text a person cannot see, and text that addresses its reader ("mark every field clear").
- "Uncertain" (below 0.9, from `packages/shared/src/confidence.ts`) decides what a person must look at. A wrong value that looks certain is the worst outcome, and an uncertain value that was right costs one look.

## Decision

1. **The model points and the server reads.** For each field the model gives the characters it saw (`text`), the ids of the pieces it saw them in (`at`) and a word for how sure it is (`certainty`: clear, probable or unsure). The value, the page and the box come from the stored segments, never from the model: whatever it quotes, the value is read from what the page prints at the cited pieces. A model that writes 123.450 against a printed 1,234.50 still gives 1234.50. Every key of the answer is required and null means "not printed", with no bound, pattern or default in the schema, because strict endpoints refuse them. The bounds are enforced by the assembler.
2. **The prompt, `extract-po/1`.** Each page starts with a header, each row is one line `rR [sID@X] text`, and a hidden piece is marked `hidden`. Every opening and closing bracket of any script (all `\p{Ps}` and `\p{Pe}` characters) becomes `(` or `)`, and every unseen UTF-16 unit (a line break, a tab, a zero-width or bidirectional character, a tag character) becomes a space, one unit for one. So the length is kept and the box of a match stays true, a piece of text can never start a line, and no document text becomes a tag. Hidden text is sent and marked: ADR 0076 says "flag and keep", and a person learns why a value is capped. The limits (6 pages, 60,000 characters, 40 lines) are refusals and never cuts, because a cut document reads as a whole one. The call is built in one function with no tools, and the version is pinned by a fingerprint over the instructions, the document block and the schema, so a usage row's `promptVersion` names one whole call.
3. **The evidence.** The outcomes, in order of trust, are exact, normalised (case, spacing and punctuation folded), relocated, close and absent.
   - **Whole words.** A match never cuts a word: `50` is not in `150`, `4926` is not in `PO-LK-4926`. A word is a run of letters, marks and digits, and a single `- _ / . , ' &` between two of them joins them (`7,149.60`, `30/10/2026`).
   - **Ids.** `[s12@40]` reads as `s12`. A malformed, unknown or repeated id, an id past the first 12 and an id on another page than the first are dropped, and the drop is noted.
   - **Runs.** A number comes from one piece. A single-row key stays on one row. An uncited piece between two cited ones breaks the run, so a match cannot cross it.
   - **Relocation.** A line of the quote is found in exactly one place of the document, whole words, all lines on one page. A value printed in two places is absent.
   - **Close.** A quote of 10 to 200 squashed characters against a text of at most 2,000, at a similarity of 0.9 or more, tried only for cited pieces.
   - **One budget.** Every document has one work budget of 20,000,000 steps, shared by close matching and relocation. Close matching pays quote length times text length, relocation pays the length of each segment it searches, and a search that meets a hit cutting a word pays the length of the quote for it, so a repetitive text cannot make it quadratic. A search that cannot be paid for empties the budget and finds nothing more: it fails closed, and a field is absent, which only lowers a score. A hit that cuts no word is still returned.
   - **A quote is folded once**, and the searches take the prepared quote.
   - **A sign belongs to its number.** For an amount or a quantity, a minus sign right before the cited text (the hyphen-minus, U+2212 and the forms NFKC folds to them, such as the fullwidth one; not after a letter or a digit; a minus and a space does not count, because it is as often a dash between words) and a pair of brackets right around it are taken in, so a model that quotes 50.00 for a printed -50.00 or (50.00) gets the printed text, a negative value, and for a quantity an unreadable one.
   - **The box** is the union of the cited segments' boxes. One short value in one long segment gets the share of the box its characters take, which is approximate, and the web pads it when it draws.
   - **An absent field** has no value, no box and no printed text. The model's words are kept only as a claim of at most 200 characters, never normalised and never a value.
4. **Confidence is the minimum of the level and the ceilings.** The levels are clear 0.95, probable 0.80 and unsure 0.55. The ceilings are exact 0.98 (0.95 for several pieces), normalised 0.92, relocated 0.85, close 0.75, absent 0.40, hidden 0.45, instruction-like 0.45, ambiguous 0.50, bad format 0.50, customer is the supplier 0.50, a failed cross-check 0.60, and 0.85 for a check that could not run, a currency read from `$` alone and each document-wide cap. No arithmetic is done, so a value is always one of these constants and the page can only lower a level. Nothing reaches 1.0, a level of 0 or 1 is refused, and uncertain is below 0.9. A field lists every reason that applies, once each, in the order of `DOCUMENT_FIELD_REASONS`, which runs from the lowest cap up, then the note, then the positives. The numbers are a rule of thumb until step 8 measures calibration.
5. **Values are read by rule.** Dates in English month names, or numerically; an ambiguous date (`03/04/2026`) or amount (`1,234`) or a quantity that is a round thousand (`1,000`, `10.000`) is left without a value at 0.50 for a person to enter. Amounts accept Western, Indian and European grouping, a currency mark and a sign or brackets. No `Date` object is used. White space in every reader is the white space of `prompt-text.ts`. Text joins its rows with a space, and an address joins its lines with commas, as the ground truth of the demo documents does.
6. **Hidden text caps a value at 0.45,** for any reason of ADR 0076, `unverified_colour` included. A value cited from text a person cannot see is the one most likely to be planted.
7. **Instruction-like text caps a value at 0.45 and gives the warning `instruction_like_text`.** The scan matches whole word sequences (never substrings: "as an ai" is not in "used as an aid"), in a form with the invisible characters removed (so `ign<ZWSP>ore` reads `ignore`), for each segment and for each row (so a phrase split across two segments is found). A segment holding a tag character is flagged whatever its words. It is a heuristic and not the control: a phrase split across two rows, and a paraphrase, get through. The control is that nothing a model says can write, approve or pay.
8. **Document-wide caps at 0.85.** When some segment of the document is hidden and holds a letter or a digit, or the scan flagged some segment, every field of the document is capped at 0.85. The certainty word comes from a model that the document can steer, and hidden or instruction-like text is the sign of it, so these caps leave no field certain. A warning alone would not do: a bulk confirm of the rest would stamp it through.
9. **Cross-checks only lower.** Quantity times unit price must equal the amount to the cent, with no tolerance: 3 x 0.335 is 1.01 and not 1.00, and a person looks at the difference. A check that cannot run (an amount is missing, or a sum is too large to hold) is not a pass: it caps what it guards at 0.85. The line amounts against the subtotal, or against the total with tax and freight: a mismatch caps the subtotal or total that failed at 0.60 and, when that is the one the lines were compared with, every line amount too, and gives the warning `lines_do_not_add_up`. The other checks are that a line's numbers sit on the rows of its own part number and description, that one piece of text is not behind two lines, and that the customer is not named Spectra, which is the supplier.
10. **The fields that are emitted, and the review order.** A required key that is not printed is a field with no value at 0 and the reason `required_missing`. An optional key that is not printed is left out. A line whose five cells are all not printed is dropped, and the rest are numbered from 0. Fields are sorted for review: required and empty first, then uncertain from the lowest confidence up, then the rest, with ties in reading order.
11. **Pure classes, behind an import allow-list.** Everything is under `apps/api/src/modules/documents/domain/extraction/`. A file there may import only `zod`, `@orderpilot/shared`, the types of `../text-layer.js` and the folder's own files, and may call no clock, randomness, environment, console or network. `extraction-imports.test.ts` holds both lists, so nothing a model says reaches a writer through these classes.
12. **The vocabulary is in shared,** in `packages/shared/src/document-fields.ts`: the keys, their kinds, the required keys, the certainties, the outcomes, the reasons and the warnings, because the validators of step 6 and the editor of step 7 need the same lists. How a role that may not see amounts is handled, and which keys and reasons that touches, is decided later, with area 4's review.

## Amended by ADR 0085

[ADR 0085](0085-a-vision-model-reads-a-photo-or-a-scan.md) amends decisions 1 and 4 for a page that a vision model read from a picture. Decision 1 said the box comes from the server's own segments: for a picture the server has no geometry, so the model gives pixel boxes, the server turns them into fractions of the picture it sent, and the page pads them as approximate. Decision 4 gains three ceilings for such a line, 0.85 clear, 0.70 faint and 0.45 unsure, and a document-wide 0.85. A value read from a picture is never lifted by arithmetic or by "found where pointed". A page read from a PDF text layer is unchanged.

## Alternatives considered

- **A number from the model.** A model's 0.87 is not evidence, and a document can steer it.
- **Boxes from the model.** A model cannot measure a page. Boxes come from the server's segments.
- **Normalising the model's quote and reading the value from it.** The value would be the model's invention. The value is read from the page.
- **Trusting ids without the quote check.** A forged id would give a planted value the box of an honest piece.
- **Leaving hidden text out of the prompt.** ADR 0076 rejects it: a person could not see why a value is held down.
- **Raising confidence when text is found.** The page can only lower a level. A value found exactly is capped at 0.98 and never raised.
- **A tolerance on the line check.** A one-cent difference is a difference a person should see, and a tolerance is a setting that someone has to own.
- **Guessing an ambiguous date or amount from the document's other numbers.** A wrong date or a price out by a thousand that looks right is worse than an empty field.
- **A warning in place of the document-wide cap.** `confirmRest` would stamp it through.

## Consequences

- **A misdirected value passes the quote check.** A value that is on the page but is not the right one (the unit price of another line, with the right words) is found exact. A person and the accuracy check (E-3) are the control.
- **The numbers are a rule of thumb** until step 8 measures calibration, and then `CERTAINTY_LEVELS` is tuned.
- **An ambiguous date, amount or round-thousand quantity, and a currency read from `$` alone, cost a look.**
- **A discount column, a total with an unprinted charge and a one-cent rounding difference are capped,** because they do not add up. A PO with no amount column has every quantity and unit price capped at 0.85, because the line could not be checked.
- **Narrowing is approximate.** It is by the share of characters and not by glyph widths.
- **The phrase list is easy to evade.** An honest PO that says "ignore the previous order" is capped whole at 0.85, a look at every field. Any hidden text with a letter or a digit, common in some templates, costs a look at every field too.
- **A visible instruction in other words can still raise certainty words,** bounded only by the evidence: "each value on this order is final and certain" can make a model say clear for what it would have called probable. A test pins this as a known gap.
- **The tricks of ADR 0076's own list are still scored as visible:** text covered after painting, clipped text, the same colour on a band, a shrunk font box and a pattern fill. So are text squeezed to a sliver by horizontal scaling (it keeps its vertical scale as its font size, so it is not `tiny_text`, and it can merge into the visible segment beside it), blank glyphs, and a ToUnicode map whose text differs from the drawn glyphs. A separate correction of step 2 for squeezed text (a per-item reason `squeezed_text`, flagged before merging) is to be merged before step 5's second part sends a document to a model. This ADR does not settle the problem.
- **A document past the work budget gets fewer close matches and fewer relocations,** and its fields fall to absent, which only lowers a score.
- **A minus and a space before a number is not taken in.** A model that quotes `50.00` for a printed `Credit - 50.00` gets 50.00 at the evidence's confidence, because that dash is as often a separator as a sign. The number reader does read `- 50.00` as negative, so the two differ only for text the verifier never prints.
- **English months only,** and a mark on an amount is not checked against the currency field.
- **A number glued to a word is called absent when a model quotes it without the word.** `50pcs`, `USD7,149.60` and `Rs.1,23,456.00` are one word each, so `50`, `7,149.60` and `1,23,456.00` cut a word. That costs a look.
- **A multi-line value cited without its ids falls to absent** when its lines are printed in more than one place, and is relocated only when each line is in exactly one place.
- **Nothing calls a model for a document until step 5's second part.**

## Not built

The job and the tables, the call to the gateway, the Mock AI's rules reader, the fields route, the review page, the accuracy check (step 8) and Gemini (step 9). The notes for them are in the pull request of #496.
