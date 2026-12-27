import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { Role } from "@orderpilot/shared";
import { vi } from "vitest";
import { useDocumentPayeeRead } from "@/lib/api/generated/endpoints/documents/documents";
import { createQueryClient } from "@/lib/query";
import { PayeeCard } from "./PayeeCard";
import type { PayeeOpened } from "./payeeState";
import { signIn } from "./reviewMount";
import { STORED_ID as ID } from "./uploadHarness";

/** What the page beside the card's says, to know that somebody left. */
export const ELSEWHERE = "Another page";

interface CardOptions {
  canDecide?: boolean;
  confirmed?: boolean;
  /** Absent for a spreadsheet, which draws no page. */
  onShow?: (page: number, segmentId: string | null) => void;
}

function CardOverItsQuestion({
  canDecide = true,
  confirmed = false,
  onShow,
}: CardOptions) {
  const query = useDocumentPayeeRead(ID, { query: { retry: false } });
  const [opened, setOpened] = useState<PayeeOpened>(null);
  return (
    <PayeeCard
      documentId={ID}
      documentVersion={query.data?.data.documentVersion ?? 1}
      question={{ query, opened, onOpen: setOpened }}
      canDecide={canDecide}
      confirmed={confirmed}
      onShow={onShow}
    />
  );
}

/** The card alone, over the question as the review page asks it, with a page to leave for. */
export function mountPayee({
  role = "SUPPORT",
  sheet = false,
  ...options
}: Omit<CardOptions, "onShow"> & { role?: Role; sheet?: boolean } = {}) {
  signIn(role);
  const shown = vi.fn<(page: number, segmentId: string | null) => void>();
  const client = createQueryClient();
  const router = createMemoryRouter(
    [
      {
        path: "/upload",
        element: (
          <CardOverItsQuestion
            {...options}
            {...(sheet ? {} : { onShow: shown })}
          />
        ),
      },
      { path: "/elsewhere", element: <main>{ELSEWHERE}</main> },
    ],
    { initialEntries: ["/upload"] },
  );
  const view = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...view, client, router, shown, user: userEvent.setup() };
}

/** A button of the card, once it is drawn. */
export const press = (name: string | RegExp) =>
  screen.findByRole("button", { name });

/** What the card's polite region says now. */
export const said = () => screen.getAllByRole("status")[0]?.textContent ?? "";
