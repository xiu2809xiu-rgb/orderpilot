-- P-92 step 1 (ADR 0105): the filing record of a document, a read model that the cabinet
-- searches. The field rows stay the truth; one writer rebuilds this row in the transaction of
-- every change to a fact it holds. Prisma declares the tables and every index below, the
-- trigram ones included, so a later migrate dev drops nothing.

-- CreateTable
CREATE TABLE "DocumentFiling" (
    "documentId" UUID NOT NULL,
    "docType" TEXT,
    "typeDecided" BOOLEAN NOT NULL DEFAULT false,
    "customerNo" TEXT,
    "companyName" TEXT,
    "poNo" TEXT,
    "poKey" TEXT,
    "documentNo" TEXT,
    "documentNoKey" TEXT,
    "documentDate" DATE,
    "amount" DECIMAL(18,2),
    "currency" VARCHAR(3),
    "valuesConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "storedById" UUID NOT NULL,
    "dedupeScope" TEXT NOT NULL,
    "orderNo" TEXT,
    "orderLinkKind" TEXT,
    "vendorPoNo" TEXT,
    "searchText" TEXT NOT NULL,
    "filedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentFiling_pkey" PRIMARY KEY ("documentId")
);

-- CreateTable
CREATE TABLE "DocumentFilingPart" (
    "documentId" UUID NOT NULL,
    "partNo" TEXT NOT NULL,
    "partKey" TEXT NOT NULL,

    CONSTRAINT "DocumentFilingPart_pkey" PRIMARY KEY ("documentId","partKey")
);

-- CreateIndex
CREATE INDEX "DocumentFiling_dedupeScope_documentDate_idx" ON "DocumentFiling"("dedupeScope", "documentDate");

-- CreateIndex
CREATE INDEX "DocumentFiling_storedById_documentDate_idx" ON "DocumentFiling"("storedById", "documentDate");

-- CreateIndex
CREATE INDEX "DocumentFiling_dedupeScope_docType_idx" ON "DocumentFiling"("dedupeScope", "docType");

-- CreateIndex
CREATE INDEX "DocumentFiling_dedupeScope_customerNo_idx" ON "DocumentFiling"("dedupeScope", "customerNo");

-- CreateIndex
CREATE INDEX "DocumentFiling_orderNo_idx" ON "DocumentFiling"("orderNo");

-- CreateIndex
CREATE INDEX "DocumentFiling_searchText_trgm_idx" ON "DocumentFiling" USING GIN ("searchText" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "DocumentFiling_poKey_trgm_idx" ON "DocumentFiling" USING GIN ("poKey" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "DocumentFiling_documentNoKey_trgm_idx" ON "DocumentFiling" USING GIN ("documentNoKey" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "DocumentFilingPart_partKey_trgm_idx" ON "DocumentFilingPart" USING GIN ("partKey" gin_trgm_ops);

-- AddForeignKey
ALTER TABLE "DocumentFiling" ADD CONSTRAINT "DocumentFiling_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentFilingPart" ADD CONSTRAINT "DocumentFilingPart_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "DocumentFiling"("documentId") ON DELETE CASCADE ON UPDATE CASCADE;


-- A filing says what the code says, and the database holds the shape: a key has no LIKE
-- wildcard and no space, a link kind comes with its order, the search text is short.
ALTER TABLE "DocumentFiling"
    ADD CONSTRAINT "DocumentFiling_orderLinkKind_check"
    CHECK (
        ("orderNo" IS NULL AND "orderLinkKind" IS NULL)
        OR ("orderNo" IS NOT NULL AND "orderLinkKind" IN ('MADE_FROM', 'ATTACHED'))
    ),
    ADD CONSTRAINT "DocumentFiling_keys_check"
    CHECK (
        ("poKey" IS NULL OR "poKey" !~ '[_% ]')
        AND ("documentNoKey" IS NULL OR "documentNoKey" !~ '[_% ]')
    ),
    ADD CONSTRAINT "DocumentFiling_searchText_check"
    CHECK (char_length("searchText") <= 600),
    ADD CONSTRAINT "DocumentFiling_docType_check"
    CHECK (
        "docType" IS NULL OR "docType" IN (
            'CUSTOMER_PO', 'PROFORMA_INVOICE', 'SALES_INVOICE', 'PACKING_LIST',
            'AWB', 'BILL_OF_LADING', 'OTHER'
        )
    );

ALTER TABLE "DocumentFilingPart"
    ADD CONSTRAINT "DocumentFilingPart_partKey_check"
    CHECK ("partKey" <> '' AND "partKey" !~ '[_% ]');

-- Backfill: one row for every live document, with the columns plain SQL can fill. The values
-- read from the fields need the parsers, and SQL must not hold a second copy of them, so
-- `pnpm documents:refile` fills those (the migration leaves them empty). A deleted upload
-- keeps its tombstone and no filing: the status test mirrors isLive in document-erasure.ts.
INSERT INTO "DocumentFiling" (
    "documentId", "docType", "typeDecided", "storedById", "dedupeScope",
    "orderNo", "orderLinkKind", "searchText"
)
SELECT
    d."id",
    COALESCE(c."decidedType", c."type", e."readAs"),
    c."decidedType" IS NOT NULL,
    d."uploadedById",
    d."dedupeScope",
    COALESCE(d."orderNo", a."orderNo"),
    CASE
        WHEN d."orderNo" IS NOT NULL THEN 'MADE_FROM'
        WHEN a."orderNo" IS NOT NULL THEN 'ATTACHED'
    END,
    left(lower(btrim(d."fileName")), 600)
FROM "Document" AS d
LEFT JOIN "DocumentClassification" AS c ON c."documentId" = d."id"
LEFT JOIN "DocumentExtraction" AS e ON e."documentId" = d."id"
LEFT JOIN "SalesOrderAttachment" AS a ON a."documentId" = d."id"
WHERE d."status" <> 'DELETED';
