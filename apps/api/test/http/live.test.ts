import { randomUUID } from "node:crypto";
import type { Role } from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { RolePermissionRepository } from "../../src/auth/role-permission.repository.js";
import { Database } from "../../src/database/database.js";
import { LiveChannel } from "../../src/live/live-channel.js";
import { RefreshTokenRepository } from "../../src/sessions/refresh-token.repository.js";
import { UserRepository } from "../../src/users/user.repository.js";
import { withDeadline } from "../../src/common/deadline.js";
import { API, call, demoSignIn, type Browser } from "../support/auth.js";
import { listen, openLivePage, type LivePage } from "../support/live-page.js";
import { checkLiveReads, unnamedTables } from "../support/live-reads.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const METRICS_TOKEN = "a-long-random-token-for-the-test";

/** Long enough for a change to reach every open page, so a page that was told nothing by then is told nothing. */
const A_MOMENT_MS = 700;
const aMoment = () =>
  new Promise((resolve) => setTimeout(resolve, A_MOMENT_MS));

describe("GET /live over HTTP", () => {
  let t: TestApp;
  const pages: LivePage[] = [];
  const dataset = syntheticDataset();
  const [customer] = dataset.customers;
  const [item] = dataset.items;
  if (!customer || !item) throw new Error("the set is empty");

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({ METRICS_TOKEN });
    await listen(t);
  });
  afterEach(() => {
    for (const page of pages.splice(0)) page.leave();
  });
  afterAll(async () => {
    await t.close();
  });

  const signIn = (role: Role) => demoSignIn(t, role);
  const open = async (
    browser: Browser | null,
    app: TestApp = t,
  ): Promise<LivePage> => {
    const page = await openLivePage(app, browser);
    pages.push(page);
    return page;
  };
  const opened = async (browser: Browser, app: TestApp = t) => {
    const page = await open(browser, app);
    expect(page.status, page.said()).toBe(200);
    return page;
  };
  /** Whether the server ends the page within a few seconds. */
  const ends = async (page: LivePage) =>
    (await withDeadline(page.ended, 5_000)).done;

  const scrape = async () => {
    const res = await request(t.app.getHttpServer())
      .get("/metrics")
      .set("Authorization", `Bearer ${METRICS_TOKEN}`);
    expect(res.status).toBe(200);
    return res.text;
  };
  /** How many pages the server holds open, by its own gauge. */
  const held = async () => {
    const gauge = /^orderpilot_live_streams (\d+)$/m.exec(await scrape());
    return Number(gauge?.[1]);
  };

  let sequence = 0;
  const createOrder = async (browser: Browser, app: TestApp = t) => {
    const res = await call(app, browser, "post", `${API}/orders`, {
      csrf: true,
      body: {
        customerNo: customer.no,
        externalDocumentNo: `PO-LIVE-${String((sequence += 1))}`,
        orderDate: "2026-12-27",
        shipmentDate: null,
        prepaymentPercent: "30",
        lines: [{ itemNo: item.no, quantity: "5", unitPrice: "12.50" }],
      },
    });
    expect(res.status, res.text).toBe(201);
  };

  describe("the answer", () => {
    it("is 401 with no session, in the error envelope", async () => {
      const page = await open(null);
      expect(page.status).toBe(401);
      await page.ended;
      expect(page.said()).toContain('"UNAUTHENTICATED"');
    });

    it("starts at once, stays open and carries what keeps a proxy from holding it back", async () => {
      const page = await opened(await signIn("LOGISTICS"));
      expect(page.headers.get("content-type")).toBe(
        "text/event-stream; charset=utf-8",
      );
      expect(page.headers.get("cache-control")).toBe("no-store, no-transform");
      expect(page.headers.get("x-accel-buffering")).toBe("no");
      await vi.waitFor(() => {
        expect(page.said()).toBe(": open\n\n");
      });
      expect((await withDeadline(page.ended, A_MOMENT_MS)).done).toBe(false);
    });

    it("is 503 in the error envelope while this process does not hear the others", async () => {
      const channel = t.app.get(LiveChannel, { strict: false });
      const hears = vi.spyOn(channel, "hearsOthers").mockResolvedValue(false);
      try {
        const page = await open(await signIn("SUPPORT"));
        expect(page.status).toBe(503);
        await page.ended;
        expect(page.said()).toContain('"UPSTREAM_UNAVAILABLE"');
      } finally {
        hears.mockRestore();
      }
    });

    it("ends for a HEAD, which asks for the headers only", async () => {
      const page = await openLivePage(t, await signIn("SUPPORT"), "HEAD");
      expect(page.status).toBe(200);
      expect(page.headers.get("content-type")).toContain("text/event-stream");
      await vi.waitFor(async () => {
        expect(await held()).toBe(0);
      });
    });
  });

  describe("what a page is told", () => {
    it("names the lists that another person's change is in, and not the record or the person", async () => {
      const finance = await opened(await signIn("FINANCE"));
      const support = await signIn("SUPPORT");
      await createOrder(support);
      await vi.waitFor(() => {
        expect(finance.told()).toEqual(
          expect.arrayContaining(["orders", "workflows", "master-data"]),
        );
      });
      expect(finance.said()).not.toMatch(/SO-|PO-LIVE|SUPPORT|@/);
    });

    it("comes from every process that stores a change, through Redis", async () => {
      const finance = await opened(await signIn("FINANCE"));
      const support = await signIn("SUPPORT");
      const second = await createTestApp();
      try {
        await createOrder(support, second);
        await vi.waitFor(() => {
          expect(finance.told()).toContain("orders");
        });
      } finally {
        await second.close();
      }
    });

    it("leaves out a list the role may not read", async () => {
      const admin = await signIn("SYSTEM_ADMIN");
      const [adminPage, support] = [
        await opened(admin),
        await opened(await signIn("SUPPORT")),
      ];
      const users = t.app.get(UserRepository, { strict: false });
      const id = admin.session.user.id;
      await users.setDisplayName(id, "Somebody Else");
      await users.setDisplayName(id, admin.session.user.displayName);
      await vi.waitFor(() => {
        expect(adminPage.told()).toContain("users");
      });
      await aMoment();
      expect(support.told()).toEqual([]);
    });

    it("is nothing for a change that was taken back", async () => {
      const admin = await signIn("SYSTEM_ADMIN");
      const page = await opened(admin);
      const database = t.app.get(Database, { strict: false });
      const users = t.app.get(UserRepository, { strict: false });
      await expect(
        database.transaction(async () => {
          await users.setDisplayName(admin.session.user.id, "Nobody");
          throw new Error("taken back");
        }),
      ).rejects.toThrow("taken back");
      await aMoment();
      expect(page.told()).toEqual([]);
    });

    it("is nothing for a change that found no row, or that the database refused", async () => {
      const page = await opened(await signIn("SYSTEM_ADMIN"));
      const { client } = t.app.get(Database, { strict: false });
      const change = {
        where: { id: randomUUID() },
        data: { displayName: "Nobody" },
      };
      expect(await client.user.updateMany(change)).toEqual({ count: 0 });
      await expect(client.user.update(change)).rejects.toThrow();
      await aMoment();
      expect(page.told()).toEqual([]);
    });

    it("is nothing for a request that only reads", async () => {
      const support = await signIn("SUPPORT");
      const page = await opened(support);
      const res = await call(t, support, "get", `${API}/orders`);
      expect(res.status).toBe(200);
      await aMoment();
      expect(page.told()).toEqual([]);
    });
  });

  describe("the end of a page", () => {
    it("comes with the sign-out, for that browser only", async () => {
      const [leaving, staying] = [
        await signIn("LOGISTICS"),
        await signIn("LOGISTICS"),
      ];
      const [gone, kept] = [await opened(leaving), await opened(staying)];
      const out = await call(t, leaving, "post", `${API}/auth/logout`, {
        csrf: true,
      });
      expect(out.status).toBe(200);
      expect(await ends(gone)).toBe(true);
      expect((await withDeadline(kept.ended, A_MOMENT_MS)).done).toBe(false);
    });

    it("comes when the account is disabled", async () => {
      const warehouse = await signIn("WAREHOUSE");
      const page = await opened(warehouse);
      const users = t.app.get(UserRepository, { strict: false });
      const { id } = warehouse.session.user;
      await users.setDisabledAt(id, new Date());
      try {
        expect(await ends(page)).toBe(true);
        expect((await open(warehouse)).status).toBe(401);
      } finally {
        await users.setDisabledAt(id, null);
      }
    });

    it("comes with a change of rights, and the next page is told by the new ones", async () => {
      const finance = await signIn("FINANCE");
      const page = await opened(finance);
      const matrix = t.app.get(RolePermissionRepository, { strict: false });
      await matrix.revoke("FINANCE", "orders.read");
      try {
        expect(await ends(page)).toBe(true);
        const next = await opened(finance);
        await createOrder(await signIn("SUPPORT"));
        await vi.waitFor(() => {
          expect(next.told()).toContain("workflows");
        });
        expect(next.told()).not.toContain("orders");
        expect(next.told()).not.toContain("master-data");
      } finally {
        await matrix.grant("FINANCE", "orders.read");
      }
    });

    it("comes with the end of the app, which waits for no page", async () => {
      const own = await createTestApp();
      await listen(own);
      const page = await opened(await demoSignIn(own, "SUPPORT"), own);
      const closing = await withDeadline(own.close(), 5_000);
      expect(closing.done).toBe(true);
      expect(await ends(page)).toBe(true);
    });

    it("comes when Redis goes away, and a page opens again once it is back", async () => {
      const own = await createTestApp();
      await listen(own);
      try {
        const support = await demoSignIn(own, "SUPPORT");
        const page = await opened(support, own);
        const channel = own.app.get<
          LiveChannel,
          { subscriber: { disconnect: (reconnect: boolean) => void } }
        >(LiveChannel, { strict: false });
        // The connection drops, and the client makes a new one.
        channel.subscriber.disconnect(true);
        expect(await ends(page)).toBe(true);
        const next = await opened(support, own);
        await createOrder(support, own);
        await vi.waitFor(() => {
          expect(next.told()).toContain("orders");
        });
      } finally {
        await own.close();
      }
    });
  });

  it("asks about the sign-ins and the accounts of the open pages, and reads no others", async () => {
    await signIn("SUPPORT");
    await signIn("FINANCE");
    const { client } = t.app.get(Database, { strict: false });
    const all = await client.refreshToken.findMany({
      where: { revokedAt: null },
      distinct: ["userId"],
    });
    expect(all.length).toBeGreaterThan(1);
    const [{ familyId, userId }] = all as [(typeof all)[number]];
    const tokens = t.app.get(RefreshTokenRepository, { strict: false });
    const users = t.app.get(UserRepository, { strict: false });
    expect([...(await tokens.liveAmong([familyId]))]).toEqual([familyId]);
    expect([...(await users.rolesOfOpenAccounts([userId])).keys()]).toEqual([
      userId,
    ]);
  });

  describe("the measurements", () => {
    it("count the open pages, and leave the time a page was open out of the request durations", async () => {
      const page = await opened(await signIn("SUPPORT"));
      await vi.waitFor(async () => {
        expect(await held()).toBe(1);
      });
      page.leave();
      await vi.waitFor(async () => {
        expect(await held()).toBe(0);
      });
      const text = await scrape();
      expect(text).toContain('route="/api/v1/auth/demo-login"');
      // A refusal is an ordinary answer and is measured. What stayed open is not.
      expect(text).not.toMatch(/route="\/api\/v1\/live",status="200"/);
    });
  });
});

