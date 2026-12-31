/**
 * True for what a person did with a pointer or a key, false for what a script
 * sent. A module of its own, because a test cannot make a trusted event.
 */
export function byAPerson(event: { readonly isTrusted: boolean }): boolean {
  return event.isTrusted;
}
