import { Module } from "@nestjs/common";
import { PermissionPolicy } from "../auth/permission-policy.js";
import { RolePermissionRepository } from "../auth/role-permission.repository.js";
import { Clock, SystemClock } from "../common/clock.js";
import { GovernancePermissionPolicy } from "../modules/governance/governance-permission-policy.js";
import { MonitoringModule } from "../modules/monitoring/monitoring.module.js";
import { SessionsModule } from "../sessions/sessions.module.js";
import { UsersModule } from "../users/users.module.js";
import { LiveAccess } from "./live-access.js";
import { LiveChannel } from "./live-channel.js";
import { LiveStreams } from "./live-streams.js";
import { LiveController } from "./live.controller.js";

/**
 * Live updates (P-15 step 2, ADR 0111): an open page is told which lists have
 * changed. A module has nothing to do for it: `Database` says which tables a
 * stored change wrote. How a new table joins in is in
 * docs/architecture/domain-events.md.
 */
@Module({
  imports: [SessionsModule, UsersModule, MonitoringModule],
  controllers: [LiveController],
  providers: [
    { provide: Clock, useClass: SystemClock },
    // AuthModule cannot be imported here, and both are stateless: see ProfilePicturesModule.
    RolePermissionRepository,
    { provide: PermissionPolicy, useClass: GovernancePermissionPolicy },
    LiveAccess,
    LiveChannel,
    LiveStreams,
  ],
})
export class LiveModule {}
