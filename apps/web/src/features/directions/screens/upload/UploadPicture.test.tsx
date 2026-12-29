import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { server } from "@/test/server";
import { fieldsView, foundField, serveFields } from "./fieldsHarness";
import {
  documentView,
  reduceMotion,
  serveFile,
  servePages,
  signInAsSupport,
  STORED_ID,
  upload,
} from "./uploadHarness";

// Vision story 1 (#525): a photo or a scan read by a vision model is drawn as
// a picture, with the banner, the list "Text the AI read", and every state.

beforeAll(async () => {
  await i18n.loadNamespaces(["directions", "directions-intake"]);
});

beforeEach(() => {
  reduceMotion();
  signInAsSupport();
});

const ADDRESS = `/upload?document=${STORED_ID}`;
const SCAN = {
  name: "scan.png",
  counts: { pages: 1, segments: 3, characters: 40, hidden: 0 },
};
const VISION = { pagesRead: 1, pagesTotal: 1 };

const MODEL_READ = {
  model: "claude-test-model",
  promptVersion: "read-page/1",
  linesLeftOut: 0,
  lines: [
    { segmentId: "s1", page: 1, text: "PO No.: QB-1001", legibility: "clear" },
    { segmentId: "s2", page: 1, text: "Qty 2", legibility: "faint" },
    { segmentId: "s3", page: 1, text: "Total 1O.00", legibility: "unsure" },
  ],
};

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

function serveScan(over: { modelRead?: typeof MODEL_READ } = {}) {
  server.use(
    http.get("*/api/v1/documents/:id", () =>
      HttpResponse.json({
        data: documentView({
          ...SCAN,
          status: "NEEDS_REVIEW",
          vision: VISION,
        }),
      }),
    ),
  );
  serveFile({ bytes: PNG_BYTES, type: "image/png" });
  servePages([
    {
      widthPt: 1000,
      heightPt: 1400,
      segments: [
        {
          box: [0.1, 0.1, 0.3, 0.03],
          flags: [{ flag: "model_read", legibility: "clear" } as never],
        },
        { box: [0.1, 0.2, 0.2, 0.03] },
        { box: [0.5, 0.3, 0.2, 0.03] },
      ],
    },
  ]);
  serveFields({
    view: fieldsView({
      modelRead: over.modelRead ?? MODEL_READ,
      mock: false,
      model: "claude-test-model",
      fields: [
        foundField({
          confidence: 0.85,
          uncertain: true,
          reasons: ["text_read_by_model"],
          box: [0.1, 0.1, 0.3, 0.03],
        }),
        foundField({
          id: "lines.unitPrice[0]",
          key: "lines.unitPrice",
          group: "lines",
          lineIndex: 0,
          value: "5.00",
          printed: "5.00",
          confidence: 0.7,
          uncertain: true,
          reasons: ["text_read_by_model", "line_faint"],
          box: [0.5, 0.3, 0.2, 0.03],
        }),
      ],
    }),
  });
}

