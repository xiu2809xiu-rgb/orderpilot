import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { MemoryRouter } from "react-router";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { SparkSource } from "@orderpilot/shared";
import i18n from "@/i18n";
import { createQueryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { fakePdf } from "@/test/fakePdfjs";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { sessionFor } from "@/test/fixtures";
import { server } from "@/test/server";
import {
  documentView,
  serveFile,
  servePages,
  STORED_ID,
} from "../screens/upload/uploadHarness";
import { documentFileKey } from "../screens/upload/pdf/useDocumentFile";
import { SparkSources } from "./SparkSources";
import { sourceLink } from "./sparkWords";

beforeAll(async () => {
  await i18n.loadNamespaces([
    "directions",
    "directions-spark",
    "directions-intake",
    "common",
  ]);
});

const SOURCE: SparkSource = {
  kind: "document",
  id: STORED_ID,
  label: "Document po.pdf, page 2",
  page: 2,
};

const serveDocument = (name = "po.pdf", pages = 3) => {
  server.use(
    http.get("*/api/v1/documents/:id", () =>
      HttpResponse.json({ data: documentView({ name }) }),
    ),
  );
  servePages(Array.from({ length: pages }, () => ({ segments: [] })));
};

function mount(sources: readonly SparkSource[] = [SOURCE]) {
  FakeResizeObserver.width = 220;
  const client = createQueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SparkSources sources={sources} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, ...view };
}

const showButton = () => screen.getByRole("button", { name: "Show page 2" });

beforeEach(() => {
  vi.stubEnv("DEV", false);
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a document chip", () => {
  it("is drawn with no request for the file, the pages or pdf.js", () => {
    const seen = serveFile();
    serveDocument();
    mount();
    expect(screen.getByText("Document po.pdf, page 2")).toBeVisible();
    expect(showButton()).toBeVisible();
    expect(seen.count).toBe(0);
    expect(fakePdf.getDocument).not.toHaveBeenCalled();
  });

  it("opens the review page at the page Spark read, for a demo session of a role that may upload", () => {
    mount();
    expect(
      screen.getByRole("link", { name: /Document po.pdf, page 2/ }),
    ).toHaveAttribute("href", `/upload?document=${STORED_ID}&page=2`);
  });

  it("is plain text where the session cannot open the upload page, and still offers the picture", () => {
    // A real sign-in is not a demo part, and neither is a role that may not upload.
    useSessionStore.setState({
      status: "active",
      session: { ...sessionFor("SUPPORT"), demo: false },
    });
    mount();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("Document po.pdf, page 2")).toBeVisible();
    expect(showButton()).toBeVisible();
  });

  it("is plain text for a role that may not upload, even in a demo", () => {
    useSessionStore.setState({
      status: "active",
      session: sessionFor("WAREHOUSE"),
    });
    mount();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("makes its link from the id and the page, never from its label", () => {
    expect(sourceLink({ ...SOURCE, label: "../admin" }, true)).toBe(
      `/upload?document=${STORED_ID}&page=2`,
    );
    expect(sourceLink({ ...SOURCE, page: undefined }, true)).toBe(
      `/upload?document=${STORED_ID}`,
    );
    expect(sourceLink(SOURCE, false)).toBeNull();
    expect(sourceLink({ ...SOURCE, id: "../x?y=1" }, true)).toBe(
      "/upload?document=..%2Fx%3Fy%3D1&page=2",
    );
  });

  it("draws its label as text, never as markup", () => {
    mount([{ ...SOURCE, label: "<img src=x onerror=alert(1)> po.pdf" }]);
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getAllByText(/<img src=x/).length).toBeGreaterThan(0);
  });
});

