/** The signed-in person behind a request, as far as scope goes. */
export interface ScopeActor {
  readonly userId: string;
  /** True for the one-click demo sign-in: every visitor of a role is one account. */
  readonly demo: boolean;
  /** The sign-in's family (AuthContext.sessionId). */
  readonly sessionId: string;
}

/**
 * Whose documents a person's own are: their own account's, or, in a demo
 * session, only the ones of that sign-in. A demo account is shared by every
 * visitor of the role, so the account alone would show one visitor another's
 * file (the same reason a profile picture is scoped by `sessionFamilyId`).
 *
 * One string serves three rules: the duplicate check, the upload limits and
 * who may read a document. The two kinds cannot be equal, so a password
 * sign-in and a demo sign-in of one account never share a scope.
 */
export function dedupeScopeOf(actor: ScopeActor): string {
  return actor.demo ? `family:${actor.sessionId}` : `user:${actor.userId}`;
}

/** The sign-in family a row keeps, for a demo session only. */
export function sessionFamilyOf(actor: ScopeActor): string | null {
  return actor.demo ? actor.sessionId : null;
}

/** True when the document is in the caller's own scope: anyone else gets the answer of an unknown id. */
export function isInScope(
  document: { readonly dedupeScope: string },
  actor: ScopeActor,
): boolean {
  return document.dedupeScope === dedupeScopeOf(actor);
}
