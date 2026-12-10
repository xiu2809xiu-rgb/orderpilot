-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('UPLOADED', 'READING', 'CLASSIFYING', 'EXTRACTING', 'NEEDS_REVIEW', 'CONFIRMED', 'FAILED', 'REFUSED', 'BLOCKED_BY_POLICY', 'UNSUPPORTED');

-- CreateTable
CREATE TABLE "Document" (
    "id" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'UPLOADED',
    "attested" BOOLEAN NOT NULL,
    "attestedById" UUID,
    "uploadedById" UUID NOT NULL,
    "sessionFamilyId" UUID,
    "dedupeScope" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Document_objectKey_key" ON "Document"("objectKey");

-- CreateIndex
CREATE INDEX "Document_dedupeScope_createdAt_idx" ON "Document"("dedupeScope", "createdAt");

-- CreateIndex
CREATE INDEX "Document_uploadedById_createdAt_idx" ON "Document"("uploadedById", "createdAt");

-- CreateIndex
CREATE INDEX "Document_status_createdAt_idx" ON "Document"("status", "createdAt");

-- The same file sent again by the same scope, while the first document is still
-- being worked on, is one document, not two (ADR 0075). Held by the table so that
-- two uploads at the same moment cannot both be stored: the loser gets a unique
-- violation, deletes its object and returns the winner's row. Prisma cannot
-- express a partial index, and leaves this one alone. The statuses are
-- DOCUMENT_UNFINISHED_STATUSES in @orderpilot/shared; a test holds the two equal.
CREATE UNIQUE INDEX "Document_one_unfinished_per_file_and_scope"
  ON "Document" ("sha256", "dedupeScope")
  WHERE "status" IN ('UPLOADED', 'READING', 'CLASSIFYING', 'EXTRACTING', 'NEEDS_REVIEW');

-- The database refuses what the rules refuse.
ALTER TABLE "Document"
  ADD CONSTRAINT "Document_size_in_range"
    CHECK ("byteSize" BETWEEN 100 AND 10485760),
  ADD CONSTRAINT "Document_sha256_is_hex"
    CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "Document_attestation_has_a_person"
    CHECK ("attested" = ("attestedById" IS NOT NULL)),
  ADD CONSTRAINT "Document_scope_is_user_or_family"
    CHECK ("dedupeScope" ~ '^(user|family):[0-9a-f-]{36}$'),
  ADD CONSTRAINT "Document_family_matches_scope"
    CHECK (("sessionFamilyId" IS NOT NULL) = ("dedupeScope" LIKE 'family:%')),
  ADD CONSTRAINT "Document_version_is_positive"
    CHECK ("version" >= 1);
