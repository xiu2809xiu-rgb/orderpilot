# ADR 0113: A person says who a proforma invoice asks to be paid

- **Status:** Accepted for [#633](https://github.com/xiu2809xiu-rgb/orderpilot/issues/633), on 27 Dec 2026. Decisions 10 to 12 add to area 4's service and policy, so Angelyn, who owns them, reviews them.
- **Date:** 2026-12-27
- **Amended:** 30 Dec 2026 ([#633](https://github.com/xiu2809xiu-rgb/orderpilot/issues/633)), by its second step: decision 14, about Spectra as the customer of a vendor's paper, and the end-to-end test.
- **Story:** #633 (area 1, with area 4). It is the caller that [ADR 0050](0050-the-bank-detail-hold.md) was waiting for, and it settles what [ADR 0096](0096-a-model-reads-the-fields-of-a-pi-an-invoice-and-a-packing-list.md) left open about the payment box (decision 10, open questions 3 and 6).

## Context

- A vendor's proforma invoice prints the account that Spectra should pay into. Somebody who can change that page can send the money elsewhere. Area 4's hold stops such a payment, but nothing called it: OrderPilot read no bank detail at all.
- Two kinds of PI arrive. Spectra's own asks a customer to pay Spectra. A vendor's asks Spectra to pay the vendor. Only the second is compared with a vendor's record, and the upload does not say which one it is.
- A page with a payment box goes to a model with the rest of its text. That is allowed today because the data is synthetic. ADR 0096 says that the box must be dealt with before real data may reach a model.

## Decisions

### Who gets paid

1. **A person decides it, on the review page, in a card of its own.** The answer is "Spectra's own", or a vendor's, and then which vendor. Confirm the document waits for it (`payee_left`). While somebody is changing the answer, Confirm waits on the page too, because it would confirm the answer that is stored. The decision has its own route (`GET` and `PUT /documents/:id/payee`), table (`DocumentPayee`) and audit row. It is not a field: a field's value is stored, shown and handed on, and a bank detail may be none of the three.
2. **Spectra's own paper needs no answer when it says so itself:** it names Spectra as the one to be paid and is not made out to Spectra. Every other PI is asked about. "Made out to Spectra" is read from the page and from the customer's name, as it was read or as a person decided it, so correcting that name can ask the question again. A payee's name that a model read from a picture never spares the question.
3. **"Spectra's own" is refused for a paper that is made out to Spectra and asks for somebody else to be paid** (`made_out_to_us`). That answer would skip the comparison, so it is not a person's to give. A stored one counts only while it can still be true.
4. **A vendor is picked by its Business Central number.** The name on the page is shown beside the vendor. A look-alike is offered as a possible match and never chosen.

### The bank details

5. **They are found by rule, and by no model** (`PaymentBoxReader`): the account number, the SWIFT code and the IBAN. A model that misreads a digit would raise a false alarm, and one that a page talks into another number would hide a real one. A detail counts as read only when the page prints one value of it, after its own label, in text a person can see, that can be read in one way only. Every other one is for a person to type: read from a picture, printed with two values, or with an unclear end, as a number is with four more digits in the line below it. A wrong number taken as printed would hold the payments of an innocent vendor, and typing one takes a moment.
   - **"Nothing is printed" and "something may be" are two answers.** A number in the place of an account and in no form that the rules know, or one behind other words, is `unclear`. A person types it or says that there is none. Saying nothing of it would let a changed account pass.
   - **A detail that the paper says is somebody else's is never taken.** The customer's own ("Your A/C No", "Your IBAN"), a carrier's and "Intermediary SWIFT" are left out. One under the heading of a bank in between is `unclear` at most.
   - **An account that a sentence names is never taken, and never passed over.** "Our account has changed to ..." has no label, and it is how a changed account is often announced. A number of eight digits or more in a line about paying counts as a possible second account, so a person is asked. One that the words before it call an order, a telephone or an amount does not.
   - **An account that the paper calls old or closed is not the one to pay.** Alone it is `unclear`.
   - **A page with more than 250 pieces of text in one row is not read by rule,** because the rules compare the pieces of a row and a made-up page could keep the server busy. No paper has such a row. All three details are `unclear` then.
   - **A payee's name ends where a number starts,** so the card never shows an account as part of a name.
6. **The person says for each detail: as printed, typed, or not on this paper.** "Not on this paper" is refused when the page prints one. It is allowed where the page only may print one, and audited as `NONE_OVER`. Typing another number over a printed one is allowed too, because a rule can find the wrong number, and audited as `TYPED_OVER`. Both have a word of their own, because they are also how a changed account could be kept quiet. When both the account number and the IBAN are missing or unclear, the form asks for the account number, so "there is none" is a press and never a default.
7. **The decision stores no number, and none is logged or sent back.** The page's own text and the file keep what is printed, as before (ADR 0096). The page is read again at each request instead of keeping what was found. The number is sealed in memory, and what is stored is area 4's fingerprint and last-four mask. The last four go only to a role that area 4's rule lets see them. Support, who decides, sees none, and compares on the page itself. What a person types leaves with the request and stays in no cache of the page.

### The hold

8. **The page says beforehand what the comparison finds, and only Confirm the document reports it.** Asking holds nothing. A decision can be changed before the confirm, and a hold takes two people to close.
9. **The report joins the confirm's transaction,** so no vendor's PI is confirmed without its hold, and a confirm that fails leaves none. Reopening the document keeps the decision and leaves the hold alone.
10. **Area 4's service gains six calls:** `seal`, `compare`, `reportSealed`, `openHoldCount`, `knowsVendor` and `recordFirstSight`. The last one stores a vendor's accounts from its Business Central record the first time the vendor is met, all of them together, and nothing once any of them is stored: an account that turns up in the record later is a change, and two people accept one of those. A vendor whose record holds no account yet counts as not met. A PI still never sets what is stored. The seed goes through `recordFirstSight` too. It stored each new account by itself before, so a second run would have trusted a later one. First sight also covers a database that was seeded before.

### What may go to a model

11. **Nothing is cut from the page's text, and area 4's classification decides.** The jobs that read a document send a PI and an invoice as `restricted`. So they do with every page whose type nobody has decided, which is the call that reads the type and the one that reads a picture. A PO and a packing list stay `confidential`. Spark is the exception: the text of a person's own upload goes with the rest of its data as `confidential`, and Spark refuses an upload that is not synthetic before anything is sent (ADR 0092).
12. **The policy gains one rule, `real-restricted-data`:** real data of that class goes to no provider, whatever a rule is widened to. So whoever opens real papers one day cannot open the ones that may print a bank account by accident.

### What the others are told

13. **`document.confirmed` names the vendor** (`vendorNo`, and null for every other document). A consumer that compares a PI with a customer's PO leaves out a PI that has one. The document cabinet files a vendor's PI under the vendor's name.

### The customer on a vendor's paper

14. **It is Spectra, and saying so is no mistake.** A customer that names Spectra was capped at 0.5 with "It names the supplier, not a customer." on every paper ([ADR 0096](0096-a-model-reads-the-fields-of-a-pi-an-invoice-and-a-packing-list.md), decision 8), so Support was told that the one right name was wrong. A proforma invoice that is a vendor's by its page's own words no longer gets that note. The rule is the one that suggests whose paper it is on the card (decision 2), asked about the page alone. The card counts the name that was read as well, but a note that doubts a name must not lean on it. So on a PI where nothing but that name says Spectra, the card can suggest a vendor's paper while the note is still there.
    - **The Mock AI reads the name too,** where the page bills Spectra or names it behind a customer's label. After "Company name" alone the note stays, because that could be anybody's. It does not read it when the page names Spectra higher up, because our own papers do so in their head. The name is never more than probable, so a person still confirms it.
    - **Every other paper keeps the note:** a customer's PO, our own PIs, packing lists and invoices, and a PI on which only the model names Spectra. A person can confirm the name all the same, and the note then stays beside it as "from the first reading". Typing another customer's name clears it.

## Consequences

- Support answers one question more on a vendor's PI, and none on a paper of Spectra's own that says so itself.
- When the card cannot be loaded, the page still lets the person press Confirm. The server has the last word and says what is left.
- **If area 4 opens real data one day, no real paper can be read until a person has named its type,** because the call that reads the type goes as `restricted`. That step does not exist yet, and it has to come first. This is meant.
- Without `BANK_FINGERPRINT_KEY` nothing can match, so every confirmed vendor's PI that carries a bank detail opens a hold (ADR 0050, decision 2).
- The locks are always taken in this order: the document, the vendor, the audit chain.
- On a vendor's invoice the note is still there, because nothing reads whose paper an invoice is yet. The Mock AI names Spectra as its customer too, and a person confirms it.

## Not built

- **A page that shows a hold to Finance and to the second approver.** Their steps have routes only (ADR 0050). The document's own page says that the vendor's payments wait. The end-to-end test (E2E #4, step 2) uploads two demo papers of one vendor, alike but for the account, and takes the two people's steps through the API.
- **Vendor invoices.** Spectra's own invoices print no payment box, so no rule could tell the two apart and each one would be asked about. It is one more word in `DOCUMENT_TYPES_WITH_PAYEE`.
- **An edit of a vendor's record in Business Central** is not reported yet (`vendor-record`).
- **The check digits of an IBAN.** The demo's accounts are made up and would fail them.

## Alternatives rejected

- **Bank details as fields of the PI.** Simplest to build, and then every place that shows, files, exports or hands on a field would have to leave these out.
- **Cut the payment box out of the text before a model sees it.** The type is read before anybody knows what the paper is, and a filter by rule gives false comfort on a layout it does not know.
- **Ask on every PI.** Most of Support's PIs are Spectra's own, and a question with one answer is soon pressed without reading.
- **Let the name on the page decide.** A changed page keeps the right name. Only the account is another one.
- **Report the details when the person decides.** A wrong pick would hold an innocent vendor's payments until two people had cleared it.
- **Keep the full number, encrypted, until the confirm.** Nothing needs it, and it would be one more secret to look after.
