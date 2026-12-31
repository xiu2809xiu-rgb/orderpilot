import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { DOCUMENT_FILTER_MAX } from "@orderpilot/shared";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { apiClient } from "@/lib/api/instance";
import { axeViolations } from "@/test/axe";
import { choose, rowsOf } from "@/test/choose";
import { held } from "@/test/held";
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

const CLOSE = "No exact match. These come close.";
const CLOSE_WITHIN = "No exact match within these filters. These come close.";

beforeAll(async () => {
  await i18n.loadNamespaces(PAGE_WORDS);
});

beforeEach(() => {
  document.cookie = "op_csrf=csrf-token-1";
  apiClient.markSessionStarted();
  offer();
});

afterEach(() => {
  apiClient.reset();
});

const searchBox = () => screen.getByRole("searchbox", { name: "Search" });
const moreFilters = () => screen.getByRole("button", { name: /^More filters/ });

describe("searching the documents", () => {
  it("asks the server for what was typed, from page 1, and keeps it in the address", async () => {
    const asked = answer([confirmedPo(1)]);
    renderDocuments("/documents?page=2");
    await rowOf("PO-4500123");
    expect(searchBox()).toHaveAttribute("placeholder", "PO, company or part");
    await userEvent.type(searchBox(), "PO 4500123");
    await waitFor(() => {
      expect(asked.at(-1)?.get("search")).toBe("PO 4500123");
    });
    expect(asked.at(-1)?.get("page")).toBe("1");
    expect(whereItIs()).toHaveTextContent("/documents?search=PO+4500123");
    expect(screen.getByText("Search: PO 4500123")).toBeVisible();
  });

  it("asks nothing with one character, which the server refuses, in the box as in the address", async () => {
    const asked = answer([confirmedPo(1)]);
    renderDocuments("/documents?search=4");
    await rowOf("PO-4500123");
    expect(searchBox()).toHaveValue("");
    await userEvent.type(searchBox(), "7");
    await userEvent.type(searchBox(), "7");
    await waitFor(() => {
      expect(asked.at(-1)?.get("search")).toBe("77");
    });
    expect(asked.map((each) => each.get("search"))).not.toContain("7");
    expect(asked.map((each) => each.get("search"))).not.toContain("4");
  });

  it("takes the search back when one character is left, and leaves that in the box", async () => {
    const asked = answer([confirmedPo(1)]);
    renderDocuments();
    await rowOf("PO-4500123");
    await userEvent.type(searchBox(), "ab");
    await waitFor(() => {
      expect(asked.at(-1)?.get("search")).toBe("ab");
    });
    await userEvent.type(searchBox(), "{Backspace}");
    await waitFor(() => {
      expect(asked.at(-1)?.has("search")).toBe(false);
    });
    expect(searchBox()).toHaveValue("a");
  });

  it("names the part numbers it found a document by", async () => {
    answer([confirmedPo(1, { foundParts: ["HX-MK-750B"] })]);
    renderDocuments("/documents?search=hx-mk");
    const row = await rowOf("PO-4500123");
    expect(within(row).getByText("Part HX-MK-750B")).toBeVisible();
  });

  it("names the file, where the words it was searched for stand only there", async () => {
    const name = "from Barrow in March.pdf";
    answer([confirmedPo(1, { name })]);
    renderDocuments();
    const row = await rowOf("PO-4500123");
    expect(within(row).queryByText(name)).toBeNull();
    await userEvent.type(searchBox(), "march");
    expect(await within(row).findByText(name)).toBeVisible();
  });
});

