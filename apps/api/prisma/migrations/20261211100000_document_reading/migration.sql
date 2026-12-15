-- READ rests between READING and CLASSIFYING. It is not one of the unfinished
-- statuses of the partial unique index, so a file sent again after it is read
-- makes a new document. The value is added alone in this migration and used
-- only by later statements and by the application.
ALTER TYPE "DocumentStatus" ADD VALUE 'READ' AFTER 'READING';

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "charCount" INTEGER,
ADD COLUMN     "hiddenCount" INTEGER,
ADD COLUMN     "objectDeletedAt" TIMESTAMPTZ(3),
ADD COLUMN     "pageCount" INTEGER,
ADD COLUMN     "readFinishedAt" TIMESTAMPTZ(3),
ADD COLUMN     "readStartedAt" TIMESTAMPTZ(3),
ADD COLUMN     "reasonCode" TEXT,
ADD COLUMN     "retryCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "runNo" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "segmentCount" INTEGER;

-- CreateTable
CREATE TABLE "DocumentPage" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "pageNo" INTEGER NOT NULL,
    "widthPt" DOUBLE PRECISION NOT NULL,
    "heightPt" DOUBLE PRECISION NOT NULL,
    "rotation" INTEGER NOT NULL DEFAULT 0,
    "charCount" INTEGER NOT NULL,
    "segments" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentPage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocumentPage_documentId_pageNo_key" ON "DocumentPage"("documentId", "pageNo");

-- AddForeignKey
ALTER TABLE "DocumentPage" ADD CONSTRAINT "DocumentPage_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The database refuses what the rules refuse.
ALTER TABLE "Document"
  ADD CONSTRAINT "Document_run_is_positive"
    CHECK ("runNo" >= 1),
  ADD CONSTRAINT "Document_retries_in_range"
    CHECK ("retryCount" BETWEEN 0 AND 3);
