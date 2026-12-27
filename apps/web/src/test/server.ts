import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import { lineAnswer } from "./liveLine";

/**
 * The shell asks for the signed-in person's availability whenever it draws, and
 * the Spark panel asks for the person's recent conversations and for dictation's rule when it opens, so
 * a test that names no handler for it would send a real request: to whatever
 * answers on the jsdom address, such as a developer's own API, which counts the
 * call and may be slow. The availability answers say Available and the list of
 * conversations says there are none, and any test that cares overrides them
 * with `server.use`.
 */
const availabilityDefaults = [
  http.get("*/api/v1/availability/mine", () =>
    HttpResponse.json({
      data: { value: "AVAILABLE", setAt: null, expiresAt: null },
    }),
  ),
  http.get("*/api/v1/availability", ({ request }) =>
    HttpResponse.json({
      data: (new URL(request.url).searchParams.get("ids") ?? "")
        .split(",")
        .filter((id) => id !== "")
        .map((userId) => ({ userId, value: "AVAILABLE", setAt: null })),
    }),
  ),
  http.get("*/api/v1/spark/conversations", () =>
    HttpResponse.json({
      data: [],
      meta: { page: 1, pageSize: 5, total: 0 },
    }),
  ),
  // Dictation's rule: no speech service, which is the safe answer for a test that does not care.
  http.get("*/api/v1/spark/dictation", () =>
    HttpResponse.json({ data: { browserService: false } }),
  ),
];

/**
 * A document that was read is drawn on the Upload page, so its screen asks for
 * the document's pages and its file. These answers are one A4 page of three
 * pieces of text, and a small PDF-shaped file; a test of the page view
 * overrides them with `server.use` (see servePages and serveFile in
 * the upload folder's harness).
 */
export const documentPageDefaults = [
  http.get("*/api/v1/documents/:id/pages", ({ params }) =>
    HttpResponse.json({
      data: {
        documentId: params.id,
        pages: [
          {
            pageNo: 1,
            widthPt: 595.28,
            heightPt: 841.89,
            rotation: 0,
            segments: [
              [0.1, 0.1, 0.4, 0.03],
              [0.1, 0.15, 0.5, 0.03],
              [0.1, 0.2, 0.3, 0.03],
            ].map((box, index) => ({
              id: `s${String(index + 1)}`,
              row: index,
              box,
              fontSize: 10,
              flags: [],
            })),
          },
        ],
      },
    }),
  ),
  http.get("*/api/v1/documents/:id/file", () =>
    HttpResponse.arrayBuffer(new TextEncoder().encode("%PDF-1.7 demo").buffer, {
      headers: { "Content-Type": "application/pdf" },
    }),
  ),
];

/**
 * The review of a proforma invoice asks who gets paid (#633). A test that names
 * no handler gets our own paper, about which nobody has to say anything; the
 * tests of that question serve it themselves (servePayee in the upload folder).
 */
export const documentPayeeDefaults = [
  http.get("*/api/v1/documents/:id/payee", ({ params }) =>
    HttpResponse.json({
      data: {
        documentId: params.id,
        documentVersion: 1,
        suggested: "OWN",
        printedName: null,
        details: [],
        decision: null,
        left: false,
        check: null,
        openHolds: 0,
      },
    }),
  ),
];

/**
 * A saved order's page asks where the order came from (P-55). Most orders were
 * typed in or are samples, and the server answers null for those, so a test
 * that names no handler gets null and sends no real request.
 */
export const orderSourceDefaults = [
  http.get("*/api/v1/orders/:orderNo/source-document", () =>
    HttpResponse.json({ data: null }),
  ),
];

/**
 * The same page asks which files are attached to the order (#656). Most orders
 * hold none, so a test that names no handler gets an empty list.
 */
export const orderAttachmentDefaults = [
  http.get("*/api/v1/orders/:orderNo/attachments", () =>
    HttpResponse.json({ data: [] }),
  ),
];

/**
 * The shell opens the stream of live updates once the browser is idle. It stays
 * open and says nothing, unless a test gives it a line of its own (liveLine.ts).
 */
export const liveDefaults = [http.get("*/api/v1/live", () => lineAnswer())];

/**
 * One MSW server for every test file (set up in setup.ts). Apart from the
 * answers above it starts with no handlers: a test adds the ones
 * it needs, from the generated mocks (`getSystemMock()` and the like in
 * lib/api/generated/endpoints) or its own, and setup.ts clears them after each
 * test.
 */
export const server = setupServer(
  ...availabilityDefaults,
  ...liveDefaults,
  ...documentPageDefaults,
  ...documentPayeeDefaults,
  ...orderSourceDefaults,
  ...orderAttachmentDefaults,
);
