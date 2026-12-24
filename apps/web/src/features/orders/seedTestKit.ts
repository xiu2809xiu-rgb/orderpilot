// Test-only: a confirmed PO's seed in the shape the API answers with, and the routes that serve it.
import type { OrdersSeed200Data } from "@/lib/api/generated/model";
import { http, HttpResponse, server } from "./orderTestKit";

export const DOCUMENT_ID = "0192b2b0-0000-7000-8000-000000000a01";

/** The seed of the synthetic PO: the customer by name only, one line a possible match. */
export function seedOf(
  over: Partial<OrdersSeed200Data> = {},
): OrdersSeed200Data {
  return {
    document: {
      id: DOCUMENT_ID,
      version: 4,
      fileName: "po-boxed-so-0102.pdf",
      confirmedAt: "2026-12-24T03:00:00.000Z",
      confirmedByName: "Support (demo)",
      warnings: [],
    },
    externalDocumentNo: "PO-IN-4807",
    orderDate: "2026-10-30",
    shipmentDate: "2026-11-16",
    currencyCode: "USD",
    customer: {
      printedNo: null,
      printedName: "Quillon Harbour Traders",
      matchedNo: null,
      matchedName: null,
      matchedOn: null,
      possibleMatches: [
        { no: "C-0001", name: "Quillon Harbour Traders", basis: "name" },
        { no: "C-0002", name: "Marlowe Bay Supplies", basis: "name" },
      ],
    },
    lines: [
      {
        lineIndex: 0,
        partNumber: "NV-WM-100",
        description: "Wireless mouse",
        quantity: "2",
        unitPrice: "18.40",
        printedQuantity: "2",
        printedUnitPrice: "18.4000",
        item: {
          printedNo: "NV-WM-100",
          printedName: "Wireless mouse",
          matchedNo: null,
          matchedName: null,
          matchedOn: null,
          possibleMatches: [
            {
              no: "I-0001",
              name: "Norvale Wireless Mouse",
              basis: "identifier_slips",
            },
          ],
        },
        problems: [],
      },
    ],
    problems: [],
    blocked: false,
    ...over,
  };
}

/** A line already matched on its part number. */
export function matchedLine(): OrdersSeed200Data["lines"][number] {
  const [line] = seedOf().lines;
  if (!line) throw new Error("the fixture has a line");
  return {
    ...line,
    item: {
      ...line.item,
      matchedNo: "I-0001",
      matchedName: "Norvale Wireless Mouse",
      matchedOn: "part_number",
      possibleMatches: [],
    },
  };
}

/** Serves the seed route, and counts how often it was asked. */
export function serveSeed(seed: OrdersSeed200Data = seedOf()) {
  const seen = { asked: 0 };
  server.use(
    http.get("*/api/v1/orders/from-document/:id", () => {
      seen.asked += 1;
      return HttpResponse.json({ data: seed });
    }),
  );
  return seen;
}

/** Serves the seeds in turn, one for each ask, the last one for every ask after. */
export function serveSeeds(...seeds: OrdersSeed200Data[]) {
  const seen = { asked: 0 };
  server.use(
    http.get("*/api/v1/orders/from-document/:id", () => {
      const seed = seeds[Math.min(seen.asked, seeds.length - 1)];
      seen.asked += 1;
      return HttpResponse.json({ data: seed });
    }),
  );
  return seen;
}

/** Serves the seed route with an error of the envelope. */
export function refuseSeed(
  status: number,
  code: string,
  details: { path: string; message: string }[] | null = null,
  message = "The server said no.",
) {
  server.use(
    http.get("*/api/v1/orders/from-document/:id", () =>
      HttpResponse.json(
        { error: { code, message, details, traceId: "trace-seed-7" } },
        { status },
      ),
    ),
  );
}

/** Serves the source read of an order. */
export function serveSource(data: unknown) {
  server.use(
    http.get("*/api/v1/orders/:orderNo/source-document", () =>
      HttpResponse.json({ data }),
    ),
  );
}
