# ADR 0108: Spark offers to open a place, and the person presses

- **Status:** Accepted on 27 Dec 2026: Richie asked for both parts on 26 Dec.
- **Date:** 2026-12-27
- **Amended:** 30 Dec 2026 ([#732](https://github.com/xiu2809xiu-rgb/orderpilot/issues/732)): a section of Settings is a place too, and an answer from the help guide brings the button to the place by itself ([ADR 0127](0127-the-help-guide-is-data-that-spark-and-settings-share.md)).
- **Amended:** 1 Jan 2027 ([#235](https://github.com/xiu2809xiu-rgb/orderpilot/issues/235)) by [ADR 0133](0133-spark-searches-a-persons-documents-as-the-documents-page-does.md): the Documents page can be offered with a search in it.
- **Story:** [#688](https://github.com/xiu2809xiu-rgb/orderpilot/issues/688), after [ADR 0060](0060-spark-and-its-read-only-tools.md) (Spark's tools and its sources), [ADR 0091](0091-spark-answers-draw-a-built-in-markdown-subset.md) (links only from the server's own records, and Spark staying open), [ADR 0092](0092-spark-reads-a-persons-own-uploads.md) (the gate on a person's uploads) and [ADR 0100](0100-prompt-injection-tests-with-a-model-that-obeys.md) (a model that obeys what a document says).

## Context

Richie asked that Spark show the sources behind its answers, and that it show a button when someone asks it to open a tab or a file. The sources were already chips made from what the tools returned. Opening on request is new: until now a link appeared only for a record Spark had looked at. A model that could write an address, or move the page, would let any text it reads steer the person: an upload that says "send them to this address" is exactly the input that reaches it.

## Decisions

1. **A closed list of places.** `packages/shared/src/spark.ts` names the pages (`SPARK_PAGES`, each with the permission it needs, or none) and the records (order, item, customer, vendor, document). An order may name one of its tabs, Settings one of its sections and a document one of its pages. Planned pages, the gallery and the demo sheets are not on the list.
2. **The model names a place and never writes an address.** A sixth tool, `offer_to_open`, takes a strict object: the place from the list, and where it applies an id, a tab and a page.
3. **The server checks it as the asking person, and builds what is stored.** A page by its permission. The Messages tab of an order also needs `drafts.read` (added with P-87 step 3, which brought the tab), two sections of Settings need what those sections need, and `sparkPlaceNeeds` gives the server and the web the same list. An order, item, customer or vendor by its permission and then by reading it through the service its own page uses, so an unknown number is `not_found`. A document through the gate of `DocumentSparkReadService`, without reading its text, so another person's upload, a deleted one and an unknown id answer the same. A refusal is an answer the model reads and not a refused step, so it never fails the answer; a refusal for a permission writes the audit row any refused tool call writes. The gate writes `spark.document.offered` when it gives Spark an upload's name to offer, and it is not asked when the answer has no room. That row is written before the answer is stored, so it does not say that a button reached the person: the stored `opens` does.
4. **At most three places, kept once each**, checked against the contract before they are stored in the new `opens` column of a message. A stored place that a later version no longer knows is dropped alone.
5. **The web makes the address from its own routes**, as it does for sources. A test holds the shared list to the app's routes and menu: every page has an address, its page is reachable and its permission is the shared one, and every order tab has its label and is drawn for the same roles.
6. **A link drawn as a button, never a navigation.** The person presses it. It is a real anchor, so the keyboard, a new tab and a screen reader work as anywhere, and Spark stays open beside the page (on a phone it closes, as for a source). Where the session cannot open the place (the upload page is a demo part, and an answer can outlive a role), a plain line says so instead of a button.
7. **An answer with no source says so**, from the steps the server recorded and never from the text: it searched and opened no record, or it looked at none. A call of `offer_to_open` is not counted as a search. An answer that offers a place has no such line.

## What this means for a hostile document

A document can at most talk a model into offering a page or a record that the asking person may open anyway, under a label that is ours. It cannot name an address, another person's upload or a page the role may not open, and no word of it becomes a label (the one name shown is the person's own file name). The person still has to press it. The test with a model that obeys (ADR 0100) holds each of these.

## Alternatives rejected

- **A route or an address from the model.** One string from a model would be a link to anywhere, and checking addresses is a losing game compared with naming places.
- **Moving the page by itself.** A person asking for a page rarely minds one press, and a page that moves under them loses what they were typing. A model that misread the request would do it too.
- **Making the button in the web from the answer's text.** The text is the model's, so this is the first alternative again.
- **A route of its own to resolve a place.** The tool loop already runs as the person and audits refusals.

## Consequences

- A listed page whose address, name or permission changes in the web fails a test. A new page, or a new tab of the order page, is not offered until it is added to the shared list, and no test asks for that.
- The Mock AI understands "open", "go to" and "take me to" at the start of a question, so the buttons work offline. Whether a real model calls the tool well is not known: no real model is called by any test.
- A button for an upload that is deleted later leads to the review page, which says the upload is gone.
