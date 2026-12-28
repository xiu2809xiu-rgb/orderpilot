import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { createQueryClient } from "@/lib/query";
import { axeViolations } from "@/test/axe";
import { choose } from "@/test/choose";
import { held } from "@/test/held";
import { DocumentTypeCard } from "./DocumentTypeCard";
import { signIn } from "./reviewMount";
import { classification, serveType } from "./typeHarness";
import { STORED_ID } from "./uploadHarness";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions-intake", "components", "common"]);
});
afterEach(() => {
  signIn(null);
});

type Props = ComponentProps<typeof DocumentTypeCard>;

function mount(over: Partial<Props> = {}) {
  signIn("SUPPORT");
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <DocumentTypeCard
        documentId={STORED_ID}
        documentVersion={3}
        classification={classification()}
        canDecide
        fieldsMissing
        readAs={null}
        notAPo={false}
        {...over}
      />
    </QueryClientProvider>,
  );
}

const DECIDED = {
  decidedAt: "2026-12-22T05:00:00.000Z",
  decidedById: "00000000-0000-4000-8000-000000000004",
};

describe("the type card, its words", () => {
  it("says a clear type nobody has decided is not confirmed yet, with no reasons", () => {
    mount();
    expect(
      screen.getByRole("heading", { name: "Document type" }),
    ).toBeVisible();
    expect(screen.getByText("Proforma invoice")).toBeVisible();
    expect(screen.getByText("Not confirmed yet")).toBeVisible();
    expect(screen.getByText("Read by Mock AI")).toBeVisible();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("words a sales invoice as Invoice, because a supplier's invoice is read as the same type", () => {
    mount({ classification: classification({ type: "SALES_INVOICE" }) });
    expect(screen.getByText("Invoice", { exact: true })).toBeVisible();
    expect(screen.queryByText("Sales invoice")).toBeNull();
  });

  it("says an unsure type requires approval and lists why, in words", () => {
    mount({
      classification: classification({
        confidence: 0.55,
        uncertain: true,
        reasons: ["title_does_not_name_type", "reader_unsure"],
      }),
    });
    expect(screen.getByText("Requires approval")).toBeVisible();
    expect(
      screen.getByText(
        "The words it cites are not the name of this type of document.",
      ),
    ).toBeVisible();
    expect(screen.queryByText("Not confirmed yet")).toBeNull();
  });

  it("names the model and the prompt version when a model read it", () => {
    mount({
      classification: classification({
        reader: {
          mock: false,
          model: "model-x",
          promptVersion: "classify-document-1",
          readAt: "2026-12-22T04:00:05.000Z",
        },
      }),
    });
    expect(
      screen.getByText("Read by model-x, prompt classify-document-1"),
    ).toBeVisible();
  });

  it("says who confirmed the AI's type, and keeps the AI's type when a person changed it", () => {
    const view = mount({
      classification: classification({
        decision: { type: "PROFORMA_INVOICE", ...DECIDED },
      }),
    });
    expect(screen.getByText(/^Confirmed by you, /)).toBeVisible();
    view.unmount();
    mount({
      classification: classification({
        decision: { type: "PACKING_LIST", ...DECIDED },
      }),
    });
    expect(
      screen.getByText(
        /^Changed to Packing list by you, .*The AI read Proforma invoice with 92% confidence\.$/,
      ),
    ).toBeVisible();
  });

  it("shows a type a person changed as approved by a person, with no AI score beside it (#637)", () => {
    mount({
      classification: classification({
        decision: { type: "PACKING_LIST", ...DECIDED },
      }),
    });
    expect(screen.getByText("Approved by a person")).toBeVisible();
    expect(screen.queryByText(/^Confidence /)).toBeNull();
  });

  it("shows only Approved by a person for a type chosen over a doubtful reading, and says how sure the AI was", () => {
    mount({
      classification: classification({
        confidence: 0.45,
        uncertain: true,
        reasons: ["hidden_text"],
        mustBeChosen: true,
        decision: { type: "CUSTOMER_PO", ...DECIDED },
      }),
    });
    expect(screen.getByText("Approved by a person")).toBeVisible();
    expect(screen.queryByText("Requires approval")).toBeNull();
    expect(screen.queryByText(/^Confidence /)).toBeNull();
    expect(
      screen.getByText(/The AI read Proforma invoice with 45% confidence\.$/),
    ).toBeVisible();
  });

  it("keeps the AI's score beside a type a person confirmed", () => {
    mount({
      classification: classification({
        decision: { type: "PROFORMA_INVOICE", ...DECIDED },
      }),
    });
    expect(screen.getByText("Approved by a person")).toBeVisible();
    expect(screen.getByText(/^Confidence 92%/)).toBeVisible();
  });

  it("shows the fields reader's doubt that it is a PO", () => {
    mount({ notAPo: true });
    expect(
      screen.getByText(
        "The fields reader says this does not look like a purchase order.",
      ),
    ).toBeVisible();
  });

  it("offers Show on page only when the type has a place on it", async () => {
    const shown = vi.fn();
    const user = userEvent.setup();
    const view = mount({ onShow: shown });
    await user.click(screen.getByRole("button", { name: "Show on page" }));
    expect(shown).toHaveBeenCalledWith(1, "s1");
    view.unmount();
    mount({
      onShow: shown,
      classification: classification({ page: null, box: null }),
    });
    expect(screen.queryByRole("button", { name: "Show on page" })).toBeNull();
  });

  it("has no accessibility violations", async () => {
    mount({
      classification: classification({
        uncertain: true,
        confidence: 0.5,
        reasons: ["reader_unsure"],
      }),
    });
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

describe("the type card, its buttons", () => {
  it("offers Confirm type and Change type to a person who may decide", () => {
    mount();
    expect(screen.getByRole("button", { name: "Confirm type" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Change type" })).toBeVisible();
  });

  it("offers nothing to a person who may not decide, or once the document is out of review", () => {
    const view = mount({ canDecide: false });
    expect(screen.queryByRole("button", { name: "Confirm type" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Change type" })).toBeNull();
    view.unmount();
    mount({ canDecide: false, classification: classification() });
    expect(screen.queryByRole("button", { name: /type$/ })).toBeNull();
  });

  it("offers only Change type once decided", () => {
    mount({
      classification: classification({
        decision: { type: "PROFORMA_INVOICE", ...DECIDED },
      }),
    });
    expect(screen.queryByRole("button", { name: "Confirm type" })).toBeNull();
    expect(screen.getByRole("button", { name: "Change type" })).toBeVisible();
  });

  it("offers no Confirm type for a type that must be chosen, and shows the select with the reason at once", () => {
    mount({
      classification: classification({
        mustBeChosen: true,
        uncertain: true,
        confidence: 0.4,
        reasons: ["hidden_text"],
      }),
    });
    expect(screen.queryByRole("button", { name: "Confirm type" })).toBeNull();
    expect(
      screen.getByText(
        "This type was read from text a person may not see. Choose the type you see on the page.",
      ),
    ).toBeVisible();
    expect(screen.getByLabelText("Type of the document")).toBeVisible();
  });

  it("offers no Cancel while a type that must be chosen has no decision, and Cancel again once one is made", () => {
    const hidden = classification({
      mustBeChosen: true,
      uncertain: true,
      confidence: 0.4,
      reasons: ["hidden_text"],
    });
    const view = mount({ classification: hidden });
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    view.unmount();
    mount({
      classification: {
        ...hidden,
        decision: { type: "PACKING_LIST", ...DECIDED },
      },
    });
    expect(screen.getByRole("button", { name: "Change type" })).toBeVisible();
  });

  it("starts the select with no type, saves only a chosen one, and by keyboard", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Change type" }));
    const select = screen.getByLabelText("Type of the document");
    expect(select).toHaveFocus();
    expect(select).toHaveTextContent(/^Choose a type$/);
    const save = screen.getByRole("button", { name: "Save type" });
    expect(save).toBeDisabled();
    // Escape puts the list away and chooses nothing.
    await user.keyboard("{Enter}{ArrowDown}{Escape}");
    expect(select).toHaveFocus();
    expect(select).toHaveTextContent(/^Choose a type$/);
    expect(save).toBeDisabled();
    await user.keyboard("{Enter}");
    await user.keyboard("pack");
    await user.keyboard("{Enter}");
    expect(select).toHaveTextContent(/^Packing list$/);
    expect(select).toHaveFocus();
    expect(save).toBeEnabled();
  });

  it("closes the select on Cancel and puts focus back on Change type", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Change type" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Type of the document")).toBeNull();
    expect(screen.getByRole("button", { name: "Change type" })).toHaveFocus();
  });

  it("warns, before saving, that a change to Customer PO reads its fields, only when none are stored", async () => {
    const user = userEvent.setup();
    const view = mount({ fieldsMissing: true });
    await user.click(screen.getByRole("button", { name: "Change type" }));
    await choose(
      user,
      screen.getByLabelText("Type of the document"),
      "Customer PO",
    );
    expect(
      screen.getByText(/^OrderPilot will read its fields as a customer PO\./),
    ).toBeVisible();
    view.unmount();
    mount({ fieldsMissing: false });
    await user.click(screen.getByRole("button", { name: "Change type" }));
    await choose(
      user,
      screen.getByLabelText("Type of the document"),
      "Customer PO",
    );
    expect(screen.queryByText(/^OrderPilot will read its fields/)).toBeNull();
  });
});

describe("the type card, while a decision is on its way", () => {
  it("shows the ring on Confirm type, and Change type waits", async () => {
    const user = userEvent.setup();
    const answer = held();
    serveType().hold = answer.promise;
    mount({ documentVersion: 1 });
    const confirm = screen.getByRole("button", { name: "Confirm type" });
    const change = screen.getByRole("button", { name: "Change type" });
    await user.click(confirm);
    expect(confirm).toHaveAttribute("data-progress", "working");
    expect(change).toBeDisabled();
    answer.release();
    await waitFor(() => {
      expect(change).toBeEnabled();
    });
    expect(confirm).not.toHaveAttribute("data-progress");
  });

  it("shows the ring on Save type, and Cancel waits", async () => {
    const user = userEvent.setup();
    const answer = held();
    const stand = serveType();
    stand.hold = answer.promise;
    mount({ documentVersion: 1 });
    await user.click(screen.getByRole("button", { name: "Change type" }));
    await choose(
      user,
      screen.getByLabelText("Type of the document"),
      "Packing list",
    );
    const save = screen.getByRole("button", { name: "Save type" });
    await user.click(save);
    expect(save).toHaveAttribute("data-progress", "working");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    answer.release();
    expect(
      await screen.findByRole("button", { name: "Change type" }),
    ).toBeEnabled();
    expect(stand.bodies).toEqual([
      { action: "change", type: "PACKING_LIST", documentVersion: 1 },
    ]);
  });

  it("keeps the choice when it is refused, with Save type at rest, and sends it again", async () => {
    const user = userEvent.setup();
    const stand = serveType();
    stand.fail = { status: 400, code: "VALIDATION_FAILED" };
    mount({ documentVersion: 1 });
    await user.click(screen.getByRole("button", { name: "Change type" }));
    await choose(
      user,
      screen.getByLabelText("Type of the document"),
      "Packing list",
    );
    const save = screen.getByRole("button", { name: "Save type" });
    await user.click(save);
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByLabelText("Type of the document")).toHaveTextContent(
      /^Packing list$/,
    );
    await waitFor(() => {
      expect(save).not.toHaveAttribute("data-progress");
    });
    await user.click(save);
    expect(
      await screen.findByRole("button", { name: "Change type" }),
    ).toBeEnabled();
    expect(stand.bodies).toHaveLength(2);
  });
});
