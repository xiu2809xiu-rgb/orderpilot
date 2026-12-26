import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, delay, http } from "msw";
import { MemoryRouter } from "react-router";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ConnectorSummary } from "@orderpilot/shared";
import i18n from "@/i18n";
import { ERROR_HTTP_STATUS } from "@orderpilot/shared";
import { getConnectorsListMockHandler } from "@/lib/api/generated/endpoints/connectors/connectors.msw";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { errorBody, sessionFor } from "@/test/fixtures";
import { server } from "@/test/server";
import ConnectorsPage from "./ConnectorsPage";

const RECORD_KINDS = [
  "items",
  "customers",
  "vendors",
  "vendorBankAccounts",
  "stockLevels",
] as const;
const APP_KINDS = [
  "salesOrders",
  "purchaseOrders",
  "sprs",
  "lastAgreedPrices",
] as const;

function connector(over: Partial<ConnectorSummary> = {}): ConnectorSummary {
  const source = over.source ?? "business-central";
  return {
    key: "business-central",
    label: "Mock Business Central (Synthetic demo data)",
    source,
    mock: true,
    writes:
      source === "synthetic" ? ("none" as const) : ("after-approval" as const),
    status: "up",
    detail: "Business Central answered",
    checkedAt: new Date(Date.now() - 120_000).toISOString(),
    answeredAt: new Date(Date.now() - 120_000).toISOString(),
    kinds: [
      ...RECORD_KINDS.map((kind) => ({
        kind,
        owner:
          source === "synthetic"
            ? ("synthetic" as const)
            : ("connector" as const),
      })),
      ...APP_KINDS.map((kind) => ({ kind, owner: "synthetic" as const })),
    ],
    ...over,
  };
}

const list = (...rows: ConnectorSummary[]) => ({ data: rows });

function fail(code: keyof typeof ERROR_HTTP_STATUS, traceId = "trace-test-1") {
  return HttpResponse.json(errorBody(code, traceId), {
    status: ERROR_HTTP_STATUS[code],
  });
}

