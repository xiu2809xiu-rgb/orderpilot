import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FoldedFacts } from "./FoldedFacts";
import { AgeCell, DocsCell } from "./OrderFigures";
import { fitColumns, foldedAt } from "./orderFit";
import { orderColumns } from "./orderColumns";
import { StageCell } from "./StageCell";
import { loadNamespaces, makeRow } from "./ordersTestKit";
import i18n from "@/i18n";

beforeAll(loadNamespaces);
afterEach(() => {
  vi.unstubAllGlobals();
});

const TODAY = new Date().toISOString().slice(0, 10);

describe("the Documents cell", () => {
  it("says an exception count, not a difference, when the row only has a count", () => {
    render(<DocsCell row={makeRow({ openExceptions: 1 })} />);
    expect(screen.getByText("1 exception")).toBeVisible();
    expect(screen.queryByText("Differs")).toBeNull();
  });

  it("says a document to confirm in its own words, beside the exceptions", () => {
    render(<DocsCell row={makeRow({ openExceptions: 2, toConfirm: true })} />);
    expect(screen.getByText("To confirm")).toBeVisible();
    expect(screen.getByText("2 exceptions")).toBeVisible();
  });

  it("says No issues, in muted words rather than a green pill, when nothing needs attention", () => {
    render(
      <DocsCell
        row={makeRow({
          overdue: { overdue: false, daysOverdue: 0, reason: null },
        })}
      />,
    );
    const text = screen.getByText("No issues");
    expect(text).toBeVisible();
    expect(text.className).toContain("text-muted-foreground");
    expect(screen.queryByText("No document needs attention")).toBeNull();
    expect(screen.queryByText("Docs clear")).toBeNull();
  });

  it.each([
    ["late", {}],
    [
      "short on stock",
      {
        overdue: null,
        shortage: {
          itemNo: "I-0190",
          ordered: "100.00",
          availableStock: "80.00",
          shortBy: "20.00",
        },
      },
    ],
  ])(
    "says nothing for an order that is %s, which the stage says, rather than No issues",
    (_, more) => {
      const { container } = render(<DocsCell row={makeRow(more)} />);
      expect(container).toBeEmptyDOMElement();
    },
  );

  it("reads as not yet read, never No issues, when the tracker has not answered", () => {
    render(<DocsCell row={makeRow()} answered={false} />);
    expect(screen.queryByText("No issues")).toBeNull();
    const dash = screen.getByText("-");
    expect(dash).toBeVisible();
    expect(dash).toHaveAccessibleName(
      "The tracker has not answered for this order yet.",
    );
  });

  it("reads as not yet read even with an exception the row happens to carry: the count is not trusted either", () => {
    render(<DocsCell row={makeRow({ openExceptions: 2 })} answered={false} />);
    expect(screen.queryByText(/exception/)).toBeNull();
    expect(screen.getByText("-")).toBeVisible();
  });
});

