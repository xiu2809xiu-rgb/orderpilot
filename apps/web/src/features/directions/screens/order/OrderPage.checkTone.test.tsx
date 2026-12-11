import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import {
  checksTabHooks,
  checksWith,
  price,
  quantity,
  type Check,
} from "./checksTabTestKit";

/**
 * One check, one colour on an order's page. The Checks tab draws a check by
 * its own kind (a unit price against Business Central is a warning, amber), so
 * the Documents tab's chip and rule lines and the count beside Checks must
 * agree with it: amber when every difference is a warning, red when one is a
 * failure.
 */
checksTabHooks();

const AMBER_CHIP = "bg-warning-surface";
const RED_CHIP = "bg-(--destructive-surface)";

/** A check that found a difference and says it is only a warning. */
const warningOnly: Check = { ...price, chipKind: "warning" };
/** The same check, as a failure: no kind of its own, so the outcome's red. */
const failure: Check = { ...price };
const passing: Check = { ...quantity, outcome: "pass" };

async function open(checks: readonly Check[]) {
  await checksWith("SUPPORT", checks, { masked: false });
  const user = userEvent.setup();
  const checksTab = screen.getByRole("tab", { name: /^Checks/ });
  const count = checksTab.querySelector<HTMLElement>(".od-view-count");
  if (!count) throw new Error("no count beside Checks");
  await user.click(screen.getByRole("tab", { name: /^Documents/ }));
  const panel = await screen.findByRole("tabpanel", { name: /^Documents/ });
  return { checksTab, count, panel };
}

describe("a check that is only a warning, on the order's page", () => {
  it("is amber in the Documents chip, the rule line and the Checks count", async () => {
    const { count, panel } = await open([warningOnly, passing]);
    const chips = within(panel).getAllByText("A check found a difference");
    expect(chips.length).toBeGreaterThan(0);
    for (const chip of chips) {
      expect(chip.closest("[data-slot=badge]")?.className).toContain(
        AMBER_CHIP,
      );
    }
    const rules = within(panel).getAllByText(/Unit price on the PI/);
    for (const rule of rules)
      expect(rule).toHaveAttribute("data-tone", "warning");
    expect(count).toHaveAttribute("data-alert", "warning");
  });
});

describe("a check that is a failure, on the order's page", () => {
  it("is red in the Documents chip, the rule line and the Checks count", async () => {
    const { count, panel } = await open([failure, passing]);
    const chips = within(panel).getAllByText("A check found a difference");
    for (const chip of chips) {
      expect(chip.closest("[data-slot=badge]")?.className).toContain(RED_CHIP);
    }
    const rules = within(panel).getAllByText(/Unit price on the PI/);
    for (const rule of rules) {
      expect(rule).toHaveAttribute("data-tone", "destructive");
    }
    expect(count).toHaveAttribute("data-alert", "destructive");
  });

  it("outweighs a warning on the same document and in the count", async () => {
    const { count, panel } = await open([
      warningOnly,
      { ...quantity, id: "quantity-fail" },
    ]);
    const po = within(panel)
      .getAllByText("A check found a difference")
      .map((chip) => chip.closest("[data-slot=badge]")?.className ?? "");
    // The PO is read by both checks, so it is red; the PI only by the warning.
    expect(po.some((name) => name.includes(RED_CHIP))).toBe(true);
    expect(count).toHaveAttribute("data-alert", "destructive");
  });
});

describe("the Checks count beside the tab", () => {
  it("is plain when every check passed", async () => {
    const { count } = await open([{ ...price, outcome: "pass" }, passing]);
    expect(count).not.toHaveAttribute("data-alert");
  });

  it("says in words how many checks found a difference, to a screen reader and on hover", async () => {
    const { checksTab, count } = await open([warningOnly, passing]);
    expect(count).toHaveAttribute("title", "2 checks, 1 found a difference");
    expect(checksTab).toHaveAccessibleName(/^Checks\s*2$/);
    expect(checksTab).toHaveAccessibleDescription(
      "2 checks, 1 found a difference",
    );
  });

  it("says so when none found a difference, and in the singular", async () => {
    const { checksTab } = await open([passing]);
    expect(checksTab).toHaveAccessibleDescription(
      "1 check, none found a difference",
    );
  });

  it("says how many found differences when several did", async () => {
    const { count } = await open([
      warningOnly,
      { ...quantity, id: "quantity-2" },
      { ...quantity, id: "quantity-3", outcome: "pass" },
    ]);
    expect(count).toHaveAttribute("title", "3 checks, 2 found differences");
  });
});
