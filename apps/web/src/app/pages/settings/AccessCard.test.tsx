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

  it("lists each kind of work with what the role may do: a name, then its sentence", () => {
    renderSettings(<AccessCard />, { role: "SUPPORT" });
    const names = screen.getAllByRole("term");
    const sentences = screen.getAllByRole("definition");
    expect(names.length).toBeGreaterThan(2);
    expect(sentences).toHaveLength(names.length);
    names.forEach((name, at) => {
      expect(name.textContent).not.toBe("");
      expect(name.nextElementSibling).toBe(sentences[at]);
      expect(sentences[at]?.textContent).not.toBe("");
    });
    const orders = names.find((name) => name.textContent === "Orders");
    expect(orders?.nextElementSibling).toHaveTextContent(
      "View, create and edit draft orders",
    );
  });

  it("gives every name the same width, so that the sentences beside them share a left edge", () => {
    renderSettings(<AccessCard />, { role: "SUPPORT" });
    for (const name of screen.getAllByRole("term")) {
      expect(name.parentElement).toHaveClass(
        "grid",
        "sm:grid-cols-[11rem_minmax(0,1fr)]",
      );
    }
  });
});