describe("the harness of the HTTP tests", () => {
  it("notes the tables a live route reads, from the SQL itself", async () => {
    const t = await createTestApp();
    try {
      const support = await demoSignIn(t, "SUPPORT");
      const res = await call(t, support, "get", `${API}/orders`);
      expect(res.status).toBe(200);
      await vi.waitFor(() => {
        expect([...(t.liveReads.get(`${API}/orders`) ?? [])]).toEqual(
          expect.arrayContaining(["SalesOrder", "SalesOrderLine"]),
        );
      });
    } finally {
      await t.close();
    }
  });

  it("finds a table that is not named for the list of its route, and nothing else", () => {
    expect(
      unnamedTables(`${API}/orders/:orderNo`, [
        "SalesOrder",
        "User",
        "DocumentField",
        "Draft",
        "_prisma_migrations",
      ]),
    ).toEqual(["Draft"]);
    expect(unnamedTables(`${API}/orders`, ["Draft"])).toEqual(["Draft"]);
    // A route that is on no list tells nobody, so nothing is asked of it.
    expect(unnamedTables(`${API}/audit/events`, ["AuditEvent"])).toEqual([]);
    expect(unnamedTables(`${API}/orders-archive`, ["Draft"])).toEqual([]);
  });

  it("fails the file for such a table, and says which route reads it and where to name it", () => {
    const reads = new Map([[`${API}/orders`, new Set(["SalesOrder"])]]);
    expect(() => {
      checkLiveReads(reads);
    }).not.toThrow();
    reads.set(`${API}/orders/:orderNo`, new Set(["SalesOrder", "Draft"]));
    expect(() => {
      checkLiveReads(reads);
    }).toThrow(
      /GET \/api\/v1\/orders\/:orderNo reads Draft\n.*live-tables\.ts/,
    );
  });
});
