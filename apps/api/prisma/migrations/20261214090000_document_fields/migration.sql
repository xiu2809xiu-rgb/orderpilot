-- The fields of a document (P-18, step 5): two times on the document for the
-- fields job, one extraction for each document and one row for each field. No new
-- DocumentStatus value is needed: EXTRACTING, NEEDS_REVIEW and BLOCKED_BY_POLICY
-- were named in the first migration. The partial unique index of that migration
-- already covers EXTRACTING and NEEDS_REVIEW, so it is not touched here.

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "fieldsFinishedAt" TIMESTAMPTZ(3),
ADD COLUMN     "fieldsStartedAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "DocumentExtraction" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "runNo" INTEGER NOT NULL,
    "mock" BOOLEAN NOT NULL,
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "lineCount" INTEGER NOT NULL,
    "warnings" TEXT[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentExtraction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentField" (
    "id" UUID NOT NULL,
    "extractionId" UUID NOT NULL,
    "fieldId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "lineIndex" INTEGER,
    "position" INTEGER NOT NULL,
    "required" BOOLEAN NOT NULL,
    "value" TEXT,
    "printed" TEXT,
    "claimed" TEXT,
    "evidence" TEXT NOT NULL,
    "segmentIds" TEXT[],
    "page" INTEGER,
    "box" JSONB,
    "confidence" DECIMAL(3,2) NOT NULL,
    "reasons" TEXT[],

    CONSTRAINT "DocumentField_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocumentExtraction_documentId_key" ON "DocumentExtraction"("documentId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentField_extractionId_fieldId_key" ON "DocumentField"("extractionId", "fieldId");

-- AddForeignKey
ALTER TABLE "DocumentExtraction" ADD CONSTRAINT "DocumentExtraction_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentField" ADD CONSTRAINT "DocumentField_extractionId_fkey" FOREIGN KEY ("extractionId") REFERENCES "DocumentExtraction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The database refuses what the rules refuse. A confidence is from 0 up to
-- 0.98 and never 1: a reading is never certain. Position is the review order.
ALTER TABLE "DocumentField"
  ADD CONSTRAINT "DocumentField_confidence_below_one"
    CHECK ("confidence" >= 0 AND "confidence" < 1),
  ADD CONSTRAINT "DocumentField_line_index_from_zero"
    CHECK ("lineIndex" >= 0),
  ADD CONSTRAINT "DocumentField_position_from_zero"
    CHECK ("position" >= 0);
