import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { AccountNoticeRepository } from "./account-notice.repository.js";
import { AccountNoticeService } from "./account-notice.service.js";

/**
 * Notices to one person about their own account (#390). A leaf module, as
 * TwoStepStoreModule is: it imports nothing from users or auth, so both can
 * use it without a cycle. GovernanceModule imports UsersModule, so it could
 * not be the one that offers this.
 */
@Module({
  imports: [AuditModule],
  providers: [AccountNoticeRepository, AccountNoticeService],
  exports: [AccountNoticeRepository, AccountNoticeService],
})
export class AccountNoticeModule {}
