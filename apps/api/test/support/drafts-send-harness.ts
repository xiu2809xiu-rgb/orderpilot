import {
  ROLES,
  draftResponseSchema,
  errorEnvelopeSchema,
  type Draft,
  type Role,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import type { TestingModuleBuilder } from "@nestjs/testing";
import { Database } from "../../src/database/database.js";
import { WRITE_STATUS } from "../../src/modules/drafts/domain/by-hand.js";
import { API, auditEvents, call, demoSignIn, type Browser } from "./auth.js";
import { FakeSmtpServer } from "./fake-smtp-server.js";
import { resetTestData } from "./reset.js";
import { createTestApp, type TestApp } from "./test-app.js";

export const DRAFTS = `${API}/drafts`;
export const UNKNOWN_ID = "0192f3c4-7b1e-7c3a-9d2f-5a6b7c8d9e0f";

/** The envelope's code of an error answer. */
export const codeOf = (body: unknown): string =>
  errorEnvelopeSchema.parse(body).error.code;

/**
 * An app wired to a stub SMTP server on a random loopback port, never to a
 * real Mailpit, with a session for every role. The send route allows ten
 * sends a minute for each client and counts every request it receives, the
 * refused ones too, so each test file makes its own app and keeps its own
 * count under ten.
 */
export interface SendHarness {
  readonly t: TestApp;
  readonly stub: FakeSmtpServer;
  readonly db: () => Database["client"];
  readonly browser: (role: Role) => Browser;
  /** Signs the role in again, so a permission granted since is on the session. */
  readonly signInAgain: (role: Role) => Promise<void>;
  /** A fresh order number for each call, so the cap of five open drafts never crosses a test. */
  readonly freshOrderNo: () => string;
  readonly createDraft: (
    extra?: Record<string, unknown>,
    orderNo?: string,
  ) => Promise<Draft>;
  readonly send: (
    id: string,
    body?: object,
    role?: Role,
    requestId?: string,
  ) => ReturnType<typeof call>;
  readonly patch: (
    id: string,
    body: object,
    role?: Role,
  ) => ReturnType<typeof call>;
  readonly discard: (id: string, body: object) => ReturnType<typeof call>;
  readonly read: (id: string) => Promise<Draft>;
  readonly events: (
    action: string,
    traceId?: string,
  ) => Promise<Awaited<ReturnType<typeof auditEvents>>>;
  readonly close: () => Promise<void>;
}

export async function startSendHarness(
  options: {
    env?: NodeJS.ProcessEnv;
    stubOptions?: { offerSecurity?: boolean };
    override?: (builder: TestingModuleBuilder) => TestingModuleBuilder;
    stub?: FakeSmtpServer;
  } = {},
): Promise<SendHarness> {
  const orders = syntheticDataset().orders.map((order) => order.header);
  let nextOrder = 0;
  const stub = options.stub ?? new FakeSmtpServer(options.stubOptions);
  if (options.stub === undefined) await stub.start();
  await resetTestData();
  const t = await createTestApp(
    // A test may point the app at a port where nothing listens yet.
    { ...options.env, SMTP_PORT: options.env?.SMTP_PORT ?? String(stub.port) },
    [],
    options.override,
  );
  const sessions = new Map<Role, Browser>();
  for (const role of ROLES) sessions.set(role, await demoSignIn(t, role));
  const browser = (role: Role): Browser => {
    const found = sessions.get(role);
    if (!found) throw new Error(`no session for ${role}`);
    return found;
  };
  const db = () => t.app.get(Database).client;
  const freshOrderNo = (): string => {
    const header = orders[nextOrder++];
    if (!header) throw new Error("the synthetic set ran out of orders");
    return header.no;
  };
  let counter = 0;
  return {
    t,
    stub,
    db,
    browser,
    signInAgain: async (role) => {
      sessions.set(role, await demoSignIn(t, role));
    },
    freshOrderNo,
    createDraft: async (extra = {}, orderNo = freshOrderNo()) => {
      const res = await call(t, browser("SUPPORT"), "post", DRAFTS, {
        csrf: true,
        body: {
          kind: "CUSTOMER_ORDER_UPDATE",
          subjectType: "ORDER",
          subjectNo: orderNo,
          mode: "blank",
          ...extra,
        },
      });
      if (res.status !== 201) throw new Error(`create: ${res.text}`);
      const draft = draftResponseSchema.parse(res.body).data;
      // The starter of an update holds a note to its writer, and no send lets
      // one through. A status takes its place, and the draft keeps its version.
      const body = draft.body.replace(WRITE_STATUS, "Your order ships soon.");
      if (body !== draft.body) {
        await db().draft.update({ where: { id: draft.id }, data: { body } });
      }
      return { ...draft, body };
    },
    send: (id, body, role = "SUPPORT", requestId) =>
      call(t, browser(role), "post", `${DRAFTS}/${id}/send`, {
        csrf: true,
        ...(body === undefined ? {} : { body }),
      }).set("X-Request-Id", requestId ?? `send-${String(++counter)}`),
    patch: (id, body, role = "SUPPORT") =>
      call(t, browser(role), "patch", `${DRAFTS}/${id}`, { csrf: true, body }),
    discard: (id, body) =>
      call(t, browser("SUPPORT"), "post", `${DRAFTS}/${id}/discard`, {
        csrf: true,
        body,
      }),
    read: async (id) => {
      const res = await call(t, browser("SUPPORT"), "get", `${DRAFTS}/${id}`);
      return draftResponseSchema.parse(res.body).data;
    },
    events: async (action, traceId) =>
      (await auditEvents(t)).filter(
        (e) =>
          e.action === action &&
          (traceId === undefined || e.traceId === traceId),
      ),
    close: async () => {
      await t.close();
      await stub.stop();
    },
  };
}
