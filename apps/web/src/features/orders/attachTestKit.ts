// Test-only: the attachment routes of an order, served from the network.
import type { OrderAttachment } from "@orderpilot/shared";
import { http, HttpResponse, server } from "./orderTestKit";

export const ATTACHED_DOC = "0192b2b0-0000-7000-8000-000000000b01";
export const NEW_DOC = "0192b2b0-0000-7000-8000-000000000b02";

/** An attached file as the list answers it: the uploader's own, or someone else's. */
export function attachment(
  over: Partial<OrderAttachment> = {},
): OrderAttachment {
  return {
    id: "0192b2b0-0000-7000-8000-000000000c01",
    attachedAt: "2026-12-24T04:00:00.000Z",
    state: "uploaded",
    mine: true,
    documentId: ATTACHED_DOC,
    fileName: "delivery-note.pdf",
    ...over,
  };
}

/** Serves the list of an order's attached files. Returns the list so a test can add to it. */
export function serveAttachments(list: OrderAttachment[]): OrderAttachment[] {
  server.use(
    http.get("*/api/v1/orders/:orderNo/attachments", () =>
      HttpResponse.json({ data: list }),
    ),
  );
  return list;
}

/** What the attach route was sent, one body for each call. */
export function serveAttach(
  reply: (call: number) => Response,
  list: OrderAttachment[] = [],
): { bodies: unknown[] } {
  const bodies: unknown[] = [];
  server.use(
    http.post("*/api/v1/orders/:orderNo/attachments", async ({ request }) => {
      bodies.push(await request.json());
      const answer = reply(bodies.length);
      if (answer.ok)
        list.push(
          attachment({ id: "new", documentId: NEW_DOC, fileName: "scan.pdf" }),
        );
      return answer;
    }),
    http.get("*/api/v1/orders/:orderNo/attachments", () =>
      HttpResponse.json({ data: list }),
    ),
  );
  return { bodies };
}

export const attachedReply = () =>
  HttpResponse.json(
    {
      data: attachment({
        id: "new",
        documentId: NEW_DOC,
        fileName: "scan.pdf",
      }),
    },
    { status: 201 },
  );

export const attachRefusal = (
  status: number,
  code: string,
  traceId = "trace-attach-1",
) =>
  HttpResponse.json(
    {
      error: {
        code: status === 404 ? "NOT_FOUND" : "CONFLICT",
        message: "The server said no.",
        details: [{ path: "attachment", message: code }],
        traceId,
      },
    },
    { status },
  );
