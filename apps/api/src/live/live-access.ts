import { Inject, Injectable } from "@nestjs/common";
import { LIVE_LISTS, LIVE_LIST_NAMES, type LiveList } from "@orderpilot/shared";
import type { AuthContext, AuthUser } from "../auth/auth-context.js";
import { PermissionPolicy } from "../auth/permission-policy.js";
import { versionedBasePath } from "../common/api-paths.js";
import { RefreshTokenRepository } from "../sessions/refresh-token.repository.js";
import { UserRepository } from "../users/user.repository.js";

/** Who may be told of what. The answers are the policy's and the stored sign-ins', never a rule of its own. */
@Injectable()
export class LiveAccess {
  constructor(
    @Inject(PermissionPolicy) private readonly policy: PermissionPolicy,
    @Inject(RefreshTokenRepository)
    private readonly tokens: RefreshTokenRepository,
    @Inject(UserRepository) private readonly users: UserRepository,
  ) {}

  /** The lists a person may read: for each one the question its own route asks. */
  async listsFor(user: AuthUser): Promise<ReadonlySet<LiveList>> {
    const answers = await Promise.all(
      LIVE_LIST_NAMES.map(async (list) => {
        const permission = LIVE_LISTS[list];
        if (permission === null) return true;
        const { allowed } = await this.policy.decide({
          user,
          permission,
          method: "GET",
          path: `${versionedBasePath()}/${list}`,
          params: {},
        });
        return allowed;
      }),
    );
    return new Set(LIVE_LIST_NAMES.filter((_list, index) => answers[index]));
  }

  /**
   * Those whose sign-in still holds: nobody has signed it out or revoked it,
   * the account is open, and its role is still the one the sign-in was read
   * with. The auth guard asks the same of every request.
   */
  async stillSignedIn(
    people: readonly AuthContext[],
  ): Promise<ReadonlySet<AuthContext>> {
    const [sessions, roles] = await Promise.all([
      this.tokens.liveAmong(people.map(({ sessionId }) => sessionId)),
      this.users.rolesOfOpenAccounts(people.map(({ user }) => user.id)),
    ]);
    return new Set(
      people.filter(
        ({ sessionId, user }) =>
          sessions.has(sessionId) && roles.get(user.id) === user.role,
      ),
    );
  }
}
