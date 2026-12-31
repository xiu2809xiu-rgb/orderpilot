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
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { must } from "@/test/must";
import { server } from "@/test/server";
import { fieldsView, foundField, serveFields } from "./fieldsHarness";
import {
  answer,
  documentView,
  reduceMotion,
  serveStore,
  servePages,
  signInAsSupport,
  STORED_ID,
  upload,
} from "./uploadHarness";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions", "directions-intake"]);
});

beforeEach(() => {
  reduceMotion();
  signInAsSupport();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const bytes = (...values: number[]) => new Uint8Array(values);
const XLSX_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

type Kind = "PNG" | "JPEG" | "XLSX" | "CSV" | "PDF";

/** One small file of each kind: the first bytes the page checks, and the type to send. */
const KINDS: [Kind, () => File, string][] = [
  [
    "PNG",
    () => new File([bytes(0x89, 0x50, 0x4e, 0x47, 0, 0)], "scan.png"),
    "image/png",
  ],
  [
    "JPEG",
    () => new File([bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0)], "photo.jpg"),
    "image/jpeg",
  ],
  [
    "XLSX",
    () => new File([bytes(0x50, 0x4b, 0x03, 0x04, 0, 0)], "book.xlsx"),
    XLSX_TYPE,
  ],
  ["CSV", () => new File(["Part,Qty\nSYN-1,4\n"], "rows.csv"), "text/csv"],
  ["PDF", () => new File(["%PDF-1.4 body"], "po.pdf"), "application/pdf"],
];

async function addAndRead(file: File) {
  const user = userEvent.setup({ applyAccept: false });
  const view = upload();
  await user.upload(await screen.findByLabelText("Documents to upload"), file);
  await waitFor(() => {
    expect(screen.queryAllByRole("progressbar")).toHaveLength(0);
  });
  await answer(user, "synthetic");
  return { user, ...view };
}

const PICTURE = /^To be stored\. A photo or scan is read by a vision model/;
const CELLS = /^To be stored\. Its sheets and cells are read as text\.$/;
const READ_OF = {
  PNG: PICTURE,
  JPEG: PICTURE,
  XLSX: CELLS,
  CSV: CELLS,
  PDF: /^To be stored\.$/,
};

describe("sending each of the five kinds", () => {
  it.each(KINDS.map(([kind, make]) => [kind, make] as const))(
    "says before it is sent what will be read of a %s",
    async (kind, make) => {
      await addAndRead(make());
      expect(screen.getByText(READ_OF[kind])).toBeVisible();
    },
  );

  it.each(KINDS)(
    "sends a %s as its own media type, with its name",
    async (_kind, make, type) => {
      const seen = serveStore();
      const file = make();
      const { user } = await addAndRead(file);
      await user.click(screen.getByRole("button", { name: "Read with Spark" }));
      await waitFor(() => {
        expect(seen).toHaveLength(1);
      });
      const request = must(seen[0]);
      expect(request.headers.get("Content-Type")).toBe(type);
      expect(request.headers.get("X-File-Name")).toBe(
        encodeURIComponent(file.name),
      );
      expect(request.headers.get("X-Synthetic-Attested")).toBe("true");
    },
  );
});

/** The server refuses the upload with one code of the one error envelope. */
function refuse(status: number, message: string) {
  server.use(
    http.post("*/api/v1/documents", () =>
      HttpResponse.json(
        {
          error: {
            code: "VALIDATION_FAILED",
            message: "refused",
            traceId: "trace-doc-9",
            details: [{ path: "document", message }],
          },
        },
        { status },
      ),
    ),
  );
}

describe("showing each refusal in words", () => {
  it.each([
    ["wrong_type", /file name must end the way the file is/],
    ["not_png", /not a PNG/],
    ["not_jpeg", /not a JPEG/],
    ["not_xlsx", /not an XLSX workbook/],
    ["not_csv", /not CSV text/],
    ["zip_bomb", /unpacks to far more data/],
    ["macro", /holds a macro or an embedded object/],
    ["formula_in_csv", /starts with = \+ - or @/],
    ["empty", /empty or too small/],
  ])("words %s, with the trace id", async (code, words) => {
    refuse(400, code);
    const { user } = await addAndRead(must(KINDS[3])[1]());
    await user.click(screen.getByRole("button", { name: "Read with Spark" }));
    expect(await screen.findByText(words)).toBeVisible();
    expect(screen.getByText("trace-doc-9")).toBeVisible();
  });

  it("words a 413 with the limit of the kind that was sent", async () => {
    server.use(
      http.post("*/api/v1/documents", () =>
        HttpResponse.json(
          {
            error: {
              code: "VALIDATION_FAILED",
              message: "too big",
              traceId: "trace-doc-10",
              details: null,
            },
          },
          { status: 413 },
        ),
      ),
    );
    const { user } = await addAndRead(must(KINDS[3])[1]());
    await user.click(screen.getByRole("button", { name: "Read with Spark" }));
    expect(
      await screen.findByText("This file is larger than 2 MB."),
    ).toBeVisible();
  });
});

const ADDRESS = `/upload?document=${STORED_ID}`;

function serveView(view: Record<string, unknown>) {
  server.use(
    http.get("*/api/v1/documents/:id", () => HttpResponse.json({ data: view })),
  );
}

describe("what the page says of a stored file of each kind", () => {
  it("says a photo or scan with no vision model is stored and not read", async () => {
    serveView(
      documentView({
        name: "scan.png",
        status: "UNSUPPORTED",
        reasonCode: "needs_vision",
        counts: null,
      }),
    );
    upload(undefined, ADDRESS);
    expect(await screen.findByText("Stored and not read")).toBeVisible();
    expect(
      screen.getByText(
        /A vision model is needed to read it, and none is set up here/,
      ),
    ).toBeVisible();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("says a spreadsheet with no text in it has nothing to read", async () => {
    serveView(
      documentView({
        name: "empty.xlsx",
        status: "UNSUPPORTED",
        reasonCode: "no_cells",
        counts: null,
      }),
    );
    upload(undefined, ADDRESS);
    expect(await screen.findByText(/no cell that holds text/)).toBeVisible();
  });

  it("shows what was read of a spreadsheet as sheets and cells, and draws nothing", async () => {
    const fileRoute = vi.fn();
    server.use(
      http.get("*/api/v1/documents/:id/file", () => {
        fileRoute();
        return new HttpResponse(null, { status: 409 });
      }),
    );
    serveView(
      documentView({
        name: "book.xlsx",
        counts: { pages: 2, segments: 7, characters: 34, hidden: 1 },
      }),
    );
    servePages([
      {
        widthPt: 3,
        heightPt: 2,
        segments: [0, 1, 2, 3, 4, 5].map((n) => ({
          box: [n / 6, 0, 0.1, 0.5],
        })),
      },
      { widthPt: 1, heightPt: 1, segments: [{ box: [0, 0, 1, 1] }] },
    ]);
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText("Read 2 sheets and 7 cells with text"),
    ).toBeVisible();
    expect(
      screen.getByText(/1 cell is in a hidden sheet, row or column/),
    ).toBeVisible();
    expect(
      await screen.findByText("Sheet 1: 6 cells, in 2 rows and 3 columns"),
    ).toBeVisible();
    expect(
      screen.getByText("Sheet 2: 1 cell, in 1 row and 1 column"),
    ).toBeVisible();
    expect(screen.queryByRole("img")).toBeNull();
    expect(fileRoute).not.toHaveBeenCalled();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("reads a CSV the same way, as one sheet", async () => {
    serveView(
      documentView({
        name: "rows.csv",
        counts: { pages: 1, segments: 1, characters: 4, hidden: 0 },
      }),
    );
    servePages([
      { widthPt: 1, heightPt: 1, segments: [{ box: [0, 0, 1, 1] }] },
    ]);
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText("Read 1 sheet and 1 cell with text"),
    ).toBeVisible();
  });

  it("lists a spreadsheet's fields beside its sheets once they are read, and draws nothing", async () => {
    const fileRoute = vi.fn();
    server.use(
      http.get("*/api/v1/documents/:id/file", () => {
        fileRoute();
        return new HttpResponse(null, { status: 409 });
      }),
    );
    serveView(
      documentView({
        name: "book.xlsx",
        status: "NEEDS_REVIEW",
        counts: { pages: 1, segments: 6, characters: 23, hidden: 0 },
      }),
    );
    servePages([
      {
        widthPt: 3,
        heightPt: 2,
        segments: [0, 1, 2, 3, 4, 5].map((n) => ({
          box: [n / 6, 0, 0.1, 0.5],
        })),
      },
    ]);
    serveFields({
      view: fieldsView({
        fields: [
          foundField({
            id: "lines.partNumber[0]",
            key: "lines.partNumber",
            group: "lines",
            lineIndex: 0,
            required: true,
            value: "SYN-1001",
            printed: "SYN-1001",
            box: [0, 0.5, 0.33333, 0.5],
          }),
        ],
      }),
    });
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText("Sheet 1: 6 cells, in 2 rows and 3 columns"),
    ).toBeVisible();
    expect(await screen.findByText("SYN-1001")).toBeVisible();
    // How it was read is counted in sheets and cells, one press away.
    const how = screen.getByText("Read 1 sheet and 6 cells with text");
    expect(how.closest("details")).not.toHaveAttribute("open");
    // A sheet has no page to draw, so no box is drawn over one either.
    expect(screen.queryByRole("img")).toBeNull();
    expect(fileRoute).not.toHaveBeenCalled();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("words a refused workbook for sheets and cells, not for pages", async () => {
    serveView(
      documentView({
        name: "book.xlsx",
        status: "REFUSED",
        reasonCode: "too_much_text",
        counts: null,
        traceId: "trace-run-5",
        objectDeleted: true,
      }),
    );
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(/more rows, cells or text than can be read/),
    ).toBeVisible();
  });
});
