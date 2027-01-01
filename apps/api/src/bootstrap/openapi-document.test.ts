import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { describe, expect, it } from "vitest";
import { AppModule } from "../app.module.js";
import { baseEnv } from "../../test/support/base-env.js";
import { AppConfig } from "../config/app-config.js";
import { buildOpenApiDocument } from "./openapi-document.js";
import { applyRouting } from "./routing.js";
import { nestOptions } from "./nest-options.js";

async function documentOf(demoMode = true) {
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.register(
      AppConfig.fromEnv(baseEnv({ DEMO_MODE: String(demoMode) })),
      "api",
    ),
    nestOptions({ preview: true, logger: false }),
  );
  applyRouting(app);
  const document = buildOpenApiDocument(app, "0.0.0");
  await app.close();
  return document;
}

describe("the OpenAPI document (what orval reads)", () => {
  it("is built with no database, Redis or .env, from the real routes", async () => {
    const document = await documentOf();
    expect(Object.keys(document.paths).sort()).toEqual([
      "/api/v1/ai/probe",
      "/api/v1/ai/status",
      "/api/v1/ai/usage-today",
      "/api/v1/analytics/clickstream",
      "/api/v1/audit-packs/contents",
      "/api/v1/audit/chain",
      "/api/v1/audit/events",
      "/api/v1/audit/events/{id}",
      "/api/v1/audit/filter-options",
      "/api/v1/auth/demo-login",
      "/api/v1/auth/login",
      "/api/v1/auth/logout",
      "/api/v1/auth/me",
      "/api/v1/auth/options",
      "/api/v1/auth/refresh",
      "/api/v1/auth/two-step",
      "/api/v1/auth/two-step/disable",
      "/api/v1/auth/two-step/enable",
      "/api/v1/auth/two-step/recovery-codes",
      "/api/v1/auth/two-step/reset-notice/seen",
      "/api/v1/auth/two-step/setup",
      "/api/v1/auth/two-step/verify",
      "/api/v1/availability",
      "/api/v1/availability/mine",
      "/api/v1/connectors",
      "/api/v1/connectors/{key}/check",
      "/api/v1/documents",
      "/api/v1/documents/filters",
      "/api/v1/documents/{id}",
      "/api/v1/documents/{id}/confirm",
      "/api/v1/documents/{id}/fields",
      "/api/v1/documents/{id}/fields/{fieldId}/review",
      "/api/v1/documents/{id}/lines/{lineIndex}/review",
      "/api/v1/documents/{id}/pages",
      "/api/v1/documents/{id}/payee",
      "/api/v1/documents/{id}/reopen",
      "/api/v1/documents/{id}/retry",
      "/api/v1/documents/{id}/type",
      "/api/v1/drafts",
      "/api/v1/drafts/{id}",
      "/api/v1/drafts/{id}/discard",
      "/api/v1/drafts/{id}/send",
      "/api/v1/exceptions",
      "/api/v1/governance/ai-destinations",
      "/api/v1/governance/ai-destinations/check",
      "/api/v1/governance/bank-holds",
      "/api/v1/governance/bank-holds/{id}",
      "/api/v1/governance/bank-holds/{id}/clear",
      "/api/v1/governance/bank-holds/{id}/verifications",
      "/api/v1/governance/masking/sample",
      "/api/v1/governance/matrix",
      "/api/v1/governance/matrix/copy",
      "/api/v1/governance/matrix/{role}/data-scope",
      "/api/v1/governance/matrix/{role}/permissions/{permission}",
      "/api/v1/governance/notices",
      "/api/v1/governance/notices/{id}/read",
      "/api/v1/insights/kpis",
      "/api/v1/master-data/available-stock",
      "/api/v1/master-data/customers",
      "/api/v1/master-data/customers/{no}",
      "/api/v1/master-data/customers/{no}/last-prices",
      "/api/v1/master-data/filters",
      "/api/v1/master-data/items",
      "/api/v1/master-data/items/{no}",
      "/api/v1/master-data/vendors",
      "/api/v1/master-data/vendors/{no}",
      "/api/v1/monitoring/ai-usage",
      "/api/v1/monitoring/clickstream",
      "/api/v1/monitoring/observability",
      "/api/v1/operation-log/{entityType}/{entityId}",
      "/api/v1/orders",
      "/api/v1/orders/from-document/{documentId}",
      "/api/v1/orders/{orderNo}",
      "/api/v1/orders/{orderNo}/attachments",
      "/api/v1/orders/{orderNo}/matches",
      "/api/v1/orders/{orderNo}/po-versions",
      "/api/v1/orders/{orderNo}/po-versions/diff",
      "/api/v1/orders/{orderNo}/po-versions/preview",
      "/api/v1/orders/{orderNo}/po-versions/{poVersionNo}",
      "/api/v1/orders/{orderNo}/source-document",
      "/api/v1/orders/{orderNo}/submit",
      "/api/v1/orders/{orderNo}/void",
      "/api/v1/profile-pictures",
      "/api/v1/profile-pictures/mine",
      "/api/v1/profile-pictures/{id}/approve",
      "/api/v1/profile-pictures/{id}/reject",
      "/api/v1/profile-pictures/{id}/take-down",
      "/api/v1/profile-pictures/{id}/withdraw",
      "/api/v1/spark/conversations",
      "/api/v1/spark/conversations/{conversationId}",
      "/api/v1/spark/conversations/{conversationId}/messages",
      "/api/v1/spark/dictation",
      "/api/v1/system/checks",
      "/api/v1/system/checks/status",
      "/api/v1/tracker/flow",
      "/api/v1/tracker/orders",
      "/api/v1/tracker/orders/{orderNo}",
      "/api/v1/users",
      "/api/v1/users/{id}",
      "/api/v1/users/{id}/disable",
      "/api/v1/users/{id}/enable",
      "/api/v1/users/{id}/two-step/reset",
      "/api/v1/workflows/document-config",
      "/api/v1/workflows/inboxes/{role}/reminders",
      "/api/v1/workflows/inboxes/{role}/tasks",
      "/api/v1/workflows/open-rules",
      "/api/v1/workflows/orders/{orderNo}/cancel",
      "/api/v1/workflows/orders/{orderNo}/flow",
      "/api/v1/workflows/orders/{orderNo}/payments",
      "/api/v1/workflows/orders/{orderNo}/payments/{paymentId}/undo",
      "/api/v1/workflows/orders/{orderNo}/pi/reissue",
      "/api/v1/workflows/orders/{orderNo}/sales-approval",
      "/api/v1/workflows/orders/{orderNo}/sales-approval/undo",
      "/api/v1/workflows/orders/{orderNo}/stock-check",
      "/api/v1/workflows/orders/{orderNo}/stock-check/undo",
      "/api/v1/workflows/reminders",
      "/api/v1/workflows/reminders/for-me",
      "/api/v1/workflows/sla-settings",
      "/api/v1/workflows/sla-settings/{taskKind}",
      "/api/v1/workflows/sprs/{recordNo}",
      "/api/v1/workflows/sprs/{recordNo}/approve",
      "/api/v1/workflows/sprs/{recordNo}/hand-back",
      "/api/v1/workflows/sprs/{recordNo}/reject",
      "/api/v1/workflows/sprs/{recordNo}/route",
      "/api/v1/workflows/sprs/{recordNo}/undo",
      "/api/v1/workflows/sprs/{recordNo}/withdraw",
      "/api/v1/workflows/tasks",
      "/api/v1/workflows/tasks/handed-to-me",
      "/api/v1/workflows/tasks/{taskId}/complete",
      "/api/v1/workflows/tasks/{taskId}/undo",
      "/health",
      "/health/live",
      "/health/ready",
    ]);
  });

  it("leaves the demo sign-in out when DEMO_MODE is off", async () => {
    const { paths } = await documentOf(false);
    expect(paths["/api/v1/auth/demo-login"]).toBeUndefined();
    expect(paths["/api/v1/auth/login"]).toBeDefined();
  });

  it("describes the sign-in answer with the shared contract schema", async () => {
    const { paths } = await documentOf();
    const login = paths["/api/v1/auth/login"]?.post;
    expect(login?.operationId).toBe("Auth_login");
    expect(JSON.stringify(login?.responses["200"])).toContain('"permissions"');
    expect(JSON.stringify(login?.requestBody)).toContain('"password"');
  });

  it("carries the zod schemas, the query and readable operation ids", async () => {
    const { paths } = await documentOf();
    const checks = paths["/api/v1/system/checks"]?.get;
    expect(checks?.operationId).toBe("System_checks");
    expect(checks?.parameters).toMatchObject([
      { name: "page", in: "query", required: false },
      { name: "pageSize", in: "query", required: false },
    ]);
    expect(JSON.stringify(checks?.responses["200"])).toContain(
      '"required":["data","meta"]',
    );
  });

  it("describes the delete of an upload on the document's own path, with the shared answer", async () => {
    const { paths } = await documentOf();
    const remove = paths["/api/v1/documents/{id}"]?.delete;
    expect(remove?.operationId).toBe("Documents_remove");
    expect(JSON.stringify(remove?.responses["200"])).toContain('"DELETED"');
  });

  it("keeps the largest value of the PO version path parameter", async () => {
    const { paths } = await documentOf();
    const one =
      paths["/api/v1/orders/{orderNo}/po-versions/{poVersionNo}"]?.get;
    const parameter = one?.parameters?.find(
      (p) => "name" in p && p.name === "poVersionNo",
    );
    expect(parameter).toMatchObject({
      in: "path",
      schema: { type: "integer", minimum: 1, maximum: 2147483647 },
    });
  });
});
