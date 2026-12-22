-- What reading the type of a document found (A-1, ADR 0095). The words of the
-- type, the certainty and the evidence are text, not a Prisma enum, because an
-- enum named after the type would clash with the shared DocumentType in the
-- repository's imports. These checks hold the lists instead.

-- CreateTable
CREATE TABLE "DocumentClassification" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "runNo" INTEGER NOT NULL,
    "mock" BOOLEAN NOT NULL,
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "certainty" TEXT NOT NULL,
    "confidence" DECIMAL(3,2) NOT NULL,
    "reasons" TEXT[],
    "evidence" TEXT NOT NULL,
    "segmentIds" TEXT[],
    "page" INTEGER,
    "box" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedType" TEXT,
    "decidedById" UUID,
    "decidedAt" TIMESTAMPTZ(3),

    CONSTRAINT "DocumentClassification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocumentClassification_documentId_key" ON "DocumentClassification"("documentId");

-- AddForeignKey
ALTER TABLE "DocumentClassification" ADD CONSTRAINT "DocumentClassification_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The lists, as the shared package holds them. A test reads them back out of
-- this file and compares, so the two cannot drift.
ALTER TABLE "DocumentClassification"
  ADD CONSTRAINT "DocumentClassification_type_is_known"
    CHECK ("type" IN ('CUSTOMER_PO', 'PROFORMA_INVOICE', 'SALES_INVOICE', 'PACKING_LIST', 'AWB', 'BILL_OF_LADING', 'OTHER')),
  ADD CONSTRAINT "DocumentClassification_decided_type_is_known"
    CHECK ("decidedType" IS NULL OR "decidedType" IN ('CUSTOMER_PO', 'PROFORMA_INVOICE', 'SALES_INVOICE', 'PACKING_LIST', 'AWB', 'BILL_OF_LADING', 'OTHER')),
  ADD CONSTRAINT "DocumentClassification_certainty_is_known"
    CHECK ("certainty" IN ('clear', 'probable', 'unsure')),
  ADD CONSTRAINT "DocumentClassification_evidence_is_known"
    CHECK ("evidence" IN ('exact', 'normalised', 'relocated', 'close', 'absent')),
  -- A type is never certain.
  ADD CONSTRAINT "DocumentClassification_confidence_below_one"
    CHECK ("confidence" >= 0 AND "confidence" < 1),
  -- A decision is whole or absent: never half of it.
  ADD CONSTRAINT "DocumentClassification_decision_is_whole"
    CHECK (
      ("decidedType" IS NULL) = ("decidedById" IS NULL)
      AND ("decidedType" IS NULL) = ("decidedAt" IS NULL)
    ),
  ADD CONSTRAINT "DocumentClassification_run_from_one"
    CHECK ("runNo" >= 1);
