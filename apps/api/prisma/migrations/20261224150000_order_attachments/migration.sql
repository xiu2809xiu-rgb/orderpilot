-- #656: a file attached to an order. The file is a document uploaded through
-- the upload route; this table only links it to the order.

-- CreateTable
CREATE TABLE "SalesOrderAttachment" (
    "id" UUID NOT NULL,
    "orderNo" TEXT NOT NULL,
    "documentId" UUID NOT NULL,
    "attachedById" UUID NOT NULL,
    "attachedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesOrderAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SalesOrderAttachment_documentId_key" ON "SalesOrderAttachment"("documentId");

-- CreateIndex
CREATE INDEX "SalesOrderAttachment_orderNo_attachedAt_idx" ON "SalesOrderAttachment"("orderNo", "attachedAt");
