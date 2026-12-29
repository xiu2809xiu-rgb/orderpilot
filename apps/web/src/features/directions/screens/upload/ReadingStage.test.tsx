import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ComponentProps } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { getDocumentsReadQueryKey } from "@/lib/api/generated/endpoints/documents/documents";
import { createQueryClient } from "@/lib/query";
import { axeViolations } from "@/test/axe";
import { errorBody } from "@/test/fixtures";
import { holdBack } from "@/test/holdBack";
import { must } from "@/test/must";
import { server } from "@/test/server";
import { serveFields } from "./fieldsHarness";
import { ReadingStage } from "./ReadingStage";
import { documentView, signInAsSupport, STORED_ID } from "./uploadHarness";

beforeAll(async () => {
  await i18n.loadNamespaces([
    "components",
    "directions",
    "directions-intake",
    "form",
  ]);
});

afterEach(() => {
  vi.useRealTimers();
});

const nothing = () => undefined;

/** The card, with a document the page knows already when it is given one; the server never answers. */
function card(
  props: Partial<ComponentProps<typeof ReadingStage>>,
  known?: Record<string, unknown>,
) {
  signInAsSupport();
  server.use(
    http.get("*/api/v1/documents/:id", () => new Promise<never>(nothing)),
  );
  const client = createQueryClient();
  if (known) {
    client.setQueryData(getDocumentsReadQueryKey(STORED_ID), {
      data: documentView(known),
    });
  }
  const of = (over: Partial<ComponentProps<typeof ReadingStage>>) => (
    <QueryClientProvider client={client}>
      <ReadingStage
        sending={null}
        documentId={null}
        onCancel={nothing}
        onDemo={nothing}
        onAgain={nothing}
        focusOnOpen={false}
        {...over}
      />
    </QueryClientProvider>
  );
  const view = render(of(props));
  return {
    ...view,
    client,
    now: (over: Partial<ComponentProps<typeof ReadingStage>>) => {
      view.rerender(of(over));
    },
  };
}

const sending = (sent: number) => ({
  name: "customer order.pdf",
  size: 8 * 1024 * 1024,
  sent,
});
const bar = () =>
  screen.getByRole("progressbar", { name: "Reading customer order.pdf" });
/** Which parts of the bar the light runs over: one that somebody works on. */
const lit = () =>
  [...bar().children].map((part) => part.hasAttribute("data-running"));

