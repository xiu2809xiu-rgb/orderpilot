-- #390: a notice to one person about their own account. The first kind is a
-- reset of their two-step verification. It keeps the role that did it, never
-- the person (the audit trail has who), and when the person marked it seen.

-- CreateTable
CREATE TABLE "AccountNotice" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "byRole" "Role" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenAt" TIMESTAMPTZ(3),

    CONSTRAINT "AccountNotice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AccountNotice_userId_kind_createdAt_idx" ON "AccountNotice"("userId", "kind", "createdAt");
