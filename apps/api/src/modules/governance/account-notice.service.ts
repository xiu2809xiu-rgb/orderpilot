import { Inject, Injectable } from "@nestjs/common";
import { AuditService } from "../../audit/audit.service.js";
import type { AuthContext } from "../../auth/auth-context.js";
import { NotFoundError } from "../../common/domain-error.js";
import { Database } from "../../database/database.js";
import { AccountNoticeRepository } from "./account-notice.repository.js";
import type { RequestInfo } from "./authorisation.service.js";

/**
 * The person's side of a notice about their own account (#390). Only they can
 * mark it seen. Anyone else's id, that of the administrator who wrote it
 * included, is answered as an unknown notice, so a reset cannot be hidden from
 * the person it was done to.
 */
@Injectable()
export class AccountNoticeService {
  constructor(
    @Inject(AccountNoticeRepository)
    private readonly notices: AccountNoticeRepository,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Database) private readonly database: Database,
  ) {}

  /**
   * Marks the person's reset notice seen, with any older one, and records it
   * once: a second mark changes nothing and writes nothing.
   */
  markTwoStepResetSeen(
    id: string,
    auth: AuthContext,
    info: RequestInfo,
  ): Promise<void> {
    return this.database.transaction(async () => {
      const notice = await this.notices.twoStepResetOf(id, auth.user.id);
      if (!notice) throw new NotFoundError("Notice");
      const seen = await this.notices.markTwoStepResetsSeen(
        auth.user.id,
        notice.createdAt,
        new Date(),
      );
      if (seen === 0) return;
      await this.audit.record({
        actor: { kind: "user", userId: auth.user.id, role: auth.user.role },
        action: "user.two-step-reset.notice-seen",
        entityType: "User",
        entityId: auth.user.id,
        summary: "A notice of a two-step reset was marked seen",
        changes: { noticeId: id, noticesSeen: seen },
        ip: info.ip,
        traceId: info.traceId,
      });
    });
  }
}
