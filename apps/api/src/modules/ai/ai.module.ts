import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { PermissionPolicy } from "../../auth/permission-policy.js";
import { RolePermissionRepository } from "../../auth/role-permission.repository.js";
import { AppConfig } from "../../config/app-config.js";
import { GovernancePermissionPolicy } from "../governance/governance-permission-policy.js";
import { GovernanceModule } from "../governance/governance.module.js";
import {
  AiDestinationPolicy,
  GovernanceAiDestinationPolicy,
} from "./ai-destination.policy.js";
import { AiDailyUsageReader } from "./ai-daily-usage.reader.js";
import { AiProbeService } from "./ai-probe.service.js";
import { AiRefusalAuditor } from "./ai-refusal.auditor.js";
import { AiStatusService } from "./ai-status.service.js";
import { AiToolPermissionAsker } from "./ai-tool-permission.asker.js";
import { AiController } from "./ai.controller.js";
import { AiUsageTodayService } from "./ai-usage-today.service.js";
import { AiUsageRecordRepository } from "./ai-usage-record.repository.js";
import { AiUsageTracker } from "./ai-usage.tracker.js";
import { AiPricing } from "./domain/ai-pricing.js";
import { systemRuntime } from "./domain/ai-runtime.js";
import { LlmProvider } from "./domain/llm-provider.js";
import { PromptGuard } from "./domain/prompt-guard.js";
import {
  AI_GATEWAY_LIMITS,
  AI_RUNTIME,
  LlmGateway,
  type AiGatewayLimits,
} from "./llm-gateway.js";
import {
  MockScriptRegistry,
  createProductionMockScripts,
} from "./providers/mock-scripts.js";
import { LlmProviderFactory } from "./providers/provider-factory.js";

/**
 * Area 1: the AI gateway (P-17). It exports LlmGateway, the one way to a
 * model, and the mock's script registry, so that a feature registers its mock
 * script at start-up. The provider, the tracker and the policy adapters are
 * not exported: nothing a feature could use to reach a provider around the
 * gateway leaves this module. AiStatusService is exported because it only
 * reads: it copies the provider's name, model and mock flag, so a feature can
 * say which one answered, and it holds no key and no address.
 * AiRefusalAuditor is exported so that a tool which refuses part of what it
 * was asked leaves the same audit row as a refused tool call.
 *
 * It is a plain module, not a dynamic one. The tool check asks the permission
 * policy, but importing AuthModule.register(config) here would make Nest build
 * a second AuthModule (it tells dynamic modules apart by object reference),
 * with its own copy of the sign-in controllers. So, like GovernanceModule and
 * WorkflowsModule, this module keeps its own stateless RolePermissionRepository
 * and binds the same policy class, GovernancePermissionPolicy, under the same
 * token: it reads the live matrix, so the guard and a tool ask the same rules.
 * AppConfig is global, so the factories inject it directly.
 */
@Module({
  imports: [AuditModule, GovernanceModule],
  controllers: [AiController],
  providers: [
    // Stateless, so a second instance beside AuthModule's is harmless.
    RolePermissionRepository,
    { provide: PermissionPolicy, useClass: GovernancePermissionPolicy },
    // The production script registry. A later feature's module injects it
    // and registers its own script when it starts.
    {
      provide: MockScriptRegistry,
      useFactory: createProductionMockScripts,
    },
    {
      provide: LlmProvider,
      useFactory: (settings: AppConfig, scripts: MockScriptRegistry) =>
        new LlmProviderFactory().create(settings.ai, scripts),
      inject: [AppConfig, MockScriptRegistry],
    },
    {
      provide: AiPricing,
      useFactory: (settings: AppConfig) =>
        new AiPricing(
          {
            inputUsdPerMtok: settings.ai.priceInputUsdPerMtok,
            outputUsdPerMtok: settings.ai.priceOutputUsdPerMtok,
          },
          settings.ai.visionPrices,
        ),
      inject: [AppConfig],
    },
    {
      provide: AI_GATEWAY_LIMITS,
      useFactory: (settings: AppConfig): AiGatewayLimits => ({
        maxAttempts: settings.ai.maxAttempts,
        maxToolSteps: settings.ai.maxToolSteps,
        maxImagesPerRequest: settings.ai.maxImagesPerRequest,
        maxOutputTokens: settings.ai.maxOutputTokens,
        dailyCallLimit: settings.ai.dailyCallLimit,
        dailyCostLimitUsd: settings.ai.dailyCostLimitUsd,
        timeoutMs: settings.ai.timeoutMs,
      }),
      inject: [AppConfig],
    },
    { provide: AI_RUNTIME, useValue: systemRuntime },
    { provide: PromptGuard, useFactory: () => new PromptGuard() },
    {
      provide: AiDestinationPolicy,
      useClass: GovernanceAiDestinationPolicy,
    },
    AiToolPermissionAsker,
    AiRefusalAuditor,
    AiUsageRecordRepository,
    AiDailyUsageReader,
    AiUsageTracker,
    LlmGateway,
    AiStatusService,
    AiUsageTodayService,
    AiProbeService,
  ],
  exports: [
    LlmGateway,
    MockScriptRegistry,
    AiStatusService,
    // Only asks whether a role holds a permission: Spark offers a tool to a role that does.
    AiToolPermissionAsker,
    // Only writes the trail of a refusal: a tool that refuses a place audits it as the loop does (ADR 0108).
    AiRefusalAuditor,
  ],
})
export class AiModule {}
