-- The vision reader (ADR 0085): a document whose pages are pictures is read by
-- a model in a job of its own, one page at a time. The row stays READING while
-- it runs, so there is no new status; these columns say that the run is a
-- vision run, when it was claimed and when it ended.
CREATE TYPE "DocumentPageReader" AS ENUM ('TEXT_LAYER', 'MODEL');

ALTER TABLE "Document"
  ADD COLUMN "visionQueuedAt" TIMESTAMPTZ(3),
  ADD COLUMN "visionStartedAt" TIMESTAMPTZ(3),
  ADD COLUMN "visionFinishedAt" TIMESTAMPTZ(3),
  ADD COLUMN "visionPages" INTEGER;

-- A page read by a model names the model and the prompt that read it. Old rows
-- take the default and read back as the text layer.
ALTER TABLE "DocumentPage"
  ADD COLUMN "readBy" "DocumentPageReader" NOT NULL DEFAULT 'TEXT_LAYER',
  ADD COLUMN "readModel" TEXT,
  ADD COLUMN "readPromptVersion" TEXT,
  ADD COLUMN "linesLeftOut" INTEGER NOT NULL DEFAULT 0;

-- The database refuses what the rules refuse: a model page names its model and
-- prompt, a text-layer page names neither, and a vision run is queued before
-- it is claimed.
ALTER TABLE "DocumentPage"
  ADD CONSTRAINT "DocumentPage_reader_names_its_model"
    CHECK (
      ("readBy" = 'MODEL' AND "readModel" IS NOT NULL AND "readPromptVersion" IS NOT NULL)
      OR ("readBy" = 'TEXT_LAYER' AND "readModel" IS NULL AND "readPromptVersion" IS NULL)
    ),
  ADD CONSTRAINT "DocumentPage_lines_left_out_not_negative"
    CHECK ("linesLeftOut" >= 0);

ALTER TABLE "Document"
  ADD CONSTRAINT "Document_vision_pages_positive"
    CHECK ("visionPages" IS NULL OR "visionPages" >= 1),
  ADD CONSTRAINT "Document_vision_claimed_after_queued"
    CHECK ("visionStartedAt" IS NULL OR "visionQueuedAt" IS NOT NULL);

-- The sweep looks for READING rows that are vision runs.
CREATE INDEX "Document_status_visionQueuedAt_idx"
  ON "Document"("status", "visionQueuedAt");
