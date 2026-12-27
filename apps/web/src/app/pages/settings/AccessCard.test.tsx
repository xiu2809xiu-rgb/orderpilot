import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import { AccessCard } from "./AccessCard";
import { loadSettingsWords, renderSettings } from "./settingsTestKit";

beforeAll(loadSettingsWords);

describe("the What you can do card", () => {
  it("says what the role is for, and keeps the list behind a fold until it is asked for", async () => {
    renderSettings(<AccessCard />, { role: "SUPPORT" });
    expect(
      screen.getByText(
        "Confirms documents, keeps orders current, and prepares proforma invoices, invoices and packing lists.",
      ),
    ).toBeVisible();
    const fold = document.querySelector("details");
    expect(fold?.open).toBe(false);
    await userEvent.click(screen.getByText("The full list"));
    expect(fold?.open).toBe(true);
    expect(
      within(fold as HTMLElement).getByText("Customer messages"),
    ).toBeVisible();
  });

  it("says who sets the name, the email and the role, but not to the system admin", () => {
    const words = "A system admin sets your name, your email and your role.";
    const support = renderSettings(<AccessCard />, { role: "SUPPORT" });
    expect(screen.getByText(words)).toBeInTheDocument();
    support.unmount();
    renderSettings(<AccessCard />, { role: "SYSTEM_ADMIN" });
    expect(screen.queryByText(words)).toBeNull();
  });

  it("is a list with one row for each kind of work: its name, then what the role may do", () => {
    renderSettings(<AccessCard />, { role: "SUPPORT" });
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows.length).toBeGreaterThan(2);
    for (const row of rows) {
      // A SettingRow holds the name and then the value, in that order.
      const [name, value] = Array.from(row.querySelectorAll("p"));
      expect(name?.textContent ?? "").not.toBe("");
      expect(value?.textContent ?? "").not.toBe("");
      expect(name).toHaveClass("font-medium");
    }
    const orders = rows.find((row) => row.textContent.startsWith("Orders"));
    expect(orders).toBeDefined();
    expect(orders).toHaveTextContent(/^Orders.*(view|create)/);
  });

  it("puts the name in a grid column of its own, with the value at the right on a wide screen", () => {
    renderSettings(<AccessCard />, { role: "SUPPORT" });
    const row = within(screen.getByRole("list")).getAllByRole("listitem")[0];
    expect(row).toHaveClass("grid", "sm:grid-cols-[minmax(0,1fr)_auto]");
  });

  it("gives every sentence the same width, so that they share a left edge", () => {
    renderSettings(<AccessCard />, { role: "SUPPORT" });
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) {
      const sentence = row.querySelector("p.text-muted-foreground");
      expect(sentence).toHaveClass("sm:w-80");
    }
  });
});
