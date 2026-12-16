import { expect } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import type { Role } from "@orderpilot/shared";
import i18n from "@/i18n";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { createQueryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { FieldsFound } from "./FieldsFound";
import { servePages } from "./uploadHarness";
import { documentView } from "./uploadHarness";

/** Loads the words the page uses, once. */
export const loadWords = () =>
  i18n.loadNamespaces(["directions", "directions-intake", "common"]);

/** Signs in as a role, or out, for the next mount. */
export function signIn(role: Role | null) {
  useSessionStore.setState(
    role
      ? { status: "active", session: sessionFor(role) }
      : { status: "anonymous", session: null },
  );
}

/** The review page of one document: two pages, the fields the stand-in serves, signed in as this role. */
export function mountReview(
  options: {
    role?: Role;
    status?: "NEEDS_REVIEW" | "CONFIRMED";
    name?: string;
  } = {},
) {
  signIn(options.role ?? "SUPPORT");
  servePages([
    { segments: [{ box: [0.1, 0.1, 0.3, 0.03] as const }] },
    { segments: [{ box: [0.1, 0.3, 0.3, 0.03] as const }] },
  ]);
  const document = documentView({
    status: options.status ?? "NEEDS_REVIEW",
    name: options.name ?? "po.pdf",
    counts: { pages: 2, segments: 2, characters: 100, hidden: 0 },
  }) as unknown as DocumentsRead200Data;
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <FieldsFound document={document} demo={false} onDemo={() => undefined} />
    </QueryClientProvider>,
  );
}

export const fieldList = () =>
  screen.findByRole("group", { name: "Fields found" });

/** A button by its accessible name, once the list is drawn. */
export async function button(name: string | RegExp) {
  await fieldList();
  return screen.findByRole("button", { name });
}

/** The row (list item) a button or text sits in. */
export const rowOf = (inner: HTMLElement) => inner.closest("li") as HTMLElement;

/** What the polite region says now. */
export const live = () =>
  document.querySelector('[data-slot="review-live"]')?.textContent ?? "";

export async function liveSays(text: string) {
  await waitFor(() => {
    expect(live()).toBe(text);
  });
}

export { within, screen, waitFor };
