import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeAll, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { PoRefusalNotice } from "./PoRefusalNotice";
import { SEED_REFUSAL_CODES, type SeedRefusal } from "./seedRefusal";
import { DOCUMENT_ID } from "./seedTestKit";

beforeAll(() => i18n.loadNamespaces(["orders"]));

function show(
  refusal: SeedRefusal,
  onReload = () => undefined,
  canOpen = true,
) {
  return render(
    <MemoryRouter>
      <PoRefusalNotice
        refusal={refusal}
        documentId={DOCUMENT_ID}
        canOpen={canOpen}
        onReload={onReload}
      />
    </MemoryRouter>,
  );
}

describe("the notice of a refused save", () => {
  it.each(["order_made", "file_ordered"] as const)(
    "links to the order of a %s",
    (code) => {
      show({ code, orderNo: "SO-20261224-0004" });
      expect(
        screen.getByRole("link", { name: "Open order SO-20261224-0004" }),
      ).toHaveAttribute("href", "/orders/SO-20261224-0004");
      expect(screen.getByText("Open that order to carry on.")).toBeVisible();
    },
  );

  it("asks the page to load the PO again when it went stale", async () => {
    const onReload = vi.fn();
    show({ code: "stale", orderNo: null }, onReload);
    await userEvent.click(
      screen.getByRole("button", { name: "Load the PO again" }),
    );
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("leads back to the document when it is not confirmed", () => {
    show({ code: "not_confirmed", orderNo: null });
    expect(
      screen.getByRole("link", { name: "Open the document" }),
    ).toHaveAttribute("href", `/upload?document=${DOCUMENT_ID}`);
  });

  it("draws no link to the document where its page is not open", () => {
    show({ code: "not_confirmed", orderNo: null }, undefined, false);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(
      /Confirm the document again/,
    );
  });

  it("is an alert, so that a screen reader says it when it appears", () => {
    show({ code: "stale", orderNo: null });
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("leads to the person's documents when the document is gone", () => {
    show({ code: "document_gone", orderNo: null });
    expect(
      screen.getByRole("link", { name: "Open my documents" }),
    ).toHaveAttribute("href", "/documents");
  });

  it("draws nothing for a refusal that sits on a field or the form", () => {
    const { container } = show({ code: "currency_not_usd", orderNo: null });
    expect(container).toBeEmptyDOMElement();
  });

  it("has words for every refusal the server can make", () => {
    for (const code of SEED_REFUSAL_CODES) {
      expect(i18n.exists(`orders:fromPo.refusal.${code}`), code).toBe(true);
    }
  });
});
