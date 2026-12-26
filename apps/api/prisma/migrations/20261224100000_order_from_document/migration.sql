-- P-55: an order made from a confirmed customer PO. The order records how it
-- was first made (the document, the hash of its file, who confirmed the fields
-- and when), and the document records the order made from it, which closes
-- Reopen until that order is voided.

-- AlterTable
ALTER TABLE "Document" ADD COLUMN "orderNo" TEXT;

-- AlterTable
ALTER TABLE "SalesOrder" ADD COLUMN "sourceDocumentId" UUID,
ADD COLUMN "sourceFileSha256" TEXT,
ADD COLUMN "sourceConfirmedById" UUID,
ADD COLUMN "sourceConfirmedAt" TIMESTAMPTZ(3);

-- The four are one fact: all set, or none. A void keeps them as history.
ALTER TABLE "SalesOrder" ADD CONSTRAINT "SalesOrder_source_all_or_none_check"
  CHECK (num_nonnulls("sourceDocumentId", "sourceFileSha256", "sourceConfirmedById", "sourceConfirmedAt") IN (0, 4));

ALTER TABLE "SalesOrder" ADD CONSTRAINT "SalesOrder_sourceFileSha256_check"
  CHECK ("sourceFileSha256" IS NULL OR "sourceFileSha256" ~ '^[0-9a-f]{64}$');

-- One live order per source document, and one per source file, whoever
-- uploaded it. A void frees both, as it frees the customer and PO number
-- (ADR 0047). Prisma cannot express a partial index, so these are not @unique.
CREATE UNIQUE INDEX "SalesOrder_live_source_document_key"
  ON "SalesOrder" ("sourceDocumentId")
  WHERE "captureState" <> 'VOID' AND "sourceDocumentId" IS NOT NULL;

CREATE UNIQUE INDEX "SalesOrder_live_source_file_key"
  ON "SalesOrder" ("sourceFileSha256")
  WHERE "captureState" <> 'VOID' AND "sourceFileSha256" IS NOT NULL;
