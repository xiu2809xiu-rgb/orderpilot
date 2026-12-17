-- An upload a person deleted, or retention removed (ADR 0090). The value is in
-- a migration of its own: a new enum value cannot be used in the transaction
-- that adds it, and the columns and checks of the next file name it.
ALTER TYPE "DocumentStatus" ADD VALUE 'DELETED';
