import { z } from "zod";

/** The exit codes of the script, said in its usage line. */
export const EXIT = {
  done: 0,
  usage: 2,
  refused: 3,
  failed: 4,
  leftOver: 5,
} as const;

export const USAGE =
  "Usage: node dist/database/demo-reset/demo-reset.js check|run --backup <db-YYYY-MM-DD.dump>\n" +
  "Exit codes: 0 done, or nothing speaks against it, 2 usage error, 3 refused, 4 could not run and changed nothing, 5 reset, with something left over.";

/** The names that infra/deploy/backup.sh gives: one a day, and one with the time when the day has one already. */
const backupSchema = z
  .string()
  .regex(/^db-\d{4}-\d{2}-\d{2}(?:T\d{6})?\.dump$/);

const argsSchema = z.tuple([
  z.enum(["check", "run"]),
  z.literal("--backup"),
  backupSchema,
]);

export type ParsedArgs =
  | {
      readonly ok: true;
      readonly mode: "check" | "run";
      readonly backup: string;
    }
  | { readonly ok: false };

/**
 * Reads the script's arguments. The copy that was just made is named, because
 * nothing is emptied that was not saved first.
 */
export function parseDemoResetArgs(argv: readonly string[]): ParsedArgs {
  const parsed = argsSchema.safeParse(argv);
  if (!parsed.success) return { ok: false };
  const [mode, , backup] = parsed.data;
  return { ok: true, mode, backup };
}
