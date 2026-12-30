import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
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
import { must } from "@/test/must";
import {
  answer,
  pdf,
  reduceMotion,
  openDemoReview,
  serveStore,
  signInAsSupport,
  stubDemo,
  upload,
} from "./uploadHarness";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions", "directions-intake"]);
});

beforeEach(() => {
  reduceMotion();
  stubDemo();
  signInAsSupport();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function addFiles(files: File[]) {
  const user = userEvent.setup({ applyAccept: false });
  upload();
  await user.upload(await screen.findByLabelText("Documents to upload"), files);
  await waitFor(() => {
    expect(screen.queryAllByRole("progressbar")).toHaveLength(0);
  });
  return user;
}

/** The browser is slow with the file of this name: it is checked only once the test lets it. */
function holdCheckOf(name: string) {
  const read = Reflect.get(FileReader.prototype, "readAsArrayBuffer");
  let release: () => void = () => {
    throw new Error(`${name} is not being checked`);
  };
  vi.spyOn(FileReader.prototype, "readAsArrayBuffer").mockImplementation(
    function (this: FileReader, file) {
      const go = () => {
        read.call(this, file);
      };
      if (file instanceof File && file.name === name) release = go;
      else go();
    },
  );
  return () => {
    release();
  };
}

describe("the file list, before anything is read", () => {
  it("keeps the button off while one of the files is still being checked, also when the first is ready", async () => {
    const release = holdCheckOf("slow.pdf");
    const user = userEvent.setup();
    upload();
    await user.upload(await screen.findByLabelText("Documents to upload"), [
      pdf("po.pdf"),
      pdf("slow.pdf"),
    ]);
    await screen.findByText("Ready");
    await answer(user, "synthetic");
    const start = screen.getByRole("button", { name: "Read with Spark" });
    expect(start).toBeDisabled();
    expect(screen.getByText("Checking your files first.")).toBeVisible();
    release();
    await waitFor(() => {
      expect(start).toBeEnabled();
    });
  });

  it("says which file will be sent, and that the others are not", async () => {
    await addFiles([
      new File(["a,b\n1,2\n"], "stock.csv"),
      pdf("po-4471-26.pdf"),
      pdf("scan.pdf"),
    ]);
    const list = screen.getByRole("list", { name: "Files to read" });
    const rows = within(list).getAllByRole("listitem");
    expect(
      within(must(rows[0])).getByText(
        "To be stored. Its sheets and cells are read as text.",
      ),
    ).toBeVisible();
    expect(
      within(must(rows[1])).getByText("Not sent: only the first file is sent"),
    ).toBeVisible();
    expect(
      within(must(rows[2])).getByText("Not sent: only the first file is sent"),
    ).toBeVisible();
    // Said before the work starts, beside the button that starts it.
    expect(
      screen.getByText(
        "Read sends the first file to be stored. No order is made in this preview.",
      ),
    ).toBeVisible();
  });

  it("keeps the button off until the question about the file is answered, and says why", async () => {
    const user = await addFiles([pdf("scan.pdf")]);
    const start = screen.getByRole("button", { name: "Read with Spark" });
    expect(start).toBeDisabled();
    expect(
      screen.getByText("Say whether the file is synthetic demo data first."),
    ).toBeVisible();
    expect(
      screen.getByRole("radio", { name: "A real document" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("radio", {
        name: "Synthetic demo data: I made this file",
      }),
    ).not.toBeChecked();
    await answer(user, "synthetic");
    expect(start).toBeEnabled();
    expect(
      screen.queryByText("Say whether the file is synthetic demo data first."),
    ).toBeNull();
  });

  it("sends the first file that was taken, and goes on to its sample once it is read", async () => {
    const fetchMock = stubDemo();
    const seen = serveStore();
    const user = await addFiles([
      pdf("po-4471-26.pdf"),
      new File(["a,b\n1,2\n"], "stock.csv"),
    ]);
    await answer(user, "synthetic");
    await user.click(screen.getByRole("button", { name: "Read with Spark" }));
    await openDemoReview(user);
    await screen.findByRole("heading", { name: "Review what Spark read" });
    expect(fetchMock).toHaveBeenCalledWith("/directions/po-4471-26.json");
    expect(seen).toHaveLength(1);
    expect(seen[0]?.headers.get("X-File-Name")).toBe("po-4471-26.pdf");
  });

  it("takes a CSV on its own: Read waits for the answer, and the file says its cells are read as text", async () => {
    const user = await addFiles([new File(["a,b\n"], "stock.csv")]);
    expect(
      screen.getByRole("button", { name: "Read with Spark" }),
    ).toBeDisabled();
    expect(
      screen.getByText("Say whether the file is synthetic demo data first."),
    ).toBeVisible();
    expect(
      screen.getByText("To be stored. Its sheets and cells are read as text."),
    ).toBeVisible();
    await answer(user, "synthetic");
    expect(
      screen.getByRole("button", { name: "Read with Spark" }),
    ).toBeEnabled();
  });

  it("says a photo or scan is stored and not read in this version", async () => {
    await addFiles([
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0])], "scan.png"),
    ]);
    expect(
      screen.getByText(
        "To be stored. A photo or scan is read by a vision model when one is set up: without one it is stored and not read.",
      ),
    ).toBeVisible();
  });

  it("shows a size under 1 KB in bytes", async () => {
    const user = userEvent.setup({ applyAccept: false });
    upload();
    await user.upload(await screen.findByLabelText("Documents to upload"), [
      pdf("po-4471-26.pdf"),
      new File([""], "blank.csv"),
    ]);
    await screen.findByText("Ready");
    expect(screen.getByText("13 B")).toBeVisible();
    // The empty file is refused: a message, and no row to show its size.
    expect(screen.getByText("blank.csv is empty.")).toBeVisible();
    expect(screen.queryByText("0 B")).toBeNull();
    expect(screen.queryByText("1 KB")).toBeNull();
  });

  it("says an XLSX, not a XLSX, and a PDF with the right article", async () => {
    const user = userEvent.setup({ applyAccept: false });
    upload();
    await user.upload(await screen.findByLabelText("Documents to upload"), [
      new File(["just words"], "book.xlsx"),
      new File(["just words"], "scan.png"),
    ]);
    expect(
      await screen.findByText(/book\.xlsx says it is an XLSX file but/),
    ).toBeVisible();
    expect(
      await screen.findByText(/scan\.png says it is a PNG file but/),
    ).toBeVisible();
  });

  it("refuses the same file twice with a message that names it", async () => {
    const user = userEvent.setup();
    upload();
    const input = await screen.findByLabelText("Documents to upload");
    // The same file, as the file dialog gives it twice: one name, size and date.
    const same = pdf("po-4471-26.pdf");
    await user.upload(input, same);
    await screen.findByText("Ready");
    await user.upload(input, same);
    expect(
      await screen.findByText(
        "po-4471-26.pdf is already in the list. It was not added twice.",
      ),
    ).toBeVisible();
    // It is not in the list twice: one row, and the message beside it.
    const list = screen.getByRole("list", { name: "Files to read" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(
      screen.getAllByRole("button", { name: "Remove po-4471-26.pdf" }),
    ).toHaveLength(1);
  });
});

describe("focus after a file is removed", () => {
  it("goes to the next file's remove button, and to Choose files after the last", async () => {
    const user = await addFiles([pdf("a.pdf"), pdf("b.pdf"), pdf("c.pdf")]);
    await user.click(screen.getByRole("button", { name: "Remove a.pdf" }));
    expect(screen.getByRole("button", { name: "Remove b.pdf" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Remove c.pdf" }));
    expect(screen.getByRole("button", { name: "Choose files" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Remove b.pdf" }));
    expect(screen.getByRole("button", { name: "Choose files" })).toHaveFocus();
  });
});

describe("a file dropped outside the drop zone", () => {
  function dropEvent(type: "dragover" | "drop", target: Element) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", {
      value: { types: ["Files"], files: [], dropEffect: "copy" },
    });
    act(() => {
      fireEvent(target, event);
    });
    return event;
  }

  it("is stopped, so the browser does not open it, while the screen is open", async () => {
    const { unmount } = upload();
    await screen.findByLabelText("Documents to upload");
    expect(dropEvent("dragover", document.body).defaultPrevented).toBe(true);
    expect(dropEvent("drop", document.body).defaultPrevented).toBe(true);
    // The pointer says a drop is not accepted there.
    const over = dropEvent("dragover", document.body);
    expect(
      (over as unknown as { dataTransfer: { dropEffect: string } }).dataTransfer
        .dropEffect,
    ).toBe("none");
    unmount();
    expect(dropEvent("drop", document.body).defaultPrevented).toBe(false);
  });

  it("is left to the drop zone when it lands on it, which takes the file", async () => {
    const user = userEvent.setup();
    upload();
    const input = await screen.findByLabelText("Documents to upload");
    const zone = must(input.closest("[data-dropzone]"));
    const over = dropEvent("dragover", zone);
    expect(
      (over as unknown as { dataTransfer: { dropEffect: string } }).dataTransfer
        .dropEffect,
    ).toBe("copy");
    await user.upload(input, pdf("po-4471-26.pdf"));
    expect(await screen.findByText("Sample: PO 4471-26")).toBeVisible();
  });
});
