import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { sessionFor } from "@/test/fixtures";
import { must } from "@/test/must";
import {
  answer,
  demo,
  endAnimation,
  pdf,
  pick,
  reduceMotion,
  openDemoReview,
  serveStore,
  signInAsSupport,
  stubDemo,
  toReview,
  upload,
} from "./uploadHarness";

beforeAll(async () => {
  await i18n.loadNamespaces([
    "directions",
    "directions-intake",
    "directions-parts",
    "directions-spark",
  ]);
});

beforeEach(() => {
  reduceMotion();
  stubDemo();
  signInAsSupport();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the upload screen", () => {
  it("writes the limits inside the drop zone before anyone tries", async () => {
    upload();
    expect(
      await screen.findByText(
        "PDF up to 10 MB, PNG or JPEG up to 8 MB, XLSX up to 5 MB, CSV up to 2 MB. Up to 5 files.",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Upload and review" }),
    ).toBeVisible();
    // The line says it is a demo on synthetic documents (ADR 0054 decision 6).
    expect(
      screen.getByText(
        "Demo: a file you send here is stored on the server, and Spark reads what it can: the text of a PDF or a sheet, and a photo or scan only when an AI model is set up. Only synthetic demo data may be used here.",
      ),
    ).toBeVisible();
    // Nothing to read yet: the primary button is off and says what to do.
    expect(
      screen.getByRole("button", { name: "Read with Spark" }),
    ).toBeDisabled();
    expect(
      screen.getByText("Add a file or use the demo purchase order first."),
    ).toBeVisible();
    // With no file there is no list of files, and nothing to say about one.
    expect(screen.queryByRole("list", { name: "Files to read" })).toBeNull();
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it.each([
    ["a role that may not upload", sessionFor("WAREHOUSE")],
    ["somebody whose session has just ended", null],
  ])("gives %s the reason, not the form", async (_, session) => {
    useSessionStore.setState({
      status: session ? "active" : "anonymous",
      session,
    });
    upload();
    expect(
      await screen.findByText("Uploading documents is for Support"),
    ).toBeVisible();
    expect(screen.queryByText("Choose files")).toBeNull();
  });

  it("checks each file in the browser: a real PDF is ready, the rest say why they were refused", async () => {
    // A dropped file is not filtered by the input's accept list, so neither is this.
    const user = userEvent.setup({ applyAccept: false });
    upload();
    const input = await screen.findByLabelText("Documents to upload");
    await user.upload(input, [
      pdf(),
      new File(["just words"], "invoice.pdf", { type: "application/pdf" }),
      new File(["MZ"], "setup.exe"),
      new File([""], "empty.csv"),
    ]);
    const list = await screen.findByRole("list", { name: "Files to read" });
    // Each file is read on its own, so po.pdf can be ready while invoice.pdf
    // is still being read: wait until every file has been judged.
    await waitFor(() => {
      expect(within(list).getByText("Ready")).toBeVisible();
      // Only the file that was taken is in the list.
      expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    });
    expect(within(list).queryByText(/invoice.pdf/)).toBeNull();
    // The others leave a message each, in a place of their own.
    const notes = await screen.findByRole("list", {
      name: "Files that were not added",
    });
    expect(
      within(notes).getByText(
        /invoice.pdf says it is a PDF file but its content is not/,
      ),
    ).toBeVisible();
    expect(
      within(notes).getByText(
        "setup.exe is not a PDF, PNG, JPEG, XLSX or CSV file.",
      ),
    ).toBeVisible();
    expect(within(notes).getByText("empty.csv is empty.")).toBeVisible();
    // po.pdf is a real PDF, but Read stays off until the question about it is answered.
    expect(
      screen.getByRole("button", { name: "Read with Spark" }),
    ).toBeDisabled();
    await user.click(
      within(notes).getByRole("button", {
        name: "Dismiss the message about invoice.pdf",
      }),
    );
    expect(within(notes).queryByText(/invoice.pdf says/)).toBeNull();
    // The button that was pressed has gone with its message.
    expect(screen.getByRole("button", { name: "Choose files" })).toHaveFocus();
  });

  it("refuses a file over the size limit without reading it", async () => {
    const user = userEvent.setup();
    upload();
    const big = new File(["x"], "scan.png");
    Object.defineProperty(big, "size", { value: 11 * 1024 * 1024 });
    await user.upload(await screen.findByLabelText("Documents to upload"), big);
    expect(
      await screen.findByText("scan.png is larger than 8 MB."),
    ).toBeVisible();
  });

  it.each([
    ["invoice.pdf", 10],
    ["photo.jpg", 8],
    ["book.xlsx", 5],
    ["rows.csv", 2],
  ])("holds %s to the limit of its own kind, %i MB", async (name, limit) => {
    const user = userEvent.setup({ applyAccept: false });
    upload();
    const big = new File(["x"], name);
    Object.defineProperty(big, "size", { value: (limit + 1) * 1024 * 1024 });
    await user.upload(await screen.findByLabelText("Documents to upload"), big);
    expect(
      await screen.findByText(`${name} is larger than ${String(limit)} MB.`),
    ).toBeVisible();
  });

  it("reads the demo document, then reviews it with a box on every field and the uncertain ones marked", async () => {
    const user = userEvent.setup();
    await toReview(user);
    expect(screen.getByText("Classified as Customer PO")).toBeVisible();
    expect(
      screen.getByText(
        "21 fields read: 19 above 90 percent, 2 for you to approve.",
      ),
    ).toBeVisible();
    // The page of the PDF is a picture; each field has a box named after it.
    const page = screen.getByRole("img", {
      name: /Page 1 of purchase order PO-IN-4807/,
    });
    expect(page).toBeVisible();
    const boxes = screen.getByRole("group", { name: "Fields on this page" });
    expect(within(boxes).getAllByRole("button")).toHaveLength(20);
    expect(screen.getAllByText("Requires approval")).toHaveLength(2);
    expect(
      screen.getByRole("button", { name: "Finish review" }),
    ).toBeDisabled();
    expect(
      screen.getByText("2 fields left to approve before you can finish"),
    ).toBeVisible();
  });

  it("reads the page once as the review opens: a field's box and row carry where it sits, and the pass never plays again", async () => {
    const user = userEvent.setup();
    await toReview(user);
    const fields = screen.getByRole("group", { name: "Fields read" });
    const stage = must(fields.parentElement);
    expect(stage).toHaveAttribute("data-arriving", "true");
    const light = must(stage.querySelector('[data-slot="reading-light"]'));
    expect(light).toHaveAttribute("aria-hidden", "true");
    // How far down its page a field sits is when the light reaches it, and the
    // box and the row share that moment.
    const field = must(demo.fields[1]);
    const at = String(must(field.box[1]));
    const box = within(
      screen.getByRole("group", { name: "Fields on this page" }),
    ).getByRole("button", { name: `${field.label}: ${field.text}` });
    const show = pick(field.label);
    const row = must(show.closest("li"));
    expect(box.style.getPropertyValue("--read-at")).toBe(at);
    expect(row.style.getPropertyValue("--read-at")).toBe(at);

    endAnimation(light);
    expect(stage).toHaveAttribute("data-arriving", "false");
    expect(stage.querySelector('[data-slot="reading-light"]')).toBeNull();
    // Choosing a field afterwards does not bring the pass back.
    await user.click(show);
    expect(show).toHaveAttribute("aria-pressed", "true");
    expect(stage).toHaveAttribute("data-arriving", "false");
  });

  it("opens the preview document that the added file is named after", async () => {
    const user = userEvent.setup();
    const fetchMock = stubDemo();
    serveStore();
    upload();
    await user.upload(
      await screen.findByLabelText("Documents to upload"),
      pdf("PO-4471-26.PDF"),
    );
    await screen.findByText("Ready");
    await answer(user, "synthetic");
    await user.click(screen.getByRole("button", { name: "Read with Spark" }));
    await openDemoReview(user);
    // The server has just read this very file, so no scripted reading follows.
    expect(screen.queryByText("Demo: this reading is scripted")).toBeNull();
    await screen.findByRole("heading", { name: "Review what Spark read" });
    expect(fetchMock).toHaveBeenCalledWith("/directions/po-4471-26.json");
    // Only the quantity is below the threshold, and its page image is this PO's own.
    expect(
      screen.getByText(
        "16 fields read: 15 above 90 percent, 1 for you to approve.",
      ),
    ).toBeVisible();
    expect(screen.getAllByText("Requires approval")).toHaveLength(1);
    expect(
      screen.getByRole("img", { name: /Page 1 of purchase order 4471-26/ }),
    ).toHaveAttribute("src", "/directions/po-4471-26-p1.png");
  });

  it("stores a file that has no sample and stops at what the server read: no review starts", async () => {
    const user = userEvent.setup();
    const fetchMock = stubDemo();
    serveStore();
    upload();
    await user.upload(
      await screen.findByLabelText("Documents to upload"),
      pdf("customer-po.pdf"),
    );
    await screen.findByText("Ready");
    expect(screen.getByText("To be stored.")).toBeVisible();
    await answer(user, "synthetic");
    await user.click(screen.getByRole("button", { name: "Read with Spark" }));
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
    expect(screen.getByText("Its fields come in the next step.")).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Review what Spark read" }),
    ).toBeNull();
    // Only the API was called: no preview document was fetched.
    expect(
      fetchMock.mock.calls.filter(([url]) => url.endsWith(".json")),
    ).toEqual([]);
  });

  it("lights a field's box when its row is chosen, and the row when its box is", async () => {
    const user = userEvent.setup();
    await toReview(user);
    const box = () =>
      within(
        screen.getByRole("group", { name: "Fields on this page" }),
      ).getByRole("button", { name: /^Ship to:/ });
    expect(box()).toHaveAttribute("data-selected", "false");
    await user.click(pick("Ship to"));
    expect(box()).toHaveAttribute("data-selected", "true");
    // The other way round: a box chosen on the page presses its row.
    await user.click(
      within(
        screen.getByRole("group", { name: "Fields on this page" }),
      ).getByRole("button", { name: /^Buyer:/ }),
    );
    expect(pick("Buyer")).toHaveAttribute("aria-pressed", "true");
    expect(pick("Ship to")).toHaveAttribute("aria-pressed", "false");
  });

  it("switches page for a field that is on page 2", async () => {
    const user = userEvent.setup();
    await toReview(user);
    await user.click(pick("Payment terms"));
    expect(
      screen.getByRole("img", { name: /Page 2 of purchase order/ }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Page 2" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("takes a person to the next field to approve, and stops offering it when none is left", async () => {
    const user = userEvent.setup();
    await toReview(user);
    const next = screen.getByRole("button", { name: "Next to approve" });
    await user.click(next);
    // The first waiting field is Ship to, on page 1.
    expect(pick("Ship to")).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Confirm Ship to" }));
    // Confirming takes the person on: the next field to approve is chosen, on its page.
    expect(
      screen.getByRole("img", { name: /Page 2 of purchase order/ }),
    ).toBeVisible();
    expect(pick("Payment terms")).toHaveAttribute("aria-pressed", "true");
    await user.click(
      screen.getByRole("button", { name: "Confirm Payment terms" }),
    );
    expect(
      screen.queryByRole("button", { name: "Next to approve" }),
    ).not.toBeInTheDocument();
  });

  it("opens Finish review only when every uncertain field is confirmed or corrected", async () => {
    const user = userEvent.setup();
    await toReview(user);
    const create = screen.getByRole("button", { name: "Finish review" });
    await user.click(screen.getByRole("button", { name: "Confirm Ship to" }));
    expect(create).toBeDisabled();
    expect(
      screen.getByText("1 field left to approve before you can finish"),
    ).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "Edit Payment terms" }),
    );
    const field = screen.getByRole("textbox", { name: "Payment terms" });
    expect(
      screen.getByText(
        "Change the value as it should read, then save. Saving confirms it.",
      ),
    ).toBeVisible();
    await user.clear(field);
    await user.type(field, "Net 45 days from invoice date");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Net 45 days from invoice date")).toBeVisible();
    expect(screen.getByText("Edited and confirmed")).toBeVisible();
    expect(create).toBeEnabled();
    await user.click(create);
    expect(
      await screen.findByText(
        "1 field confirmed by you, 1 field corrected by you, 19 fields read above 90 percent",
      ),
    ).toBeVisible();
    expect(
      screen.getByText(
        "Your review was not saved and no order was made. This sample belongs to order SO-0102 in the sample data.",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Open order SO-0102" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Finish review" })).toBeNull();
  });

  it("says so when the demo document cannot be loaded, and opens its review once Try again gets it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("{}", { status: 500 }))),
    );
    const user = userEvent.setup();
    upload();
    await user.click(
      await screen.findByRole("button", {
        name: "Use the demo purchase order",
      }),
    );
    expect(
      await screen.findByText("The demo document could not be loaded."),
    ).toBeVisible();
    stubDemo();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { name: "Review what Spark read" }),
    ).toBeVisible();
  });

  it("has no accessibility violations on the drop zone, with files, and on the review", async () => {
    const user = userEvent.setup();
    const { container } = upload();
    const input = await screen.findByLabelText("Documents to upload");
    expect(await axeViolations(container)).toEqual([]);
    await user.upload(input, [pdf(), new File(["MZ"], "setup.exe")]);
    await screen.findByText("Ready");
    expect(await axeViolations(container)).toEqual([]);
    await user.click(
      screen.getByRole("button", { name: "Use the demo purchase order" }),
    );
    await screen.findByRole("heading", { name: "Review what Spark read" });
    expect(await axeViolations(container)).toEqual([]);
  }, 60_000);

  it("has no accessibility violations with a refused file on screen", async () => {
    // The input's accept list would drop the file before the page saw it, and
    // then nothing would be refused for axe to look at.
    const user = userEvent.setup({ applyAccept: false });
    const { container } = upload();
    const input = await screen.findByLabelText("Documents to upload");
    await user.upload(input, [pdf(), new File(["MZ"], "setup.exe")]);
    const notes = await screen.findByRole("list", {
      name: "Files that were not added",
    });
    // A list of plain items: the announcement sits inside each, so an item
    // keeps its role as an item.
    expect(within(notes).getAllByRole("listitem")).toHaveLength(1);
    expect(await axeViolations(container)).toEqual([]);
  }, 60_000);
});
