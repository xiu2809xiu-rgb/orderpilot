import type { OrderStep } from "@orderpilot/shared";
import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { StepList } from "./StepList";

function step(patch: Partial<OrderStep>): OrderStep {
  return {
    key: "stock-checked",
    ownerRole: "PRODUCT_MANAGER",
    state: "current",
    optional: false,
    dueAt: null,
    completedAt: null,
    overdue: false,
    ...patch,
  };
}

describe("StepList", () => {
  beforeAll(async () => {
    await i18n.loadNamespaces(["workflows", "common"]);
  });

  it("names the owner of a step with no due time yet, as a stored order's steps have, and no date", () => {
    render(<StepList steps={[step({})]} />);
    expect(screen.getByText("Owner: Product manager")).toBeInTheDocument();
    expect(screen.queryByText(/Due /)).toBeNull();
  });

  it("gives a step its due date, or the day it was done", () => {
    render(
      <StepList
        steps={[
          step({
            key: "fields-confirmed",
            ownerRole: "SUPPORT",
            state: "done",
            completedAt: "2026-12-15T02:00:00.000Z",
          }),
          step({ dueAt: "2026-12-16T02:00:00.000Z" }),
        ]}
      />,
    );
    expect(screen.getByText(/Done 15 Dec 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Due 16 Dec 2026/)).toBeInTheDocument();
  });
});
