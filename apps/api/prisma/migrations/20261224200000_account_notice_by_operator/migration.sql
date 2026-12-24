-- #649: the operator script `two-step:reset` tells the person too, and it has
-- no role. A notice now names the role that did it (an administrator's reset)
-- or says an operator did it, never both and never neither. The existing rows
-- all have a role, so the new flag starts false for them.

-- AlterTable
ALTER TABLE "AccountNotice" ADD COLUMN "byOperator" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "byRole" DROP NOT NULL;

-- Prisma cannot express a CHECK, and leaves it alone.
ALTER TABLE "AccountNotice" ADD CONSTRAINT "AccountNotice_one_actor_check"
    CHECK (("byOperator" AND "byRole" IS NULL) OR (NOT "byOperator" AND "byRole" IS NOT NULL));
