-- ADR 0108: the places a Spark answer offers to open. A stored message offers none.

-- AlterTable
ALTER TABLE "SparkMessage" ADD COLUMN     "opens" JSONB NOT NULL DEFAULT '[]';
