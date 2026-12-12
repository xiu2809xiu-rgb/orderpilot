import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { submittedFact } from "../../src/modules/orders/domain/order-handoff.contract.js";
import { OrderHandoff } from "../../src/modules/orders/domain/order-handoff.js";
import { OrdersModule } from "../../src/modules/orders/orders.module.js";
import { OrderWorkflowService } from "../../src/modules/workflows/order-workflow.service.js";
import { WorkflowOrderHandoff } from "../../src/modules/workflows/workflow-order-handoff.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

describe("the order handoff in the running app (ADR 0072)", () => {
  let t: TestApp;
  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });

  it("is resolved by OrdersModule itself, and it is area 2's", () => {
    // strict: true looks in OrdersModule only, so another module's binding cannot answer for it.
    const handoff = t.app
      .select(OrdersModule)
      .get(OrderHandoff, { strict: true });

    expect(handoff).toBeInstanceOf(WorkflowOrderHandoff);
  });

  it("starts the order's workflow, and writes no total or customer to the log", async () => {
    const handoff = t.app
      .select(OrdersModule)
      .get(OrderHandoff, { strict: true });

    const answer = await handoff.submitted(submittedFact("SO-20261126-0900"));

    expect(answer).toEqual({ effect: "applied" });
    expect(
      await t.app.get(OrderWorkflowService).hasWorkflow("SO-20261126-0900"),
    ).toBe(true);
    const lines = JSON.stringify(t.logLines());
    expect(lines).not.toContain("1200.00");
    expect(lines).not.toContain("C-0001");
  });
});