describe("the card while the file is on its way", () => {
  it("says how much has left, fills the first of four parts by it, and offers to stop", async () => {
    const { container, now } = card({ sending: sending(2 * 1024 * 1024) });
    expect(
      screen.getByRole("heading", { name: "customer order.pdf" }),
    ).toBeVisible();
    expect(screen.getByText("Sending your file")).toBeVisible();
    expect(screen.getByText("2.0 MB of 8.0 MB")).toBeVisible();
    expect(bar()).toHaveAttribute("aria-valuenow", "6");
    expect(bar()).toHaveAttribute(
      "aria-valuetext",
      "Step 1 of 4, Sending your file, 2.0 MB of 8.0 MB",
    );
    expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Delete upload" })).toBeNull();
    now({ sending: sending(8 * 1024 * 1024) });
    // Everything has left, but it is not stored until the server says so.
    expect(screen.getByText("Storing your file")).toBeVisible();
    expect(screen.getByText("Step 1 of 4")).toBeVisible();
    expect(bar()).toHaveAttribute("aria-valuenow", "24");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("asks the server nothing: there is no document yet to ask about", () => {
    const { client } = card({ sending: sending(1_000) });
    expect(bar()).toBeVisible();
    expect(client.isFetching()).toBe(0);
  });

  it("goes on as the same card with the same bar once it is stored", () => {
    const { now } = card(
      { sending: sending(1_000), focusOnOpen: true },
      { name: "customer order.pdf", status: "UPLOADED" },
    );
    const heading = screen.getByRole("heading", { name: "customer order.pdf" });
    const first = bar();
    expect(heading).toHaveFocus();
    now({ documentId: STORED_ID });
    expect(heading).toHaveFocus();
    expect(bar()).toBe(first);
    expect(first).toHaveAttribute("aria-valuenow", "25");
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(screen.getByRole("button", { name: "Delete upload" })).toBeVisible();
  });

  it("keeps its bar when the server stores the file under another name", () => {
    const { now } = card(
      { sending: sending(1_000) },
      { name: "customer order, page 1.pdf", status: "UPLOADED" },
    );
    const first = bar();
    now({ documentId: STORED_ID });
    expect(
      screen.getByRole("heading", { name: "customer order, page 1.pdf" }),
    ).toBeVisible();
    expect(
      screen.getByRole("progressbar", {
        name: "Reading customer order, page 1.pdf",
      }),
    ).toBe(first);
  });

  it("offers Cancel only while some of the file has not left, and gives the keyboard its title when the button goes", () => {
    const whole = 8 * 1024 * 1024;
    const { now } = card({ sending: sending(whole - 1) });
    screen.getByRole("button", { name: "Cancel" }).focus();
    now({ sending: sending(whole) });
    // The server has it all, and stores it whatever this page does.
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(
      screen.getByRole("heading", { name: "customer order.pdf" }),
    ).toHaveFocus();
  });
});

describe("the light over the bar", () => {
  it.each([
    ["runs over the step that is worked on", "READING", 1],
    ["rests while the document waits its turn", "UPLOADED", null],
  ])("%s", (_, status, part) => {
    card({ documentId: STORED_ID }, { name: "customer order.pdf", status });
    expect(lit()).toEqual([0, 1, 2, 3].map((index) => index === part));
  });
});

describe("the end of a reading", () => {
  /** What a screen reader is told by the card, apart from its bar and its outcome. */
  const said = () =>
    [...document.querySelectorAll('p.sr-only[role="status"]')]
      .map((one) => one.textContent)
      .join();

  it("is said when it comes, in a line that was there before", async () => {
    const { client, now } = card(
      { documentId: STORED_ID },
      { status: "READING" },
    );
    const line = must(document.querySelector('p.sr-only[role="status"]'));
    expect(said()).toBe("");
    act(() => {
      client.setQueryData(getDocumentsReadQueryKey(STORED_ID), {
        data: documentView({ status: "READ" }),
      });
    });
    await waitFor(() => {
      expect(said()).toBe("Reading is finished");
    });
    expect(line).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).toBeNull();
    // Another try is a wait again.
    now({ sending: sending(0) });
    expect(said()).toBe("");
  });

  it("is said of a file that the server had read before, since it was just sent", () => {
    const { now } = card({ sending: sending(0) }, { status: "READ" });
    now({ documentId: STORED_ID });
    expect(said()).toBe("Reading is finished");
  });

  it("is said when another try has ended", async () => {
    const { client } = card(
      { documentId: STORED_ID },
      { status: "FAILED", reasonCode: "timed_out", counts: null },
    );
    for (const [status, words] of [
      ["READING", ""],
      ["READ", "Reading is finished"],
    ]) {
      act(() => {
        client.setQueryData(getDocumentsReadQueryKey(STORED_ID), {
          data: documentView({ status }),
        });
      });
      await waitFor(() => {
        expect(screen.queryAllByRole("progressbar")).toHaveLength(
          status === "READING" ? 1 : 0,
        );
      });
      expect(said()).toBe(words);
    }
  });

  it("is not said of a document that was read before the page opened", () => {
    card({ documentId: STORED_ID }, { status: "READ" });
    expect(said()).toBe("");
  });
});

describe("the buttons under a document", () => {
  it("come once everything above them has its place", async () => {
    serveFields();
    const come = holdBack("*/api/v1/documents/:id/fields");
    card({ documentId: STORED_ID }, { status: "NEEDS_REVIEW" });
    // Left out of sight by the shared rule for as long as a grey block stands
    // before them (styles/motion.css).
    const row = must(
      screen
        .getByRole("button", { name: "Add another file" })
        .closest(".dx-late"),
    );
    expect(row).toContainElement(
      screen.getByRole("button", { name: "Delete upload" }),
    );
    const above = must(row.previousElementSibling);
    expect(above.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    come();
    await screen.findByRole("group", { name: "Fields found" });
    await waitFor(() => {
      expect(above.querySelector('[data-slot="skeleton"]')).toBeNull();
    });
  });

  it("wait for nothing while the file is sent or read", () => {
    const { container, now } = card(
      { sending: sending(0) },
      { status: "READING" },
    );
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
    expect(container.querySelector('[data-slot="skeleton"]')).toBeNull();
    now({ documentId: STORED_ID });
    expect(screen.getByRole("button", { name: "Delete upload" })).toBeVisible();
    expect(container.querySelector('[data-slot="skeleton"]')).toBeNull();
  });
});

describe("a reading that takes long", () => {
  const LEAVE = /^You can leave this page\. Reading goes on/;

  it("says after eight seconds that the person may leave, and not before", () => {
    vi.useFakeTimers();
    card({ documentId: STORED_ID }, { status: "READING" });
    act(() => {
      vi.advanceTimersByTime(7_900);
    });
    expect(screen.queryByText(LEAVE)).toBeNull();
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByText(LEAVE)).toBeVisible();
  });

  it.each([
    [503, "Could not check how reading is going"],
    [404, "This upload was removed, or it is not one of yours."],
  ])(
    "does not say it while nobody knows whether the reading goes on (%i)",
    async (status, words) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const { client } = card({ documentId: STORED_ID }, { status: "READING" });
      act(() => {
        vi.advanceTimersByTime(8_000);
      });
      expect(screen.getByText(LEAVE)).toBeVisible();
      server.use(
        http.get("*/api/v1/documents/:id", () =>
          HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-1"), {
            status,
          }),
        ),
      );
      // The question that never got an answer is dropped, and asked again.
      await act(async () => {
        await client.cancelQueries();
        vi.advanceTimersByTime(3_000);
      });
      expect(await screen.findByText(words)).toBeVisible();
      expect(screen.queryByText(LEAVE)).toBeNull();
    },
  );

  it("never says it of a document that is read", () => {
    vi.useFakeTimers();
    card({ documentId: STORED_ID }, { status: "READ" });
    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    expect(screen.queryByText(LEAVE)).toBeNull();
  });
});
