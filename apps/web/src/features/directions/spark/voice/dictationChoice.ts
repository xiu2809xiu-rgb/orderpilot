/** Where a person chose to have their voice turned into text. "Not now" is not kept: it decides nothing. */
export type KeptChoice = "device" | "service";

// The person's id is in the key, so on a shared computer one person's choice is never another's.
// Nothing clears it at sign-out: the app has no one place that clears preferences (only drafts go),
// and a choice about where one's own voice is heard is safe to keep for that person.
const keyOf = (userId: string) => `op.spark.dictation.${userId}`;

export function readChoice(userId: string | undefined): KeptChoice | null {
  if (userId === undefined) return null;
  try {
    const stored = window.localStorage.getItem(keyOf(userId));
    return stored === "device" || stored === "service" ? stored : null;
  } catch {
    return null;
  }
}

export function keepChoice(userId: string | undefined, choice: KeptChoice) {
  if (userId === undefined) return;
  try {
    window.localStorage.setItem(keyOf(userId), choice);
  } catch {
    // Blocked storage: the notice is shown again next time, which is safe.
  }
}

export function forgetChoice(userId: string | undefined) {
  if (userId === undefined) return;
  try {
    window.localStorage.removeItem(keyOf(userId));
  } catch {
    // Nothing kept to forget.
  }
}