describe("a picture the AI read", () => {
  it("draws the picture with its alternative text, and the banner with Requires approval, the model and the prompt", async () => {
    serveScan();
    upload(undefined, ADDRESS);
    const image = await screen.findByRole("img", {
      name: /^Page 1 of scan\.png, a picture\./,
    });
    // The page policy allows data: images and not blob: ones.
    expect(image.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
    const banner = await screen.findByText("Read by AI, not from a text layer");
    const box = banner.closest<HTMLElement>("[data-slot=model-read-banner]");
    if (box === null) throw new Error("The banner is not in its frame.");
    expect(within(box).getByText(/can misread digits/)).toBeVisible();
    expect(within(box).getByText("Requires approval")).toBeVisible();
    expect(
      within(box).getByText("Model claude-test-model, prompt read-page/1"),
    ).toBeVisible();
    expect(screen.getByText(/each box is approximate/)).toBeVisible();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("marks every field to check, says the AI read it, and never says exact", async () => {
    serveScan();
    upload(undefined, ADDRESS);
    await screen.findByRole("img", { name: /^Page 1 of scan\.png/ });
    const rows = await screen.findAllByText("Requires approval");
    // The banner, and one for each of the two fields.
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(
      (
        await screen.findAllByText(
          "Read by AI from the picture. Check it against the box.",
        )
      ).length,
    ).toBe(2);
    expect(
      screen.getByText(/The AI found this line faint in the picture/),
    ).toBeVisible();
    expect(screen.queryByText(/exact/i)).toBeNull();
  });

  it("pads the boxes of the fields, since the model placed them", async () => {
    serveScan();
    upload(undefined, ADDRESS);
    await screen.findByRole("img", { name: /^Page 1 of scan\.png/ });
    const boxes = await screen.findAllByRole("button", {
      name: /^PO number: PO-DEMO-1001/,
      hidden: true,
    });
    expect(boxes[0]).toHaveAttribute("data-approximate", "true");
    expect(boxes[0]).toHaveAttribute("tabindex", "-1");
    // The box was [0.1, 0.1, 0.3, 0.03]: it begins left of and above that.
    expect(Number.parseFloat(boxes[0]?.style.left ?? "")).toBeLessThan(10);
    expect(Number.parseFloat(boxes[0]?.style.top ?? "")).toBeLessThan(10);
  });

  it("keeps Text the AI read closed until it is opened, and lists each line with its legibility", async () => {
    serveScan();
    const user = userEvent.setup();
    upload(undefined, ADDRESS);
    const toggle = await screen.findByRole("button", {
      name: "Text the AI read (3 lines)",
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const list = screen.getByRole("region", { name: "Text the AI read" });
    expect(within(list).getByText("PO No.: QB-1001")).toBeVisible();
    expect(within(list).getByText("Clear")).toBeVisible();
    expect(within(list).getByText("Faint")).toBeVisible();
    expect(within(list).getByText("Unsure")).toBeVisible();
  });

  it("lights the box of a line chosen by the keyboard, and the boxes stay out of the tab order", async () => {
    serveScan();
    const user = userEvent.setup();
    upload(undefined, ADDRESS);
    await screen.findByRole("img", { name: /^Page 1 of scan\.png/ });
    const toggle = await screen.findByRole("button", {
      name: "Text the AI read (3 lines)",
    });
    toggle.focus();
    await user.keyboard("{Enter}");
    await user.tab();
    const first = screen.getByRole("button", { name: /PO No\.: QB-1001/ });
    expect(first).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(first).toHaveAttribute("aria-pressed", "true");
    expect(
      await screen.findByRole("img", {
        name: "The line you chose, on the picture",
      }),
    ).toBeVisible();
    // No box of the picture is a tab stop: the list is the way for a keyboard.
    for (const box of document.querySelectorAll(
      "[data-slot=field-boxes] button",
    )) {
      expect(box).toHaveAttribute("tabindex", "-1");
    }
  });

  it("says how many lines could not be placed and were left out", async () => {
    serveScan({ modelRead: { ...MODEL_READ, linesLeftOut: 2 } });
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        /2 lines could not be placed on the picture and were left out/,
      ),
    ).toBeVisible();
  });

  it("shows no banner and no list for a document read from a text layer", async () => {
    server.use(
      http.get("*/api/v1/documents/:id", () =>
        HttpResponse.json({
          data: documentView({ status: "NEEDS_REVIEW" }),
        }),
      ),
    );
    serveFields();
    upload(undefined, ADDRESS);
    await screen.findByRole("group", { name: "Fields found" });
    expect(screen.queryByText("Read by AI, not from a text layer")).toBeNull();
    expect(screen.queryByText(/Text the AI read/)).toBeNull();
  });
});

describe("every state of a picture being read", () => {
  const serve = (view: Record<string, unknown>) => {
    server.use(
      http.get("*/api/v1/documents/:id", () =>
        HttpResponse.json({ data: view }),
      ),
    );
  };

  it.each([
    [
      "the pages, and which one it is on",
      3,
      "Reading the pages",
      "Page 2 of 3",
    ],
    ["a single picture", 1, "Reading the picture", "Step 2 of 4"],
  ])("says that it is reading %s", async (_what, pagesTotal, words, count) => {
    serve(
      documentView({
        ...SCAN,
        status: "READING",
        counts: null,
        vision: { pagesRead: pagesTotal === 1 ? 0 : 1, pagesTotal },
      }),
    );
    upload(undefined, ADDRESS);
    expect(await screen.findByText(words)).toBeVisible();
    expect(screen.getByText(count)).toBeVisible();
  });

  it("says a vision model is needed when the Mock AI is what is set up", async () => {
    serve(
      documentView({
        ...SCAN,
        status: "UNSUPPORTED",
        reasonCode: "needs_vision",
        counts: null,
      }),
    );
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        /A vision model is needed to read it, and none is set up here/,
      ),
    ).toBeVisible();
  });

  it.each([
    ["nothing_legible", /could not read any text it could use/],
    ["scan_too_long", /more pictures than the vision reader is given/],
  ])(
    "says %s in words, with its code and trace id, and offers no Try again",
    async (code, words) => {
      serve(
        documentView({
          ...SCAN,
          status: "UNSUPPORTED",
          reasonCode: code,
          counts: null,
          traceId: "trace-vision-1",
          vision: { pagesRead: 1, pagesTotal: 1 },
        }),
      );
      upload(undefined, ADDRESS);
      expect(await screen.findByText(words)).toBeVisible();
      expect(screen.getByText(code)).toBeVisible();
      expect(screen.getByText("trace-vision-1")).toBeVisible();
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    },
  );

  it("says a picture that is too large was refused, and its copy deleted", async () => {
    serve(
      documentView({
        ...SCAN,
        status: "REFUSED",
        reasonCode: "image_too_large",
        counts: null,
        objectDeleted: true,
        traceId: "trace-vision-2",
      }),
    );
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(/The picture is larger than can be read/),
    ).toBeVisible();
    expect(screen.getByText("The stored copy was deleted.")).toBeVisible();
  });

  it("says the data rule held the picture back, without claiming its text was read, and never asks for the file", async () => {
    const file = serveFile();
    serve(
      documentView({
        ...SCAN,
        status: "BLOCKED_BY_POLICY",
        reasonCode: "ai_not_allowed",
        counts: null,
        vision: { pagesRead: 0, pagesTotal: 1 },
      }),
    );
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        /does not allow this picture to be sent to a reader/,
      ),
    ).toBeVisible();
    expect(screen.queryByText(/The text of the file was read/)).toBeNull();
    expect(file.count).toBe(0);
  });

  it("says the daily AI limit was reached, in words about the picture and not about its text", async () => {
    serve(
      documentView({
        ...SCAN,
        status: "FAILED",
        reasonCode: "ai_daily_limit",
        counts: null,
        canRetry: true,
        traceId: "trace-vision-5",
        vision: { pagesRead: 0, pagesTotal: 1 },
      }),
    );
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        /The AI service has reached its limit for today, so the picture was not read\. It is stored\./,
      ),
    ).toBeVisible();
    expect(screen.queryByText(/The text is read and kept/)).toBeNull();
  });

  it("says a failed read kept the pages already read, offers Try again, and names how many were done", async () => {
    serve(
      documentView({
        ...SCAN,
        status: "FAILED",
        reasonCode: "ai_unavailable",
        counts: null,
        canRetry: true,
        traceId: "trace-vision-3",
        vision: { pagesRead: 1, pagesTotal: 3 },
      }),
    );
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(/The vision reader could not be reached/),
    ).toBeVisible();
    expect(
      screen.getByText(
        "1 of 3 pages was read and kept. Try again reads the rest.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
    expect(screen.queryByText(/The text is read and kept/)).toBeNull();
    await waitFor(async () => {
      expect(await axeViolations(document.body)).toEqual([]);
    });
  });

  it("answers permission denied for the fields of a picture, and still shows the picture", async () => {
    serveScan();
    serveFields({ status: 403, code: "FORBIDDEN", traceId: "trace-vision-4" });
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText("You cannot see these fields"),
    ).toBeVisible();
    expect(
      await screen.findByRole("img", { name: /^Page 1 of scan\.png/ }),
    ).toBeVisible();
  });
});
