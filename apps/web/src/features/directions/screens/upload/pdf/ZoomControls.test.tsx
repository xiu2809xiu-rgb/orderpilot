import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { loadPageViewWords } from "./pageViewHarness";
import { moveZoom, type Zoom } from "./zoom";
import { ZoomControls } from "./ZoomControls";

loadPageViewWords();

function Stateful({ start = 1 }: { start?: Zoom }) {
  const [zoom, setZoom] = useState<Zoom>(start);
  return (
    <ZoomControls
      zoom={zoom}
      onMove={(by) => {
        setZoom((now) => moveZoom(now, by));
      }}
    />
  );
}

const button = (name: string) => screen.getByRole("button", { name });

describe("the buttons of the zoom", () => {
  it("names each button, shows how large the page stands, and says it politely", async () => {
    const user = userEvent.setup();
    render(<Stateful />);
    expect(
      screen.getByRole("group", { name: "Zoom" }).querySelectorAll("button"),
    ).toHaveLength(3);
    expect(button("Zoom 100%")).toHaveTextContent("100%");
    await user.click(button("Zoom in"));
    expect(button("Zoom 150%, back to 100%")).toHaveTextContent("150%");
    expect(screen.getByRole("status")).toHaveTextContent("Zoom 150%");
  });

  it("says nothing before the first change, and leaves a change to the figure while that has the focus", async () => {
    const user = userEvent.setup();
    render(<Stateful />);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    await user.click(button("Zoom in"));
    await user.click(button("Zoom in"));
    expect(status).toHaveTextContent("Zoom 200%");
    expect(status).not.toHaveAttribute("aria-live");
    // The figure has a new name now, and it has the focus: that is read.
    await user.click(button("Zoom 200%, back to 100%"));
    expect(button("Zoom 100%")).toHaveFocus();
    expect(status).toHaveAttribute("aria-live", "off");
    await user.tab();
    expect(status).not.toHaveAttribute("aria-live");
  });

  it("says which key does the same as each button", () => {
    render(<Stateful />);
    expect(
      ["Zoom out", "Zoom 100%", "Zoom in"].map((name) =>
        button(name).getAttribute("aria-keyshortcuts"),
      ),
    ).toEqual(["-", "0", "Plus"]);
  });

  it("goes up to 400% and stops there, without losing the focus", async () => {
    const user = userEvent.setup();
    render(<Stateful />);
    await user.click(button("Zoom in"));
    await user.keyboard("{Enter}{Enter}{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent("Zoom 400%");
    expect(button("Zoom in")).toHaveAttribute("aria-disabled", "true");
    expect(button("Zoom in")).not.toBeDisabled();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent("Zoom 400%");
    expect(button("Zoom in")).toHaveFocus();
  });

  it("goes down to 100% and stops there, without losing the focus", async () => {
    const user = userEvent.setup();
    render(<Stateful start={2} />);
    await user.click(button("Zoom out"));
    expect(screen.getByRole("status")).toHaveTextContent("Zoom 150%");
    await user.keyboard("{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent("Zoom 100%");
    expect(button("Zoom out")).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent("Zoom 100%");
    expect(button("Zoom out")).toHaveFocus();
  });

  it("goes back to 100% at once by the figure, which keeps the focus and then does nothing", async () => {
    const user = userEvent.setup();
    render(<Stateful start={4} />);
    await user.click(button("Zoom 400%, back to 100%"));
    const figure = button("Zoom 100%");
    expect(figure).toHaveFocus();
    expect(figure).toHaveAttribute("aria-disabled", "true");
    expect(button("Zoom in")).toHaveAttribute("aria-disabled", "false");
  });

  it("has no accessibility violations", async () => {
    const { container } = render(<Stateful start={2} />);
    expect(await axeViolations(container)).toEqual([]);
  });
});
