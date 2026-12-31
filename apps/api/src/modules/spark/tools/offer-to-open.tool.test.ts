import {
  DEFAULT_ROLE_PERMISSIONS,
  SPARK_PAGES,
  SPARK_PAGE_NAMES,
  type Permission,
  type Role,
} from "@orderpilot/shared";
import { describe, expect, it, vi } from "vitest";
import { NotFoundError } from "../../../common/domain-error.js";
import type { AiCallContext } from "../../ai/domain/ai-call-context.js";
import type { ToolRefusal } from "../../ai/domain/tool-loop.js";
import type { SparkDocumentOpen } from "../../documents/document-spark-read.service.js";
import type { DocumentActor } from "../../documents/document-types.js";
import { sourcesOf } from "../spark-message.mapper.js";
import { SparkRun } from "../spark-run.js";
import { offerToOpenTool, type OfferToOpenDeps } from "./offer-to-open.tool.js";
import { openResultSchema, type OpenResult } from "./spark-open-results.js";

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";

const actorOf = (role: Role): DocumentActor => ({
  userId: "u-1",
  role,
  displayName: "Sam",
  demo: true,
  sessionId: "s-1",
});

const upload: SparkDocumentOpen = {
  kind: "openable",
  id: ID,
  name: "po.pdf",
  pageCount: 2,
};

function setup(role: Role = "SUPPORT", opened: SparkDocumentOpen = upload) {
  const held: readonly Permission[] = DEFAULT_ROLE_PERMISSIONS[role];
  const refusals: ToolRefusal[] = [];
  const found = <T>(known: string, value: T) =>
    vi.fn((no: string) =>
      no === known
        ? Promise.resolve(value)
        : Promise.reject(new NotFoundError("Record")),
    );
  const deps = {
    orders: { one: found("SO-0001", { orderNo: "SO-0001" }) },
    masterData: {
      item: found("I-0001", { no: "I-0001" }),
      customer: found("C-0001", { no: "C-0001" }),
      vendor: found("V-0001", { no: "V-0001" }),
    },
    documents: { openable: vi.fn(() => Promise.resolve(opened)) },
    permissions: {
      ask: vi.fn((request: { permission: Permission }) =>
        Promise.resolve({ allowed: held.includes(request.permission) }),
      ),
    },
    refusals: {
      toolRefused: vi.fn((refusal: ToolRefusal) => {
        refusals.push(refusal);
        return Promise.resolve();
      }),
    },
  };
  const run = new SparkRun();
  const call: AiCallContext = {
    feature: "spark",
    promptVersion: "v",
    classification: "confidential",
    origin: "synthetic",
    actor: { userId: "u-1", role },
    traceId: "t-1",
  };
  const tool = offerToOpenTool(
    deps as unknown as OfferToOpenDeps,
    run,
    actorOf(role),
    call,
  );
  const offer = async (input: unknown): Promise<OpenResult> =>
    openResultSchema.parse(
      await tool.execute(tool.inputSchema.parse(input), {
        actor: { userId: "u-1", role },
        traceId: "t-1",
        signal: new AbortController().signal,
      }),
    );
  return { tool, run, deps, refusals, offer, call };
}

describe("offer_to_open, what a model may send", () => {
  const takes = (input: unknown) =>
    setup().tool.inputSchema.safeParse(input).success;

  it("takes a place from the closed list, and nothing beside it", () => {
    expect(takes({ place: "orders" })).toBe(true);
    for (const input of [
      { place: "https://example.test/" },
      { place: "/users" },
      { place: "orders", url: "https://example.test/" },
      { place: "order", id: "SO-0001", tab: "payments" },
      { place: "document", id: ID, page: 0 },
      { place: "settings", section: "secrets" },
      {},
    ]) {
      expect(takes(input), JSON.stringify(input)).toBe(false);
    }
  });

  it("asks the loop for spark.use and no more: each place has its own check", () => {
    expect(setup().tool.permission).toBe("spark.use");
  });
});

