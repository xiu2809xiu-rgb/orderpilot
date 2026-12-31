import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import {
  DOCUMENT_STATES,
  type DocumentListRow,
  type DocumentState,
  type Role,
} from "@orderpilot/shared";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import i18n from "@/i18n";
import { DeleteUpload } from "@/features/directions/screens/upload/DeleteUpload";
import { apiClient } from "@/lib/api/instance";
import { loadRecordTabs } from "@/lib/loadRecordTabs";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { choose } from "@/test/choose";
import { errorBody, sessionFor } from "@/test/fixtures";
import { pressTwice } from "@/test/pressTwice";
import { server } from "@/test/server";
import DocumentsPage from "./DocumentsPage";

const LIST = "*/api/v1/documents";
const ID = (n: number) =>
  `0192b2b0-0000-7000-8000-${String(n).padStart(12, "0")}`;

function document_(
  n: number,
  state: DocumentState = "needs_review",
  over: Partial<DocumentListRow> = {},
): DocumentListRow {
  return {
    id: ID(n),
    name: `synthetic order ${String(n).padStart(4, "0")}.pdf`,
    kind: "pdf",
    byteSize: 86_016,
    state,
    createdAt: new Date(Date.now() - n * 60_000).toISOString(),
    type: null,
    typeDecided: false,
    company: null,
    customerNo: null,
    poNo: null,
    documentNo: null,
    documentDate: null,
    amount: null,
    currency: null,
    valuesConfirmed: false,
    orderNo: null,
    orderLink: null,
    storedBy: "SUPPORT",
    foundParts: [],
    ...over,
  };
}

function page(rows: DocumentListRow[], total = rows.length) {
  return { data: rows, meta: { page: 1, pageSize: 25, total, close: false } };
}

beforeAll(async () => {
  await i18n.loadNamespaces([
    "documents",
    "common",
    "components",
    "list-page",
    "directions-intake",
  ]);
});

beforeEach(() => {
  document.cookie = "op_csrf=csrf-token-1";
  apiClient.markSessionStarted();
});

afterEach(() => {
  vi.unstubAllEnvs();
  apiClient.reset();
});

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

function signIn(role: Role, demo = true) {
  useSessionStore.setState({
    status: "active",
    session: { ...sessionFor(role), demo },
  });
}

