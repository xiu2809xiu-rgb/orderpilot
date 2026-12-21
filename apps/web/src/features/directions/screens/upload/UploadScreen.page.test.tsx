import { screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { server } from "@/test/server";
import { serveFields } from "./fieldsHarness";
import {
  documentView,
  reduceMotion,
  serveFile,
  servePages,
  signInAsSupport,
  STORED_ID,
  upload,
} from "./uploadHarness";

// A link from Spark opens the review page at the page Spark read (#586). The
// address says which; anything that is not a page of this file shows the first.

beforeAll(async () => {
  await i18n.loadNamespaces(["directions", "directions-intake"]);
});

beforeEach(() => {
  reduceMotion();
  signInAsSupport();
  FakeResizeObserver.width = 480;
  serveFile();
  servePages([{}, {}, {}]);
});

const serveView = (status: "NEEDS_REVIEW" | "READ") => {
  server.use(
    http.get("*/api/v1/documents/:id", () =>
      HttpResponse.json({
        data: documentView({
          status,
          counts: { pages: 3, segments: 3, characters: 30, hidden: 0 },
        }),
      }),
    ),
  );
  if (status === "NEEDS_REVIEW") serveFields();
};

const address = (page: string) => `/upload?document=${STORED_ID}&page=${page}`;

describe("the page in the address", () => {
  it.each(["NEEDS_REVIEW", "READ"] as const)(
    "opens page 2 of a document at %s",
    async (status) => {
      serveView(status);
      upload(undefined, address("2"));
      expect(
        await screen.findByRole(
          "img",
          { name: "Page 2 of po.pdf" },
          { timeout: 8_000 },
        ),
      ).toBeVisible();
    },
    20_000,
  );

  it.each(["0", "abc", "-1", "10000", "1.5", "99"])(
    "shows the first page for page=%s, which is not a page of this file",
    async (page) => {
      serveView("NEEDS_REVIEW");
      upload(undefined, address(page));
      expect(
        await screen.findByRole(
          "img",
          { name: "Page 1 of po.pdf" },
          { timeout: 8_000 },
        ),
      ).toBeVisible();
    },
    20_000,
  );

  it("shows the first page of a document that is only read, when the page is past the end", async () => {
    serveView("READ");
    upload(undefined, address("99"));
    expect(
      await screen.findByRole(
        "img",
        { name: "Page 1 of po.pdf" },
        { timeout: 8_000 },
      ),
    ).toBeVisible();
  }, 20_000);
});
