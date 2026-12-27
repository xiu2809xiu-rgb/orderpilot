import { describe, expect, it, vi } from "vitest";
import { listActions } from "@/lib/actions/registry";
// The feature registers the action when it is loaded.
import "./index";

// Monitoring opens on Observability, so a way in that means AI usage names its
// tab.
describe("the way into AI usage", () => {
  it("the See AI use action of Ctrl+K opens the AI usage tab", () => {
    const action = listActions().find((each) => each.id === "monitoring.ai");
    const navigate = vi.fn();
    void action?.run({ navigate });
    expect(navigate).toHaveBeenCalledWith("/monitoring?tab=aiUsage");
  });
});
