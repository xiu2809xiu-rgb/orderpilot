import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PromptBar } from "./PromptBar";

const bar = (wordsHidden?: boolean) =>
  render(
    <PromptBar
      label="Question"
      placeholder="Ask about an order"
      help="Enter sends."
      sendLabel="Send"
      stopLabel="Stop"
      onSend={vi.fn()}
      wordsHidden={wordsHidden}
    />,
  );

describe("the words of a prompt bar", () => {
  it("shows its name and its help", () => {
    bar();
    const field = screen.getByRole("textbox", { name: "Question" });
    expect(field).toHaveAccessibleDescription("Enter sends.");
    expect(screen.getByText("Question")).not.toHaveClass("sr-only");
    expect(screen.getByText("Enter sends.")).not.toHaveClass("sr-only");
  });

  it("keeps both for a screen reader where its caller says that the page has them already", () => {
    bar(true);
    const field = screen.getByRole("textbox", { name: "Question" });
    expect(field).toHaveAccessibleDescription("Enter sends.");
    expect(screen.getByText("Question")).toHaveClass("sr-only");
    expect(screen.getByText("Enter sends.")).toHaveClass("sr-only");
  });
});
