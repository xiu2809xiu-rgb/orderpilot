import { Module, type DynamicModule } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AuditModule } from "./audit/audit.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { STRICT_RATE_LIMIT_KEY } from "./auth/decorators.js";
import { AuthGuard } from "./auth/guards/auth.guard.js";
import { CsrfGuard } from "./auth/guards/csrf.guard.js";
import { PermissionsGuard } from "./auth/guards/permissions.guard.js";
import type { AppConfig } from "./config/app-config.js";
import { ConfigModule } from "./config/config.module.js";
import { DatabaseModule } from "./database/database.module.js";
import { HealthModule } from "./health/health.module.js";
import { AiModule } from "./modules/ai/ai.module.js";
import { AnalyticsModule } from "./modules/analytics/analytics.module.js";
import { AuditViewerModule } from "./modules/audit/audit-viewer.module.js";
import { AvailabilityModule } from "./modules/availability/availability.module.js";
import { ChecksModule } from "./modules/checks/checks.module.js";
import { InsightsModule } from "./modules/insights/insights.module.js";
import { GovernanceModule } from "./modules/governance/governance.module.js";
import { MasterDataModule } from "./modules/master-data/master-data.module.js";
import { OrdersModule } from "./modules/orders/orders.module.js";
import { ProfilePicturesModule } from "./modules/profile-pictures/profile-pictures.module.js";
import { DocumentsModule } from "./modules/documents/documents.module.js";
import { MonitoringModule } from "./modules/monitoring/monitoring.module.js";
import { OperationLogModule } from "./modules/operation-log/operation-log.module.js";
import { QueueModule } from "./queue/queue.module.js";
import { RedisModule } from "./redis/redis.module.js";
import { SPARK_QUESTION_RATE_LIMIT_KEY } from "./modules/spark/spark-rate-limit.js";
import { SparkModule } from "./modules/spark/spark.module.js";
import { StorageModule } from "./storage/storage.module.js";
import { WorkflowsModule } from "./modules/workflows/workflows.module.js";
import { SystemModule } from "./system/system.module.js";

@Module({})
export class AppModule {
  /** The configuration is built first (main.ts) and handed in, so nothing here reads process.env. */
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        ThrottlerModule.forRoot({
          throttlers: [
            {
              name: "default",
              ttl: config.rateLimit.windowSeconds * 1000,
              limit: config.rateLimit.maxRequests,
            },
            {
              // Sign-in routes also count against this stricter limit.
              name: "auth",
              ttl: config.rateLimit.windowSeconds * 1000,
              limit: config.auth.rateLimitMaxRequests,
              skipIf: (context) =>
                !Reflect.getMetadata(
                  STRICT_RATE_LIMIT_KEY,
                  context.getHandler(),
                ),
            },
            {
              // Only Spark's question route, which pays a model by the token.
              name: "spark",
              ttl: 60_000,
              limit: config.spark.questionsPerMinute,
              skipIf: (context) =>
                !Reflect.getMetadata(
                  SPARK_QUESTION_RATE_LIMIT_KEY,
                  context.getHandler(),
                ),
            },
          ],
        }),
        HealthModule,
        DatabaseModule,
        RedisModule,
        QueueModule,
        StorageModule,
        AuditModule,
        SystemModule,
        AuthModule.register(config),
        WorkflowsModule,
        MasterDataModule,
        OrdersModule,
        ChecksModule,
        InsightsModule,
        GovernanceModule,
        MonitoringModule,
        AnalyticsModule,
        AuditViewerModule,
        OperationLogModule,
        AvailabilityModule,
        AiModule,
        ProfilePicturesModule,
        SparkModule,
        DocumentsModule,
      ],
      // The order is the rule: throttle, then who are you, then is the
      // request really from our page, then may you. Every route is covered;
      // a route says @Public(), @Authenticated() or @RequirePermission().
      providers: [
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useExisting: AuthGuard },
        { provide: APP_GUARD, useExisting: CsrfGuard },
        { provide: APP_GUARD, useExisting: PermissionsGuard },
      ],
    };
  }
}
