import { LIVE_LIST_NAMES } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  LISTS_OF_TABLE,
  concernsPages,
  isTableName,
  listsOf,
  mayChangeRights,
  mayEndSignIns,
} from "./live-tables.js";

describe("the lists a table belongs to", () => {
  it("are together every list a page can be told of, but the tracker", () => {
    const told = new Set(Object.values(LISTS_OF_TABLE).flat());
    // The tracker still shows sample orders only. Area 3 names its tables when it reads stored ones.
    expect(LIVE_LIST_NAMES.filter((list) => !told.has(list))).toEqual([
      "tracker",
    ]);
  });

  it("are named once for a change that wrote several tables", () => {
    expect([
      ...listsOf(["SalesOrder", "SalesOrderLine", "AuditEvent", "Draft"]),
    ]).toEqual(["orders", "workflows", "master-data", "drafts"]);
    expect([...listsOf(["Draft", "SalesOrderLine", "Document"])]).toEqual([
      "drafts",
      "orders",
      "workflows",
      "master-data",
      "documents",
    ]);
  });

  it("are none for what every change writes, so no page is told twice", () => {
    expect([
      ...listsOf(["AuditEvent", "OutboxEvent", "ClickstreamEvent"]),
    ]).toEqual([]);
  });
});

describe("what a change to a table can mean", () => {
  it("is the end of a sign-in for a session or an account", () => {
    expect(mayEndSignIns(["Draft", "RefreshToken"])).toBe(true);
    expect(mayEndSignIns(["User"])).toBe(true);
    expect(mayEndSignIns(["Draft", "UserAvailability"])).toBe(false);
  });

  it("is a change of rights for the matrix alone", () => {
    expect(mayChangeRights(["AuditEvent", "RolePermission"])).toBe(true);
    expect(mayChangeRights(["RoleDataScope", "User"])).toBe(false);
  });

  it("concerns the open pages when it changes a list, a sign-in or a right", () => {
    expect(concernsPages("SalesOrder")).toBe(true);
    expect(concernsPages("RefreshToken")).toBe(true);
    expect(concernsPages("RolePermission")).toBe(true);
    expect(concernsPages("AuditEvent")).toBe(false);
  });
});

describe("a name from another process", () => {
  it("is a table only when this version has it", () => {
    expect(isTableName("SalesOrder")).toBe(true);
    expect(isTableName("salesOrder")).toBe(false);
    expect(isTableName("toString")).toBe(false);
    expect(isTableName("")).toBe(false);
  });
});
