-- Which type an extraction was read as (A-2, ADR 0096). The words are text, not
-- a Prisma enum, for the reason of the type table (ADR 0095): a CHECK holds
-- the list, and a test reads it back out of this file.

-- Every extraction stored before this migration was read by the PO reader:
-- insertExtraction had one caller, the extract-po call of the fields job.
-- The default is dropped at once, so every new row must name its type.
ALTER TABLE "DocumentExtraction" ADD COLUMN "readAs" TEXT NOT NULL DEFAULT 'CUSTOMER_PO';
ALTER TABLE "DocumentExtraction" ALTER COLUMN "readAs" DROP DEFAULT;

ALTER TABLE "DocumentExtraction"
  ADD CONSTRAINT "DocumentExtraction_read_as_is_known"
    CHECK ("readAs" IN ('CUSTOMER_PO', 'PROFORMA_INVOICE', 'SALES_INVOICE', 'PACKING_LIST'));
