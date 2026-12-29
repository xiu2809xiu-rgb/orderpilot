import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import {
  serveStore,
  STORED_ID,
} from "@/features/directions/screens/upload/uploadHarness";
import {
  ATTACHED_DOC,
  attachRefusal,
  attachedReply,
  attachment,
  serveAttach,
  serveAttachments,
} from "./attachTestKit";
import {
  draftDetail,
  fakeServer,
  NEW_ORDER_NO,
  renderOrders,
} from "./orderTestKit";

beforeAll(async () => {
  await i18n.loadNamespaces([
    "orders",
    "directions-orders",
    "directions-intake",
    "common",
    "document-form",
    "form",
    "linesGrid",
    "list-page",
    "components",
  ]);
});
beforeEach(() => {
  localStorage.clear();
  fakeServer();
});

const footer = async () =>
  within(
    await waitFor(() => {
      const node = document.querySelector<HTMLElement>(".df-footer");
      if (!node) throw new Error("no footer yet");
      return node;
    }),
  );

describe("the files attached to a saved draft, in its footer and its Documents tab", () => {
  it("names the file with its state and a link for its uploader, and a plain sentence for anyone else", async () => {
    serveAttachments([
      attachment({ state: "confirmed" }),
      attachment({
        id: "other",
        mine: false,
        documentId: null,
        fileName: null,
        state: "reading",
      }),
    ]);
    renderOrders(`/orders/${NEW_ORDER_NO}`);
    const bar = await footer();
    const link = await bar.findByRole("link", { name: "delivery-note.pdf" });
    expect(link).toHaveAttribute("href", `/upload?document=${ATTACHED_DOC}`);
    expect(await bar.findByText("An attached file")).toBeVisible();
    expect(bar.getByText("Confirmed")).toBeVisible();
    expect(bar.getByText("Being read")).toBeVisible();
    expect(bar.getAllByRole("link")).toHaveLength(1);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: /^Documents/ }));
    const panel = await screen.findByRole("tabpanel", { name: /^Documents/ });
    expect(within(panel).getByText("An attached file")).toBeVisible();
    expect(within(panel).getByText(/^Being read, attached /)).toBeVisible();
  });

  it("shows no name and no link for a file that is not the viewer's, even if one arrived", async () => {
    serveAttachments([
      attachment({
        mine: false,
        fileName: "leak.pdf",
        documentId: ATTACHED_DOC,
      }),
    ]);
    renderOrders(`/orders/${NEW_ORDER_NO}`);
    const bar = await footer();
    expect(await bar.findByText("An attached file")).toBeVisible();
    expect(bar.queryByText(/leak\.pdf/)).toBeNull();
    expect(bar.queryByRole("link")).toBeNull();
  });

  it("says Removed for a file whose upload was deleted, with no name", async () => {
    serveAttachments([
      attachment({
        mine: false,
        documentId: null,
        fileName: null,
        state: "removed",
      }),
    ]);
    renderOrders(`/orders/${NEW_ORDER_NO}`);
    const bar = await footer();
    expect(await bar.findByText("An attached file")).toBeVisible();
    expect(bar.getByText("Removed")).toBeVisible();
    expect(bar.queryByRole("link")).toBeNull();
  });

  it("keeps the empty footer for an order with no file", async () => {
    renderOrders(`/orders/${NEW_ORDER_NO}`);
    expect(
      await (await footer()).findByText("No attachments yet."),
    ).toBeVisible();
  });
});

describe("who is offered Attach", () => {
  it("offers it to Support on a saved draft", async () => {
    renderOrders(`/orders/${NEW_ORDER_NO}`);
    expect(
      await (await footer()).findByRole("button", { name: "Attach a file" }),
    ).toBeVisible();
  });

  it("does not offer it to a role that edits orders but may not upload, or to one that does neither", async () => {
    for (const role of ["PRODUCT_MANAGER", "WAREHOUSE"] as const) {
      const view = renderOrders(`/orders/${NEW_ORDER_NO}`, role);
      await (await footer()).findByText("No attachments yet.");
      expect(
        screen.queryByRole("button", { name: "Attach a file" }),
      ).toBeNull();
      view.unmount();
    }
  });

  it("does not offer it on a submitted or void order, or on a new one", async () => {
    for (const captureState of ["submitted", "void"] as const) {
      fakeServer({ detail: () => draftDetail({ captureState }) });
      const view = renderOrders(`/orders/${NEW_ORDER_NO}`);
      await (await footer()).findByText("No attachments yet.");
      expect(
        screen.queryByRole("button", { name: "Attach a file" }),
      ).toBeNull();
      view.unmount();
    }
    renderOrders("/orders/new");
    await screen.findByRole("form");
    expect(screen.queryByRole("button", { name: "Attach a file" })).toBeNull();
  });
});

const PDF = () =>
  new File(["%PDF-1.4 synthetic"], "scan.pdf", { type: "application/pdf" });

async function openDialog() {
  const user = userEvent.setup();
  renderOrders(`/orders/${NEW_ORDER_NO}`);
  await user.click(
    await (await footer()).findByRole("button", { name: "Attach a file" }),
  );
  const dialog = await screen.findByRole("dialog", {
    name: `Attach a file to ${NEW_ORDER_NO}`,
  });
  return { user, dialog: within(dialog) };
}

