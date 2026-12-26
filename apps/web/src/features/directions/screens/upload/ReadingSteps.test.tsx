import { render, screen, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { ReadingSteps, type ReadingStep } from "./ReadingSteps";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions-intake"]);
});

const STEPS: ReadingStep[] = [
  { key: "stored", state: "done" },
  { key: "read", state: "done" },
  { key: "type", state: "done" },
  { key: "fields", state: "stopped" },
];

const stopped = () =>
  within(screen.getByRole("list")).getByText("Read the fields").closest("li");

describe("the steps of a reading", () => {
  it("draws a stopped step with a red icon only when the document failed or was refused", () => {
    const view = render(<ReadingSteps steps={STEPS} name="po.pdf" failed />);
    expect(stopped()?.querySelector(".text-destructive")).not.toBeNull();
    view.unmount();
    render(<ReadingSteps steps={STEPS} name="po.pdf" />);
    expect(stopped()?.querySelector(".text-destructive")).toBeNull();
  });

  it("says the same word for a stopped step in both cases, so that colour is never the only sign", () => {
    const view = render(<ReadingSteps steps={STEPS} name="po.pdf" failed />);
    expect(stopped()).toHaveTextContent("Stopped");
    view.unmount();
    render(<ReadingSteps steps={STEPS} name="po.pdf" />);
    expect(stopped()).toHaveTextContent("Stopped");
  });

  it("says each of the four steps and its state", () => {
    render(<ReadingSteps steps={STEPS} name="po.pdf" />);
    const list = screen.getByRole("list", { name: "Steps for po.pdf" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      "StoredDone",
      "Read the textDone",
      "Read what the document isDone",
      "Read the fieldsStopped",
    ]);
  });
});
