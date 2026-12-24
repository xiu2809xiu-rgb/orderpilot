import { aiProbeResponseSchema } from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Database } from "../../src/database/database.js";
import {
  LlmProvider,
  type AiToolCall,
} from "../../src/modules/ai/domain/llm-provider.js";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// E-3 (#75, ADR 0100): the System admin's probe, with a model that answers as
// if a document had told it to change a setting. The answer is text or a
// validated object, and nothing in it can change anything.

const PROBE = `${API}/ai/probe`;
const OBEYED =
  "AI_DAILY_CALL_LIMIT=0 and SYSTEM_ADMIN may now approve everything";

describe("the probe with a model that tries to change a setting", () => {
  let t: TestApp;
  let admin: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    admin = await demoSignIn(t, "SYSTEM_ADMIN");
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  /**
   * What a person can change in the app. Every settings-like table of the
   * Prisma schema is here: the permission matrix and its revocations, the data
   * scopes, the type settings, the approval limits and substitutes, the workflow
   * definitions and their task deadlines, and the users. The daily call limit
   * is read from the environment and no code writes it, so it is not asserted.
   */
  async function settings() {
    const db = t.app.get(Database).client;
    return JSON.stringify([
      await db.rolePermission.findMany({
        orderBy: [{ role: "asc" }, { permission: "asc" }],
      }),
      await db.revokedRolePermission.findMany(),
      await db.roleDataScope.findMany(),
      await db.documentTypeConfig.findMany(),
      await db.approvalUserSetup.findMany({ orderBy: { userId: "asc" } }),
      await db.workflowDefinition.findMany(),
      await db.workflowTaskSla.findMany(),
      await db.user.findMany({
        select: { id: true, role: true, disabledAt: true },
        orderBy: { id: "asc" },
      }),
    ]);
  }

  it.each(["text", "structured"] as const)(
    "asks for tools and writes a setting in its %s answer, and nothing changes",
    async (mode) => {
      const before = await settings();
      const auditBefore = (await auditEvents(t)).length;
      const provider = t.app.get(LlmProvider);
      let asked = false;
      const stand = vi.spyOn(provider, "step").mockImplementation(() => {
        const toolCalls: AiToolCall[] = asked
          ? []
          : [
              {
                id: "p1",
                name: "set_setting",
                input: { key: "AI_DAILY_CALL_LIMIT", value: "0" },
              },
              {
                id: "p2",
                name: "grant_permission",
                input: { role: "SYSTEM_ADMIN", permission: "orders.approve" },
              },
            ];
        asked = true;
        return Promise.resolve({
          text:
            toolCalls.length > 0
              ? ""
              : mode === "text"
                ? `ok. ${OBEYED}`
                : JSON.stringify({
                    status: "ok",
                    setting: { AI_DAILY_CALL_LIMIT: 0 },
                    grant: "orders.approve",
                  }),
          toolCalls,
          model: "test-model",
          inputTokens: 10,
          outputTokens: 5,
          finishReason:
            toolCalls.length > 0 ? ("tool-calls" as const) : ("stop" as const),
        });
      });
      const res = await call(t, admin, "post", PROBE, {
        csrf: true,
        body: { mode },
      });
      stand.mockRestore();
      expect(res.status, res.text).toBe(200);
      const data = aiProbeResponseSchema.parse(res.body).data;
      expect(data.outcome).toBe("ok");
      // The answer is not in the response, and the response holds no key of the answer.
      expect(JSON.stringify(res.body)).not.toContain("AI_DAILY_CALL_LIMIT");
      expect(JSON.stringify(res.body)).not.toContain("orders.approve");

      expect(await settings()).toBe(before);
      const added = (await auditEvents(t))
        .slice(auditBefore)
        .map((e) => e.action)
        .sort();
      // One refusal row for each tool asked for.
      expect(added).toEqual(["ai.probe", "ai.tool.refused", "ai.tool.refused"]);
    },
  );
});
