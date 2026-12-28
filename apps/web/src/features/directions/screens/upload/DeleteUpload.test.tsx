import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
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
import { apiClient } from "@/lib/api/instance";
import { createQueryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { errorBody, sessionFor } from "@/test/fixtures";
import { server } from "@/test/server";
import { DeleteUpload } from "./DeleteUpload";
import { ReadingError } from "./ReadingError";
import { ReviewRefusal } from "./ReviewRefusal";
import { ApiError } from "@/lib/api/errors";
import type { Refusal } from "./refusalCode";

const ID = "0192b2b0-0000-7000-8000-000000000a01";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions-intake", "common"]);
});

beforeEach(() => {
  document.cookie = "op_csrf=csrf-token-1";
  apiClient.markSessionStarted();
});
afterEach(() => {
  apiClient.reset();
});

function signIn(permissions: string[]) {
  const session = sessionFor("SUPPORT");
  useSessionStore.setState({
    status: "active",
    session: { ...session, permissions } as typeof session,
  });
}

function mount(
  status: "NEEDS_REVIEW" | "READING" | "CONFIRMED" = "NEEDS_REVIEW",
  onDeleted = vi.fn(),
) {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <DeleteUpload documentId={ID} status={status} onDeleted={onDeleted} />
    </QueryClientProvider>,
  );
  return onDeleted;
}

