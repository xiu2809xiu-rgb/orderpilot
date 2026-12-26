-- P-87 (ADR 0104): drafts of customer messages. Nothing here sends anything.

-- CreateEnum
CREATE TYPE "DraftSubjectType" AS ENUM ('ORDER', 'SPR');

-- CreateEnum
CREATE TYPE "DraftKind" AS ENUM ('CUSTOMER_ORDER_UPDATE', 'CUSTOMER_REVISE_PO');

-- CreateEnum
CREATE TYPE "DraftStatus" AS ENUM ('DRAFT', 'SENT', 'DISCARDED');

-- CreateEnum
CREATE TYPE "DraftOrigin" AS ENUM ('PERSON', 'AI');

-- CreateTable
CREATE TABLE "Draft" (
    "id" UUID NOT NULL,
    "kind" "DraftKind" NOT NULL,
    "subjectType" "DraftSubjectType" NOT NULL,
    "subjectNo" TEXT NOT NULL,
    "customerNo" TEXT,
    "recipient" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "origin" "DraftOrigin" NOT NULL,
    "aiProvider" TEXT,
    "aiModel" TEXT,
    "aiMock" BOOLEAN,
    "aiPromptVersion" TEXT,
    "aiTraceId" TEXT,
    "status" "DraftStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "draftedById" UUID NOT NULL,
    "draftedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedById" UUID,
    "editedAt" TIMESTAMPTZ(3),
    "sentById" UUID,
    "sentAt" TIMESTAMPTZ(3),
    "sentTo" TEXT,
    "sentSubject" TEXT,
    "sentBody" TEXT,
    "sentDigest" TEXT,
    "sentMessageId" TEXT,
    "discardedById" UUID,
    "discardedAt" TIMESTAMPTZ(3),
    "discardReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Draft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Draft_subjectType_subjectNo_status_createdAt_idx" ON "Draft"("subjectType", "subjectNo", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Draft_status_updatedAt_idx" ON "Draft"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "Draft_draftedById_createdAt_idx" ON "Draft"("draftedById", "createdAt");

-- The second line of defence, after the domain class. Each status needs its own
-- columns and no other status may hold them, so a row cannot say SENT with no
-- sender, and a draft cannot carry a sender it never had.
ALTER TABLE "Draft" ADD CONSTRAINT "Draft_version_check" CHECK ("version" >= 1);
ALTER TABLE "Draft" ADD CONSTRAINT "Draft_subject_check"
  CHECK (char_length("subject") BETWEEN 1 AND 150 AND "subject" !~ '[\r\n]');
ALTER TABLE "Draft" ADD CONSTRAINT "Draft_body_check"
  CHECK (char_length("body") BETWEEN 1 AND 4000);

ALTER TABLE "Draft" ADD CONSTRAINT "Draft_sent_columns_check" CHECK (
  (
    "status" = 'SENT'
    AND "sentById" IS NOT NULL AND "sentAt" IS NOT NULL AND "sentTo" IS NOT NULL
    AND "sentSubject" IS NOT NULL AND "sentBody" IS NOT NULL AND "sentDigest" IS NOT NULL
    AND "sentMessageId" IS NOT NULL
  ) OR (
    "status" <> 'SENT'
    AND "sentById" IS NULL AND "sentAt" IS NULL AND "sentTo" IS NULL
    AND "sentSubject" IS NULL AND "sentBody" IS NULL AND "sentDigest" IS NULL
    AND "sentMessageId" IS NULL
  )
);

ALTER TABLE "Draft" ADD CONSTRAINT "Draft_discarded_columns_check" CHECK (
  (
    "status" = 'DISCARDED'
    AND "discardedById" IS NOT NULL AND "discardedAt" IS NOT NULL
  ) OR (
    "status" <> 'DISCARDED'
    AND "discardedById" IS NULL AND "discardedAt" IS NULL AND "discardReason" IS NULL
  )
);

-- An AI draft says which model wrote it and where the call can be found, and a
-- person's draft says none of that.
ALTER TABLE "Draft" ADD CONSTRAINT "Draft_ai_columns_check" CHECK (
  (
    "origin" = 'AI'
    AND "aiProvider" IS NOT NULL AND "aiModel" IS NOT NULL AND "aiMock" IS NOT NULL
    AND "aiPromptVersion" IS NOT NULL AND "aiTraceId" IS NOT NULL
  ) OR (
    "origin" = 'PERSON'
    AND "aiProvider" IS NULL AND "aiModel" IS NULL AND "aiMock" IS NULL
    AND "aiPromptVersion" IS NULL AND "aiTraceId" IS NULL
  )
);

-- SENT and DISCARDED are final. A sent text cannot change, and a discarded draft
-- cannot come back. TRUNCATE does not fire a row trigger, so the test harness's
-- reset and a full database reset still work, as with the other sealed tables.
CREATE FUNCTION "draft_refuse_change_when_final"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" IN ('SENT', 'DISCARDED') THEN
    RAISE EXCEPTION 'A draft that is % cannot be changed or deleted', OLD."status"
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "Draft_final_rows"
  BEFORE UPDATE OR DELETE ON "Draft"
  FOR EACH ROW EXECUTE FUNCTION "draft_refuse_change_when_final"();
