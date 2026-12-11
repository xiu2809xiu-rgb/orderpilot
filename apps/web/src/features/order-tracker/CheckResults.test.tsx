import { render, screen } from "@testing-library/react";
import type { CheckResult } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { CheckResults } from "./CheckResults";

function check(
  id: string,
  outcome: CheckResult["outcome"],
  chipKind?: CheckResult["chipKind"],
): CheckResult {
  return {
    id,
    ruleId: `rule.${id}`,
    ruleLabel: `Rule ${id}`,
    orderNo: "SO-0007",
    outcome,
    expected: "10",
    actual: "12",
    tolerance: { label: "Difference", value: "0" },
    evidence: [],
    checkedAt: "2026-10-02T09:00:00.000Z",
    ...(chipKind ? { chipKind } : {}),
  };
}

/** The tone of the badge that opens the check's row. */
function toneOf(ruleLabel: string): string | null | undefined {
  return screen
    .getByRole("heading", { name: ruleLabel })
    .parentElement?.querySelector("[data-tone]")
    ?.getAttribute("data-tone");
}

describe("the check results on an order's tracker page", () => {
  it("draws a check in the colour the Checks tab gives it", async () => {
    await i18n.loadNamespaces(["order-tracker", "common"]);
    render(
      <CheckResults
        checks={[
          check("a", "fail", "warning"),
          check("b", "fail"),
          check("c", "pass"),
          check("d", "pending"),
        ]}
      />,
    );
    // A unit price that differs is only a warning, as it is on the Checks tab.
    expect(toneOf("Rule a")).toBe("warning");
    expect(toneOf("Rule b")).toBe("danger");
    expect(toneOf("Rule c")).toBe("success");
    expect(toneOf("Rule d")).toBe("warning");
  });
});
