import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { createQueryClient } from "@/lib/query";
import { ReadSummary } from "./ReadSummary";
import { documentView } from "./uploadHarness";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions", "directions-intake"]);
});

const read = documentView() as unknown as DocumentsRead200Data;

function mount(demo: boolean) {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <ReadSummary document={read} demo={demo} onDemo={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe("the summary of a document that was read", () => {
  it("draws the stored file under the summary and above a sample's demo button", async () => {
    mount(true);
    const summary = screen.getByText("Read 1 page and 12 pieces of text");
    // Somebody who cannot see the page hears it once the reading has ended.
    expect(summary.closest('[role="status"]')).not.toBeNull();
    const pages = await screen.findByRole("region", {
      name: "The pages of po.pdf",
    });
    const demo = screen.getByRole("button", { name: "Open the demo review" });
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(summary, pages)).toBe(true);
    expect(follows(pages, demo)).toBe(true);
  });

  it("draws it for any other read document too, with no demo button", async () => {
    mount(false);
    expect(
      await screen.findByRole("region", { name: "The pages of po.pdf" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Open the demo review" })).toBe(
      null,
    );
    expect(screen.getByText("Its fields come in the next step.")).toBeVisible();
  });

  it("draws nothing for a document that has no counts", () => {
    const { container } = render(
      <QueryClientProvider client={createQueryClient()}>
        <ReadSummary
          document={
            documentView({
              status: "READING",
            }) as unknown as DocumentsRead200Data
          }
          demo={false}
          onDemo={vi.fn()}
        />
      </QueryClientProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
