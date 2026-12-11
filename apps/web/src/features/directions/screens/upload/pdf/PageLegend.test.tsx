import { DOCUMENT_HIDDEN_REASONS } from "@orderpilot/shared";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import i18n from "@/i18n";
import type { DocumentsPages200DataPagesItemSegmentsItem } from "@/lib/api/generated/model";
import { loadPageViewWords } from "./pageViewHarness";
import { PageLegend } from "./PageLegend";

loadPageViewWords();

type Segment = DocumentsPages200DataPagesItemSegmentsItem;

const segment = (flags: Segment["flags"], id = "s1"): Segment => ({
  id,
  row: 0,
  box: [0.1, 0.1, 0.2, 0.02],
  fontSize: 10,
  flags,
});

describe("the legend under a page", () => {
  it("has words for every reason a segment can be hidden for", () => {
    for (const reason of DOCUMENT_HIDDEN_REASONS) {
      expect(
        i18n.exists(`directions-intake:pageView.legend.reasons.${reason}`),
        reason,
      ).toBe(true);
    }
  });

  it("shows a line for each of those reasons when a page has every one", () => {
    render(
      <PageLegend
        segments={DOCUMENT_HIDDEN_REASONS.map((reason, index) =>
          segment([{ flag: "hidden", reason }], `s${String(index + 1)}`),
        )}
      />,
    );
    expect(screen.getAllByText(/^Text that may not be visible: /)).toHaveLength(
      DOCUMENT_HIDDEN_REASONS.length,
    );
  });

  it("covers only the flags this page has", () => {
    render(
      <PageLegend
        segments={[
          segment([{ flag: "hidden", reason: "white_text" }]),
          segment([], "s2"),
        ]}
      />,
    );
    expect(
      screen.getByText("Text that may not be visible: it is drawn in white"),
    ).toBeVisible();
    expect(screen.queryByText(/very small/)).toBeNull();
    expect(screen.queryByText(/outside the page/)).toBeNull();
    expect(screen.queryByText("Text that is not horizontal")).toBeNull();
  });

  it("names the rotated flag only for a page that has one", () => {
    const { unmount } = render(
      <PageLegend segments={[segment([{ flag: "rotated" }])]} />,
    );
    expect(screen.getByText("Text that is not horizontal")).toBeVisible();
    expect(screen.queryByText(/may not be visible/)).toBeNull();
    unmount();
    // A page of plain text has no rotated line.
    render(<PageLegend segments={[segment([])]} />);
    expect(screen.queryByText("Text that is not horizontal")).toBeNull();
  });

  it("says the text was found by the server's checks, and never that a page is safe", () => {
    render(<PageLegend segments={[segment([])]} />);
    expect(
      screen.getByText(
        /^Each outline is a piece of text that the server's checks found/,
      ),
    ).toBeVisible();
    expect(document.body.textContent).not.toMatch(
      /safe|clean|trusted|verified/i,
    );
  });

  it("is not there for a page with no text", () => {
    const { container } = render(<PageLegend segments={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