describe("the Attach dialog", () => {
  it("waits for a file and the statement of what it is, then uploads and links the file", async () => {
    const seen = serveStore();
    const attached = serveAttach(() => attachedReply());
    const { user, dialog } = await openDialog();
    const attach = dialog.getByRole("button", { name: "Attach" });
    expect(attach).toHaveAttribute("aria-disabled", "true");
    await user.upload(dialog.getByLabelText("File to attach"), PDF());
    expect(await dialog.findByText("scan.pdf")).toBeVisible();
    expect(attach).toHaveAttribute("aria-disabled", "true");
    await user.click(
      dialog.getByRole("radio", { name: /Synthetic demo data/ }),
    );
    expect(attach).not.toHaveAttribute("aria-disabled");
    await user.click(attach);
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.headers.get("X-Synthetic-Attested")).toBe("true");
    expect(attached.bodies).toHaveLength(1);
    expect(Object.keys(attached.bodies[0] as object)).toEqual(["documentId"]);
    expect(
      await screen.findByText(`File attached to ${NEW_ORDER_NO}`),
    ).toBeVisible();
    expect(
      await (await footer()).findByRole("link", { name: "scan.pdf" }),
    ).toBeVisible();
  });

  it("takes the chosen file out again, so another one can be chosen", async () => {
    const { user, dialog } = await openDialog();
    await user.upload(dialog.getByLabelText("File to attach"), PDF());
    expect(dialog.queryByLabelText("File to attach")).toBeNull();
    await user.click(dialog.getByRole("button", { name: "Remove scan.pdf" }));
    expect(dialog.queryByText("scan.pdf")).toBeNull();
    await user.upload(
      dialog.getByLabelText("File to attach"),
      new File(["%PDF-1.4 synthetic"], "other.pdf"),
    );
    expect(dialog.getByText("other.pdf")).toBeVisible();
  });

  it("sends no statement for a file the person says is real", async () => {
    const seen = serveStore();
    serveAttach(() => attachedReply());
    const { user, dialog } = await openDialog();
    await user.upload(dialog.getByLabelText("File to attach"), PDF());
    await user.click(
      await dialog.findByRole("radio", { name: "A real document" }),
    );
    await user.click(dialog.getByRole("button", { name: "Attach" }));
    await waitFor(() => {
      expect(seen).toHaveLength(1);
    });
    expect(seen[0]?.headers.has("X-Synthetic-Attested")).toBe(false);
  });

  it("refuses a file of the wrong kind before anything is sent", async () => {
    const seen = serveStore();
    const { dialog } = await openDialog();
    // The input's accept list would stop a real pick, so the check is shown with it off.
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(
      dialog.getByLabelText("File to attach"),
      new File(["x"], "notes.txt", { type: "text/plain" }),
    );
    expect(
      await dialog.findByText(
        "notes.txt is not a PDF, PNG, JPEG, XLSX or CSV file.",
      ),
    ).toBeVisible();
    expect(dialog.getByLabelText("File to attach")).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Attach" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(seen).toHaveLength(0);
  });

  it("words a refusal from its code, shows the trace id, and says the file was stored", async () => {
    serveStore();
    serveAttach(() => attachRefusal(409, "already_attached"));
    const { user, dialog } = await openDialog();
    await user.upload(dialog.getByLabelText("File to attach"), PDF());
    await user.click(
      await dialog.findByRole("radio", { name: /Synthetic demo data/ }),
    );
    await user.click(dialog.getByRole("button", { name: "Attach" }));
    expect(
      await dialog.findByText("This file is already attached to an order."),
    ).toBeVisible();
    expect(
      dialog.getByText("The file was uploaded and is in your documents."),
    ).toBeVisible();
    expect(dialog.getByText("trace-attach-1")).toBeVisible();
    expect(dialog.queryByText("The server said no.")).toBeNull();
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("offers Try again after a fault and repeats only the link, never the upload", async () => {
    const seen = serveStore();
    const attached = serveAttach((call) =>
      call === 1
        ? HttpResponse.json(
            {
              error: {
                code: "INTERNAL_ERROR",
                message: "x",
                details: null,
                traceId: "trace-fault-2",
              },
            },
            { status: 500 },
          )
        : attachedReply(),
    );
    const { user, dialog } = await openDialog();
    await user.upload(dialog.getByLabelText("File to attach"), PDF());
    await user.click(
      await dialog.findByRole("radio", { name: /Synthetic demo data/ }),
    );
    await user.click(dialog.getByRole("button", { name: "Attach" }));
    expect(
      await dialog.findByText("The file could not be attached"),
    ).toBeVisible();
    expect(dialog.getByText("trace-fault-2")).toBeVisible();
    await user.click(dialog.getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(seen).toHaveLength(1);
    expect(attached.bodies).toHaveLength(2);
    // The stored document is linked again: the second call carries the id the store answered.
    expect(attached.bodies[0]).toEqual({ documentId: STORED_ID });
    expect(attached.bodies[1]).toEqual({ documentId: STORED_ID });
  });

  it("shows the upload's own refusal and keeps the dialog open", async () => {
    serveStore({ status: 413 });
    const attached = serveAttach(() => attachedReply());
    const { user, dialog } = await openDialog();
    await user.upload(dialog.getByLabelText("File to attach"), PDF());
    await user.click(
      await dialog.findByRole("radio", { name: /Synthetic demo data/ }),
    );
    await user.click(dialog.getByRole("button", { name: "Attach" }));
    await waitFor(() => {
      expect(dialog.getByRole("alert")).toBeVisible();
    });
    expect(attached.bodies).toHaveLength(0);
  });

  it("closes on Cancel without sending anything", async () => {
    const seen = serveStore();
    const attached = serveAttach(() => attachedReply());
    const { user, dialog } = await openDialog();
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(seen).toHaveLength(0);
    expect(attached.bodies).toHaveLength(0);
  });
});
