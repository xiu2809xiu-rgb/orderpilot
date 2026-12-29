import { screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { renderWorkflowPage } from "./render";
import WorkflowsPage from "./WorkflowsPage";

// Everything but the namespace the rows word their tasks from: it is the one
// under test.
beforeAll(async () => {
  await i18n.loadNamespaces(["workflows", "common", "components"]);
});

describe("the words of a task's row", () => {
  it("load with My tasks, not when the rows arrive", async () => {
    // A namespace that loaded with the first row would hide a page already on
    // screen until it came: the head would show, go and show again.
    expect(i18n.hasLoadedNamespace("directions-home")).toBe(false);
    renderWorkflowPage(<WorkflowsPage />, {
      role: "SUPPORT",
      route: "/",
      path: "/",
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "My tasks" }),
    ).toBeVisible();
    expect(i18n.hasLoadedNamespace("directions-home")).toBe(true);
  });
});