describe("Show page", () => {
  it("draws the page once, keeps focus on the button while it loads, and says what it is drawing", async () => {
    const seen = serveFile();
    serveDocument();
    mount();
    const user = userEvent.setup();
    await user.click(showButton());
    const button = screen.getByRole("button", { name: "Show page 2" });
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-expanded", "true");
    const canvas = await screen.findByRole("img", {
      name: "Page 2 of po.pdf",
    });
    expect(canvas).toBeInTheDocument();
    // Nothing moved focus to the picture.
    expect(button).toHaveFocus();
    expect(seen.count).toBe(1);
  });

  it("starts one download for two quick presses", async () => {
    const seen = serveFile();
    serveDocument();
    mount();
    const button = showButton();
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("button", { name: /Show page 2/ }));
    await screen.findByRole("img", { name: "Page 2 of po.pdf" });
    expect(seen.count).toBe(1);
    expect(screen.getByRole("button", { name: "Show page 2" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("keeps a polite live region mounted before the press, and says drawing, then drawn", async () => {
    serveFile();
    serveDocument();
    mount();
    // Mounted and empty before the press: text added to an existing region is announced.
    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toHaveTextContent("");
    fireEvent.click(showButton());
    expect(screen.getByRole("status")).toBe(region);
    expect(region).toHaveTextContent("Drawing the page");
    await screen.findByRole("img", { name: "Page 2 of po.pdf" });
    await waitFor(() => {
      expect(region).toHaveTextContent("Page drawn");
    });
  });

  it("names each of two chips of one document by its own page, with unique ids", () => {
    serveDocument();
    mount([SOURCE, { ...SOURCE, label: "Document po.pdf, page 5", page: 5 }]);
    const links = screen.getAllByRole("link", { name: /Document po.pdf/ });
    expect(links).toHaveLength(2);
    const ids = links.map((link) => link.getAttribute("aria-describedby"));
    expect(new Set(ids).size).toBe(2);
    expect(links[0]).toHaveAccessibleName("Document po.pdf, page 2");
    expect(links[1]).toHaveAccessibleName("Document po.pdf, page 5");
  });

  it("drops the file when the page is hidden", async () => {
    serveFile();
    serveDocument();
    const { client } = mount();
    const user = userEvent.setup();
    await user.click(showButton());
    await screen.findByRole("img", { name: "Page 2 of po.pdf" });
    expect(client.getQueryData(documentFileKey(STORED_ID))).toBeDefined();
    // Pressed while it still draws, the button does nothing: wait until it has drawn.
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Show page 2" }),
      ).not.toHaveAttribute("aria-disabled", "true");
    });
    await user.click(screen.getByRole("button", { name: "Show page 2" }));
    await waitFor(() => {
      expect(client.getQueryData(documentFileKey(STORED_ID))).toBeUndefined();
    });
  });

  it("goes chip, Show page, Open full page in the tab order", async () => {
    serveFile();
    serveDocument();
    mount();
    const user = userEvent.setup();
    await user.tab();
    expect(
      screen.getByRole("link", { name: /Document po.pdf, page 2/ }),
    ).toHaveFocus();
    await user.tab();
    expect(showButton()).toHaveFocus();
    await user.keyboard("{Enter}");
    await screen.findByRole("img", { name: "Page 2 of po.pdf" });
    await user.tab();
    const full = screen.getByRole("link", { name: /Open full page/ });
    expect(full).toHaveFocus();
    expect(full).toHaveAttribute(
      "href",
      `/upload?document=${STORED_ID}&page=2`,
    );
  });

  it("offers no full page where the session cannot open it", async () => {
    useSessionStore.setState({
      status: "active",
      session: { ...sessionFor("SUPPORT"), demo: false },
    });
    serveFile();
    serveDocument();
    mount();
    fireEvent.click(showButton());
    await screen.findByRole("img", { name: "Page 2 of po.pdf" });
    expect(screen.queryByRole("link", { name: /Open full page/ })).toBeNull();
  });

  it("has no accessibility violation drawn", async () => {
    serveFile();
    serveDocument();
    const { container } = mount();
    fireEvent.click(showButton());
    await screen.findByRole("img", { name: "Page 2 of po.pdf" });
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says a spreadsheet has no page, and asks for no file", async () => {
    const seen = serveFile();
    serveDocument("sheet.xlsx");
    mount();
    fireEvent.click(showButton());
    expect(await screen.findByText(/This file is a spreadsheet/)).toBeVisible();
    expect(seen.count).toBe(0);
  });

  it("says when the upload has no such page", async () => {
    serveFile();
    serveDocument("po.pdf", 1);
    mount();
    fireEvent.click(showButton());
    expect(
      await screen.findByText("This upload has no such page."),
    ).toBeVisible();
  });
});

describe("when the page cannot be drawn", () => {
  const failWith = (status: number, code: string) => {
    serveFile({ status, code, traceId: "trace-doc-9" });
    serveDocument();
    mount();
    fireEvent.click(showButton());
  };

  it("403: says the role may not see it, with no Try again", async () => {
    failWith(403, "FORBIDDEN");
    expect(await screen.findByText("You cannot see this file")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull();
  });

  it("404: says it is gone or not theirs", async () => {
    failWith(404, "NOT_FOUND");
    expect(await screen.findByRole("alert")).toHaveTextContent(/./);
    expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull();
  });

  it("409: says it is not read yet, with Try again", async () => {
    failWith(409, "CONFLICT");
    expect(await screen.findByText("Not read yet")).toBeVisible();
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  it("500: shows the trace id and Try again, and a second try draws it", async () => {
    failWith(500, "INTERNAL_ERROR");
    expect(await screen.findByText("trace-doc-9")).toBeVisible();
    serveFile();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Try again/ }));
    await screen.findByRole("img", { name: "Page 2 of po.pdf" });
  });
});
