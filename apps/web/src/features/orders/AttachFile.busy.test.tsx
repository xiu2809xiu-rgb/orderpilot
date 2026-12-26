import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { serveStore } from "@/features/directions/screens/upload/uploadHarness";
import {
  attachRefusal,
  attachedReply,
  attachment,
  serveAttach,
  serveAttachments,
} from "./attachTestKit";
import {
  errorBody,
  fakeServer,
  http,
  HttpResponse,
  NEW_ORDER_NO,
  renderOrders,
  server,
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

/** A promise a test settles itself, to hold a request open. */
function gate() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

const footer = async () =>
  within(
    await waitFor(() => {
      const node = document.querySelector<HTMLElement>(".df-footer");
      if (!node) throw new Error("no footer yet");
      return node;
    }),
  );

const PDF = () =>
  new File(["%PDF-1.4 synthetic"], "scan.pdf", { type: "application/pdf" });

describe("the Attach dialog while the upload is on its way", () => {
  it("shows Attaching and aria-busy, and takes no second press, Cancel or Escape", async () => {
    const hold = gate();
    const seen = serveStore();
    const attached = serveAttach(() => attachedReply());
    // Wraps the store's own handler: the upload waits here until the test lets it go.
    server.use(
      http.post("*/api/v1/documents", async () => {
        await hold.opened;
        return undefined;
      }),
    );
    const user = userEvent.setup();
    renderOrders(`/orders/${NEW_ORDER_NO}`);
    await user.click(
      await (await footer()).findByRole("button", { name: "Attach a file" }),
    );
    const dialog = within(
      await screen.findByRole("dialog", {
        name: `Attach a file to ${NEW_ORDER_NO}`,
      }),
    );
    await user.upload(dialog.getByLabelText("File to attach"), PDF());
    await user.click(
      await dialog.findByRole("radio", { name: /Synthetic demo data/ }),
    );
    await user.click(dialog.getByRole("button", { name: "Attach" }));

    const working = await dialog.findByRole("button", { name: "Attaching" });
    expect(working).toHaveAttribute("aria-busy", "true");
    await user.click(working);
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(attached.bodies).toHaveLength(0);

    hold.open();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(seen).toHaveLength(1);
    expect(attached.bodies).toHaveLength(1);
  });
});

describe("the list of attached files in the footer", () => {
  it("shows no error while the list loads, then the file", async () => {
    const hold = gate();
    serveAttachments([attachment()]);
    server.use(
      http.get("*/api/v1/orders/:orderNo/attachments", async () => {
        await hold.opened;
        return HttpResponse.json({ data: [attachment()] });
      }),
    );
    renderOrders(`/orders/${NEW_ORDER_NO}`);
    const bar = await footer();
    expect(
      await bar.findByRole("button", { name: "Attach a file" }),
    ).toBeVisible();
    expect(bar.queryByText("The attached files could not be read")).toBeNull();
    expect(bar.queryByRole("link", { name: "delivery-note.pdf" })).toBeNull();
    hold.open();
    expect(
      await bar.findByRole("link", { name: "delivery-note.pdf" }),
    ).toBeVisible();
  });

  it("says the list could not be read, with the trace id and a retry that loads it", async () => {
    let calls = 0;
    server.use(
      http.get("*/api/v1/orders/:orderNo/attachments", () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-list-3"), {
              status: 500,
            })
          : HttpResponse.json({ data: [attachment()] });
      }),
    );
    const user = userEvent.setup();
    renderOrders(`/orders/${NEW_ORDER_NO}`);
    const bar = await footer();
    expect(
      await bar.findByText("The attached files could not be read"),
    ).toBeVisible();
    expect(bar.getByText("trace-list-3")).toBeVisible();
    await user.click(bar.getByRole("button", { name: "Try again" }));
    expect(
      await bar.findByRole("link", { name: "delivery-note.pdf" }),
    ).toBeVisible();
    expect(bar.queryByText("The attached files could not be read")).toBeNull();
  });
});

describe("the refusal of a file that is gone", () => {
  it("words document_not_found and does not say the file was uploaded", async () => {
    serveStore();
    serveAttach(() => attachRefusal(404, "document_not_found"));
    const user = userEvent.setup();
    renderOrders(`/orders/${NEW_ORDER_NO}`);
    await user.click(
      await (await footer()).findByRole("button", { name: "Attach a file" }),
    );
    const dialog = within(await screen.findByRole("dialog"));
    await user.upload(dialog.getByLabelText("File to attach"), PDF());
    await user.click(
      await dialog.findByRole("radio", { name: /Synthetic demo data/ }),
    );
    await user.click(dialog.getByRole("button", { name: "Attach" }));
    expect(
      await dialog.findByText(
        "This file was not found, or it is not one of yours.",
      ),
    ).toBeVisible();
    expect(
      dialog.queryByText("The file was uploaded and is in your documents."),
    ).toBeNull();
  });
});
