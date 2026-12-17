-- Each kind of file has its own size limit now (ADR 0082), set in configuration
-- up to 100 MiB, and a PNG or a CSV can be well under 100 bytes. The database
-- keeps only the outer bounds: the rules of each kind are the upload's.
ALTER TABLE "Document" DROP CONSTRAINT "Document_size_in_range";
ALTER TABLE "Document"
  ADD CONSTRAINT "Document_size_in_range"
    CHECK ("byteSize" BETWEEN 1 AND 104857600);
