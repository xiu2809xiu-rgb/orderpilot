-- What a deleted upload keeps while its row lives (ADR 0090): when, who and why.
-- Its file name, text and fields are gone. The row stays only as long as the
-- upload limits look back (one day), so deleting cannot get round them.
ALTER TABLE "Document"
  ADD COLUMN "deletedAt" TIMESTAMPTZ(3),
  ADD COLUMN "deletedById" UUID,
  ADD COLUMN "deleteReasonCode" TEXT;

-- The database refuses what the rules refuse: a row is DELETED exactly when it
-- says when, a person's deletion names the person, and a retention deletion
-- names nobody (the actor is the system, and the audit row says so).
ALTER TABLE "Document"
  ADD CONSTRAINT "Document_deleted_iff_dated"
    CHECK (("status" = 'DELETED') = ("deletedAt" IS NOT NULL)),
  ADD CONSTRAINT "Document_delete_reason_is_known"
    CHECK (
      ("deletedAt" IS NULL AND "deleteReasonCode" IS NULL AND "deletedById" IS NULL)
      OR ("deleteReasonCode" = 'PERSON' AND "deletedById" IS NOT NULL)
      OR ("deleteReasonCode" = 'RETENTION' AND "deletedById" IS NULL)
    );
