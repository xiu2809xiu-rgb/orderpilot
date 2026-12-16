-- The rules of a person's decisions (P-18, step 6), held by the database as the
-- other rules of these tables are. They sit in a migration of their own because
-- the one before it was already applied to a shared development database when
-- they were written, and an applied migration is never edited.

-- A field is undecided with nobody and no time on it, or decided with all
-- three: a decision never rests half-written. The version never goes below 1.
ALTER TABLE "DocumentField"
  ADD CONSTRAINT "DocumentField_review_is_whole"
    CHECK (
      ("reviewStatus" = 'PENDING'
        AND "finalValue" IS NULL
        AND "reviewedById" IS NULL
        AND "reviewedAt" IS NULL)
      OR ("reviewStatus" <> 'PENDING'
        AND "finalValue" IS NOT NULL
        AND "reviewedById" IS NOT NULL
        AND "reviewedAt" IS NOT NULL)
    ),
  ADD CONSTRAINT "DocumentField_version_from_one"
    CHECK ("fieldVersion" >= 1);

-- A document is CONFIRMED exactly when it says who confirmed it and when.
-- Reopening clears both with the status.
ALTER TABLE "Document"
  ADD CONSTRAINT "Document_confirmed_with_who_and_when"
    CHECK (
      ("status" = 'CONFIRMED') = ("confirmedAt" IS NOT NULL)
      AND ("confirmedAt" IS NULL) = ("confirmedById" IS NULL)
    );
