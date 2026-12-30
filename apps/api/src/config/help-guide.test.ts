import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { helpTopic, ROLES } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { envSchema } from "./env.schema.js";

// The help guide says a few numbers that are settings of this API, and what
// OrderPilot cannot do yet (ADR 0127). Its package can read neither the
// settings nor the routes, so this test holds them together: whoever builds
// one of those things finds the page that still says there is none.

const defaultOf = (name: keyof typeof envSchema.shape): string =>
  String(envSchema.shape[name].parse(undefined));

function pageOf(id: string) {
  const topic = helpTopic(id);
  if (topic === undefined) throw new Error(`the guide has no ${id}`);
  return topic;
}

/** Everything a page of the guide says. */
function wordsOf(id: string): string {
  const { intro, steps, note } = pageOf(id);
  return [intro, ...steps, note].join(" ");
}

const { paths } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../../openapi.json"), "utf8"),
) as { paths: Record<string, Record<string, unknown>> };
/** Every route of this API, like "POST /api/v1/orders". */
const ROUTES = Object.entries(paths).flatMap(([path, methods]) =>
  Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`),
);
/** The ones that change something. */
const WRITES = ROUTES.filter((route) => !route.startsWith("GET "));

describe("the numbers in the help guide", () => {
  it("are the largest file of each kind that the API takes", () => {
    expect(wordsOf("file-types")).toContain(
      `A PDF of up to ${defaultOf("DOCUMENT_MAX_PDF_MB")} MB, a PNG or JPEG of up to ${defaultOf("DOCUMENT_MAX_IMAGE_MB")} MB, an XLSX of up to ${defaultOf("DOCUMENT_MAX_XLSX_MB")} MB, or a CSV of up to ${defaultOf("DOCUMENT_MAX_CSV_MB")} MB.`,
    );
  });

  it("are the uploads that one person may make in an hour and in a day", () => {
    expect(wordsOf("upload-limit")).toContain(
      `Up to ${defaultOf("DOCUMENT_UPLOADS_PER_HOUR")} files an hour, and up to ${defaultOf("DOCUMENT_UPLOADS_PER_DAY")} a day.`,
    );
  });

  it("are the time at which the demo goes back to its sample data", () => {
    const timer = readFileSync(
      resolve(
        import.meta.dirname,
        "../../../../infra/deploy/orderpilot-backup.timer",
      ),
      "utf8",
    );
    const at = /^OnCalendar=\S+ (\d\d:\d\d):00 Asia\/Singapore$/m.exec(timer);
    expect(wordsOf("demo-reset")).toContain(
      `Every night at about ${at?.[1] ?? "no time"}, Singapore time`,
    );
  });
});

describe("what the help guide says that OrderPilot cannot do", () => {
  it.each([
    {
      page: "change-records",
      can: WRITES.filter((route) => route.includes("/master-data")),
    },
    {
      page: "add-user",
      can: WRITES.filter((route) => route.includes("/users")),
      but: [
        "POST /api/v1/users/{id}/disable",
        "POST /api/v1/users/{id}/enable",
        "POST /api/v1/users/{id}/two-step/reset",
      ],
    },
    {
      page: "change-details",
      can: ROUTES.filter((route) => /password|\/auth\/me/.test(route)),
      but: ["GET /api/v1/auth/me"],
    },
    {
      page: "business-central",
      can: WRITES.filter((route) => route.includes("/connectors")),
      but: ["POST /api/v1/connectors/{key}/check"],
    },
    {
      // A customer's payment is written down on its order, and that is all.
      page: "pay-vendor",
      can: ROUTES.filter((route) => route.includes("payment")),
      but: [
        "POST /api/v1/workflows/orders/{orderNo}/payments",
        "POST /api/v1/workflows/orders/{orderNo}/payments/{paymentId}/undo",
      ],
    },
    {
      page: "make-papers",
      can: ROUTES.filter((route) => /invoice|packing|credit/.test(route)),
    },
    {
      page: "not-done",
      can: ROUTES.filter((route) =>
        /barcode|courier|currenc|exchange|forwarder|whatsapp/.test(route),
      ),
    },
  ])("is still true: $page", ({ page, can, but = [] }) => {
    expect(can).toEqual(but);
    expect(pageOf(page)).toMatchObject({ page: null, steps: [] });
  });

  it("is still true: customers and vendors do not sign in", () => {
    expect(wordsOf("customer-access")).toContain(
      "Customers and vendors do not sign in to OrderPilot",
    );
    expect(ROLES.filter((role) => /CUSTOMER|VENDOR/.test(role))).toEqual([]);
  });
});
