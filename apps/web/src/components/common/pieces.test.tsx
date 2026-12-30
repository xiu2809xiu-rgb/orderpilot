import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { sessionFor } from "@/test/fixtures";
import {
  AuditLink,
  ClassificationBadge,
  ConfidenceBadge,
  CopyButton,
  DemoBadge,
  EmptyState,
  ErrorPanel,
  formatRelative,
  LoadingState,
  MaskedValue,
  OperationLog,
  PageHeader,
  PartialNotice,
  PermissionDenied,
  RelativeTime,
  runPrimaryAction,
  SectionCard,
  StatusBadge,
} from ".";

afterEach(() => {
  useSessionStore.setState({ status: "booting", session: null });
});

describe("badges", () => {
  it("draws two labels in one pill, each in its own element, named with both", () => {
    const { container } = render(<DemoBadge kind="mock" also="synthetic" />);
    expect(container.querySelectorAll('[data-slot="badge"]')).toHaveLength(1);
    expect(screen.getByText("Mock")).toBeVisible();
    expect(screen.getByText("Synthetic demo data")).toBeVisible();
    expect(
      screen.getByRole("group", { name: "Mock, Synthetic demo data" }),
    ).toBeVisible();
  });

  it("says Mock, Mock AI and Synthetic demo data", () => {
    render(
      <>
        <DemoBadge kind="mock" />
        <DemoBadge kind="mockAi" />
        <DemoBadge kind="synthetic" />
      </>,
    );
    expect(screen.getByText("Mock")).toBeInTheDocument();
    expect(screen.getByText("Mock AI")).toBeInTheDocument();
    expect(screen.getByText("Synthetic demo data")).toBeInTheDocument();
  });

  it("gives a status its words and an icon, not colour alone", () => {
    const { container } = render(
      <StatusBadge tone="warning">Waiting for approval</StatusBadge>,
    );
    expect(screen.getByText("Waiting for approval")).toBeInTheDocument();
    expect(container.querySelector("svg")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });

  it("says the classification level in words, for a screen reader with what it is about", () => {
    render(<ClassificationBadge level="restricted" />);
    const badge = screen.getByText("Restricted");
    expect(badge).toHaveTextContent(/^Classification: Restricted$/);
    // An element with no role may not carry a label: some readers skip it.
    expect(badge).not.toHaveAttribute("aria-label");
    expect(screen.getByText("Classification:")).toHaveClass("sr-only");
  });
});

describe("MaskedValue", () => {
  it("never puts a hidden value in the page, and explains why on request", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <MaskedValue
        value="000-000000-0"
        reason="bankDetails"
        visibleTo="Finance"
      />,
    );
    expect(container).not.toHaveTextContent("000-000000-0");
    expect(screen.getByLabelText("Hidden")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Why is this hidden?" }),
    );
    expect(
      await screen.findByText(/Bank details are hidden unless/),
    ).toBeInTheDocument();
    expect(screen.getByText("Who can see it: Finance")).toBeInTheDocument();
  });

  it("shows the value when it is not masked", () => {
    render(<MaskedValue masked={false} value="USD 4.35" />);
    expect(screen.getByText("USD 4.35")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Why is this hidden?" }),
    ).toBeNull();
  });
});

describe("ConfidenceBadge", () => {
  it("says Requires approval even at 99 percent", () => {
    render(<ConfidenceBadge confidence={0.99} />);
    expect(screen.getByText("Confidence 99%")).toBeInTheDocument();
    expect(screen.getByText("Requires approval")).toBeInTheDocument();
  });

  it("bands low scores and clears the notice once a person approved", () => {
    const { rerender } = render(<ConfidenceBadge confidence={0.42} />);
    expect(
      screen.getByText(/Confidence 42%/).closest("[data-band]"),
    ).toHaveAttribute("data-band", "low");
    rerender(<ConfidenceBadge confidence={0.42} approved />);
    expect(screen.queryByText("Requires approval")).toBeNull();
    expect(screen.getByText("Approved by a person")).toBeInTheDocument();
  });
});

