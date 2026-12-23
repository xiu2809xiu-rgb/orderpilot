import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { AccountNoticeModule } from "../modules/governance/account-notice.module.js";
import { RolePermissionRepository } from "../auth/role-permission.repository.js";
import { SessionsModule } from "../sessions/sessions.module.js";
import { TwoStepStoreModule } from "../two-step/two-step-store.module.js";
import { UserRepository } from "./user.repository.js";
import { UsersController } from "./users.controller.js";
import { UsersService } from "./users.service.js";

@Module({
  imports: [
    AuditModule,
    SessionsModule,
    TwoStepStoreModule,
    AccountNoticeModule,
  ],
  controllers: [UsersController],
  // AuthModule imports this module, so it cannot be imported back here. The
  // repository is stateless and reads the live matrix, as in GovernanceModule.
  providers: [UserRepository, UsersService, RolePermissionRepository],
  exports: [UserRepository],
})
export class UsersModule {}
