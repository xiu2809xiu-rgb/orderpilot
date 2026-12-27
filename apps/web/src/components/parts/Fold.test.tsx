import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { Fold } from "./Fold";

const fold = () => document.querySelector("details");

describe("Fold", () => {
  it("is closed until a person opens it, and closes again on the next press", async () => {
    render(
      <Fold summary="Details">
        <p>Three services</p>
      </Fold>,
    );
    expect(fold()?.open).toBe(false);
    await userEvent.click(screen.getByText("Details"));
    expect(fold()?.open).toBe(true);
    expect(screen.getByText("Three services")).toBeVisible();
    await userEvent.click(screen.getByText("Details"));
    expect(fold()?.open).toBe(false);
  });

  it("opens by itself for something a person has to see", () => {
    render(
      <Fold summary="Details" open>
        <p>One service is down</p>
      </Fold>,
    );
    expect(fold()?.open).toBe(true);
  });

  it("keeps what the person chose when its page draws again", async () => {
    const view = render(<Fold summary="Details">First</Fold>);
    await userEvent.click(screen.getByText("Details"));
    view.rerender(<Fold summary="Details">Second</Fold>);
    expect(fold()?.open).toBe(true);
  });

  it("has no accessibility violations, open or closed", async () => {
    const { container } = render(<Fold summary="Details">Words</Fold>);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByText("Details"));
    expect(await axeViolations(container)).toEqual([]);
  });
});
