# ADR 0131: An audit pack is made while it is sent

- **Status:** Accepted on 31 Dec 2026. Who may build a pack and what its audit row holds are for area 4 to review ([#252](https://github.com/xiu2809xiu-rgb/orderpilot/issues/252)), and the reader of an order's moves for area 2.
- **Date:** 2026-12-31
- **Story:** [#232](https://github.com/xiu2809xiu-rgb/orderpilot/issues/232) (P-94). Decisions 1 to 15 are the API, 16 to 20 the page.
- **Builds on:** [ADR 0033](0033-pdf-lib-for-the-demo-documents.md) (PDFs with `pdf-lib`), [ADR 0077](0077-the-browser-draws-the-pdf.md) (how a stored file leaves), [ADR 0109](0109-a-filing-record-for-every-document.md) (what is filed about a document) and [ADR 0113](0113-a-person-says-who-a-proforma-invoice-asks-to-be-paid.md) (whose paper it is).

## Context

- An auditor asks for the papers of an order, of a customer or of a month. Somebody then collects them from mailboxes and folders, which takes days. Spectra wants an audit pack in minutes.
- Which papers an auditor wants with an invoice is an assumption until Spectra confirms it ([A-57](../assumptions.md#until-the-next-client-meeting)): the PO, the PI, the invoice, the packing list, the AWB or bill of lading, the proof of payment and the approvals.
- A person sees only their own uploads ([ADR 0094](0094-the-documents-page-lists-a-persons-own-uploads.md)). A pack that held only those would miss most of an order's papers.
- The live server is small. The API has 640 MB of memory, and for longer work AWS gives the whole server [a fifth of each of its two processors](https://docs.aws.amazon.com/lightsail/latest/userguide/baseline-cpu-performance.html).

## Decisions

1. **A pack is about one thing: an order, a customer, a vendor or a month.** It is named by a Business Central number, an order's number or a month, never by a name.
   - An order: every paper of it.
   - A customer: their orders, and the papers filed under their number that hang on none of these.
   - A vendor: the papers that a person said are this vendor's. Its purchase orders come with P-101.
   - A month, by the days in Singapore: every order that was ordered in it or that a paper came in for in it, each with all its papers, and the papers of that month that hang on none of these.
   - A draft and a void order are in none of them. A paper that hangs on one stands among the other papers, with that order's number.
2. **A question and a download.** `GET /audit-packs/contents` says how many orders and files a pack would hold, and how many papers it can already tell will have no file in it, and why. It reads no file, so only the index of the pack itself can name one that is missing or changed. `POST /audit-packs` is the pack. It is a POST because it writes to the audit trail and takes the server's time: no other site can start one, and no browser fetches one ahead. Like the route of a document's file, it is not in the OpenAPI document, because its answer is binary.
3. **A permission of its own, `auditPacks.build`, that opens nothing alone.** Both routes also ask for `orders.read`, `documents.read` and `workflows.read`, because a pack shows what those open. By default Support has it, who keeps the papers of an order, and Finance, who answers questions about invoices and payments. The System admin can never have it: one download would hand over every paper.
4. **Whoever builds a pack stands for the company.** A password sign-in packs what any colleague uploaded. A demo sign-in is a visitor: it packs only its own uploads, and its own go into nobody else's pack. When a paper of an order was stored under another sign-in, the index says that there is one and when it came in, and nothing else about it.
5. **A file leaves by the rules it has when it is opened alone,** and by one more. The rule for prices, the state of the document and its hash decide as on its own page. A spreadsheet, of which that page shows only the cells, leaves as the file itself. The one more is for a vendor's bank account, which only Finance sees in the vendor's record. A colleague's paper that may show one goes only to a role that sees it there. What a person said of the paper comes first: a vendor's may show one, our own never. Of the others a proforma invoice may, an invoice when it hangs on no order, any paper of the kind "other", and any paper whose kind no person has settled.
6. **Nothing is left out in silence.** Every paper that came in and has no file in the pack stands in the index with the reason: no file kept, in another sign-in, shows prices, may show bank details, not readable yet, or file missing or changed. One that is still expected says "Not here yet". An order that has been invoiced also says which papers of the auditors' list it has not. That list is the setting `AUDIT_PACK_PAPERS`, so a change of it needs no new version.
7. **The index is one PDF, `Index.pdf`, listed first.** It says of each paper what it is, its number, when it came in, who checked it and which file it is. Of each order it says the customer, the PO, the total as the role sees it, and what happened to it with the moment and the person. It is drawn with the package that draws the demo papers, so the API now depends on `packages/synthetic-documents`. While the data is made up, the foot of every page says so.
8. **The history is what the workflow recorded, move by move.** A sample order begins with the story it was drawn with, up to where the workflow took it over. The timeline of the order's steps page is no record: it has a line for each step that stands finished and for each payment, and none for a hold, a refusal, a cancel or something that was taken back. `OrderRecordReader` in area 2's module reads the moves themselves, each with its own moment, and with the person behind it when the system passed on what somebody did. The figures of a payment come from the flow, which is masked for the role.
9. **The ZIP is written here,** in about a hundred lines, without a new dependency. The files are stored and not packed, because a PDF and a picture are packed already. A file is named by its place, what it is and its number, such as `02 Proforma invoice PI-20261203-0001.pdf`, and never by the name it was uploaded under.
10. **A sample order's papers are drawn from the set of the day** and kept for that day, so that they say what the app says. Nobody can draw a sample's air waybill, bill of lading, payment advice or permit, so for those the index says "No file kept".
11. **The pack is made while it is sent, and no pack is kept.** A stored file is read when its turn comes and is gone from memory once it has left. What is wrong before the first file is answered as an error. After that, a failure breaks the download off.
12. **One row in the audit trail for each download, written before the last piece leaves.** That piece is the archive's own list of its files. So a pack that arrives whole always has its row, `audit-pack.built`: who, the scope, the orders, the files, the papers without one, the size, the SHA-256 of the file and how long it took. One that broke off after something had left has the row `audit-pack.broken-off`, with what had left by then.
13. **How long it took is the server's own work,** from finding the papers to the last piece, and not how fast somebody's connection was. It is the record for our measure "time to produce an audit pack", which area 3 can read from the trail (#253).
14. **A pack takes its turn.** Two are made at once on one server, and one for each sign-in. Ten can be asked for in a minute from one address. One holds at most 3,000 files and 300 MiB, and is broken off after ten minutes. After each paper, each order of the index and each page of it the server answers others first.
15. **A store that stays silent is given up,** here and for every other request. A try ends when nothing has come for 20 seconds, and there are two at most. The setting that seemed to do this only wrote a warning, so a silent store would have held a request, and here a pack's place, for good.
16. **The page says what a pack would hold before anybody takes it.** The dialog gives the papers and the orders as numbers. One line says how many papers the index can only name, and opens to the reasons. That there is nothing, or more than one pack holds, is said there too, the second with what to ask for instead, and Download stays off.
17. **It is asked for where its papers are.** The button stands beside the tabs of an order while its Documents tab is open, and at the top of a customer's and a vendor's page. There the dialog asks nothing more. On Orders it is under More, and there a person first says which month, customer, vendor or order they mean. It has no entry in the side menu. A role that lacks one of the four permissions is not offered it, and neither is anybody on the page of a draft or a void order.
18. **The page checks that a pack came whole.** Its length is not known before it is made, so no header says how much should come. In front of each file the archive says how long that file is. The page counts the files by that while they come in, shows the count in the corner, and saves the pack only when the archive's last record is there and names just as many. If not, the message says that it did not come whole, with the trace id of the request.
19. **On the page only silence has a time limit.** A pack on a slow line may take minutes. The page gives up when nothing has come for 65 seconds, a little after nginx does. The ten minutes of decision 14 hold all the same.
20. **It goes on while the person works elsewhere, and it is theirs alone.** Download closes the dialog, and the count stays in the corner on every page. When they sign out, or somebody else signs in, nothing is saved. At this tab the download ends at once. Another tab's sign-out or sign-in the page finds out about before it saves the file, because it asks who is signed in when the browser's sign-in is no longer the one it knows. A tab has one pack on its way at a time, as a sign-in has on the server (decision 14).

## Consequences

- **Measured** on one of GitHub's machines, through the Docker build and nginx, with the sample set of that day (120 orders):

  | Pack                              | Orders | Files | With the live server's limits | Without them |
  | --------------------------------- | ------ | ----- | ----------------------------- | ------------ |
  | An order                          | 1      | 4     | 1.9 s                         | 0.4 s        |
  | December 2026, for the first time | 115    | 256   | 14.7 s                        | 4.5 s        |
  | December 2026 again               | 115    | 256   | 1.5 s                         | 0.6 s        |
  | November 2026                     | 20     | 80    | 0.8 s                         | 0.4 s        |

  The limits are those 640 MB and 0.4 of a processor. With them the longest wait between two pieces was 2.4 s, and nginx gives up after 60 s. The API used 297 MiB at most. While the month was made, another request waited 0.05 s as a rule and 0.6 s at most. Drawing the sample papers takes most of the time, and real papers are read, not drawn.

- **A pack is as complete as what is stored.** Papers of a purchase order wait for P-101, and an SPR has no paper: who approved it stands in the order's history.
- **The rule for bank details goes by what people said of a paper.** A vendor's invoice that somebody files as a sales invoice and attaches to a sales order would go into Support's pack.
- **The history is read from area 2's events,** which the code only ever adds to, but which no trigger protects. The audit trail stays the record that shows tampering.
- **A pack lies in the browser's memory until it is whole,** because nothing is saved that has not been checked. The page takes 512 MiB at the most.
- **A pack asked for twice is two files with two hashes,** because the index says when it was made. Two rows then say so.
- Support and Finance have the new permission by default. The seed adds a new default, and so does a release since [#804](https://github.com/xiu2809xiu-rgb/orderpilot/issues/804). The API of this ADR went live before that, so on the live site both roles were refused at first.
- The order's steps page used to give each finished step the moment of the last change, and named OrderPilot for it. It reads the same moves as the pack since [#803](https://github.com/xiu2809xiu-rgb/orderpilot/issues/803).

## Alternatives rejected

- **A job that builds the pack and stores it for a later download.** A file with everybody's papers would then lie in the store and need an owner, a lifetime and a deletion, to save a wait of seconds.
- **A package that writes ZIP files.** It is a dependency for a hundred lines, and what we need of the format has not changed for decades.
- **Building the whole pack before the first byte is sent.** It would need the memory of the whole pack, and a month would show nothing for as long as it takes.
- **A permission for each kind of scope.** Nobody asked for the difference, and each more is one that somebody sets wrongly.
- **Leaving out silently what a role may not have.** The person would hand an auditor a pack that looks complete.
- **The history from the timeline of the steps page.** It would have told an auditor that OrderPilot packed the goods, at the moment of whatever happened last. That is mended ([#803](https://github.com/xiu2809xiu-rgb/orderpilot/issues/803)), and it still leaves out what was taken back.
- **A plain link, or a form that the browser sends by itself.** A link is a GET, which another site can start, and a form cannot send the token that our writes ask for. With either, the page could not count the papers, nor see whether the pack came whole.
- **Writing the pack to disk while it comes in.** Only some browsers let a page do it, and they first ask the person for a place.
- **An entry in the side menu.** A pack is asked for now and then, and the papers that it is about stand on other pages.
- **A copy in a SharePoint folder.** It is an option for later (A-44).
