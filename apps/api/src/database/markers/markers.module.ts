import { Module, type DynamicModule } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import type { AppConfig } from "../../config/app-config.js";
import { ConfigModule } from "../../config/config.module.js";
import { HealthModule } from "../../health/health.module.js";
import { DatabaseModule } from "../database.module.js";

/**
 * Only what `MigrationMarkerAuditor` needs: the configuration, the database
 * (which registers its check with the readiness registry, so that module comes
 * too) and the audit module. No Redis, no storage, no queue and no HTTP, so the
 * step cannot fail on a service it never uses.
 */
@Module({})
export class MarkersModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: MarkersModule,
      imports: [
        ConfigModule.forRoot(config, "script"),
        HealthModule,
        DatabaseModule,
        AuditModule,
      ],
    };
  }
}
