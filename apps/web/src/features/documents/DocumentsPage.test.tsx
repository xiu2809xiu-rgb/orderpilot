import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { DOCUMENT_STATES } from "@orderpilot/shared";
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
import { createQueryClient } from "@/lib/query";
import { axeViolations } from "@/test/axe";
import { choose } from "@/test/choose";
import {
  errorBody,
  passwordSessionFor,
  sessionFor,
  sessionWithout,
} from "@/test/fixtures";
import { pressTwice } from "@/test/pressTwice";
import { server } from "@/test/server";
import {
  answer,
  confirmedPo,
  documentPage,
  documentRow,
  documentsAt,
  ID,
  LIST,
  MASKED,
  newClient,
  offer,
  PAGE_WORDS,
  readInvoice,
  renderDocuments,
  rowOf,
  signIn,
  whereItIs,
} from "./documentsTestKit";

const FILE = "synthetic order 0001.pdf";

/** The columns of the page for a person who has chosen none. */
const SHOWN = [
  "Document",
  "Company",
  "State",
  "Document date",
  "Amount",
  "Order",
  "Row actions",
];

const headings = () =>
  screen.getAllByRole("columnheader").map((head) => head.textContent);

beforeAll(async () => {
  await i18n.loadNamespaces([...PAGE_WORDS, "directions-intake"]);
});

beforeEach(() => {
  document.cookie = "op_csrf=csrf-token-1";
  apiClient.markSessionStarted();
  offer();
});

afterEach(() => {
  vi.unstubAllEnvs();
  apiClient.reset();
  // The columns that a test chose.
  localStorage.clear();
});

