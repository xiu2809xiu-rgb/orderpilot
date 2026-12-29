import { describe, expect, it } from "vitest";
import { overDirectUrl } from "./direct-url.js";

// No passwords here: the function never looks at who signs in.
const POOLED =
  "postgresql://site@ep-calm-sea-1234-pooler.region.example.com/orderpilot?sslmode=require";
const DIRECT =
  "postgresql://owner@ep-calm-sea-1234.region.example.com/orderpilot?sslmode=require";

const over = (DATABASE_URL?: string, DIRECT_URL?: string) =>
  overDirectUrl({ DATABASE_URL, DIRECT_URL, APP_ENV: "demo" });

describe("the direct address of the demo's database (#731)", () => {
  it("takes the place of the pooled one when both name the same database", () => {
    expect(over(POOLED, DIRECT)).toEqual({
      ok: true,
      env: { DATABASE_URL: DIRECT, DIRECT_URL: DIRECT, APP_ENV: "demo" },
    });
  });

  it.each([
    ["the same address twice", DIRECT, DIRECT],
    [
      "the usual port, said and unsaid",
      "postgres://site@db.example.com:5432/orderpilot",
      "postgresql://owner@DB.example.com/orderpilot",
    ],
  ])("takes %s", (_what, site, direct) => {
    expect(over(site, direct).ok).toBe(true);
  });

  it.each([
    [
      "another host",
      "postgresql://owner@ep-other-9999.region.example.com/orderpilot",
    ],
    [
      "another database on the host",
      "postgresql://owner@ep-calm-sea-1234.region.example.com/other",
    ],
    [
      "another port",
      "postgresql://owner@ep-calm-sea-1234.region.example.com:6432/orderpilot",
    ],
  ])("refuses %s, and shows neither address", (_what, direct) => {
    expect(over(POOLED, direct)).toEqual({
      ok: false,
      reason: "DIRECT_URL and DATABASE_URL name two different databases.",
    });
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["no address", "orderpilot"],
    [
      "not PostgreSQL",
      "https://ep-calm-sea-1234.region.example.com/orderpilot",
    ],
    ["without a database", "postgresql://owner@db.example.com/"],
    ["without a host", "postgresql:///orderpilot"],
  ])("refuses one that is %s", (_what, url) => {
    expect(over(POOLED, url)).toEqual({
      ok: false,
      reason: "DIRECT_URL is not set to a database.",
    });
    expect(over(url, DIRECT)).toEqual({
      ok: false,
      reason: "DATABASE_URL is not set to a database.",
    });
  });

  it("takes the pooler's word away only at the end of the first name", () => {
    const named = "postgresql://site@my-pooler-db.example.com/orderpilot";
    expect(over(named, named).ok).toBe(true);
    expect(
      over(named, "postgresql://site@my-db.example.com/orderpilot").ok,
    ).toBe(false);
  });
});
