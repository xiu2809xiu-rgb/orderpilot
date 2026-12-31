import {
  auditPackScopeSchema,
  type AuditPackContents,
} from "@orderpilot/shared";
import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import i18n from "@/i18n";
import { createQueryClient } from "@/lib/query";
import { server } from "@/test/server";

/** The words of everything that an audit pack is asked for with. */
export const loadPackWords = () =>
  i18n.loadNamespaces(["audit-packs", "components", "common", "form"]);

/** Draws a part with the app's own rules about what is asked again and when. */
export function renderAsked(part: ReactNode) {
  const client = createQueryClient();
  const page = (inside: ReactNode) => (
    <QueryClientProvider client={client}>{inside}</QueryClientProvider>
  );
  const { rerender } = render(page(part));
  return {
    show: (next: ReactNode) => {
      rerender(page(next));
    },
  };
}

/** What a pack would hold, as the server says it, and a list of what it was asked. */
export function servePackContents(
  more: Partial<Omit<AuditPackContents, "scope">> = {},
) {
  const asked: string[] = [];
  server.use(
    http.get("*/api/v1/audit-packs/contents", ({ request }) => {
      const { searchParams } = new URL(request.url);
      // Before it is looked at, so that a question about nothing is seen too.
      asked.push([...searchParams.values()].join(" "));
      const scope = auditPackScopeSchema.parse(
        Object.fromEntries(searchParams),
      );
      const data: AuditPackContents = {
        scope,
        title: "Order SO-0006",
        orders: 1,
        files: 4,
        leftOut: [],
        state: "ready",
        ...more,
      };
      return HttpResponse.json({ data });
    }),
  );
  return asked;
}
