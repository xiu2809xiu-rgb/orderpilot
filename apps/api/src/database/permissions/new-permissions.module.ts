import { Module, type DynamicModule } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { RolePermissionRepository } from "../../auth/role-permission.repository.js";
import type { AppConfig } from "../../config/app-config.js";
import { ConfigModule } from "../../config/config.module.js";
import { HealthModule } from "../../health/health.module.js";
import { RevokedPermissionRepository } from "../../modules/governance/revoked-permission.repository.js";
import { DatabaseModule } from "../database.module.js";
import { MatrixLockRepository } from "./matrix-lock.repository.js";

/**
 * Only what giving a role its new permissions needs. As in `MarkersModule`
 * there is no Redis, no storage and no queue, so that a release cannot fail on
 * a service that the step never uses.
 */
@Module({})
export class NewPermissionsModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: NewPermissionsModule,
      imports: [
        ConfigModule.forRoot(config, "script"),
        HealthModule,
        DatabaseModule,
        AuditModule,
      ],
      providers: [
        MatrixLockRepository,
        RolePermissionRepository,
        RevokedPermissionRepository,
      ],
    };
  }
}