describe("the Stage cell", () => {
  it("puts the day count beside the stage's words, and the late flag under both", () => {
    render(<StageCell row={makeRow()} today={TODAY} dots={false} />);
    expect(screen.getByText("Waiting for payment")).toBeVisible();
    expect(screen.getByText("14 d")).toBeVisible();
    expect(screen.getByText("3 d late")).toBeVisible();
  });

  it("puts the shortage as a pill of its own under the stage, not the open exceptions", () => {
    render(
      <StageCell
        row={makeRow({
          openExceptions: 2,
          shortage: {
            itemNo: "I-0190",
            ordered: "100.00",
            availableStock: "80.00",
            shortBy: "20.00",
          },
        })}
        today={TODAY}
        dots={false}
      />,
    );
    expect(screen.getByText("Short 20")).toBeVisible();
    // The exceptions are the Alerts column's job, said once.
    expect(screen.queryByText(/exception/)).toBeNull();
  });

  it("says nothing of the open exceptions on their own, with no shortage to show", () => {
    render(
      <StageCell
        row={makeRow({ openExceptions: 2 })}
        today={TODAY}
        dots={false}
      />,
    );
    expect(screen.queryByText(/exception/)).toBeNull();
  });

  // The row has the step its status belongs to, not the payment: Finance may
  // have confirmed it while the status has not moved, so the list says nothing.
  it("makes no statement about a payment for an order at the payment step", () => {
    render(<StageCell row={makeRow()} today={TODAY} dots={false} />);
    expect(screen.getByText("Waiting for payment")).toBeVisible();
    expect(screen.queryByText(/Payment not confirmed/)).toBeNull();
  });

  it("says nothing of why for an order that is not held up", () => {
    const row = makeRow({
      overdue: { overdue: false, daysOverdue: 0, reason: null },
    });
    render(<StageCell row={row} today={TODAY} dots={false} />);
    expect(screen.queryByText("Payment not confirmed")).toBeNull();
    expect(screen.queryByText(/late/)).toBeNull();
  });

  it("leaves its own late chip out once the Age column is already showing it, so an open exception never reads as two red chips", () => {
    const row = makeRow({ openExceptions: 1 });
    const { container } = render(
      <StageCell row={row} today={TODAY} dots={false} hideLate />,
    );
    expect(screen.queryByText(/late/)).toBeNull();
    // Gone from the DOM, not merely hidden, or its own gap would still show
    // as a blank line under the stage's words.
    expect(container.querySelector(".od-stage-flags")).toBeNull();
  });

  it("still shows the shortage chip while the late chip is left out for the Age column", () => {
    const row = makeRow({
      shortage: {
        itemNo: "I-0190",
        ordered: "100.00",
        availableStock: "80.00",
        shortBy: "20.00",
      },
    });
    render(<StageCell row={row} today={TODAY} dots={false} hideLate />);
    expect(screen.queryByText(/late/)).toBeNull();
    expect(screen.getByText("Short 20")).toBeVisible();
  });

  it("says late in an amber chip, not a red one: red stays for the Alerts column's own exceptions", () => {
    const row = makeRow({ openExceptions: 1 });
    render(<StageCell row={row} today={TODAY} dots={false} />);
    render(<DocsCell row={row} />);
    const late = screen.getByText("3 d late").closest('[data-slot="badge"]');
    const exception = screen
      .getByText("1 exception")
      .closest('[data-slot="badge"]');
    expect(late?.className).toContain("text-warning");
    expect(late?.className).not.toContain("text-destructive");
    expect(exception?.className).toContain("text-destructive");
  });

  it("draws the nine dots only where the window has room for them", () => {
    const { rerender } = render(
      <StageCell row={makeRow()} today={TODAY} dots={false} />,
    );
    expect(
      screen.queryByRole("list", { name: "Sales order journey" }),
    ).toBeNull();
    rerender(<StageCell row={makeRow()} today={TODAY} dots />);
    expect(
      screen.getByRole("list", { name: "Sales order journey" }),
    ).toBeVisible();
  });

  it("keeps the words of an order the tracker does not know", () => {
    const row = makeRow({
      step: null,
      status: null,
      workflowStatus: null,
      overdue: null,
    });
    render(<StageCell row={row} today={TODAY} dots />);
    expect(screen.getByText("Not started")).toBeVisible();
  });

  it.each(["draft", "submitted", "void"] as const)(
    "says Not in the order flow for a %s order entered here with no status",
    (state) => {
      const row = makeRow({
        source: "stored",
        captureState: state,
        step: null,
        status: null,
        workflowStatus: null,
        overdue: null,
      });
      render(<StageCell row={row} today={TODAY} dots />);
      expect(screen.getByText("Not in the order flow")).toBeVisible();
      expect(screen.queryByText("Not started")).toBeNull();
    },
  );

  it("shows the workflow's label of an order entered here that a team holds", () => {
    const row = makeRow({
      source: "stored",
      captureState: "submitted",
      step: null,
      status: null,
      workflowStatus: "Waiting for payment",
      overdue: null,
    });
    render(<StageCell row={row} today={TODAY} dots />);
    expect(screen.getByText("Waiting for payment")).toBeVisible();
    expect(screen.queryByText("Not in the order flow")).toBeNull();
  });
});

describe("the Age cell", () => {
  it("says late in the same amber chip the Stage cell would, not a red one", () => {
    const row = makeRow();
    render(<AgeCell row={row} today={TODAY} />);
    const late = screen.getByText("3 d late").closest('[data-slot="badge"]');
    expect(late?.className).toContain("text-warning");
    expect(late?.className).not.toContain("text-destructive");
  });
});

