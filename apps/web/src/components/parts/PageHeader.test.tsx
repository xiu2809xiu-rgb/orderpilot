import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { formatLongDay } from "@/lib/format";
import { PageHeader } from "./PageHeader";

describe("PageHeader", () => {
  it("shows today's date under the title by default", () => {
    render(<PageHeader title="Orders" />);
    expect(screen.getByText(formatLongDay(new Date()))).toBeInTheDocument();
  });

  it("leaves the date out when showDate is false", () => {
    render(<PageHeader title="Settings" showDate={false} />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Settings" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(formatLongDay(new Date()))).toBeNull();
  });

  it("draws a badge beside the title, not inside it", () => {
    render(
      <PageHeader
        title="Orders"
        meta={<span>3 past due</span>}
        showDate={false}
      />,
    );
    const heading = screen.getByRole("heading", { level: 1, name: "Orders" });
    const badge = screen.getByText("3 past due");
    expect(badge).toBeInTheDocument();
    // The title and its badge sit side by side under a plain div: a span
    // cannot legally hold a heading, so the wrapper is never a span.
    expect(heading.parentElement?.tagName).toBe("DIV");
    expect(heading.parentElement).toContainElement(badge);
  });
});