function tree(path: string, client: QueryClient) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/documents" element={<DocumentsPage />} />
          <Route path="/upload" element={<Where />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const newClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

function renderAt(path = "/documents", role: Role = "SUPPORT", demo = true) {
  signIn(role, demo);
  return render(tree(path, newClient()));
}

function answer(rows: DocumentListRow[], total = rows.length) {
  const seen: string[] = [];
  server.use(
    http.get(LIST, ({ request }) => {
      seen.push(new URL(request.url).search);
      return HttpResponse.json(page(rows, total));
    }),
  );
  return seen;
}

describe("the Documents page", () => {
  it("lists each document with its name, state, time, kind and size, the name linking to its review page", async () => {
    answer([document_(1), document_(2, "confirmed")]);
    const view = renderAt();
    const link = await screen.findByRole("link", {
      name: "synthetic order 0001.pdf",
    });
    expect(link).toHaveAttribute("href", `/upload?document=${ID(1)}`);
    const row = link.closest("tr");
    if (!row) throw new Error("the link is in no row");
    expect(within(row).getByText("Needs review")).toBeVisible();
    expect(within(row).getByText("PDF")).toBeVisible();
    expect(within(row).getByText("84 KB")).toBeVisible();
    expect(within(row).getByText(/ago|minute/)).toBeVisible();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("says each of the six states in its own words", async () => {
    answer(DOCUMENT_STATES.map((state, i) => document_(i + 1, state)));
    renderAt();
    await screen.findByRole("link", { name: "synthetic order 0001.pdf" });
    const words = [
      "Uploaded",
      "Reading",
      "Needs review",
      "Confirmed",
      "Unsupported",
      "Failed",
    ];
    for (const [i, word] of words.entries()) {
      const link = screen.getByRole("link", {
        name: `synthetic order ${String(i + 1).padStart(4, "0")}.pdf`,
      });
      const row = link.closest("tr");
      if (!row) throw new Error("the link is in no row");
      expect(within(row).getByText(word)).toBeVisible();
    }
  });

  it("names the next step on an empty page for a person who may upload, with a link to upload", async () => {
    answer([]);
    const view = renderAt();
    expect(await screen.findByText("No documents yet")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Upload a document" }),
    ).toHaveAttribute("href", "/upload");
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("tells a role that does not upload why its page is empty, with no upload link", async () => {
    answer([]);
    renderAt("/documents", "WAREHOUSE");
    expect(await screen.findByText("No documents yet")).toBeVisible();
    expect(
      screen.getByText(/Your role does not upload documents/),
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "Upload a document" }),
    ).toBeNull();
  });

  it("gives no link and no row menu where the session cannot open the review page", async () => {
    answer([document_(1)]);
    const { unmount } = renderAt("/documents", "WAREHOUSE");
    expect(await screen.findByText("synthetic order 0001.pdf")).toBeVisible();
    expect(screen.queryByRole("link", { name: /synthetic order/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Actions for/ })).toBeNull();
    unmount();

    // A password sign-in on a production build has no upload page either.
    vi.stubEnv("DEV", false);
    renderAt("/documents", "SUPPORT", false);
    expect(await screen.findByText("synthetic order 0001.pdf")).toBeVisible();
    expect(screen.queryByRole("link", { name: /synthetic order/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Actions for/ })).toBeNull();
  });

  it("sends the state in the address to the server, and a state picked goes to the address and to page 1", async () => {
    const seen = answer([document_(1)]);
    renderAt("/documents?state=needs_review&page=2");
    await screen.findByText("synthetic order 0001.pdf");
    expect(seen[0]).toContain("state=needs_review");
    expect(seen[0]).toContain("page=2");
    await choose(
      userEvent,
      screen.getByRole("combobox", { name: "State" }),
      "Failed",
    );
    await waitFor(() => {
      expect(seen.at(-1)).toContain("state=failed");
    });
    expect(seen.at(-1)).toContain("page=1");
    expect(screen.getAllByTestId("where")[0]).toHaveTextContent("state=failed");
  });

  it("drops a state the address cannot hold", async () => {
    const seen = answer([document_(1)]);
    renderAt("/documents?state=DELETED");
    await screen.findByText("synthetic order 0001.pdf");
    expect(seen.every((search) => !search.includes("state="))).toBe(true);
  });

  it("ignores a search in the address: no Search chip, no search in the request, and an empty list says No documents yet", async () => {
    const seen = answer([]);
    renderAt("/documents?search=x");
    expect(await screen.findByText("No documents yet")).toBeVisible();
    expect(screen.queryByText(/Search: x/)).toBeNull();
    expect(seen.every((search) => !search.includes("search="))).toBe(true);
  });

  it("asks for page 2 from the pagination", async () => {
    const seen = answer([document_(1)], 60);
    renderAt();
    await screen.findByText("synthetic order 0001.pdf");
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => {
      expect(seen.at(-1)).toContain("page=2");
    });
  });

  it("shows the loading skeleton while the first page loads", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get(LIST, async () => {
        await gate;
        return HttpResponse.json(page([document_(1)]));
      }),
    );
    renderAt();
    expect(await screen.findByRole("table")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    release();
    expect(await screen.findByText("synthetic order 0001.pdf")).toBeVisible();
  });

  it("shows the error with its trace id and a retry, and asks again on Try again", async () => {
    let fail = true;
    server.use(
      http.get(LIST, () =>
        fail
          ? HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-docs-1"), {
              status: 500,
            })
          : HttpResponse.json(page([document_(1)])),
      ),
    );
    const view = renderAt();
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("trace-docs-1")).toBeInTheDocument();
    expect(await axeViolations(view.container)).toEqual([]);
    fail = false;
    await userEvent.click(
      within(alert).getByRole("button", { name: "Try again" }),
    );
    expect(await screen.findByText("synthetic order 0001.pdf")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("replaces cached rows with the error when a return visit's refetch fails, and Try again brings them back", async () => {
    let fail = false;
    server.use(
      http.get(LIST, () =>
        fail
          ? HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-docs-2"), {
              status: 500,
            })
          : HttpResponse.json(page([document_(1)])),
      ),
    );
    signIn("SUPPORT");
    const client = newClient();
    const first = render(tree("/documents", client));
    await screen.findByText("synthetic order 0001.pdf");
    first.unmount();
    fail = true;
    render(tree("/documents", client));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("trace-docs-2")).toBeInTheDocument();
    expect(screen.queryByText("synthetic order 0001.pdf")).toBeNull();
    fail = false;
    await userEvent.click(
      within(alert).getByRole("button", { name: "Try again" }),
    );
    expect(await screen.findByText("synthetic order 0001.pdf")).toBeVisible();
  });

  it("says permission denied when the server refuses the role", async () => {
    server.use(
      http.get(LIST, () =>
        HttpResponse.json(errorBody("FORBIDDEN", "trace-docs-3"), {
          status: 403,
        }),
      ),
    );
    renderAt();
    expect(
      await screen.findByText("You do not have access to this"),
    ).toBeVisible();
  });

  it("says Unknown for a kind it does not know", async () => {
    answer([document_(1, "unsupported", { kind: null })]);
    renderAt();
    await screen.findByText("synthetic order 0001.pdf");
    expect(screen.getByText("Unknown")).toBeVisible();
  });

  it("opens the review page from View in the row menu, and a click on another cell of the row stays on the list", async () => {
    answer([document_(1)]);
    renderAt();
    await screen.findByText("synthetic order 0001.pdf");
    const row = screen
      .getByRole("link", { name: "synthetic order 0001.pdf" })
      .closest("tr");
    if (!row) throw new Error("the link is in no row");
    const state = within(row).getByText("Needs review");
    await userEvent.click(state);
    await userEvent.keyboard("{Control>}");
    await userEvent.click(state);
    await userEvent.keyboard("{/Control}");
    // A row that opened a page would do it once the tab logic has loaded.
    await act(async () => {
      await loadRecordTabs();
    });
    expect(screen.getAllByTestId("where")[0]).toHaveTextContent("/documents");
    await userEvent.click(
      screen.getByRole("button", {
        name: "Actions for synthetic order 0001.pdf",
      }),
    );
    const menu = await screen.findByRole("menu");
    await userEvent.click(within(menu).getByRole("menuitem", { name: "View" }));
    await waitFor(() => {
      expect(screen.getAllByTestId("where")[0]).toHaveTextContent(
        `/upload?document=${ID(1)}`,
      );
    });
  });
});