describe("the Documents page", () => {
  it("tells one document from the next: its number, what it is, whose, where it stands, its date, its amount and its order", async () => {
    answer([confirmedPo(1), readInvoice(2), documentRow(3)]);
    const view = renderDocuments();
    const cellsOf = async (title: string) =>
      within(await rowOf(title))
        .getAllByRole("cell")
        .map((cell) => cell.textContent);
    expect(await cellsOf("PO-4500123")).toEqual([
      "PO-4500123Customer PO",
      "Quillon TradingC-0036",
      "Confirmed",
      "17 Dec 2026",
      "USD 7,862.10",
      "SO-20261202-0001",
      "",
    ]);
    expect(await cellsOf("PI-7731")).toEqual([
      "PI-7731Proforma invoice for PO 4500124",
      "Barrow Components",
      "Needs reviewRead by AI",
      "18 Dec 2026",
      "SGD 1,200.00",
      "",
      "",
    ]);
    expect(await cellsOf("synthetic order 0003.pdf")).toEqual([
      "synthetic order 0003.pdf",
      "",
      "Needs review",
      "",
      "",
      "",
      "",
    ]);
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("links a document to its review page, with the name of its file as the tooltip", async () => {
    answer([confirmedPo(1)]);
    renderDocuments();
    const link = await screen.findByRole("link", { name: "PO-4500123" });
    expect(link).toHaveAttribute("href", `/upload?document=${ID(1)}`);
    expect(link).toHaveAttribute("title", FILE);
  });

  it("links the order for a person who may read orders, and only names it for one who may not", async () => {
    answer([confirmedPo(1)]);
    const view = renderDocuments();
    expect(
      await screen.findByRole("link", { name: "SO-20261202-0001" }),
    ).toHaveAttribute("href", "/orders/SO-20261202-0001");
    view.unmount();

    renderDocuments("/documents", sessionWithout("SUPPORT", "orders.read"));
    expect(await screen.findByText("SO-20261202-0001")).toBeVisible();
    expect(screen.queryByRole("link", { name: /^SO-/ })).toBeNull();
    expect(screen.getByRole("link", { name: "PO-4500123" })).toBeVisible();
  });

  it("hides an amount that the server kept back, and says why", async () => {
    answer([confirmedPo(1, { amount: MASKED })]);
    const view = renderDocuments("/documents", "WAREHOUSE");
    const row = await rowOf("PO-4500123");
    expect(within(row).getByRole("img", { name: "Hidden" })).toBeVisible();
    await userEvent.click(
      within(row).getByRole("button", { name: "Why is this hidden?" }),
    );
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Prices are hidden unless your role works with pricing.",
    );
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("shows when it came in, the file, its kind and who stored it once a person asks for them under Columns", async () => {
    answer([confirmedPo(1)]);
    renderDocuments();
    await rowOf("PO-4500123");
    expect(headings()).toEqual(SHOWN);
    await userEvent.click(screen.getByRole("button", { name: "Columns" }));
    // What a document goes by cannot be taken away.
    expect(screen.queryByRole("checkbox", { name: "Document" })).toBeNull();
    for (const name of [
      "Uploaded",
      "PO number",
      "File",
      "Kind",
      "Size",
      "Stored by",
    ]) {
      await userEvent.click(screen.getByRole("checkbox", { name }));
    }
    await userEvent.keyboard("{Escape}");
    const cells = within(await rowOf("SO-20261202-0001")).getAllByRole("cell");
    expect(cells.slice(6, 12).map((cell) => cell.textContent)).toEqual([
      "1 minute ago",
      "PO-4500123",
      FILE,
      "PDF",
      "84 KB",
      "Support",
    ]);
  });

  it("starts with its own columns for a person who chose some in the list that this page had before", async () => {
    localStorage.setItem(
      `op.table.documents.${sessionFor("SUPPORT").user.id}`,
      JSON.stringify({ hidden: ["size"], order: null, saved: [] }),
    );
    answer([confirmedPo(1)]);
    renderDocuments();
    await rowOf("PO-4500123");
    expect(headings()).toEqual(SHOWN);
  });

  it("names the menu of a row by the document's number", async () => {
    answer([confirmedPo(1)]);
    renderDocuments();
    expect(
      await screen.findByRole("button", { name: "Actions for PO-4500123" }),
    ).toBeVisible();
  });

  it("says each of the six states in its own words", async () => {
    answer(DOCUMENT_STATES.map((state, i) => documentRow(i + 1, state)));
    renderDocuments();
    await screen.findByRole("link", { name: FILE });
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
    const view = renderDocuments();
    expect(await screen.findByText("No documents yet")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Upload a document" }),
    ).toHaveAttribute("href", "/upload");
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("tells a role that does not upload why its page is empty, with no upload link", async () => {
    answer([]);
    renderDocuments("/documents", "WAREHOUSE");
    expect(await screen.findByText("No documents yet")).toBeVisible();
    expect(
      screen.getByText(/Your role does not upload documents/),
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "Upload a document" }),
    ).toBeNull();
  });

  it("gives no link and no row menu where the session cannot open the review page", async () => {
    answer([confirmedPo(1, { orderNo: null })]);
    const { unmount } = renderDocuments("/documents", "WAREHOUSE");
    expect(await screen.findByText("PO-4500123")).toHaveAttribute(
      "title",
      FILE,
    );
    expect(screen.queryByRole("link", { name: "PO-4500123" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Actions for/ })).toBeNull();
    unmount();

    // A password sign-in on a production build has no upload page either.
    vi.stubEnv("DEV", false);
    renderDocuments("/documents", passwordSessionFor("SUPPORT"));
    expect(await screen.findByText("PO-4500123")).toBeVisible();
    expect(screen.queryByRole("link", { name: "PO-4500123" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Actions for/ })).toBeNull();
  });

  it("sends the state in the address to the server, and a state picked goes to the address and to page 1", async () => {
    const asked = answer([documentRow(1)]);
    renderDocuments("/documents?state=needs_review&page=2");
    await screen.findByText(FILE);
    expect(asked[0]?.get("state")).toBe("needs_review");
    expect(asked[0]?.get("page")).toBe("2");
    await choose(
      userEvent,
      screen.getByRole("combobox", { name: "State" }),
      "Failed",
    );
    await waitFor(() => {
      expect(asked.at(-1)?.get("state")).toBe("failed");
    });
    expect(asked.at(-1)?.get("page")).toBe("1");
    expect(whereItIs()).toHaveTextContent("state=failed");
  });

  it("asks for page 2 from the pagination", async () => {
    const asked = answer([documentRow(1)], { total: 60 });
    renderDocuments();
    await screen.findByText(FILE);
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => {
      expect(asked.at(-1)?.get("page")).toBe("2");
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
        return HttpResponse.json(documentPage([documentRow(1)]));
      }),
    );
    renderDocuments();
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
          : HttpResponse.json(documentPage([documentRow(1)])),
      ),
    );
    const view = renderDocuments();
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
          : HttpResponse.json(documentPage([documentRow(1)])),
      ),
    );
    signIn("SUPPORT");
    const client = newClient();
    const first = render(documentsAt("/documents", client));
    await screen.findByText("synthetic order 0001.pdf");
    first.unmount();
    fail = true;
    render(documentsAt("/documents", client));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("trace-docs-2")).toBeInTheDocument();
    expect(screen.queryByText("synthetic order 0001.pdf")).toBeNull();
    fail = false;
    await userEvent.click(
      within(alert).getByRole("button", { name: "Try again" }),
    );
    expect(await screen.findByText("synthetic order 0001.pdf")).toBeVisible();
  });

  it("asks for the list and for the filters' choices again at every visit, however short the way was", async () => {
    const asked = answer([documentRow(1)]);
    const offered = offer();
    signIn("SUPPORT");
    // As the app keeps an answer: for half a minute, unless a page says otherwise.
    const client = createQueryClient();
    const first = render(documentsAt("/documents", client));
    await screen.findByText(FILE);
    first.unmount();
    render(documentsAt("/documents", client));
    await screen.findByText(FILE);
    await waitFor(() => {
      expect([asked.length, offered.length]).toEqual([2, 2]);
    });
  });

  it("says permission denied when the server refuses the role", async () => {
    server.use(
      http.get(LIST, () =>
        HttpResponse.json(errorBody("FORBIDDEN", "trace-docs-3"), {
          status: 403,
        }),
      ),
    );
    renderDocuments();
    expect(
      await screen.findByText("You do not have access to this"),
    ).toBeVisible();
  });

  it("opens the review page from View in the row menu, and a click on another cell of the row stays on the list", async () => {
    answer([documentRow(1)]);
    renderDocuments();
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
    expect(whereItIs()).toHaveTextContent("/documents");
    await userEvent.click(
      screen.getByRole("button", {
        name: "Actions for synthetic order 0001.pdf",
      }),
    );
    const menu = await screen.findByRole("menu");
    await userEvent.click(within(menu).getByRole("menuitem", { name: "View" }));
    await waitFor(() => {
      expect(whereItIs()).toHaveTextContent(`/upload?document=${ID(1)}`);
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
            documentPage(listAnswers === 1 ? [documentRow(1)] : []),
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
      const first = render(documentsAt("/documents", client));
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
      render(documentsAt("/documents", client));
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