describe("AuditLink", () => {
  function renderLink() {
    return render(
      <MemoryRouter>
        <AuditLink entity="order" id="o-1" subject="order SO-1" />
      </MemoryRouter>,
    );
  }

  it("links to the audit trail for people who may read it", () => {
    useSessionStore.getState().setSession(sessionFor("SYSTEM_ADMIN"));
    renderLink();
    const link = screen.getByRole("link", {
      name: "View audit trail for order SO-1",
    });
    expect(link).toHaveAttribute("href", "/audit?entity=order&id=o-1");
  });

  it("is absent for a role that cannot read the audit log", () => {
    useSessionStore.getState().setSession(sessionFor("WAREHOUSE"));
    renderLink();
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("RelativeTime", () => {
  const now = new Date("2026-11-01T12:00:00Z");

  it("words a past and a future time", () => {
    expect(formatRelative(new Date("2026-11-01T11:55:00Z"), now)).toBe(
      "5 minutes ago",
    );
    expect(formatRelative(new Date("2026-11-03T12:00:00Z"), now)).toBe(
      "in 2 days",
    );
    expect(formatRelative(new Date("2026-10-31T12:00:00Z"), now)).toBe(
      "yesterday",
    );
    expect(formatRelative(now, now)).toBe("now");
  });

  it("words a time less than a minute ahead as now, and a minute ahead as in 1 minute", () => {
    const ahead = (seconds: number) =>
      formatRelative(new Date(now.getTime() + seconds * 1000), now);
    expect(ahead(2)).toBe("now");
    expect(ahead(59)).toBe("now");
    expect(ahead(60)).toBe("in 1 minute");
    expect(ahead(-2)).toBe("2 seconds ago");
  });

  it("keeps the exact time in the markup", () => {
    render(<RelativeTime value="2026-11-01T11:00:00Z" now={now} />);
    const time = screen.getByText("1 hour ago");
    expect(time).toHaveAttribute("datetime", "2026-11-01T11:00:00.000Z");
    expect(time).toHaveAttribute("title");
  });

  it("does not crash on a bad date", () => {
    render(<RelativeTime value="not a date" now={now} />);
    expect(screen.getByText("Unknown time")).toBeInTheDocument();
  });
});

describe("CopyButton", () => {
  it("copies the value and says so", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    // user-event installs its own clipboard; spy on it after setup.
    vi.spyOn(navigator.clipboard, "writeText").mockImplementation(writeText);
    render(<CopyButton value="trace-123" what="trace ID" />);
    await user.click(screen.getByRole("button", { name: "Copy trace ID" }));
    expect(writeText).toHaveBeenCalledWith("trace-123");
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });

  it("says when the clipboard refuses", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(
      new Error("denied"),
    );
    render(<CopyButton value="x" />);
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(await screen.findByText(/Could not copy/)).toBeInTheDocument();
  });
});

describe("page layout and states", () => {
  it("lays out a header and a labelled section card", () => {
    render(
      <>
        <PageHeader title="Orders" description="All orders" />
        <SectionCard title="Lines" actions={<button type="button">Add</button>}>
          body
        </SectionCard>
      </>,
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Orders" }),
    ).toBeInTheDocument();
    const card = screen.getByRole("region", { name: "Lines" });
    expect(within(card).getByRole("button", { name: "Add" })).toBeVisible();
  });

  it("names the samples beside the count of a list, and never adds them to it", () => {
    const { rerender } = render(
      <PageHeader title="Exceptions" total={2} samples={13} />,
    );
    expect(screen.getByText("2 records")).toBeInTheDocument();
    expect(screen.getByText("13 samples")).toBeVisible();
    rerender(<PageHeader title="Exceptions" total={1} samples={1} />);
    expect(screen.getByText("1 record")).toBeInTheDocument();
    expect(screen.getByText("1 sample")).toBeVisible();
    rerender(<PageHeader title="Customers" total={64} />);
    expect(screen.queryByText(/sample/)).toBeNull();
  });

  it("puts the one primary last in the head, as a link with its N hint when it has an href", () => {
    render(
      <MemoryRouter>
        <PageHeader
          title="Orders"
          total={3}
          actions={<button type="button">Upload a PO</button>}
          primaryAction={{
            label: "New order",
            href: "/orders/new",
            onRun: () => undefined,
          }}
        />
      </MemoryRouter>,
    );
    const buttons = within(
      screen.getByRole("banner", { hidden: true }),
    ).queryAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Upload a PO"]);
    const link = screen.getByRole("link", { name: /New order/ });
    expect(link).toHaveAttribute("href", "/orders/new");
    expect(link).toHaveAttribute("aria-keyshortcuts", "N");
    expect(link).toHaveTextContent(/N$/);
    // The hint is as clear as the name: at 80% it was under 4.5:1 (#737).
    expect(within(link).getByText("N").className).not.toContain("opacity");
    expect(link.dataset.variant).toBe("default");
    const actions = link.parentElement;
    expect(actions?.lastElementChild).toBe(link);
  });

  it("keeps a busy primary focusable and says so, and neither a press nor the N key runs it", async () => {
    const onRun = vi.fn();
    render(
      <MemoryRouter>
        <PageHeader
          title="Connectors"
          primaryAction={{ label: "Check connections", onRun, busy: true }}
        />
      </MemoryRouter>,
    );
    const button = screen.getByRole("button", { name: /Check connections/ });
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button);
    expect(button).toHaveFocus();
    expect(runPrimaryAction()).toBe(false);
    expect(onRun).not.toHaveBeenCalled();
  });

  it("announces loading once", () => {
    render(<LoadingState />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
  });

  it("empty offers the next action", () => {
    render(
      <EmptyState
        title="No orders yet"
        action={<button type="button">Upload</button>}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "No orders yet" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Upload" })).toBeVisible();
  });

  it("error shows words from the code, the trace id, and retries", async () => {
    const onRetry = vi.fn();
    const user = userEvent.setup();
    render(
      <ErrorPanel
        error={
          new ApiError("INTERNAL_ERROR", "raw server text", 500, "trace-9")
        }
        onRetry={onRetry}
      />,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("The server had a problem");
    expect(alert).not.toHaveTextContent("raw server text");
    expect(alert).toHaveTextContent("trace-9");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("error panel has a labelled copy button and is marked as a failure", () => {
    render(
      <ErrorPanel
        error={new ApiError("INTERNAL_ERROR", "raw", 500, "trace-9")}
      />,
    );
    const copy = screen.getByRole("button", { name: /^Copy .*ID$/i });
    // The visible word is part of the accessible name (WCAG 2.5.3, label in name).
    expect(copy).toHaveTextContent("Copy");
    expect(screen.getByRole("alert").firstElementChild).toHaveAttribute(
      "data-tone",
      "danger",
    );
  });

  it("copy button without a label stays an icon", () => {
    render(<CopyButton value="x" what="trace ID" />);
    expect(
      screen.getByRole("button", { name: "Copy trace ID" }).textContent,
    ).toBe("");
  });

  it("partial says the data may be incomplete", () => {
    render(<PartialNotice />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Some of this is missing",
    );
  });

  it("permission denied is a plain statement", () => {
    render(<PermissionDenied />);
    expect(
      screen.getByRole("heading", { name: "You do not have access to this" }),
    ).toBeVisible();
  });

  it("has no accessibility violations across the pieces", async () => {
    useSessionStore.getState().setSession(sessionFor("SYSTEM_ADMIN"));
    const { container } = render(
      <MemoryRouter>
        <PageHeader title="Orders" meta={<DemoBadge kind="mock" />} />
        <SectionCard title="Details">
          <MaskedValue />
          <ConfidenceBadge confidence={0.8} />
          <ClassificationBadge level="internal" />
          <AuditLink entity="order" id="1" />
          <CopyButton value="x" what="reference" />
          <ErrorPanel error={new Error("x")} onRetry={() => undefined} />
          <PermissionDenied />
          <PartialNotice onRetry={() => undefined} />
          <EmptyState />
        </SectionCard>
      </MemoryRouter>,
    );
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("OperationLog", () => {
  const now = new Date("2026-11-01T12:00:00Z");
  const rows = [
    {
      id: "1",
      at: "2026-11-01T11:00:00Z",
      user: "Priya Nair",
      ip: "192.0.2.10",
      change: "Changed the unit price from 4.20 to 4.35",
    },
  ];

  it("lists time, user, IP and what changed, and labels demo data", async () => {
    const { container } = render(<OperationLog rows={rows} demo now={now} />);
    const table = screen.getByRole("table");
    for (const name of ["Time", "User", "IP address", "What changed"]) {
      expect(
        within(table).getByRole("columnheader", { name }),
      ).toBeInTheDocument();
    }
    expect(within(table).getByText("1 hour ago")).toBeInTheDocument();
    expect(within(table).getByText("192.0.2.10")).toBeInTheDocument();
    expect(screen.getByText("Synthetic demo data")).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("hides the demo label for real rows, and covers empty and loading", async () => {
    const { rerender } = render(<OperationLog rows={rows} now={now} />);
    expect(screen.queryByText("Synthetic demo data")).toBeNull();
    rerender(<OperationLog rows={[]} />);
    expect(screen.getByText("No changes recorded yet.")).toBeInTheDocument();
    rerender(<OperationLog rows={[]} loading />);
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("Loading");
    });
  });
});