describe("a delete on the review page", () => {
  it.each([
    ["answered 204", 204],
    ["answered 404", 404],
  ])(
    "never draws an upload deleted on its review page when the list is opened again, for a delete %s",
    async (_name, status) => {
      let listAnswers = 0;
      let release: () => void = () => undefined;
      let hold: Promise<void> | null = null;
      server.use(
        http.get(LIST, async () => {
          listAnswers += 1;
          if (hold) await hold;
          return HttpResponse.json(
            page(listAnswers === 1 ? [document_(1)] : []),
          );
        }),
        http.delete(`*/api/v1/documents/${ID(1)}`, () =>
          status === 204
            ? new HttpResponse(null, { status: 204 })
            : HttpResponse.json(errorBody("NOT_FOUND", "trace-gone"), {
                status: 404,
              }),
        ),
      );
      signIn("SUPPORT");
      const client = newClient();
      const first = render(tree("/documents", client));
      await screen.findByText("synthetic order 0001.pdf");
      first.unmount();

      const deleted = vi.fn();
      const del = render(
        <QueryClientProvider client={client}>
          <DeleteUpload
            documentId={ID(1)}
            status="NEEDS_REVIEW"
            onDeleted={deleted}
          />
        </QueryClientProvider>,
      );
      await userEvent.click(
        screen.getByRole("button", { name: "Delete upload" }),
      );
      const dialog = await screen.findByRole("dialog");
      pressTwice(
        within(dialog).getByRole("button", { name: "Hold to delete" }),
      );
      await waitFor(() => {
        expect(deleted).toHaveBeenCalled();
      });
      del.unmount();

      hold = new Promise<void>((resolve) => {
        release = resolve;
      });
      render(tree("/documents", client));
      // The cache holds nothing of the deleted upload: the first draw is the skeleton.
      expect(await screen.findByRole("table")).toHaveAttribute(
        "aria-busy",
        "true",
      );
      expect(screen.queryByText("synthetic order 0001.pdf")).toBeNull();
      release();
      expect(await screen.findByText("No documents yet")).toBeVisible();
    },
  );
});