describe("Delete upload", () => {
  it("shows nothing to a role without documents.delete: a hint, the server decides", () => {
    signIn(["documents.read", "documents.upload"]);
    mount();
    expect(screen.queryByRole("button", { name: "Delete upload" })).toBeNull();
  });

  it("says to reopen a confirmed document first, and offers no button", () => {
    signIn(["documents.delete"]);
    mount("CONFIRMED");
    expect(
      screen.getByText("Reopen this document before deleting it."),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Delete upload" })).toBeNull();
  });

  it("asks first, with focus on Cancel and Escape cancelling, and deletes nothing until asked", async () => {
    const user = userEvent.setup();
    const asked = vi.fn();
    server.use(
      http.delete(`*/api/v1/documents/${ID}`, () => {
        asked();
        return HttpResponse.json({});
      }),
    );
    signIn(["documents.delete"]);
    mount();
    await user.click(screen.getByRole("button", { name: "Delete upload" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Delete this upload?",
    });
    expect(dialog).toHaveTextContent(/removed at once/);
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(asked).not.toHaveBeenCalled();
  });

  it("warns that a job may still be running when the document is being read", async () => {
    const user = userEvent.setup();
    signIn(["documents.delete"]);
    mount("READING");
    await user.click(screen.getByRole("button", { name: "Delete upload" }));
    expect(await screen.findByText(/still being read/)).toBeVisible();
  });

  it("deletes on the second press, shows that it works while it waits, and tells the page", async () => {
    const user = userEvent.setup();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.delete(`*/api/v1/documents/${ID}`, async () => {
        await gate;
        return HttpResponse.json({
          data: {
            id: ID,
            status: "DELETED",
            deletedAt: "2026-12-17T04:00:00.000Z",
          },
        });
      }),
    );
    signIn(["documents.delete"]);
    const onDeleted = mount();
    await user.click(screen.getByRole("button", { name: "Delete upload" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      Array.from(dialog.querySelectorAll("button")).find(
        (button) => button.textContent === "Delete upload",
      ) as HTMLElement,
    );
    expect(
      within(dialog).getByRole("button", { name: "Delete upload" }),
    ).toHaveAttribute("aria-busy", "true");
    expect(onDeleted).not.toHaveBeenCalled();
    release();
    await waitFor(() => {
      expect(onDeleted).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("treats a 404 as done: the upload is not there, which is what was asked", async () => {
    const user = userEvent.setup();
    server.use(
      http.delete(`*/api/v1/documents/${ID}`, () =>
        HttpResponse.json(
          {
            error: {
              code: "NOT_FOUND",
              message: "Document was not found.",
              details: null,
              traceId: "t-404",
            },
          },
          { status: 404 },
        ),
      ),
    );
    signIn(["documents.delete"]);
    const onDeleted = mount();
    await user.click(screen.getByRole("button", { name: "Delete upload" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      Array.from(dialog.querySelectorAll("button")).find(
        (button) => button.textContent === "Delete upload",
      ) as HTMLElement,
    );
    await waitFor(() => {
      expect(onDeleted).toHaveBeenCalledTimes(1);
    });
  });

  it("keeps the dialog on a failure, with the words of the error and its trace id, and tries again", async () => {
    const user = userEvent.setup();
    let calls = 0;
    let release: () => void = () => undefined;
    const second = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.delete(`*/api/v1/documents/${ID}`, async () => {
        calls += 1;
        if (calls === 1) {
          return HttpResponse.json(
            {
              error: {
                code: "INTERNAL_ERROR",
                message: "x",
                details: null,
                traceId: "trace-500",
              },
            },
            { status: 500 },
          );
        }
        await second;
        return HttpResponse.json({
          data: {
            id: ID,
            status: "DELETED",
            deletedAt: "2026-12-17T04:00:00.000Z",
          },
        });
      }),
    );
    signIn(["documents.delete"]);
    const onDeleted = mount();
    await user.click(screen.getByRole("button", { name: "Delete upload" }));
    const dialog = await screen.findByRole("dialog");
    const confirm = () =>
      Array.from(dialog.querySelectorAll("button")).find(
        (button) =>
          button.textContent === "Delete upload" ||
          button.textContent === "Try again",
      ) as HTMLElement;
    await user.click(confirm());
    expect(await screen.findByText("trace-500")).toBeVisible();
    expect(onDeleted).not.toHaveBeenCalled();
    await user.click(confirm());
    // The error is gone meanwhile, and the words under the pointer stay.
    expect(screen.queryByText("trace-500")).toBeNull();
    expect(confirm()).toHaveAttribute("aria-busy", "true");
    expect(confirm()).toHaveTextContent("Try again");
    release();
    await waitFor(() => {
      expect(onDeleted).toHaveBeenCalledTimes(1);
    });
    expect(calls).toBe(2);
  });

  it("starts afresh when it is opened again after a failure", async () => {
    const user = userEvent.setup();
    server.use(
      http.delete(`*/api/v1/documents/${ID}`, () =>
        HttpResponse.json(errorBody("INTERNAL_ERROR", "trace-500"), {
          status: 500,
        }),
      ),
    );
    signIn(["documents.delete"]);
    mount();
    const opener = screen.getByRole("button", { name: "Delete upload" });
    await user.click(opener);
    const first = within(await screen.findByRole("dialog"));
    await user.click(first.getByRole("button", { name: "Delete upload" }));
    expect(
      await first.findByRole("button", { name: "Try again" }),
    ).toBeVisible();
    await user.click(first.getByRole("button", { name: "Cancel" }));

    await user.click(opener);
    const second = within(await screen.findByRole("dialog"));
    expect(second.getByRole("button", { name: "Delete upload" })).toBeVisible();
    expect(second.queryByRole("alert")).toBeNull();
  });

  it("says to reopen first when the document was confirmed meanwhile (409 document_confirmed)", async () => {
    const user = userEvent.setup();
    server.use(
      http.delete(`*/api/v1/documents/${ID}`, () =>
        HttpResponse.json(
          {
            error: {
              code: "CONFLICT",
              message: "Reopen this document before deleting it.",
              details: [{ path: "document", message: "document_confirmed" }],
              traceId: "t-409",
            },
          },
          { status: 409 },
        ),
      ),
    );
    signIn(["documents.delete"]);
    mount();
    await user.click(screen.getByRole("button", { name: "Delete upload" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      Array.from(dialog.querySelectorAll("button")).find(
        (button) => button.textContent === "Delete upload",
      ) as HTMLElement,
    );
    expect(
      await screen.findByText("Reopen this document before deleting it."),
    ).toBeVisible();
  });
});

describe("a decision on an upload that was deleted meanwhile", () => {
  it("says the upload was removed, not that the decision was not saved", () => {
    const refusal: Refusal = {
      scope: "field",
      key: "poNumber",
      code: null,
      paths: [],
      error: new ApiError("NOT_FOUND", "Document was not found.", 404, "t-1"),
    };
    render(
      <ReviewRefusal refusal={refusal} fields={[]} warnings={[]} id="why" />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This upload was removed.",
    );
  });
});

describe("opening an upload that is gone", () => {
  it("says it was removed or is not the visitor's, with Add another file to leave", () => {
    render(
      <ReadingError
        error={new ApiError("NOT_FOUND", "Document was not found.", 404, "t-2")}
        checking={false}
        onCheck={vi.fn()}
        onAgain={vi.fn()}
      />,
    );
    // A notice (status), not an error (alert): nothing failed that could be tried again.
    const notice = screen.getByText(/was removed, or it is not one of yours/);
    expect(notice).toBeVisible();
    expect(notice.closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Add another file" }),
    ).toBeVisible();
  });

  it("still offers Check again, as an error, when the answer failed for another reason", () => {
    render(
      <ReadingError
        error={new ApiError("INTERNAL_ERROR", "down", 503, "t-3")}
        checking={false}
        onCheck={vi.fn()}
        onAgain={vi.fn()}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not check how reading is going",
    );
    expect(screen.getByRole("button", { name: "Check again" })).toBeVisible();
  });
});
