# ADR 0090: Deleting an upload, and how long uploads are kept

- **Status:** Accepted on 26 Dec 2026: Richie asked for the recommendation to be followed on each open question. The lead (area 1) built it. Angelyn (area 4) reviews the permission, the retention numbers, the audit rows and what stays. The numbers are configuration until Angelyn and Spectra agree them.
- **Date:** 2026-12-17
- **Story:** [#581](https://github.com/xiu2809xiu-rgb/orderpilot/issues/581), step 10 of [#486](https://github.com/xiu2809xiu-rgb/orderpilot/issues/486).
- **Builds on:** [ADR 0075](0075-uploading-a-persons-own-pdf.md) (the upload), [ADR 0076](0076-reading-the-text-of-a-stored-pdf.md) (the pages), [ADR 0079](0079-a-second-job-reads-the-fields-through-the-ai-gateway.md) (the fields job and the origin rule), [ADR 0082](0082-uploading-png-jpeg-xlsx-and-csv.md), [ADR 0084](0084-a-person-decides-what-the-ai-read-from-a-document.md), [ADR 0085](0085-a-vision-model-reads-a-photo-or-a-scan.md), [ADR 0087](0087-the-handoff-from-a-confirmed-document-to-the-checks.md) (a confirmed document feeds the checks) and, for the closest precedent, [ADR 0069](0069-profile-pictures-a-person-approves.md) (decision 5: the file goes after the commit).

## Context

An upload could be stored and read, and could never be removed. ADR 0075, 0076, 0084 and 0085 each said so and left it to step 10. The only deletion was the stored file of a refused document. A real document, one nobody stated to be synthetic, therefore stayed in storage, and its text and fields stayed in the database, for ever. That is the opposite of "a real document never kept or read".

Facts the design rests on:

- An upload has one object (ADR 0085, decision 10: no derived picture). Its text is in `DocumentPage`, what the AI read is in `DocumentExtraction` and `DocumentField`, and both cascade from the `Document` row.
- `AiUsageRecord.documentId` has no foreign key on purpose, and holds metadata only. The audit rows of a document hold ids, hashes and counts, never the text. `AuditEvent` is append-only (ADR 0027).
- The upload limits count rows by `dedupeScope` and `createdAt` (`countSince`, a rolling hour and a rolling day), whatever became of them.
- Every end of a job writes only `where { id, runNo, status }`, and the review moves write `where { status, version }`. A job can end while a person deletes.
- A confirmed document feeds the checks (ADR 0087).

## Decision

1. **A new permission, `documents.delete`.** Support holds it and nobody else. It is in `PERMISSIONS`, `DEFAULT_ROLE_PERMISSIONS`, `NEVER_FOR_SYSTEM_ADMIN` (the system admin configures and never erases a person's work), `refusal-wording.ts`, the settings sentences and the governance labels. The roles are seeded at boot, so no data migration is needed. The guard's 403 is the guard's own audit row.
2. **`DELETE /api/v1/documents/{id}`.** It deletes the caller's own upload only: the scope is the same as the reads' (`dedupeScope`, so a demo visitor deletes only their own sign-in's uploads). Someone else's upload, a deleted one of someone else's and an unknown id answer the same 404. The route always deletes as the person: no request chooses the reason.
3. **Delete erases the content and keeps a tombstone.** In one transaction, under the row's lock, it deletes the pages, the extraction and its fields, blanks `fileName` (to an empty string: the column is required, and every screen shows "Deleted upload"), clears the counts and the vision columns, moves the status to `DELETED` and writes `deletedAt`, `deletedById` and `deleteReasonCode` (`PERSON` or `RETENTION`). It counts the version and the run number up, so a late job finds the row has moved. The audit row joins the transaction.
4. **The file goes after the commit** (as ADR 0069, decision 5). A failed removal leaves the tombstone with `objectDeletedAt` empty, still answers 200, and the sweep tries again. The removal is audited once, when it succeeds.
5. **The tombstone lives as long as the upload limits look back,** which is a day today (the longest window of `countSince`). While it lives, deleting does not free the hourly or the daily limit, so a delete cannot be used to get round them. The sweep then deletes the row itself, once its file is gone. The row keeps the SHA-256 and the byte size for that day (the hash has no use after it), the uploader, the scope, the time and who deleted it. It keeps no name, no text and no field. A tombstone is never an "unfinished" document, so the same file sent again makes a new document.
6. **Statuses.** UPLOADED, READING, READ, CLASSIFYING, EXTRACTING, NEEDS_REVIEW, FAILED, REFUSED, BLOCKED_BY_POLICY and UNSUPPORTED may be deleted. A job may still be running for the first five. It is not stopped: its result is discarded, because every write of a job (below) finds the row is no longer in the status it needs. CONFIRMED answers **409 `document_confirmed`**: the person reopens it first (the existing reopen), then deletes. A second delete answers **200** with the time of the first, and writes no second event.
7. **No content is written after a delete.** The ends of the jobs already wrote only `where { runNo, status }`, and the pages and the extraction are written after that conditional update says one row moved, in the same transaction, so they are skipped. Two writes were not guarded and are now: the text pages of a mixed PDF's scan run (`queueScanPages` took no lock before inserting) and the pages of the vision job (which already locked and checked READING). Every review move (`review`, `confirm`, `reopen`) refuses a tombstone with 404, and `retry` and `restart` never move a `DELETED` row (`sourcesOf` has no source of DELETED). Every read (`GET`, pages, fields, file) treats a tombstone as an unknown id.
8. **Retention.** Uploads that are not confirmed are removed by the sweep once they are older than `DOCUMENT_RETENTION_DAYS` (default 30), counted from the moment they were stored. An upload nobody stated to be synthetic is a real document and lives shorter: `DOCUMENT_REAL_RETENTION_DAYS` (default 7). 0 switches either off. An upload created exactly at its cutoff is kept; one a millisecond older is due. The sweep runs the same erase as a person's delete, in batches of 50, as the system (`document-retention` as the audit actor, `deletedById` null, reason `RETENTION`), and an error on one row never stops the rest.
9. **Confirmed documents are not removed by retention.** Their fields feed the checks. Their retention belongs to the audit module's per-record-type retention, which is not built. If a confirm lands between the sweep's look and its erase, the shared service answers `confirmed` under the lock, and the sweep skips the row.
10. **Support is the only person who can erase an upload.** There is no manager or admin delete, and no list of uploads. Retention is the backstop for an upload whose owner has left.
11. **A decision on an upload deleted meanwhile** answers 404, and the page says "This upload was removed."
12. **Audit.** `document.deleted` (ids, the byte size, the status before, `reasonCode`, the counts of pages and fields erased), `document.object-deleted` (when the file is gone) and `document.delete-refused` (a 404 or the 409, with `reasonCode`, written each time). No file name, no text, no value, and the key is `reasonCode`, never `reason`. `document.deleted` does not repeat the SHA-256: the `document.uploaded` row already holds it. There is no per-sweep summary row, because one `document.deleted` row for each upload says it.
13. **The page.** A Delete upload button on the stored document being followed, for a role that holds `documents.delete`: an outline button (never the primary one), a dialog whose focus starts on Cancel, a line when a job may still be running, an inline error with the trace id and Try again, and the 404 of an upload already gone treated as done. A confirmed document says to reopen it first. No retention number is shown, because it differs for a real and a synthetic upload and may be 0.

## What the migration does

Two files, because a new enum value cannot be used in the transaction that adds it. The first adds `DELETED` to `DocumentStatus`. The second adds `deletedAt`, `deletedById` and `deleteReasonCode`, and three CHECKs: the status is `DELETED` exactly when `deletedAt` is set, a `PERSON` reason names the person, and a `RETENTION` reason names nobody. Existing rows are untouched: a test takes the columns off, inserts rows of the old shape, runs the file and finds the rows whole. The partial unique index names five unfinished statuses, so it ignores `DELETED`. A review site's template database needs `migrate-review.sh` before this branch is run on it.

## Alternatives rejected

- **Deleting the row at once.** It frees the upload limits, so delete and upload again would get round them, and it leaves nothing for the file's retry.
- **A soft delete that keeps the content.** It is not deletion.
- **Nulling the SHA-256 on the tombstone.** It needs the column and its hex CHECK relaxed. The row lives a day and then goes, which answers the same worry with no schema change. The hash stays in the audit trail all the same (below).
- **Retention only, with no delete by a person.** The issue asks for both.
- **A delete for managers or admins.** Not asked for, and a second person erasing someone's upload needs rules this story does not write.
- **Deleting the audit rows.** They are append-only, and they hold no content.
- **Stopping a running job.** A child process in the middle of a read cannot be stopped by a run number. Its result is discarded.

## Consequences and limits

- **Backups and snapshots may still hold removed content** until they roll off. Nothing here erases from a backup, and nothing may say so.
- **A tombstone keeps the SHA-256 and the byte size for a day,** and **the hash stays for ever in the `document.uploaded` row of the audit trail.** An append-only chain cannot lose it. A person holding a known file could confirm that this upload was made.
- **There is no bucket listing,** so an orphan object left by a crash between the object write and the commit is still not found (ADR 0075).
- **AI cost already spent is not refunded.** `AiUsageRecord` rows stay, and the dialog says that a reading already begun is still counted.
- **The sweep does not run when the worker is off.** Retention is as late as the sweep is. A deleted upload whose file could not be removed waits for the next sweep.
- **Retention counts from the day an upload was stored, not from its last use.** An upload still waiting for review on day 30 (day 7 when nobody stated it synthetic) is erased with its unsaved decisions. This is the lead's default, chosen so that nothing real is kept for ever.
- **A row that cannot be erased is only logged.** The sweep takes the 50 oldest due uploads each run, and a row whose erase throws every time is picked first again on the next run. 50 such rows would hold back the rest. Nothing known makes a permanent failure likely (it needs a database error), so no memory of failures is kept; the log line names the row.
- **A page opened later cannot tell a removed upload from someone else's.** Both answer 404, so that page says "This upload was removed, or it is not one of yours." as a notice, not an error: there is no Check again, since it can never work, and Add another file leads on. The words "This upload was removed." appear only where a decision is refused on the page of an upload the person already holds.
- **Retention covers uploads, not records.** The record of an order is Business Central's and OrderPilot's trail. The audit module's per-record-type retention and export are not built, and its `it.todo` tests stay.
- **Never claim PDPA compliance.** This is a control, with the limits above.

## Area 4 reviews

The holder of `documents.delete` and its locked cell for the system admin; the numbers 30 and 7 and the exemption of confirmed documents; the origin rule behind the shorter life (a real document is one nobody stated to be synthetic); the rows `document.deleted`, `document.object-deleted` and `document.delete-refused`; what a tombstone keeps for a day; that no read or decision opens a path around `OrderMasking.canSeeAmount`; and the wording about backups.
