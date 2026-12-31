import {
  auditChainCheckSchema,
  auditEventViewSchema,
  documentPath,
  errorEnvelopeSchema,
  ROLES,
  type AuditEventView,
  type Role,
} from "@orderpilot/shared";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { RolePermissionRepository } from "../../src/auth/role-permission.repository.js";
import { API, call, demoSignIn, type Browser } from "../support/auth.js";
import { resetTestData, testConfig } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const EVENTS = `${API}/audit/events`;
const CHAIN = `${API}/audit/chain`;
const FILTER_OPTIONS = `${API}/audit/filter-options`;

describe("audit viewer: reading the trail over HTTP", () => {
  let t: TestApp;
  const sessions = new Map<Role, Browser>();
  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    for (const role of ROLES) sessions.set(role, await demoSignIn(t, role));
  });
  afterAll(async () => {
    await t.close();
  });
  const as = (role: Role): Browser => {
    const browser = sessions.get(role);
    if (!browser) throw new Error(`no session for ${role}`);
    return browser;
  };
  const list = async (role: Role, query = "") => {
    const res = await call(t, as(role), "get", `${EVENTS}${query}`);
    return {
      status: res.status,
      text: res.text,
      body: res.body as {
        data: AuditEventView[];
        meta: { page: number; pageSize: number; total: number };
      },
    };
  };

  describe("who may read", () => {
    it.each(["SYSTEM_ADMIN"] as const)("lets %s read", async (role) => {
      const res = await list(role);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      for (const event of res.body.data) auditEventViewSchema.parse(event);
    });

    it("refuses a role without audit.read, on the list, one event and the chain", async () => {
      const finance = as("FINANCE");
      for (const path of [
        EVENTS,
        `${EVENTS}/00000000-0000-4000-8000-000000000000`,
        CHAIN,
      ]) {
        const res = await call(t, finance, "get", path);
        expect(res.status).toBe(403);
        errorEnvelopeSchema.parse(res.body);
      }
    });

    it("refuses a caller who is not signed in", async () => {
      const res = await call(t, null, "get", EVENTS);
      expect(res.status).toBe(401);
    });

    it("offers no route that writes, edits or deletes an event", async () => {
      const reader = as("SYSTEM_ADMIN");
      const server = t.app.getHttpServer();
      expect(
        (await call(t, reader, "post", EVENTS, { csrf: true, body: {} }))
          .status,
      ).toBe(404);
      expect(
        (await call(t, reader, "put", `${EVENTS}/x`, { csrf: true, body: {} }))
          .status,
      ).toBe(404);
      const del = await request(server)
        .delete(EVENTS)
        .set("Cookie", reader.cookieHeader(EVENTS))
        .set("X-CSRF-Token", reader.csrf);
      expect(del.status).toBe(404);
    });

    // ADR 0058 decision 2: the administrator now reads the unmasked trail and
    // also edits users and the matrix, so the one thing it must never do is
    // change the trail. Two checks: the routes the app registers, and a call
    // with every verb as the administrator. Both cover the /audit routes only.
    // Every other writer of an audit event is covered by the append-only
    // database trigger and its own test (append-only.test.ts), not by these.
    describe("the administrator can read the trail and never change it", () => {
      // Express's app and its router are functions, so each is read with
      // Reflect.get and only the stack is parsed.
      const stackSchema = z.array(
        z.object({
          route: z
            .object({
              path: z.unknown(),
              methods: z.record(z.string(), z.boolean()),
            })
            .optional(),
        }),
      );
      const registeredRoutes = () =>
        stackSchema
          .parse(
            Reflect.get(
              Reflect.get(t.app.getHttpAdapter().getInstance(), "router"),
              "stack",
            ),
          )
          .flatMap((layer) =>
            layer.route
              ? [
                  {
                    path: String(layer.route.path),
                    methods: layer.route.methods,
                  },
                ]
              : [],
          );

      it("registers only GET routes under /audit, and the route table is really read", () => {
        const routes = registeredRoutes();
        // The whole word: an audit pack (/audit-packs) is no part of the trail.
        const isAudit = (path: string) => path.split("/").includes("audit");
        const audit = routes.filter((r) => isAudit(r.path));
        expect(audit.map((r) => r.path).sort()).toEqual(
          [EVENTS, `${EVENTS}/:id`, CHAIN, FILTER_OPTIONS].sort(),
        );
        for (const route of audit) {
          const verbs = Object.entries(route.methods)
            .filter(([, on]) => on)
            .map(([verb]) => verb);
          expect(verbs, route.path).toEqual(["get"]);
        }
        // A control that proves the inventory sees writes: other areas have them.
        expect(routes.some((r) => r.methods.post && !isAudit(r.path))).toBe(
          true,
        );
      });

      it("refuses every write verb on the list, one event, the chain and the filter options, with the CSRF token sent", async () => {
        const admin = as("SYSTEM_ADMIN");
        const server = t.app.getHttpServer();
        const id = (await list("SYSTEM_ADMIN")).body.data[0]?.id ?? "x";
        const before = await list("SYSTEM_ADMIN", "?pageSize=200");
        for (const path of [EVENTS, `${EVENTS}/${id}`, CHAIN, FILTER_OPTIONS]) {
          for (const verb of ["post", "put", "patch"] as const) {
            const res = await call(t, admin, verb, path, {
              csrf: true,
              body: { summary: "rewritten" },
            });
            expect(res.status, `${verb} ${path}`).toBe(404);
          }
          const del = await request(server)
            .delete(path)
            .set("Cookie", admin.cookieHeader(path))
            .set("X-CSRF-Token", admin.csrf);
          expect(del.status, `delete ${path}`).toBe(404);
        }
        const after = await list("SYSTEM_ADMIN", "?pageSize=200");
        expect(after.body.meta.total).toBe(before.body.meta.total);
        expect(after.body.data).toEqual(before.body.data);
      });
    });
  });

  describe("paging and filters", () => {
    it("pages the trail newest first, with a total", async () => {
      const first = await list("SYSTEM_ADMIN", "?pageSize=2");
      expect(first.body.data).toHaveLength(2);
      expect(first.body.meta).toMatchObject({ page: 1, pageSize: 2 });
      expect(first.body.meta.total).toBeGreaterThan(2);
      const [a, b] = first.body.data;
      expect(a?.sequence).toBeGreaterThan(b?.sequence ?? Infinity);
      const second = await list("SYSTEM_ADMIN", "?pageSize=2&page=2");
      expect(second.body.data[0]?.sequence).toBeLessThan(b?.sequence ?? 0);
    });

    it("keeps refusals only, and a refusal is marked", async () => {
      await call(t, as("FINANCE"), "get", EVENTS);
      const res = await list("SYSTEM_ADMIN", "?refusalsOnly=true&pageSize=200");
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.data.every((e) => e.refusal)).toBe(true);
      const all = await list(
        "SYSTEM_ADMIN",
        "?refusalsOnly=false&pageSize=200",
      );
      expect(all.body.data.some((e) => !e.refusal)).toBe(true);
    });

    it("finds what was refused on a document among the refusals, and marks it (#756)", async () => {
      const noSuch = "0198f2c8-0000-7000-8000-000000000000";
      const res = await call(t, as("SUPPORT"), "delete", documentPath(noSuch), {
        csrf: true,
      });
      expect(res.status).toBe(404);
      const refusals = await list(
        "SYSTEM_ADMIN",
        "?refusalsOnly=true&pageSize=5",
      );
      expect(refusals.body.data[0]).toMatchObject({
        action: "document.delete-refused",
        actorRole: "SUPPORT",
        entityId: noSuch,
        refusal: true,
      });
    });

    it("filters by actor, role, action, entity, and words in the summary", async () => {
      const refused = await list(
        "SYSTEM_ADMIN",
        "?action=auth.permission.refused",
      );
      const event = refused.body.data[0];
      if (!event) throw new Error("no refusal to filter by");
      expect(event.actorRole).toBe("FINANCE");

      const byRole = await list("SYSTEM_ADMIN", "?role=FINANCE&pageSize=200");
      expect(byRole.body.data.every((e) => e.actorRole === "FINANCE")).toBe(
        true,
      );
      expect(byRole.body.data.length).toBeGreaterThan(0);

      const byActor = await list(
        "SYSTEM_ADMIN",
        `?actorUserId=${event.actorUserId ?? ""}&pageSize=200`,
      );
      expect(
        byActor.body.data.every((e) => e.actorUserId === event.actorUserId),
      ).toBe(true);

      const byEntity = await list(
        "SYSTEM_ADMIN",
        `?entityType=${event.entityType}&entityId=${encodeURIComponent(event.entityId)}`,
      );
      expect(byEntity.body.data.map((e) => e.id)).toContain(event.id);

      const bySystem = await list(
        "SYSTEM_ADMIN",
        "?actorKind=system&pageSize=200",
      );
      expect(bySystem.body.data.every((e) => e.actorKind === "system")).toBe(
        true,
      );

      const bySummary = await list("SYSTEM_ADMIN", "?search=WAS%20REFUSED");
      expect(bySummary.body.data.map((e) => e.id)).toContain(event.id);

      const none = await list("SYSTEM_ADMIN", "?action=no.such.action");
      expect(none.body.data).toEqual([]);
      expect(none.body.meta.total).toBe(0);
    });

    describe("a trace ID pasted into the search", () => {
      // Refusals of its own, two with different trace IDs, so these tests do
      // not lean on an earlier one and a search that is dropped shows.
      beforeAll(async () => {
        await call(t, as("FINANCE"), "get", EVENTS);
        await call(t, as("WAREHOUSE"), "get", EVENTS);
      });
      const refusal = async () => {
        const event = (
          await list("SYSTEM_ADMIN", "?action=auth.permission.refused")
        ).body.data[0];
        if (!event) throw new Error("no refusal to look for");
        return event;
      };

      it("finds the event, whole and in any case", async () => {
        const event = await refusal();
        for (const pasted of [event.traceId, event.traceId.toUpperCase()]) {
          const found = await list(
            "SYSTEM_ADMIN",
            `?search=${encodeURIComponent(pasted)}&pageSize=200`,
          );
          expect(found.body.data.map((e) => e.id)).toContain(event.id);
          expect(
            found.body.data.every((e) => e.traceId === event.traceId),
          ).toBe(true);
        }
      });

      it("finds it with refusals only on, as an auditor quoting a refusal would", async () => {
        const event = await refusal();
        const found = await list(
          "SYSTEM_ADMIN",
          `?refusalsOnly=true&search=${encodeURIComponent(event.traceId)}`,
        );
        expect(found.body.data.map((e) => e.id)).toContain(event.id);
        expect(found.body.data.every((e) => e.refusal)).toBe(true);
        // Both narrow: refusals only must not drop the search.
        expect(found.body.data.every((e) => e.traceId === event.traceId)).toBe(
          true,
        );
      });

      it("does not match part of a trace ID", async () => {
        const event = await refusal();
        const found = await list(
          "SYSTEM_ADMIN",
          `?search=${encodeURIComponent(event.traceId.slice(0, 8))}&pageSize=200`,
        );
        expect(found.body.data.map((e) => e.id)).not.toContain(event.id);
      });
    });

    it("filters by an inclusive time range", async () => {
      const all = await list("SYSTEM_ADMIN", "?pageSize=200");
      const newest = all.body.data[0];
      if (!newest) throw new Error("empty trail");
      const at = encodeURIComponent(newest.occurredAt);
      const exact = await list(
        "SYSTEM_ADMIN",
        `?from=${at}&to=${at}&pageSize=200`,
      );
      expect(exact.body.data.map((e) => e.id)).toContain(newest.id);
      const future = await list(
        "SYSTEM_ADMIN",
        "?from=2999-01-01T00:00:00.000Z",
      );
      expect(future.body.meta.total).toBe(0);
    });

    it("rejects a filter that does not validate", async () => {
      for (const query of [
        "?actorUserId=not-a-uuid",
        "?role=KING",
        "?refusalsOnly=maybe",
        "?from=yesterday",
        "?from=2026-02-01T00:00:00.000Z&to=2026-01-01T00:00:00.000Z",
        "?pageSize=5000",
      ]) {
        const res = await list("SYSTEM_ADMIN", query);
        expect(res.status, query).toBe(400);
      }
    });
  });

  describe("one event", () => {
    it("returns it, and 404 for an id that does not exist", async () => {
      const first = (await list("SYSTEM_ADMIN")).body.data[0];
      if (!first) throw new Error("empty trail");
      const res = await call(
        t,
        as("SYSTEM_ADMIN"),
        "get",
        `${EVENTS}/${first.id}`,
      );
      expect(res.status).toBe(200);
      expect(
        auditEventViewSchema.parse((res.body as { data: unknown }).data).id,
      ).toBe(first.id);
      const missing = await call(
        t,
        as("SYSTEM_ADMIN"),
        "get",
        `${EVENTS}/00000000-0000-4000-8000-000000000000`,
      );
      expect(missing.status).toBe(404);
      const bad = await call(t, as("SYSTEM_ADMIN"), "get", `${EVENTS}/nope`);
      expect(bad.status).toBe(400);
    });
  });

  describe("masking of an event's changes", () => {
    const secret = async (role: Role) => {
      const res = await list(
        role,
        "?action=auth.permission.refused&pageSize=200",
      );
      const withReason = res.body.data.find((e) =>
        e.changes.some((c) => c.field === "reason"),
      );
      return {
        res,
        id: withReason?.id,
        change: withReason?.changes.find((c) => c.field === "reason"),
      };
    };

    it.each(["SYSTEM_ADMIN"] as const)(
      "shows the sample rule's field to %s (ADR 0058 decision 2 added the administrator)",
      async (role) => {
        const { change } = await secret(role);
        expect(change?.masked).toBe(false);
        expect(change?.after).toBeTruthy();
      },
    );

    describe("a role that may read the trail but is not an unmasked reader", () => {
      // No default role is both, so the matrix is given the read for the test.
      // WAREHOUSE stands for any role the administrator might one day grant
      // audit.read to, and it stays after the cut. This is the masked half of
      // the F-9 end-to-end test (governance.spec.ts), kept here because the
      // grant changes the matrix for everyone signed in, and these files run
      // one after another while the end-to-end specs run side by side.
      beforeAll(async () => {
        await t.app
          .get(RolePermissionRepository, { strict: false })
          .grant("WAREHOUSE", "audit.read");
      });
      afterAll(async () => {
        await t.app
          .get(RolePermissionRepository, { strict: false })
          .revoke("WAREHOUSE", "audit.read");
      });

      it("hides it, with a reason, and the value is not in the body", async () => {
        const { res, id, change } = await secret("WAREHOUSE");
        expect(change).toMatchObject({
          masked: true,
          reason: "policy",
          before: null,
          after: null,
        });
        // The administrator reads the same event in full.
        const unmasked = await secret("SYSTEM_ADMIN");
        expect(unmasked.id).toBe(id);
        const value = unmasked.change?.after ?? "";
        expect(value.length).toBeGreaterThan(0);
        expect(res.text).not.toContain(`"${value}"`);
      });

      it("masks one event the same way", async () => {
        const { res } = await secret("WAREHOUSE");
        const id = res.body.data.find((e) =>
          e.changes.some((c) => c.masked),
        )?.id;
        const one = await call(
          t,
          as("WAREHOUSE"),
          "get",
          `${EVENTS}/${id ?? ""}`,
        );
        expect(one.status).toBe(200);
        const view = auditEventViewSchema.parse(
          (one.body as { data: unknown }).data,
        );
        expect(view.changes.some((c) => c.masked)).toBe(true);
        expect(
          view.changes.filter((c) => c.masked).every((c) => c.after === null),
        ).toBe(true);
      });
    });
  });

  describe("the chain check", () => {
    it("says verified up to the newest sequence", async () => {
      const newest = (await list("SYSTEM_ADMIN")).body.data[0];
      const res = await call(t, as("SYSTEM_ADMIN"), "get", CHAIN);
      expect(res.status).toBe(200);
      const check = auditChainCheckSchema.parse(
        (res.body as { data: unknown }).data,
      );
      expect(check).toMatchObject({
        ok: true,
        brokenAtSequence: null,
        problem: null,
      });
      expect(check.checked).toBeGreaterThan(0);
      expect(check.verifiedThrough).toBeGreaterThanOrEqual(
        newest?.sequence ?? 0,
      );
    });

    it("names the sequence where the chain breaks after tampering", async () => {
      const victim = (await list("SYSTEM_ADMIN", "?pageSize=200")).body.data.at(
        -1,
      );
      if (!victim) throw new Error("empty trail");
      const client = new pg.Client({
        connectionString: testConfig().database.url,
      });
      await client.connect();
      try {
        await client.query("BEGIN");
        await client.query('ALTER TABLE "AuditEvent" DISABLE TRIGGER USER');
        await client.query(
          `UPDATE "AuditEvent" SET summary = 'Rewritten' WHERE id = $1`,
          [victim.id],
        );
        await client.query('ALTER TABLE "AuditEvent" ENABLE TRIGGER USER');
        await client.query("COMMIT");
      } finally {
        await client.end();
      }
      const res = await call(t, as("SYSTEM_ADMIN"), "get", CHAIN);
      const check = auditChainCheckSchema.parse(
        (res.body as { data: unknown }).data,
      );
      expect(check).toMatchObject({
        ok: false,
        brokenAtSequence: victim.sequence,
        brokenAtEventId: victim.id,
        problem: "hash-mismatch",
      });
      expect(check.verifiedThrough).toBeLessThan(victim.sequence);
    });
  });
});
