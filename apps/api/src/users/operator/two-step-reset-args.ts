import { z } from "zod";

/** The exit codes of the script, said in its usage line. */
export const EXIT = {
  done: 0,
  unknownEmail: 1,
  usage: 2,
  failed: 3,
} as const;

export const USAGE =
  "Usage: pnpm --filter @orderpilot/api two-step:reset -- <email>\n" +
  "Exit codes: 0 done or nothing to do, 1 no account has that email, 2 usage error, 3 could not run.";

const emailSchema = z.email();

export type ParsedArgs =
  | { readonly ok: true; readonly email: string }
  | { readonly ok: false; readonly message: string };

/**
 * Reads the script's arguments. Argv is a boundary, so the email is parsed
 * with a schema. A leading "--" is dropped because pnpm may pass it on.
 */
export function parseResetArgs(argv: readonly string[]): ParsedArgs {
  const args = argv[0] === "--" ? argv.slice(1) : argv;
  if (args.length === 0) {
    return { ok: false, message: "The email of the account is missing." };
  }
  if (args.length > 1) {
    return { ok: false, message: "Give exactly one email." };
  }
  const parsed = emailSchema.safeParse(args[0]?.trim());
  if (!parsed.success) {
    return { ok: false, message: "That is not an email address." };
  }
  return { ok: true, email: parsed.data };
}
