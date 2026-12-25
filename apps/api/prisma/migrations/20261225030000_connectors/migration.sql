-- P-20 step 3a: what the connectors page remembers about each connector. It
-- mirrors the environment and holds no address, key, token or company name.

-- CreateTable
CREATE TABLE "Connector" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "mock" BOOLEAN NOT NULL,
    "lastStatus" TEXT,
    "lastDetail" TEXT,
    "lastCheckedAt" TIMESTAMPTZ(3),
    "lastAnsweredAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Connector_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Connector_key_key" ON "Connector"("key");
