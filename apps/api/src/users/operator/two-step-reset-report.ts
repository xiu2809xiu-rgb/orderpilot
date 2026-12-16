import type { OperatorResetResult } from "./two-step-reset.service.js";

/**
 * The lines the script prints. They hold the email, what was found and the
 * number of sessions, and nothing else: no secret, setup key, code or hash.
 */
export function reportLines(result: OperatorResetResult): string[] {
  if (result.outcome === "unknown-email") {
    return [`No account has the email ${result.email}. Nothing was changed.`];
  }
  const { email, found, sessionsEnded } = result;
  if (found === "none") {
    return [`${email}: two-step is not set up. Nothing was changed.`];
  }
  if (found === "pending") {
    return [
      `${email}: a pending two-step setup was removed. No session was ended.`,
      "One audit event was written.",
    ];
  }
  return [
    `${email}: two-step was on and is now cleared.`,
    `Sessions ended: ${String(sessionsEnded)}.`,
    "One audit event was written.",
  ];
}
