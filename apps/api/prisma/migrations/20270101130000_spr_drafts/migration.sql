-- P-60 (#155, ADR 0140): the drafts of SPRs. One new table: nothing that exists is touched,
-- and an older image ignores it. Two states only: what submitting adds comes with the form.

-- CreateEnum
CREATE TYPE "SprCaptureState" AS ENUM ('DRAFT', 'VOID');

-- CreateEnum
CREATE TYPE "SprStockCover" AS ENUM ('LASTS', 'OUT', 'UNSOLD', 'NEW', 'UNREAD');

-- CreateTable
CREATE TABLE "Spr" (
    "id" UUID NOT NULL,
    "recordNo" TEXT NOT NULL,
    "captureState" "SprCaptureState" NOT NULL DEFAULT 'DRAFT',
    "itemNo" TEXT NOT NULL,
    "vendorNo" TEXT NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,
    "unitCost" DECIMAL(18,2) NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'USD',
    "reason" TEXT NOT NULL,
    "needBy" DATE,
    "inventory" DECIMAL(19,4) NOT NULL,
    "qtyOnSalesOrder" DECIMAL(19,4) NOT NULL,
    "qtyOnPurchOrder" DECIMAL(19,4) NOT NULL,
    "sold3m" DECIMAL(19,4),
    "stockCover" "SprStockCover" NOT NULL,
    "stockReadAt" TIMESTAMPTZ(3) NOT NULL,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "Spr_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Spr_recordNo_key" ON "Spr"("recordNo");

-- CreateIndex
CREATE INDEX "Spr_itemNo_idx" ON "Spr"("itemNo");


-- An SPR for nothing, or for an amount of nothing, would be under every approval limit.
ALTER TABLE "Spr" ADD CONSTRAINT "Spr_quantity_check" CHECK ("quantity" > 0);
ALTER TABLE "Spr" ADD CONSTRAINT "Spr_unitCost_check" CHECK ("unitCost" > 0);
ALTER TABLE "Spr" ADD CONSTRAINT "Spr_version_check" CHECK ("version" >= 1);
-- What it sold is missing exactly when nobody could read it, never for another reason.
ALTER TABLE "Spr" ADD CONSTRAINT "Spr_sold3m_check"
  CHECK (("sold3m" IS NULL) = ("stockCover" = 'UNREAD'));