function open() {
  useSessionStore.getState().setSession(sessionFor("SYSTEM_ADMIN"));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/connectors"]}>
        <ConnectorsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeAll(async () => {
  await i18n.loadNamespaces(["connectors", "common", "components"]);
});
beforeEach(() => {
  server.resetHandlers();
});

describe("the connectors page", () => {
  it("shows a skeleton while loading", async () => {
    server.use(
      http.get("*/api/v1/connectors", async () => {
        await delay("infinite");
        return HttpResponse.json(list());
      }),
    );
    open();
    expect(
      await screen.findByText("Loading the connectors"),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Connectors",
    );
  });

  it("shows that writes need an approval", async () => {
    server.use(getConnectorsListMockHandler(list(connector())));
    open();
    await screen.findByRole("heading", {
      name: "Mock Business Central (Synthetic demo data)",
    });
    expect(screen.getByText("Writes:")).toBeInTheDocument();
    expect(
      screen.getByText("only after a preview and an approval"),
    ).toBeInTheDocument();
  });

  it("shows writes as not available for the synthetic source", async () => {
    server.use(
      getConnectorsListMockHandler(
        list(connector({ source: "synthetic", key: "offline" })),
      ),
    );
    open();
    await screen.findByRole("heading", {
      name: "Mock Business Central (Synthetic demo data)",
    });
    expect(screen.getByText("not available")).toBeInTheDocument();
    expect(
      screen.queryByText("only after a preview and an approval"),
    ).not.toBeInTheDocument();
  });

  it("shows an Up connector with its times and kinds", async () => {
    server.use(getConnectorsListMockHandler(list(connector())));
    const view = open();
    const card = await screen.findByRole("heading", {
      name: "Mock Business Central (Synthetic demo data)",
    });
    expect(card).toBeInTheDocument();
    expect(screen.getByText("Up")).toBeInTheDocument();
    expect(screen.getByText("Business Central answered")).toBeInTheDocument();
    expect(screen.getByText("Last answered")).toBeInTheDocument();
    expect(screen.getByText("Last checked")).toBeInTheDocument();
    expect(screen.getAllByText("2 minutes ago")).toHaveLength(2);
    const table = screen.getByRole("table", {
      name: "Which records are read through this connector",
    });
    expect(within(table).getAllByRole("row")).toHaveLength(1 + 9);
    expect(
      within(table).getAllByText("Read through this connector"),
    ).toHaveLength(5);
    expect(
      within(table).getAllByText("OrderPilot's own synthetic data"),
    ).toHaveLength(4);
    expect(screen.getByText("Business Central")).toBeInTheDocument();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("shows the mock badge for a mock connector and none for a real one", async () => {
    server.use(
      getConnectorsListMockHandler(
        list(
          connector(),
          connector({ key: "other", label: "A real system", mock: false }),
        ),
      ),
    );
    open();
    await screen.findByRole("heading", { name: "A real system" });
    expect(screen.getAllByText("Mock")).toHaveLength(1);
  });

  it("shows Degraded and Down with the fixed phrase", async () => {
    server.use(
      getConnectorsListMockHandler(
        list(
          connector({
            status: "degraded",
            detail: "A custom field is missing: see the T-2 checklist",
          }),
          connector({
            key: "second",
            label: "Second",
            status: "down",
            detail: "The sign-in was refused",
          }),
        ),
      ),
    );
    open();
    expect(await screen.findByText("Degraded")).toBeInTheDocument();
    expect(screen.getByText("Down")).toBeInTheDocument();
    expect(
      screen.getByText("A custom field is missing: see the T-2 checklist"),
    ).toBeInTheDocument();
    expect(screen.getByText("The sign-in was refused")).toBeInTheDocument();
  });

  it("says Never when nothing has been checked", async () => {
    server.use(
      getConnectorsListMockHandler(
        list(
          connector({
            status: "unknown",
            detail: null,
            checkedAt: null,
            answeredAt: null,
          }),
        ),
      ),
    );
    open();
    expect(await screen.findByText("Not checked yet")).toBeInTheDocument();
    expect(screen.getAllByText("Never")).toHaveLength(2);
  });

  it("shows no phrase beside the status when there is none", async () => {
    server.use(getConnectorsListMockHandler(list(connector({ detail: null }))));
    open();
    expect(await screen.findByText("Up")).toBeInTheDocument();
    expect(screen.queryByText("Business Central answered")).toBeNull();
  });

  it("says no connector is configured for an empty list", async () => {
    server.use(getConnectorsListMockHandler(list()));
    open();
    expect(
      await screen.findByText("No connector is configured"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Check connections/ }),
    ).toBeDisabled();
  });

  it("shows the error with the trace id and retries", async () => {
    server.use(
      http.get("*/api/v1/connectors", () =>
        fail("INTERNAL_ERROR", "trace-load-7"),
      ),
    );
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("trace-load-7");
    server.use(getConnectorsListMockHandler(list(connector())));
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", {
        name: "Mock Business Central (Synthetic demo data)",
      }),
    ).toBeInTheDocument();
  });

  it("shows permission denied for a 403", async () => {
    server.use(http.get("*/api/v1/connectors", () => fail("FORBIDDEN")));
    open();
    expect(
      await screen.findByText("Only the System admin can see the connectors."),
    ).toBeInTheDocument();
  });

  it("keeps the check focused and busy while it runs, and ignores a second press", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let posts = 0;
    server.use(
      getConnectorsListMockHandler(list(connector())),
      http.post("*/api/v1/connectors/:key/check", async () => {
        posts += 1;
        await held;
        return HttpResponse.json({ data: connector() });
      }),
    );
    open();
    await screen.findByText("Up");
    const button = screen.getByRole("button", { name: /Check connections/ });
    await userEvent.click(button);
    await waitFor(() => {
      expect(button).toHaveAttribute("aria-busy", "true");
    });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
    expect(screen.getByText("Checking connections")).toBeInTheDocument();
    await userEvent.click(button);
    expect(posts).toBe(1);
    release();
    await waitFor(() => {
      expect(button).not.toHaveAttribute("aria-busy");
    });
    expect(button).not.toHaveAttribute("aria-disabled");
    expect(button).toHaveFocus();
  });

  it("says the check failed with the trace id, and leaves the other connector's result", async () => {
    server.use(
      getConnectorsListMockHandler(
        list(
          connector(),
          connector({
            key: "second",
            label: "Second",
            detail: "Second answered",
          }),
        ),
      ),
      http.post("*/api/v1/connectors/:key/check", ({ params }) =>
        params.key === "business-central"
          ? fail("UPSTREAM_UNAVAILABLE", "trace-check-9")
          : HttpResponse.json({ data: connector({ key: "second" }) }),
      ),
    );
    open();
    await screen.findByText("Second answered");
    await userEvent.click(
      screen.getByRole("button", { name: /Check connections/ }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The check did not run");
    expect(alert).toHaveTextContent("trace-check-9");
    // One failure never hides the other card.
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByText("Second answered")).toBeInTheDocument();
  });

  it("shows no address, key or company name", async () => {
    server.use(getConnectorsListMockHandler(list(connector())));
    const view = open();
    await screen.findByText("Up");
    const text = view.container.textContent;
    for (const forbidden of [
      "http://",
      "https://",
      "secret",
      "tenant",
      "SPECTRA-MOCK",
    ]) {
      expect(text.includes(forbidden), forbidden).toBe(false);
    }
  });
});
