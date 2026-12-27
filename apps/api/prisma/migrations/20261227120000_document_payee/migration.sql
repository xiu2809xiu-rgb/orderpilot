-- #633 (ADR 0113): who a proforma invoice asks to be paid, as a person decided it. The bank
-- details in "sealed" are keyed fingerprints and last-four masks (ADR 0050), never a number.

-- CreateTable
CREATE TABLE "DocumentPayee" (
    "documentId" UUID NOT NULL,
    "issuer" TEXT NOT NULL,
    "vendorNo" TEXT,
    "vendorName" TEXT,
    "ways" JSONB,
    "sealed" JSONB,
    "decidedById" UUID NOT NULL,
    "decidedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DocumentPayee_pkey" PRIMARY KEY ("documentId")
);

-- AddForeignKey
ALTER TABLE "DocumentPayee" ADD CONSTRAINT "DocumentPayee_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A vendor's paper names its vendor and keeps its details, and our own keeps neither.
ALTER TABLE "DocumentPayee"
    ADD CONSTRAINT "DocumentPayee_issuer_check"
    CHECK (
        (
            "issuer" = 'OWN'
            AND "vendorNo" IS NULL AND "vendorName" IS NULL
            AND "ways" IS NULL AND "sealed" IS NULL
        )
        OR (
            "issuer" = 'VENDOR'
            AND "vendorNo" IS NOT NULL AND "vendorName" IS NOT NULL
            AND "ways" IS NOT NULL AND "sealed" IS NOT NULL
        )
    );
