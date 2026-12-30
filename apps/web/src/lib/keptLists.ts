/**
 * Lists that a module keeps for a while beside the live queries, such as the
 * names an order form looks a mistyped customer up in. Each one registers how
 * its copy is forgotten, so that a change of role empties them all without
 * loading any of them: this file is in the first bundle, and they are not.
 */
const forgetters: (() => void)[] = [];

/** Registers a function that forgets one kept copy. */
export function onForgetKeptLists(forget: () => void): void {
  forgetters.push(forget);
}

/**
 * Forgets every kept list. A copy outlives a reset of the query client, so a
 * change of role, which resets the client, calls this too, and the next search
 * asks the server as the new role.
 */
export function forgetKeptLists(): void {
  for (const forget of forgetters) forget();
}
