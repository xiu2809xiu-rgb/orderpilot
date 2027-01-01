# ADR 0133: Spark searches a person's documents as the Documents page does

- **Status:** Accepted on 1 Jan 2027. What a stored answer may keep of a document, and for how long, is for area 4 to decide (see the consequences).
- **Date:** 2027-01-01
- **Story:** [#235](https://github.com/xiu2809xiu-rgb/orderpilot/issues/235) (P-97), after [ADR 0130](0130-how-the-document-cabinet-is-searched.md) (how the cabinet is searched) and [ADR 0092](0092-spark-reads-a-persons-own-uploads.md) (what Spark may read of a person's uploads).
- **Amends:**
  - ADR 0092, decision 1: `find_documents` listed the uploads by their state. Now it searches them, and the app lists what it found with a link each.
  - [ADR 0108](0108-spark-offers-to-open-a-place-and-the-person-presses.md), decision 1: the Documents page can be offered with a search in it.
  - [ADR 0060](0060-spark-and-its-read-only-tools.md): the instructions say which day it is, and `find_orders` says when the words it was given are an order's PO number.
  - [ADR 0128](0128-spark-passes-its-test-questions-before-a-real-ai-goes-live.md), decision 1: 36 questions in place of 31.
  - ADR 0130, decision 8: how much of a number has to fit (decision 10 here).

## Context

- The Documents page finds a document by whatever a person remembers of it. Spark looked at the newest 50 uploads and could tell them apart by their state only. "The packing list for PO 4500123" went to the help guide.
- A model can write anything. It can call a near hit an exact one, miscount, or leave a document out. What a person acts on must not hang on its words: a PO number that is one digit off is another customer's order.
- Nearly every PO number that a visitor of the demo sees belongs to a sample order, and nobody has uploaded the papers of those.

## Decisions

1. **One tool, with the filters of the page.** `find_documents` takes a text, a type, a state, and the first and last day printed on the document. A customer, a vendor, a PO number and a part number are all one text, because the search knows them all and comes close to a misspelt one. The page's own filters for a company and for a PO number take the whole value and come close to nothing, so they are the worse way for a name that somebody types from memory.
2. **The same search, and not a second one.** The tool goes through `DocumentCabinetService`, as the page does, with one more condition: only uploads that were stated to be synthetic (ADR 0092). The condition stands in the search itself, so the total, the near hits and the part numbers keep to it. What Spark lists is what the page lists, in the same order.
3. **A filter that does not exist is refused in words.** It was dropped before, and every upload came back as if it matched. A model can read the refusal and mend its call. If it does not, the answer fails and lists nothing.
4. **The app lists what was found, and the model does not.** Under the answer stand the first five: number, type, company, PO number, why it was found, and "Read by AI" as long as nobody has checked it. Each row leads to its document. The line "These only come close." and the number in "Open all 12 in Documents" come from the server's record of the search. A model that claims an exact match changes neither, and a test holds that. What matches stands before what only comes close.
5. **Five, because of [the pictures](../design/screenshots/area-1/spark-finds-documents/README.md).** With eight, the last row was cut on a phone 390 px wide, and the button with the number was out of sight. The rest is what the Documents page is for, and the button opens it with the same search.
6. **An empty result says why.** Spark says what it looked for, and, where it is so, that some uploads are still being read, and that some cannot be found by number, company or date yet because nobody has confirmed their type ([ADR 0095](0095-a-model-reads-the-type-of-a-document-before-its-fields.md)). An upload that was not stated to be synthetic is never told of, not even as a number.
7. **A row leads to the document as it is now.** What the row says was true when the person asked. When the document has become another type since, its page says so. When it was deleted, the page says that and how to go on.
8. **The papers of an order are offered, and not listed.** They stand on the Documents tab of the order's page. When a question names an order and no upload matches exactly, Spark offers a button to that tab. For a PO number it asks `find_orders` first, which now says of each order whether the words are its PO number or a part of it. The number itself still never goes to the model (ADR 0060). This is also the way for the roles that upload nothing.
9. **The instructions say which day it is, in Singapore.** Without it a model takes "in December" from the year it was trained in and searches the wrong one.
10. **A number comes close from 0.38 on, and a PO number has to be alike without its "PO".** The first was 0.40. Over the 300 part numbers of the demo data that lost one typing mistake in nine when two neighbours had changed places, and every one of them in a part number of eight characters. At 0.38 it finds them all, and a swapped number brings 4.9 others with it instead of 4.6. The second was missing: most labels hold a "PO", so "PO 9999999" came close to every one of them. Both hold on the Documents page as well.
11. **The Mock AI reads a question by fixed rules, and it is what answers on the live site.** It takes the kind, the state, the dates, the numbers and the company out of a question, and its sentence says in the person's own words what it searched for, never a count and never a word of a document. A word in small letters is only taken for a company where one can stand ("invoices from quillon"), and the answer then says where it looked: with "quillon" in their number, company or part numbers. Four rules hold for all that it does not know:
    - **Nothing untrue.** A sentence says no more than its search can tell. "I found no packing list for PO 4500123" says nothing of the PO itself, which may well be there. "No order has that PO number either" is said only when the uploads were searched for that number alone.
    - **Nothing dropped in silence.** What no search can follow is named as it was typed: I left "overdue" out of the search. Whatever no rule understood counts, and there is no list of such words. What only says for what or by when a paper is wanted, such as "for the meeting", is passed over.
    - **One search for one thing.** Two numbers or two companies are two searches, and three are the most.
    - **When in doubt, the help guide.** So a question with a "not" in it that no state can follow goes there, and so does a condition with nothing beside it to search by. A wrong list is worse than a page of the guide.
12. **Five more questions before a real AI goes live.** Two companies that share a word of their names, a number with two digits swapped, a packing list that is not there though its PO is, POs of one month, and the papers of an order by its PO number. They and their right and wrong answers were written before the rules of the Mock AI, too.

## Consequences

- **A stored answer keeps a little more of a document:** beside the name of its file now also its number, its PO number and its company. Deleting the upload does not take them out of the conversation. ADR 0060 accepts that a stored answer keeps what the person saw. For how long, and what a deletion should do to it, is for area 4 to decide.
- **The page can list more than Spark.** An upload that was not stated to be synthetic shows on the page and never in Spark. So the number on the button can be lower than what the page then shows, and when only such an upload holds a number exactly, Spark names what comes close.
- **A vendor's invoice or packing list is filed under the company that it names as the customer,** which is Spectra. "Invoices from Halvorn" finds none of them, unless the name of the file says it. The help guide says to look for its number.
- **The day a document came in is no filter.** Spark says so when it is asked for one. The newest stand first.
- **Not found although it is there:** a PO number of seven digits that is typed without "PO" and with two digits in its middle swapped (0.33), and the gaps that ADR 0130 names.
- **How far the Mock AI's rules carry was tried on questions that stood before they were.** The author of the rules wrote 61, each with the search that is right for it. Measured once, 56 went right, and then a reader found wordings that led to an untrue sentence. So somebody who had not seen the rules wrote 64 more, of five sorts. At first sight 42 went right. Most of the other 22 went to the help guide, one list was of the wrong kind of paper, and no sentence was untrue. Twelve of the 22 are mended since. Of the ten that are left, seven ask for the orders of a company or for the stock of an item by its name, for which the Mock AI has no rule.
- **The two limits for a number cost little time, and the lower one brings more near ones.** Measured once, among 100,000 documents of which 50,000 were one person's: the slowest search took 2.6 seconds, and 3.0 with the limits of before. For a person with 5,000 it took 0.8. One swapped part number brought 500 near ones, the most that a search gives, in place of 89, because the 400,000 part numbers made for the measurement begin alike. A real catalogue can have such families too. The closest stand first.

## Alternatives rejected

- **A search of Spark's own.** Two searches drift apart, and the button under an answer would open another list than the one above it.
- **A field each for the customer, the vendor and the PO number.** A model would have to decide what a name is before it searches, and a field that takes the whole value finds nothing when the name is misspelt. Claude also takes only 24 optional fields in all of a request's tools together.
- **Letting the model write the list, or the links in it.** Its words are the model's, so a hostile document could talk it into a link or a claim (ADR 0091, ADR 0108).
- **Listing an order's papers under the answer.** They have no upload behind them that a row could open. The order's page shows them with their state and their dates.
- **Searching the text of the pages.** ADR 0130 leaves it out for the page, and the two have to find the same.