describe("what a narrow window leaves out", () => {
  const columns = () =>
    orderColumns({
      t: i18n.getFixedT("en", "directions-orders"),
      roleLabel: (role) => role,
      today: TODAY,
      valueHidden: false,
    });

  it("folds held at and the ship date from 1440 px down, the two widths that would not fit otherwise", () => {
    const shown = columns().filter((column) => !column.defaultHidden);
    const left = shown.length - 2;
    expect(fitColumns(shown, "dots")).toHaveLength(left);
    expect(fitColumns(shown, "full")).toHaveLength(left);
    for (const fit of ["dots", "full"] as const) {
      const ids = fitColumns(shown, fit).map((column) => column.id);
      expect(ids).not.toContain("heldAt");
      expect(ids).not.toContain("shipmentDate");
    }
  });

  it("leaves out the value and the PO number too at 1100 px, then the documents as well under 820", () => {
    const ids = (fit: Parameters<typeof fitColumns>[1]) =>
      fitColumns(
        columns().filter((column) => !column.defaultHidden),
        fit,
      ).map((column) => column.id);
    expect(ids("mid")).toEqual(["orderNo", "customerName", "step", "docs"]);
    expect(ids("small")).not.toContain("externalDocumentNo");
    expect(ids("small")).not.toContain("docs");
    expect(ids("tiny")).toEqual(["orderNo", "customerName", "step"]);
  });

  it("keeps a column the viewer chose, such as Stock, when it is not one of the folded", () => {
    const withStock = columns().filter(
      (column) => !column.defaultHidden || column.id === "stock",
    );
    expect(fitColumns(withStock, "tiny").map((c) => c.id)).toContain("stock");
  });

  it("writes the facts of the left-out columns under the order's number", () => {
    const row = makeRow({ openExceptions: 1, shipmentDate: "2026-11-27" });
    render(
      <FoldedFacts
        row={row}
        ids={foldedAt("tiny")}
        roleLabel={() => "Finance"}
      />,
      { wrapper: MemoryRouter },
    );
    expect(screen.getByText("PO-AE-4261")).toBeVisible();
    expect(screen.getByText("Held at Finance")).toBeVisible();
    expect(screen.getByText("Ships 27 Nov 2026")).toBeVisible();
    expect(screen.getByText("7,960.80")).toBeVisible();
    expect(screen.getByText("1 exception")).toBeVisible();
  });

  it("says Nobody under the number for a submitted order no team holds, the same word the dedicated column would say", () => {
    const row = makeRow({
      ownerRole: null,
      source: "stored",
      captureState: "submitted",
      workflowStatus: null,
    });
    render(
      <FoldedFacts row={row} ids={["heldAt"]} roleLabel={() => "Finance"} />,
    );
    expect(screen.getByText("Nobody")).toBeVisible();
  });

  it("says nothing under the number for a draft, where Held at has no fact yet", () => {
    const row = makeRow({
      ownerRole: null,
      source: "stored",
      captureState: "draft",
      workflowStatus: null,
    });
    render(
      <FoldedFacts row={row} ids={["heldAt"]} roleLabel={() => "Finance"} />,
    );
    expect(screen.queryByText("Nobody")).toBeNull();
    expect(screen.queryByText("Not set")).toBeNull();
  });

  it("moves the Alerts fact up beside the order number when it is folded, reading as not yet read for an order the tracker never heard of", () => {
    const small = orderColumns({
      t: i18n.getFixedT("en", "directions-orders"),
      roleLabel: (role) => role,
      today: TODAY,
      valueHidden: false,
      fit: "small",
    });
    const orderNo = small.find((column) => column.id === "orderNo");
    const draft = makeRow({
      source: "stored",
      captureState: "draft",
      openExceptions: 2,
    });
    render(<MemoryRouter>{orderNo?.cell(draft)}</MemoryRouter>);
    expect(screen.queryByText(/exception/)).toBeNull();
    expect(screen.queryByText("No issues")).toBeNull();
    expect(screen.getByText("-")).toBeVisible();
  });

  it("reads the Alerts column itself as not yet read while the tracker is down, even for a tracked order", () => {
    const wide = orderColumns({
      t: i18n.getFixedT("en", "directions-orders"),
      roleLabel: (role) => role,
      today: TODAY,
      valueHidden: false,
      trackerMissing: true,
    });
    const docs = wide.find((column) => column.id === "docs");
    const tracked = makeRow({ openExceptions: 1 });
    render(<MemoryRouter>{docs?.cell(tracked)}</MemoryRouter>);
    expect(screen.queryByText(/exception/)).toBeNull();
    expect(screen.getByText("-")).toBeVisible();
  });

  it("keeps a masked value masked under the number, with its reason", () => {
    const row = makeRow({
      amount: {
        field: "item.unitPrice",
        classification: "confidential",
        masked: true,
        value: null,
        reason: "price",
      },
    });
    const { container } = render(
      <FoldedFacts row={row} ids={["amount"]} roleLabel={() => "Finance"} />,
    );
    expect(within(container).getByText("Hidden")).toBeInTheDocument();
    expect(container.textContent).not.toContain("7,960.80");
  });
});