describe("a search that nothing matches exactly", () => {
  it("says that what it shows only comes close, and says nothing beside an exact match", async () => {
    server.use(
      http.get(LIST, ({ request }) => {
        const search = new URL(request.url).searchParams.get("search");
        return HttpResponse.json(
          documentPage([confirmedPo(1)], { close: search === "PO 4500132" }),
        );
      }),
    );
    const view = renderDocuments("/documents?search=PO+4500132");
    const words = await screen.findByText(CLOSE);
    expect(words).toBeVisible();
    // Heard as well as seen: a PO that is one digit off is another PO.
    expect(words.closest('[role="status"]')).not.toBeNull();
    expect(await axeViolations(view.container)).toEqual([]);

    await userEvent.clear(searchBox());
    await userEvent.type(searchBox(), "PO 4500123");
    await waitFor(() => {
      expect(screen.queryByText(CLOSE)).toBeNull();
    });
    expect(screen.getByRole("link", { name: "PO-4500123" })).toBeVisible();
  });

  it("does not say that there is none where a filter may have left it out", async () => {
    answer([confirmedPo(1)], { close: true });
    renderDocuments("/documents?search=4500132&state=confirmed");
    expect(await screen.findByText(CLOSE_WITHIN)).toBeVisible();
    expect(screen.queryByText(CLOSE)).toBeNull();
  });

  it("keeps the words with the rows that they are about, until the next answer is there", async () => {
    const next = held();
    server.use(
      http.get(LIST, async ({ request }) => {
        const asked = new URL(request.url).searchParams;
        if (!asked.has("state")) await next.promise;
        return HttpResponse.json(
          documentPage([confirmedPo(1)], { close: true }),
        );
      }),
    );
    renderDocuments("/documents?search=4500132&state=confirmed");
    const words = await screen.findByText(CLOSE_WITHIN);
    await choose(
      userEvent,
      screen.getByRole("combobox", { name: "State" }),
      "All states",
    );
    await waitFor(() => {
      expect(whereItIs()).not.toHaveTextContent("state=");
    });
    // The filter has gone, and the rows it let through are still on the screen.
    expect(words).toBeInTheDocument();
    next.release();
    expect(await screen.findByText(CLOSE)).toBeVisible();
    expect(words).not.toBeInTheDocument();
  });

  it("says the same words anew for the next search, to be heard again", async () => {
    answer([confirmedPo(1)], { close: true });
    renderDocuments("/documents?search=4500132");
    const words = await screen.findByText(CLOSE);
    await userEvent.type(searchBox(), "9");
    await waitFor(() => {
      expect(words).not.toBeInTheDocument();
    });
    expect(screen.getByText(CLOSE)).toBeVisible();
  });
});

