import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { useToastStore } from "@/components/common/toast";
import i18n from "@/i18n";
import { apiClient } from "@/lib/api/instance";
import { held } from "@/test/held";
import { must } from "@/test/must";
import { server } from "@/test/server";
import {
  answer,
  confirmedPo,
  documentPage,
  LIST,
  offer,
  PAGE_WORDS,
  readInvoice,
  renderDocuments,
  rowOf,
  whereItIs,
} from "./documentsTestKit";

// What a person takes away from the Documents page: a file, or paper.

const ITEMS = ["Export as CSV", "Export as Excel", "Print"];

beforeAll(async () => {
  await i18n.loadNamespaces(PAGE_WORDS);
});

beforeEach(() => {
  document.cookie = "op_csrf=csrf-token-1";
  apiClient.markSessionStarted();
  offer();
});

afterEach(() => {
  vi.restoreAllMocks();
  apiClient.reset();
  useToastStore.setState({ items: [] });
});

/** Watches for a file, which jsdom cannot save, and keeps the names of those that came. */
function watchFiles() {
  const names: string[] = [];
  const made = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
  vi.spyOn(URL, "revokeObjectURL").mockReturnValue(undefined);
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  return { made, names };
}

const openMore = async () => {
  await userEvent.click(screen.getByRole("button", { name: "More" }));
  await screen.findByRole("menu");
};

const item = (name: string) => screen.getByRole("menuitem", { name });

describe("taking the documents away", () => {
  it("exports what the search and the filters find, 200 at a time, in the words of the page", async () => {
    const { made, names } = watchFiles();
    const createdAt = "2026-12-30T17:00:00.000Z";
    const asked = answer([
      confirmedPo(1, { createdAt }),
      readInvoice(2, { createdAt }),
    ]);
    renderDocuments("/documents?search=4500&state=needs_review&page=2");
    await rowOf("PO-4500123");
    await openMore();
    for (const name of ITEMS) {
      expect(item(name)).not.toHaveAttribute("aria-disabled", "true");
    }
    await userEvent.click(item("Export as CSV"));
    await waitFor(() => {
      expect(made).toHaveBeenCalledOnce();
    });
    expect(names).toEqual(["documents.csv"]);
    expect(Object.fromEntries(must(asked.at(-1)))).toEqual({
      search: "4500",
      state: "needs_review",
      page: "1",
      pageSize: "200",
    });
    const file = must(made.mock.calls[0])[0] as Blob;
    expect((await file.text()).replace(/^\uFEFF/, "").split("\r\n")).toEqual([
      "Document,Company,State,Document date,Amount,Order,Uploaded",
      '"PO-4500123, Customer PO",C-0036 Quillon Trading,Confirmed,2026-12-17,"USD 7,862.10",SO-20261202-0001,2026-12-31',
      '"PI-7731, Proforma invoice for PO 4500124",Barrow Components,"Needs review, read by AI",2026-12-18,"SGD 1,200.00",,2026-12-31',
    ]);
  });

  it("keeps back what only comes close, and says why", async () => {
    answer([confirmedPo(1)], { close: true });
    renderDocuments("/documents?search=4500132");
    await screen.findByText("No exact match. These come close.");
    await openMore();
    for (const name of ITEMS) {
      expect(item(name)).toHaveAttribute("aria-disabled", "true");
      expect(item(name)).toHaveAccessibleDescription(
        "Only exact matches can be exported or printed.",
      );
    }
  });

  it("gives no file of what only comes close either while the last answer is still on the screen", async () => {
    const { made } = watchFiles();
    const next = held();
    server.use(
      http.get(LIST, async ({ request }) => {
        const asked = new URL(request.url).searchParams;
        const close = asked.has("search");
        if (close && asked.get("pageSize") !== "200") await next.promise;
        return HttpResponse.json(documentPage([confirmedPo(1)], { close }));
      }),
    );
    renderDocuments();
    await rowOf("PO-4500123");
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search" }),
      "4500132",
    );
    await waitFor(() => {
      expect(whereItIs()).toHaveTextContent("search=4500132");
    });
    await openMore();
    await userEvent.click(item("Export as CSV"));
    await waitFor(() => {
      expect(
        useToastStore.getState().items.map((each) => each.message),
      ).toEqual(["The export failed. Try again."]);
    });
    expect(made).not.toHaveBeenCalled();
    next.release();
    expect(
      await screen.findByText("No exact match. These come close."),
    ).toBeVisible();
  });
});
