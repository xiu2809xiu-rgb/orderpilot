import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import {
  createMemoryRouter,
  RouterProvider,
  type LoaderFunction,
} from "react-router";
import { vi } from "vitest";
import { createQueryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { server } from "@/test/server";
import demo from "@/../public/demo-documents/po-boxed-so-0102.json";
import storyline from "@/../public/directions/po-4471-26.json";
import UploadScreen from "./UploadScreen";

export { demo, storyline };

/**
 * Like the site, each preview document answers at its own address. A call to
 * the API is passed on to the fetch that was there before (MSW's, in a test),
 * so a file can be sent while the preview documents are stubbed.
 */
export function stubDemo() {
  const before = globalThis.fetch;
  const fetchMock = vi.fn((url: string, init?: RequestInit) =>
    url.endsWith(".json")
      ? Promise.resolve(
          new Response(
            JSON.stringify(url.endsWith("po-4471-26.json") ? storyline : demo),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        )
      : before(url, init),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/**
 * The button of a field in the list of fields read, found by the words it
 * shows, as a person finds it: the field's label, then its value. jsdom runs
 * the two together with no space, so the search is for a name that starts with
 * the label. The page's boxes are named "Label: value", so the list is
 * searched alone.
 */
export function pick(label: string): HTMLElement {
  return within(screen.getByRole("group", { name: "Fields read" })).getByRole(
    "button",
    { name: (name) => name.replace(/^Line \d+: /, "").startsWith(label) },
  );
}

/** Reduced motion: the scripted reading of a sample is short. */
export function reduceMotion() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduce"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

/** The id every stand-in document has. */
export const STORED_ID = "0192b2b0-0000-7000-8000-000000000a01";

const STAMP = {
  startedAt: "2026-12-10T04:00:01.000Z",
  finishedAt: "2026-12-10T04:00:02.000Z",
};
const ACTIVE = { startedAt: STAMP.startedAt, finishedAt: null };
const WAITING = { startedAt: null, finishedAt: null };

/** Statuses that rest on a stored set of pages, as the server's counts show them. */
const WITH_PAGES = ["READ", "EXTRACTING", "NEEDS_REVIEW", "CONFIRMED"];

/**
 * The steps of a document as the server reports them (`stepsOf` in its
 * document-lifecycle.ts): READ from before has no type and no fields, and a
 * document that stopped keeps the step it stopped at.
 */
function stepsFor(
  status: string,
  { stored, typed }: { stored: boolean; typed: boolean },
) {
  const done = { state: "done", ...STAMP };
  const active = { state: "active", ...ACTIVE };
  const waiting = { state: "waiting", ...WAITING };
  const stopped = { state: "stopped", ...STAMP };
  const first = { key: "stored", ...done };
  const read = (step: Record<string, unknown>) => ({ key: "read", ...step });
  const type = (step: Record<string, unknown>) => ({ key: "type", ...step });
  const fields = (step: Record<string, unknown>) => ({
    key: "fields",
    ...step,
  });
  switch (status) {
    case "UPLOADED":
      return [first, read(waiting), type(waiting), fields(waiting)];
    case "READING":
      return [first, read(active), type(waiting), fields(waiting)];
    case "READ":
      return [first, read(done)];
    case "EXTRACTING":
      return typed
        ? [first, read(done), type(done), fields(active)]
        : [first, read(done), type(active), fields(waiting)];
    case "NEEDS_REVIEW":
    case "CONFIRMED":
      return typed
        ? [first, read(done), type(done), fields(done)]
        : [first, read(done), fields(done)];
    case "REFUSED":
      return [first, read(stopped)];
    default:
      if (!stored) {
        return [first, read(stopped), type(waiting), fields(waiting)];
      }
      return typed
        ? [first, read(done), type(done), fields(stopped)]
        : [first, read(done), type(stopped), fields(waiting)];
  }
}

/** A document as GET /documents/:id answers it, for a state of its reading. */
export function documentView(
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  const status = (over.status as string | undefined) ?? "READ";
  const counts =
    "counts" in over
      ? over.counts
      : WITH_PAGES.includes(status)
        ? { pages: 1, segments: 12, characters: 240, hidden: 0 }
        : null;
  const fieldsRead =
    "fieldsRead" in over
      ? over.fieldsRead === true
      : status === "NEEDS_REVIEW" || status === "CONFIRMED";
  return {
    id: STORED_ID,
    name: "po.pdf",
    byteSize: 13,
    fingerprint: "a1b2c3d4e5f6",
    status,
    attested: true,
    createdAt: "2026-12-10T04:00:00.000Z",
    reasonCode: null,
    traceId: null,
    objectDeleted: false,
    steps: stepsFor(status, {
      stored: counts !== null,
      typed: Boolean(over.classification),
    }),
    canRetry: false,
    // The server always says; a picture being read by a model has one.
    vision: null,
    // A document read before the type step (A-1, ADR 0095) has no type, and its fields are stored once it rests for review.
    documentVersion: 1,
    classification: null,
    // The order made from it, once there is one (P-55).
    orderNo: null,
    fieldsRead: status === "NEEDS_REVIEW" || status === "CONFIRMED",
    ...over,
    // The type the stored fields were read as: a customer PO unless a test says otherwise (A-2).
    fieldsReadAs:
      "fieldsReadAs" in over
        ? over.fieldsReadAs
        : fieldsRead
          ? "CUSTOMER_PO"
          : null,
    counts,
  };
}

/** What the stand-in server saw of each upload. */
export interface SeenUpload {
  readonly headers: Headers;
  readonly bytes: number;
}

/**
 * Answers POST /documents the way the API does for a stored file: 202 with the
 * document, named as the person's X-File-Name said. Returns what it was sent.
 */
export function serveStore(
  answer: {
    status?: number;
    duplicate?: boolean;
    /** What GET /documents/:id answers after the file is stored. Default: read. */
    view?: Record<string, unknown>;
  } = {},
): SeenUpload[] {
  const seen: SeenUpload[] = [];
  let stored = "po.pdf";
  server.use(
    http.get("*/api/v1/documents/:id", () =>
      HttpResponse.json({
        data: documentView({ name: stored, ...answer.view }),
      }),
    ),
    http.post("*/api/v1/documents", async ({ request }) => {
      seen.push({
        headers: request.headers,
        bytes: (await request.arrayBuffer()).byteLength,
      });
      const duplicate = answer.duplicate ?? false;
      stored = decodeURIComponent(request.headers.get("X-File-Name") ?? "");
      return HttpResponse.json(
        {
          data: {
            ...documentView({
              name: stored,
              status: "UPLOADED",
              attested: request.headers.has("X-Synthetic-Attested"),
            }),
            duplicate,
          },
        },
        { status: answer.status ?? (duplicate ? 200 : 202) },
      );
    }),
  );
  return seen;
}

/** One page of the stand-in layout, as GET /documents/:id/pages answers it. */
export interface StandInPage {
  readonly widthPt?: number;
  readonly heightPt?: number;
  readonly rotation?: number;
  /** Who read the page: its text layer (the default) or a vision model, from its picture. */
  readonly readBy?: "TEXT_LAYER" | "MODEL";
  /** The segments' boxes and flags, in order; ids are s1, s2, ... across the document. */
  readonly segments?: readonly {
    readonly box: readonly [number, number, number, number];
    readonly flags?: readonly (
      { flag: "hidden"; reason: string } | { flag: "rotated" }
    )[];
  }[];
}

/**
 * Answers GET /documents/:id/pages with these pages (page numbers from 1). The
 * test server answers one A4 page of three pieces of text without this.
 */
export function servePages(pages: readonly StandInPage[]) {
  let next = 1;
  server.use(
    http.get("*/api/v1/documents/:id/pages", ({ params }) =>
      HttpResponse.json({
        data: {
          documentId: params.id,
          pages: pages.map((page, index) => ({
            pageNo: index + 1,
            widthPt: page.widthPt ?? 595.28,
            heightPt: page.heightPt ?? 841.89,
            rotation: page.rotation ?? 0,
            readBy: page.readBy ?? "TEXT_LAYER",
            segments: (page.segments ?? []).map((segment) => ({
              id: `s${String(next++)}`,
              row: 0,
              box: [...segment.box],
              fontSize: 10,
              flags: segment.flags ?? [],
            })),
          })),
        },
      }),
    ),
  );
}

/** What the stand-in server saw of requests for the file. */
export interface SeenFile {
  readonly count: number;
  readonly headers: Headers[];
}

/**
 * Answers GET /documents/:id/file: the bytes of a small PDF-shaped file, or an
 * error envelope with this status. Returns what it was asked.
 */
export function serveFile(
  answer: {
    status?: number;
    code?: string;
    traceId?: string;
    bytes?: Uint8Array;
    type?: string;
  } = {},
): SeenFile {
  const seen: { count: number; headers: Headers[] } = { count: 0, headers: [] };
  server.use(
    http.get("*/api/v1/documents/:id/file", ({ request }) => {
      seen.count += 1;
      seen.headers.push(request.headers);
      if (answer.status !== undefined && answer.status >= 400) {
        return HttpResponse.json(
          {
            error: {
              code: answer.code ?? "INTERNAL_ERROR",
              message: "server message",
              details: null,
              traceId: answer.traceId ?? "trace-file-1",
            },
          },
          { status: answer.status },
        );
      }
      return new HttpResponse(
        answer.bytes ?? new TextEncoder().encode("%PDF-1.7 demo"),
        {
          headers: { "Content-Type": answer.type ?? "application/pdf" },
        },
      );
    }),
  );
  return seen;
}

/** The two answers to the question about the file, by the words on them. */
export async function answer(user: User, origin: "synthetic" | "real") {
  await user.click(
    await screen.findByRole("radio", {
      name:
        origin === "synthetic"
          ? "Synthetic demo data: I made this file"
          : "A real document",
    }),
  );
}

/** The screen in a data router (the leave guard needs one), with a page to leave for. */
export function upload(
  client: QueryClient = createQueryClient(),
  entry = "/upload",
  /** Asked at each change of the address, which waits for its answer. */
  loader?: LoaderFunction,
) {
  const router = createMemoryRouter(
    [
      {
        path: "/upload",
        element: <UploadScreen />,
        loader,
        hydrateFallbackElement: <main />,
      },
      { path: "/elsewhere", element: <main /> },
    ],
    { initialEntries: [entry] },
  );
  return {
    router,
    ...render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  };
}

/** A small real PDF, by name. */
export const pdf = (name = "po.pdf") =>
  new File([new TextEncoder().encode("%PDF-1.7 demo")], name, {
    type: "application/pdf",
  });

export function signInAsSupport() {
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
}

/** The test DOM has no AnimationEvent, so React listens there for the prefixed name; send both. */
export function endAnimation(node: Element) {
  fireEvent(node, new Event("webkitAnimationEnd", { bubbles: true }));
  fireEvent.animationEnd(node);
}

export type User = ReturnType<typeof userEvent.setup>;

/** After a sample file is read by the server, its scripted review is one press away, labelled as a demo. */
export async function openDemoReview(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Open the demo review" }),
  );
}

/** Opens the review of the default sample, through the demo button. */
export async function toReview(user: User) {
  const view = upload();
  await user.click(
    await screen.findByRole("button", { name: "Use the demo purchase order" }),
  );
  const heading = await screen.findByRole("heading", {
    name: "Review what Spark read",
  });
  return { heading, ...view };
}

/** Opens the review of the storyline PO (one uncertain field, the quantity). */
export async function toStoryline(user: User) {
  const view = upload();
  await user.upload(
    await screen.findByLabelText("Documents to upload"),
    pdf("po-4471-26.pdf"),
  );
  await screen.findByText("Ready");
  serveStore();
  await answer(user, "synthetic");
  await user.click(screen.getByRole("button", { name: "Read with Spark" }));
  await openDemoReview(user);
  const heading = await screen.findByRole("heading", {
    name: "Review what Spark read",
  });
  return { heading, ...view };
}