describe("the filters of the documents", () => {
  it("keeps the state in view, and offers the types under More filters", async () => {
    const asked = answer([confirmedPo(1)]);
    renderDocuments();
    await rowOf("PO-4500123");
    expect(screen.getByRole("combobox", { name: "State" })).toBeVisible();
    expect(screen.queryByRole("combobox", { name: "Type" })).toBeNull();
    await userEvent.click(moreFilters());
    const panel = await screen.findByRole("dialog");
    await choose(
      userEvent,
      within(panel).getByRole("combobox", { name: "Type" }),
      "Proforma invoice",
    );
    await waitFor(() => {
      expect(asked.at(-1)?.get("type")).toBe("PROFORMA_INVOICE");
    });
    expect(screen.getByText("Type: Proforma invoice")).toBeVisible();
  });

  it("offers under More filters the companies and PO numbers that were filed, and the day on the paper", async () => {
    offer({
      companies: ["Barrow Components", "Quillon Trading"],
      poNumbers: ["PO-4500123", "PO-4500124"],
    });
    const asked = answer([confirmedPo(1)]);
    renderDocuments();
    await rowOf("PO-4500123");
    await userEvent.click(moreFilters());
    const panel = await screen.findByRole("dialog");
    await choose(
      userEvent,
      within(panel).getByRole("combobox", { name: "Company" }),
      "Quillon Trading",
    );
    await waitFor(() => {
      expect(asked.at(-1)?.get("company")).toBe("Quillon Trading");
    });
    await choose(
      userEvent,
      within(panel).getByRole("combobox", { name: "PO number" }),
      "PO-4500124",
    );
    await waitFor(() => {
      expect(asked.at(-1)?.get("poNo")).toBe("PO-4500124");
    });
    const day = within(panel).getByRole("group", { name: "Document date" });
    fireEvent.change(within(day).getByLabelText("From"), {
      target: { value: "2026-12-01" },
    });
    await waitFor(() => {
      expect(asked.at(-1)?.get("documentDateFrom")).toBe("2026-12-01");
    });
    expect(
      within(panel).queryByRole("combobox", { name: "Stored by" }),
    ).toBeNull();
  });

  it.each([
    ["Company", ["Barrow Components", "Quillon Trading"], "quil"],
    ["PO number", ["PO-4500124", "PO-4500123"], "0123"],
  ])(
    "finds a %s in its list by a few letters of it",
    async (name, values, typed) => {
      offer(name === "Company" ? { companies: values } : { poNumbers: values });
      answer([confirmedPo(1)]);
      renderDocuments();
      await rowOf("PO-4500123");
      await userEvent.click(moreFilters());
      const panel = await screen.findByRole("dialog");
      const field = within(panel).getByRole("combobox", { name });
      expect((await rowsOf(userEvent, field)).slice(1)).toEqual(values);
      await userEvent.type(
        screen.getByPlaceholderText(`Search ${name}`),
        typed,
      );
      await waitFor(() => {
        expect(
          screen.getAllByRole("option").map((option) => option.textContent),
        ).toEqual([values[1]]);
      });
    },
  );

  it("takes every filter from the address, and says each in words", async () => {
    const asked = answer([readInvoice(1)]);
    renderDocuments(
      "/documents?state=needs_review&type=PROFORMA_INVOICE&company=Barrow+Components&poNo=4500124&documentDateFrom=2026-12-01&documentDateTo=2026-12-31&storedBy=SUPPORT",
    );
    await rowOf("PI-7731");
    expect(Object.fromEntries(asked[0] ?? [])).toEqual({
      page: "1",
      pageSize: "25",
      state: "needs_review",
      type: "PROFORMA_INVOICE",
      company: "Barrow Components",
      poNo: "4500124",
      documentDateFrom: "2026-12-01",
      documentDateTo: "2026-12-31",
      storedBy: "SUPPORT",
    });
    for (const words of [
      "State: Needs review",
      "Type: Proforma invoice",
      "Company: Barrow Components",
      "PO number: 4500124",
      "Document date from: 1 Dec 2026",
      "Document date to: 31 Dec 2026",
      "Stored by: Support",
    ]) {
      expect(screen.getByText(words)).toBeVisible();
    }
  });

  it("drops from the address what the server would refuse", async () => {
    const asked = answer([confirmedPo(1)]);
    renderDocuments(
      "/documents?state=DELETED&type=LETTER&company=+&poNo=--&documentDateFrom=2026-02-30&storedBy=GUEST",
    );
    await rowOf("PO-4500123");
    expect(Object.fromEntries(asked[0] ?? [])).toEqual({
      page: "1",
      pageSize: "25",
    });
  });

  it.each(["company", "poNo"])(
    "keeps a %s in the address of any length that the server takes",
    async (filter) => {
      const words = "Quillon ".repeat(40).slice(0, DOCUMENT_FILTER_MAX);
      const asked = answer([confirmedPo(1)]);
      renderDocuments(`/documents?${filter}=${encodeURIComponent(words)}xyz`);
      await rowOf("PO-4500123");
      expect(asked[0]?.get(filter)).toBe(words);
    },
  );

  it("asks who stored a document only where there is a choice", async () => {
    offer({ storedBy: ["SUPPORT", "FINANCE"] });
    const asked = answer([confirmedPo(1)]);
    renderDocuments();
    await rowOf("PO-4500123");
    await userEvent.click(moreFilters());
    const field = within(await screen.findByRole("dialog")).getByRole(
      "combobox",
      { name: "Stored by" },
    );
    expect(await rowsOf(userEvent, field)).toEqual([
      "Everybody",
      "Support",
      "Finance",
    ]);
    await userEvent.click(screen.getByRole("option", { name: "Finance" }));
    await waitFor(() => {
      expect(asked.at(-1)?.get("storedBy")).toBe("FINANCE");
    });
  });
});