describe("offer_to_open, a page", () => {
  it.each(["SUPPORT", "WAREHOUSE", "SYSTEM_ADMIN", "PRODUCT_MANAGER"] as const)(
    "offers %s each page its permissions open, and refuses and audits each other one",
    async (role) => {
      const held: readonly Permission[] = DEFAULT_ROLE_PERMISSIONS[role];
      for (const place of SPARK_PAGE_NAMES) {
        const t = setup(role);
        const needs = SPARK_PAGES[place];
        const result = await t.offer({ place });
        if (needs === null || held.includes(needs)) {
          expect(result.offered, place).toBe(true);
          expect(t.run.opens, place).toEqual([{ place }]);
          expect(t.refusals, place).toEqual([]);
        } else {
          expect(result, place).toMatchObject({
            offered: false,
            reason: "no_access",
          });
          expect(t.run.opens, place).toEqual([]);
          expect(t.refusals, place).toEqual([
            {
              kind: "permission-denied",
              toolName: "offer_to_open",
              actor: { userId: "u-1", role },
              permission: needs,
              reason: "not-allowed",
              count: 1,
              context: t.call,
            },
          ]);
        }
      }
    },
  );

  it("says that a button is there and that nothing was opened", async () => {
    expect(await setup().offer({ place: "orders" })).toEqual({
      offered: true,
      label: "the Orders page",
      note: "It is offered under the answer. Nothing was opened.",
    });
  });

  it("keeps the page alone when a model adds a record's parts to it", async () => {
    const t = setup();
    await t.offer({ place: "orders", id: "SO-0001", tab: "checks", page: 2 });
    await t.offer({ place: "home", section: "health" });
    expect(t.run.opens).toEqual([{ place: "orders" }, { place: "home" }]);
    expect(t.refusals).toEqual([]);
  });

  it("offers a section of Settings by its name, and a second one beside it", async () => {
    const t = setup("WAREHOUSE");
    expect(await t.offer({ place: "settings", section: "help" })).toMatchObject(
      { offered: true, label: "Help and words in Settings" },
    );
    await t.offer({ place: "settings", section: "appearance" });
    await t.offer({ place: "settings", section: "help" });
    expect(t.run.opens).toEqual([
      { place: "settings", section: "help" },
      { place: "settings", section: "appearance" },
    ]);
  });

  it("refuses and audits a section of Settings that is not the role's", async () => {
    const t = setup("SUPPORT");
    expect(
      await t.offer({ place: "settings", section: "health" }),
    ).toMatchObject({ offered: false, reason: "no_access" });
    expect(t.run.opens).toEqual([]);
    expect(t.refusals.map((refusal) => refusal.permission)).toEqual([
      "settings.manage",
    ]);
  });
});

describe("offer_to_open, a record", () => {
  it("builds each record from what its service read, with the order's tab", async () => {
    const t = setup();
    expect(
      await t.offer({ place: "order", id: "so-0001", tab: "checks" }),
    ).toMatchObject({ offered: true, label: "order SO-0001, Checks tab" });
    await t.offer({ place: "item", id: "I-0001", tab: "checks" });
    await t.offer({ place: "customer", id: "c-0001", page: 3 });
    expect(t.run.opens).toEqual([
      { place: "order", id: "SO-0001", tab: "checks" },
      { place: "item", id: "I-0001" },
      { place: "customer", id: "C-0001" },
    ]);
    const other = setup();
    await other.offer({ place: "vendor", id: "V-0001" });
    expect(other.run.opens).toEqual([{ place: "vendor", id: "V-0001" }]);
    // A button is not a record Spark looked at.
    expect(sourcesOf(t.run.sources)).toEqual([]);
  });

  it.each(["order", "item", "customer", "vendor"] as const)(
    "answers not_found for an unknown %s, and needs_id without a number",
    async (place) => {
      const t = setup();
      expect(await t.offer({ place, id: "X-9999" })).toMatchObject({
        offered: false,
        reason: "not_found",
      });
      expect(await t.offer({ place })).toMatchObject({
        offered: false,
        reason: "needs_id",
      });
      expect(t.run.opens).toEqual([]);
    },
  );

  it("lets a service's own failure be a failed tool and not a missing record", async () => {
    const t = setup();
    t.deps.orders.one.mockRejectedValueOnce(new Error("db down"));
    await expect(t.offer({ place: "order", id: "SO-0001" })).rejects.toThrow(
      "db down",
    );
  });

  it("offers the Messages tab to who may read them, and refuses and audits another role", async () => {
    const messages = { place: "order", id: "SO-0001", tab: "messages" };
    const support = setup();
    expect(await support.offer(messages)).toMatchObject({
      offered: true,
      label: "order SO-0001, Messages tab",
    });
    expect(support.refusals).toEqual([]);

    const warehouse = setup("WAREHOUSE");
    expect(await warehouse.offer(messages)).toMatchObject({
      offered: false,
      reason: "no_access",
    });
    expect(warehouse.run.opens).toEqual([]);
    expect(warehouse.refusals.map((r) => r.permission)).toEqual([
      "drafts.read",
    ]);
    expect(warehouse.deps.orders.one).not.toHaveBeenCalled();
    // The order itself is still theirs to open.
    expect(
      await warehouse.offer({ place: "order", id: "SO-0001", tab: "checks" }),
    ).toMatchObject({ offered: true });
  });

  it("offers no record to a role without its permission, and reads none", async () => {
    const t = setup("SYSTEM_ADMIN");
    expect(await t.offer({ place: "order", id: "SO-0001" })).toMatchObject({
      reason: "no_access",
    });
    expect(t.deps.orders.one).not.toHaveBeenCalled();
    expect(t.refusals).toHaveLength(1);
  });
});

