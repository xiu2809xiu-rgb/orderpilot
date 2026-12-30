-- P-20 step 3b: a second person's approval of one write to another system,
-- bound to the exact command by its hash and spent once.

-- CreateTable
CREATE TABLE "ConnectorWriteApproval" (
    "id" UUID NOT NULL,
    "connectorKey" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "previewHash" TEXT NOT NULL,
    "command" JSONB NOT NULL,
    "requestedByUserId" UUID NOT NULL,
    "requestedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "decision" TEXT NOT NULL DEFAULT 'pending',
    "decidedByUserId" UUID,
    "decidedAt" TIMESTAMPTZ(3),
    "consumedAt" TIMESTAMPTZ(3),
    "outcome" TEXT,
    "reference" TEXT,
    "traceId" TEXT NOT NULL,

    CONSTRAINT "ConnectorWriteApproval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ConnectorWriteApproval_requestedByUserId_idx" ON "ConnectorWriteApproval"("requestedByUserId");

-- CreateIndex
CREATE INDEX "ConnectorWriteApproval_decision_expiresAt_idx" ON "ConnectorWriteApproval"("decision", "expiresAt");
