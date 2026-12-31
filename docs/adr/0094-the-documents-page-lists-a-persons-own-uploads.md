# ADR 0094: The Documents page lists a person's own uploads

- **Status:** Accepted on 26 Dec 2026: Richie asked for the recommendation to be followed on each open question. Angelyn (area 4) is still asked to confirm the first decision, that the list applies no price rule.
- **Date:** 2026-12-18
- **Amended:** 31 Dec 2026 by [ADR 0130](0130-how-the-document-cabinet-is-searched.md) ([#230](https://github.com/xiu2809xiu-rgb/orderpilot/issues/230)). In decision 1, a row now also carries what is filed about its document, and its amount goes through area 4's masking. In decision 3, the list takes a search and more filters. In decision 5, a row goes by the document's own number once one was read, and the name of its file is the tooltip. Whose documents a person sees stays as it is here.
- **Story:** [#524](https://github.com/xiu2809xiu-rgb/orderpilot/issues/524), after [ADR 0090](0090-deleting-an-upload-and-how-long-uploads-are-kept.md) (deleting an upload) and [ADR 0092](0092-spark-reads-a-persons-own-uploads.md) (the rule for a link to the review page).

## Context

- There was no list route: `GET /api/v1/documents/:id` read one upload and nothing read them all. The upload page lists only the files added in the current visit, in memory, before they are sent.
- A document has twelve statuses. The story asks for six words a person can read.
- Only Support holds `documents.upload`, so only Support has uploads of its own. Seven roles hold `documents.read`.
- The review page (`/upload?document=<id>`) is a demo part ([ADR 0054](0054-spectra-is-the-products-design-and-its-prototype-screens-are-the-pages.md) point 6) and is not a record page.

## Decisions

1. **The list is the read rule of `GET /documents/:id`, applied to every row.** The same scope string (`dedupeScopeOf`, never `uploadedById`, because every demo visitor of a role is one account), the same tombstone rule (a deleted upload is neither listed nor counted), `documents.read`, no price rule and no audit row on success. A row carries id, name, kind, size, state and time, and nothing of a document's content, so nothing in it falls under a masking rule.
2. **Six states, and every status but DELETED sits in exactly one.** Uploaded, reading, needs review, confirmed, unsupported (READ, REFUSED, BLOCKED_BY_POLICY and UNSUPPORTED: this version reads the file no further) and failed (FAILED alone, where Try again may help). A new status fails the type until someone places it. READ is never "reading", because it never moves.
3. **One state filter, a fixed newest-first order, no search and no sort.** A search typed into the address is dropped, so no chip claims a filter the rows do not have. No migration and no new index. The existing `(dedupeScope, createdAt)` index serves the scope and the order of createdAt; the status filter and the id tie-breaker are applied to rows already narrowed to one scope, which is bounded by the upload limits and the retention sweep.
4. **The menu entry needs `documents.upload`, and the route needs `documents.read`.** A role that cannot upload is not offered an entry whose list is always empty, and can still open the page by address and read why it is empty.
5. **A row's name and its View action open the review page only where the session can open it** (ADR 0092's rule: never a link to a refusal or a missing page). The row is not a record row and passes no `rowHref`, because that prop is the template's contract for record pages, and its Ctrl+click would replace the list in the current tab.
6. **The page asks on every visit and does not poll.** A delete on the review page removes every cached page of the list, on success and on its 404 branch, so a return visit never draws the deleted upload before it asks again.

## Alternatives rejected

The raw statuses as chips and filter values; REFUSED as failed; an entry for every reader; a `(dedupeScope, status, createdAt)` index; lifting `RequireDemo` from `/upload`; a poll while a row is moving (more than #524 asks, and P-15 brings live updates); `rowHref` to the review page.

## Consequences

- A password sign-in on a production build sees its rows without links, until the upload page stops being a demo part.
- A click on a row's other cells opens nothing; only the name and View do.
- A list left open does not change until it is asked again. Since live updates it does ([ADR 0111](0111-domain-events-leave-through-an-outbox.md)).
- A failed refetch on a return visit replaces the cached rows with the error panel, as on every list.