describe("offer_to_open, an upload", () => {
  it("offers the person's own upload with its name, and a page it has", async () => {
    const t = setup();
    expect(await t.offer({ place: "document", id: ID, page: 2 })).toMatchObject(
      { offered: true, label: "your upload po.pdf, page 2" },
    );
    await t.offer({ place: "document", id: ID, page: 9 });
    expect(t.run.opens).toEqual([
      { place: "document", id: ID, name: "po.pdf", page: 2 },
      { place: "document", id: ID, name: "po.pdf" },
    ]);
  });

  it("asks the gate as the whole person, and answers as the gate does", async () => {
    const none = setup("SUPPORT", { kind: "not_found" });
    expect(await none.offer({ place: "document", id: ID })).toMatchObject({
      reason: "not_found",
    });
    expect(none.deps.documents.openable).toHaveBeenCalledWith(
      actorOf("SUPPORT"),
      ID,
      "t-1",
    );
    const real = setup("SUPPORT", { kind: "refused", reason: "real_origin" });
    expect(await real.offer({ place: "document", id: ID })).toMatchObject({
      reason: "not_offered",
    });
    const hidden = setup("SUPPORT", {
      kind: "refused",
      reason: "price_hidden",
    });
    expect(await hidden.offer({ place: "document", id: ID })).toMatchObject({
      reason: "no_access",
    });
    expect([...none.run.opens, ...real.run.opens]).toEqual([]);
  });

  it("never asks the gate about a word that is no id", async () => {
    const t = setup();
    expect(await t.offer({ place: "document", id: "latest" })).toMatchObject({
      reason: "not_found",
    });
    expect(t.deps.documents.openable).not.toHaveBeenCalled();
  });

  // The gate writes "offered" before it gives a name, so a button with no room must not reach it.
  it("does not ask the gate about an upload there is no room to offer", async () => {
    const t = setup();
    for (const place of ["orders", "items", "tasks"]) await t.offer({ place });
    expect(await t.offer({ place: "document", id: ID })).toMatchObject({
      offered: false,
      reason: "too_many",
    });
    expect(t.deps.documents.openable).not.toHaveBeenCalled();
  });

  it("still offers again an upload the full answer already holds", async () => {
    const t = setup();
    await t.offer({ place: "document", id: ID });
    for (const place of ["orders", "items"]) await t.offer({ place });
    expect(await t.offer({ place: "document", id: ID })).toMatchObject({
      offered: true,
    });
  });

  it("refuses a role that may not upload before the gate is asked, even without an id", async () => {
    const t = setup("WAREHOUSE");
    expect(await t.offer({ place: "document" })).toMatchObject({
      reason: "no_access",
    });
    expect(await t.offer({ place: "document", id: ID })).toMatchObject({
      reason: "no_access",
    });
    expect(t.deps.documents.openable).not.toHaveBeenCalled();
    expect(t.refusals.map((r) => r.permission)).toEqual([
      "documents.upload",
      "documents.upload",
    ]);
  });
});

describe("offer_to_open, the cap", () => {
  it("keeps three places, once each, and says the fourth has no button", async () => {
    const t = setup();
    await t.offer({ place: "orders" });
    await t.offer({ place: "items" });
    await t.offer({ place: "tasks" });
    expect(await t.offer({ place: "orders" })).toMatchObject({ offered: true });
    expect(await t.offer({ place: "home" })).toMatchObject({
      offered: false,
      reason: "too_many",
    });
    expect(t.run.opens).toEqual([
      { place: "orders" },
      { place: "items" },
      { place: "tasks" },
    ]);
  });
});
