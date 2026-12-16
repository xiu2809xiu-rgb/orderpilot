-- CreateEnum
CREATE TYPE "DocumentFieldReview" AS ENUM ('PENDING', 'CONFIRMED', 'CORRECTED');

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "confirmedAt" TIMESTAMPTZ(3),
ADD COLUMN     "confirmedById" UUID;

-- AlterTable
ALTER TABLE "DocumentExtraction" ADD COLUMN     "droppedLines" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

-- AlterTable
ALTER TABLE "DocumentField" ADD COLUMN     "fieldVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "finalValue" TEXT,
ADD COLUMN     "reviewStatus" "DocumentFieldReview" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "reviewedAt" TIMESTAMPTZ(3),
ADD COLUMN     "reviewedById" UUID;
