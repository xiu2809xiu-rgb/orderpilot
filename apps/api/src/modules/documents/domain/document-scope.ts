/** The signed-in person behind a request, as far as scope goes. */
export interface ScopeActor {
  readonly userId: string;
  /** True for the one-click demo sign-in: every visitor of a role is one account. */
  readonly demo: boolean;
  /** The sign-in's family (AuthContext.sessionId). */
  readonly sessionId: string;
}

/** How the scope of every password sign-in begins. */
export const STAFF_SCOPE = "user:";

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
  return actor.demo
    ? `family:${actor.sessionId}`
    : `${STAFF_SCOPE}${actor.userId}`;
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

/**
 * True when the document may go into an audit pack of the caller's (ADR 0131).
 * Whoever builds one stands for the company, so a password sign-in packs what
 * any colleague uploaded. A demo sign-in is a visitor: it packs only its own,
 * and its own goes into nobody else's.
 */
export function isInPackScope(
  document: { readonly dedupeScope: string },
  actor: ScopeActor,
): boolean {
  return actor.demo
    ? isInScope(document, actor)
    : document.dedupeScope.startsWith(STAFF_SCOPE);
}
