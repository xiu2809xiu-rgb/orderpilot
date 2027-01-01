# ADR 0130: How the document cabinet is searched

- **Status:** Accepted on 31 Dec 2026. The questions that a search opens were settled in [ADR 0109](0109-a-filing-record-for-every-document.md), whose defaults Richie accepted on 26 Dec.
- **Date:** 2026-12-31
- **Amended:** 1 Jan 2027 ([#235](https://github.com/xiu2809xiu-rgb/orderpilot/issues/235)) by [ADR 0133](0133-spark-searches-a-persons-documents-as-the-documents-page-does.md): a number comes close from 0.38 on, in place of 0.4, a PO number has to be alike without its "PO", and two characters at most may be wrong in a number that is no part number (decision 8). So the order numbers of one month no longer all come close to each other (see the consequences). Spark finds a person's uploads by this same search.
- **Story:** [#230](https://github.com/xiu2809xiu-rgb/orderpilot/issues/230) (P-92), steps 2 and 3. Step 1 is the filing record (ADR 0109). Decisions 1 to 16 are the search in the API, and 17 to 25 the page.
- **Amends:** [ADR 0094](0094-the-documents-page-lists-a-persons-own-uploads.md), decisions 1, 3 and 5: a row now says what is filed about its document, an amount among it, the list can be searched and filtered, and a row goes by the document's own number. Who sees which document stays as it was.

## Context

- Every live document has a filing: its type, company, numbers, date, amount, order, part numbers and a short text of its labels. Until now nothing read it.
- People look for a document by whatever they remember: a PO number without its "PO", a company and "invoice", the start of a part number, or a number they misread by one character.
- An exact hit and a near one must not look alike. A PO number that is one digit off is another customer's order.

## Decisions

1. **One route, the list that was there.** `GET /documents` answers each row with what is filed about it and takes a search and filters. `GET /documents/filters` says what the filters can offer. Both have the read rule of ADR 0094: the caller's own scope, never a deleted upload, `documents.read`.
2. **Where the search looks.** In the file name, the company, the customer number, the PO number, the document number, the order, the word for the type, and the part numbers. The PO number, the document number and the part numbers are compared by their letters and digits, so `bc 2026-77` finds `BC/2026/77`. A filing has no such key of an order's and a customer's number. So one that is typed without its marks is looked for with them: `so202612020001` finds `SO-20261202-0001`, and `c0036` finds `C-0036`. An amount is never searched, because a role that gets it masked could then find it by trying figures. Nor is the text of a page. The date, the state and the role of who stored it have filters.
3. **In one piece first, then word by word.** All that was typed is looked for as it stands. Only when no document that the filters let through holds it, its words are looked for one by one, in any order, and a document has to hold every one, the first ten at most. So `quillon trading` finds that company and not a file called "trading quillon", and `invoice barrow` still finds Barrow's invoice. The lists of items, customers and vendors work the same way (#760).
4. **Words as people use them.** A plural counts in its singular too, by the rule the lists use, which is now shared. Little words ("the", "from", "no.", "number", "documents") are left out, and "Quillon's" is Quillon. An abbreviation counts with and without its dots (`P.O.`, `B/L`), and any word without the marks inside it (`pro-forma`). What people in this trade call a type counts as that type: PI, PL, BL, "order", "air waybill", "commercial invoice", "tax invoice".
5. **"PO" before a number says that it is a PO number.** Many papers quote that number without the word. `PO 4500123` would leave them out without a hint as soon as one document does print it. So `PO 4500123`, `order 4500123` and `PO-4500123` find every document that has `4500123` in its PO number. In the plural the words are the type: `orders 2026` asks for POs. Before an order number of OrderPilot's own the word is left out, because `SO-20261202-0001` says itself what it is.
6. **Two letters count only where a word or a number begins.** "PI" is a type and not a part of "shipping". Two digits count anywhere, because people remember how a number ends. One character is refused with 400: it is in nearly every document. With a mark beside it, as in `q.`, it is looked for only as it stands.
7. **A label is searched for just what was typed.** Prisma's `contains` becomes a `LIKE` and escapes neither `%` nor `_`, so the search escapes them. A number is compared by its letters and digits, whatever marks were typed: `100%` finds a label that holds just that, and a part `XX-100A` as well.
8. **Only when nothing that the filters let through holds it, what comes close.** `pg_trgm` cuts words into groups of three characters and says how many two words share, from 0 to 1. A word of the labels counts by its best stretch and needs 0.6. A number counts as a whole and needs 0.4: the PO number, the document number, a part number, or a word of the labels when a digit was typed. Every word has to come close to something in the document, or else all of what was typed in one piece (decision 9). The closest documents come first, 500 at most before the filters, and a row names the part numbers that brought it up.
9. **A near search asks for the words first.** There they are the stricter question. In one piece `PI Quilon` is mostly "quilon", so beside Quillon's PI all its other documents would come up. In one piece comes second, for a number typed with blanks, such as `HX MK 750D`. When Quillon has no PI, this second try can bring its other documents up, as near hits.
10. **Each way to come close is a `SELECT` of its own inside the statement, so that each can use its index.** pg_trgm's operators `%>` and `%` are what the trigram indexes of ADR 0109 answer. They go by limits of pg_trgm's own, 0.6 and 0.3, which let through all that ours do, and the closeness in the same statement decides. Two ways use no trigram index. The type has an index of its own. A number as a word of the labels has none: numbers begin alike, so the index named nearly every document of everybody, and reading the caller's own filings is faster.
11. **The answer says which it was.** `meta.close` is true when nothing that the filters let through holds what was typed and these documents only come close to it. The page has to say so in words, and nothing may act on a near hit (decision 19).
12. **The filters:** type, company, PO number, the document's own date from and to, state, and the role of the person who stored it. The PO number is taken whole, capitals and marks aside, and the company whole, capitals aside. The choices offered are the most recent of each, 200 at most. A company filter goes by the name as it is filed. That is a filter over what a person sees, and no document is matched to a customer by it.
13. **Who stored a document is a role, never a name.** It is read from the account of the person who stored it, not from the caller, so it stays right if area 4 ever lets one person read another's documents. Today it is always the caller's own role, so the page offers this filter only when there is a choice.
14. **The amount goes through `maskAmount`,** with the role of the person asking. A role that sees no prices gets it masked, with the reason, on the server.
15. **No sorting.** A list is newest first, and a near search is closest first.
16. **One service and two repositories of their own.** `DocumentCabinetService` holds the order of the steps, `DocumentCabinetRepository` the typed reads, and `DocumentCloseRepository` the two statements written by hand, because Prisma has no words for trigrams. Every statement that looks for documents has the scope in it, and part numbers are read only of the documents that were found. The pure rule, `searchWays`, has no database in it.
17. **On the page a document goes by its own number.** That is the PO number of a customer's PO, and any other paper's own number, with what it is and for which PO under it: "Proforma invoice for PO-4500123". Until a number was read it goes by the name of its file. That name is always the tooltip, and a column that waits behind Columns. A row names the part numbers that it was found by. When a word that was typed stands in the name of its file and nowhere else in the row, it shows that name.
18. **"Read by AI" stands under the state** until a person has decided the type and every filed value, or has confirmed the document. While it is being read, the state says enough.
19. **Near hits are announced and stay on the page.** A line over the rows says "No exact match. These come close." With a filter on it says "No exact match within these filters", because there may be one outside them. The words stay as long as the rows that they are about, and each new search draws them anew, so that a screen reader says them again. The list's Export and Print are off meanwhile and say why: in a file or on paper nobody could tell a near hit from a match.
20. **The state stands in view, and the rest under More filters.** It says what is left to do. With the type beside it the bar took two rows on a laptop. On a phone all of them wait behind Filters, as in every list. A company and a PO number are chosen from those that were filed, in a list with a search field.
21. **One character stays in the box and searches for nothing,** because the API refuses it (decision 6).
22. **The list and the filters' choices are asked for at every visit, and a live update refreshes both** ([ADR 0111](0111-domain-events-leave-through-an-outbox.md)).
23. **An export says what the row says:** the number with what the paper is, the state with "read by AI", days as they are stored (2026-12-17), and each amount with the currency on its paper. There is no column for the currency, as in the other lists ([ADR 0117](0117-a-record-page-leads-with-what-needs-a-look-in-three-layers.md)).
24. **The table has a new name, `document-cabinet`.** Columns that a person had chosen for the list this page had before would have switched on those that are meant to wait behind Columns. Such choices, and the views saved there, are forgotten once.
25. **Six columns are in view, and they fit a laptop 1366 px wide:** the document, its company, its state, its date, its amount and its order. The page says that the newest stands first. When a document came in, its PO number apart, the name, kind and size of its file and who stored it wait behind Columns.

## Consequences

- **Measured** on a GitHub runner, through the service, with 100,000 made-up documents and 400,000 part numbers. Each figure is the median of five. A person may store 50 documents in 24 hours, so 5,000 is about a hundred full days of work.

  | What is asked                                 | 5,000 documents of one person | 50,000 documents of one person |
  | --------------------------------------------- | ----------------------------- | ------------------------------ |
  | Nothing: the first page of the list           | 7 ms                          | 18 ms                          |
  | A PO number                                   | 30 ms                         | 221 ms                         |
  | A company with many documents                 | 21 ms                         | 162 ms                         |
  | Two words, one by one                         | 60 ms                         | 378 ms                         |
  | Near search: a part number                    | 130 ms                        | 713 ms                         |
  | Near search: a PO number                      | 120 ms                        | 475 ms                         |
  | Near search: "PO" and its number              | 329 ms                        | 1,252 ms                       |
  | Near search: a company                        | 80 ms                         | 394 ms                         |
  | Near search: a company and a type             | 236 ms                        | 1,139 ms                       |
  | One word that nothing holds or comes close to | 34 ms                         | 210 ms                         |
  | Ten such words                                | 385 ms                        | 752 ms                         |

  Runners differ: the near search for a company and a type took 1.9 seconds on another one, among the 50,000.

- **The exact search reads the filings of the caller's own scope,** found by an index on the scope, because one condition that looks in two tables cannot use an index of either. The same question written by hand with a branch for each place took 1 ms where the typed one took 221, for one PO number among 50,000 documents. That is the next step if one person's documents ever grow that far. Until then the typed read stays.
- **What one wrong character does** in a PO number, a document's own number or a part number: one of six characters or more is found wherever it stands, one of four or five only when it is the last, and one of three never. Two characters that changed places are found in a longer number (`4500132` for `4500123`), but not in a short one (`88200` for `88020`), nor in a word such as "qullion".
- **A customer number has no near search.** One digit off is another customer, and the company's name is there to look for.
- A near hit of a common beginning can be long: every order number of one month comes close to the others. The closest come first.
- The live list of documents now refreshes when a filing changes.
- A document whose filing was never written is listed with no type and found by no word. `pnpm documents:refile` mends it, and `pnpm local:setup` runs that.

## Alternatives rejected

- **Exact and near hits in one list, by closeness.** The near ones would stand beside the real one, and the number of hits would say nothing.
- **A `tsvector` of PostgreSQL.** It knows words of a language, and a part number is none (ADR 0109, decision 8).
- **pg_trgm's functions over every filing of the caller,** as this step first had it. No index answers them: one word took 1.3 to 2.4 seconds with 50,000 documents of one person, and ten words 13.6.
- **Limits of our own for the operators, set for one transaction.** It worked, but pg_trgm's own limits let through all that ours do, and a statement that is only right after another one is easy to break.
- **A route of its own for the search.** The page would have two lists with two rules of who sees what.
- **Searching on the customer's number only.** Most documents have none until a person confirms it.
- **The name of the file as the title,** as it was. It is what somebody's scanner or mailbox called it, and people look for a number.
- **The day it came in beside the day on the paper.** On a laptop 1366 px wide the last column was cut, and of the two people look for the day on the paper.
- **One wording for every near hit.** "No exact match" beside a filter would be read as "there is none".
- **Near hits in an export, with a column that says so.** A column is soon hidden or cut off, and the row looks like any other.
