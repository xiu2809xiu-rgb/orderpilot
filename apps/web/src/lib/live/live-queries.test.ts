import type { LiveList } from "@orderpilot/shared";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import {
  getDocumentsFieldsQueryKey,
  getDocumentsFiltersQueryKey,
  getDocumentsListQueryKey,
} from "@/lib/api/generated/endpoints/documents/documents";
import { getExceptionsListQueryKey } from "@/lib/api/generated/endpoints/exceptions/exceptions";
import { getMasterDataItemQueryKey } from "@/lib/api/generated/endpoints/master-data/master-data";
import { getMatrixReadQueryKey } from "@/lib/api/generated/endpoints/governance/governance";
import { getOperationLogListQueryKey } from "@/lib/api/generated/endpoints/operation-log/operation-log";
import {
  getOrdersAttachmentsOfQueryKey,
  getOrdersListQueryKey,
  getOrdersOneQueryKey,
  getOrdersSeedQueryKey,
} from "@/lib/api/generated/endpoints/orders/orders";
import { getPictureReviewListQueryKey } from "@/lib/api/generated/endpoints/profile-pictures/profile-pictures";
import { getUsersListQueryKey } from "@/lib/api/generated/endpoints/users/users";
import { getTrackerListQueryKey } from "@/lib/api/generated/endpoints/tracker/tracker";
import {
  getWorkflowsInboxTasksQueryKey,
  getWorkflowsMyRemindersQueryKey,
  getWorkflowsMyTasksQueryKey,
  getWorkflowsOrderFlowQueryKey,
  getWorkflowsSprQueryKey,
} from "@/lib/api/generated/endpoints/workflows/workflows";
import { listCountQuery } from "@/lib/useListCount";
import {
  asksByItself,
  broughtBy,
  isAbout,
  isLive,
  looksTheSame,
  whenChanged,
  type LiveMeta,
  type WhenChanged,
} from "./live-queries";

const client = new QueryClient();

function queryFor(queryKey: readonly unknown[], meta?: LiveMeta) {
  return client.getQueryCache().build(client, { queryKey, meta });
}

describe("what a query is about, by the address it reads", () => {
  const cases: [string, readonly unknown[], LiveList[], WhenChanged][] = [
    ["the orders list", getOrdersListQueryKey(), ["orders"], "refresh"],
    [
      "a filtered list",
      getOrdersListQueryKey({ search: "SO", page: 2 }),
      ["orders"],
      "refresh",
    ],
    ["one order", getOrdersOneQueryKey("SO-1"), ["orders"], "tell"],
    [
      "the files of an order, whose states go on by themselves",
      getOrdersAttachmentsOfQueryKey("SO-1"),
      ["orders"],
      "refresh",
    ],
    [
      "an order form filled from a document",
      getOrdersSeedQueryKey("d-1"),
      ["orders"],
      "tell",
    ],
    [
      "a search of the documents",
      getDocumentsListQueryKey({ search: "PO-4500123" }),
      ["documents"],
      "refresh",
    ],
    [
      "what the filters of the documents offer",
      getDocumentsFiltersQueryKey(),
      ["documents"],
      "refresh",
    ],
    [
      "the fields of a document",
      getDocumentsFieldsQueryKey("d-1"),
      ["documents"],
      "tell",
    ],
    ["my tasks", getWorkflowsMyTasksQueryKey(), ["workflows"], "refresh"],
    [
      "my reminders",
      getWorkflowsMyRemindersQueryKey(),
      ["workflows"],
      "refresh",
    ],
    ["the tracker", getTrackerListQueryKey(), ["tracker"], "refresh"],
    [
      "the tasks of an inbox",
      getWorkflowsInboxTasksQueryKey("SUPPORT"),
      ["workflows"],
      "refresh",
    ],
    [
      "the steps of an order",
      getWorkflowsOrderFlowQueryKey("SO-1"),
      ["workflows"],
      "tell",
    ],
    [
      "an SPR somebody decides on",
      getWorkflowsSprQueryKey("SPR-1"),
      ["workflows"],
      "tell",
    ],
    [
      "an item, which is only read",
      getMasterDataItemQueryKey("I-1"),
      ["master-data"],
      "refresh",
    ],
    ["the exceptions", getExceptionsListQueryKey(), ["exceptions"], "refresh"],
    ["the users", getUsersListQueryKey(), ["users"], "refresh"],
    [
      "the permission matrix, with its switches",
      getMatrixReadQueryKey(),
      ["governance/matrix"],
      "tell",
    ],
    [
      "the pictures a reviewer decides on",
      getPictureReviewListQueryKey({
        status: "PENDING",
        page: 1,
        pageSize: 25,
      }),
      ["profile-pictures"],
      "tell",
    ],
  ];

  it.each(cases)("%s", (_what, key, lists, then) => {
    const query = queryFor(key);
    expect(isAbout(query, lists)).toBe(true);
    expect(isAbout(query, ["connectors"])).toBe(false);
    expect(isAbout(query, [])).toBe(false);
    expect(whenChanged(query)).toBe(then);
    expect(isLive(query)).toBe(true);
  });

  it("takes a name for itself, and not for the start of another", () => {
    const orders = queryFor(["/api/v1/orders-of-old"]);
    expect(isAbout(orders, ["orders"])).toBe(false);
    const governance = queryFor(["/api/v1/governance/matrix"]);
    expect(isAbout(governance, ["governance/notices"])).toBe(false);
  });

  it("knows a count in the frame by the address it was given", () => {
    const options = listCountQuery("/workflows/tasks?source=stored");
    const query = queryFor(options.queryKey, options.meta);
    expect(isAbout(query, ["workflows"])).toBe(true);
    expect(isAbout(query, ["orders"])).toBe(false);
    expect(whenChanged(query)).toBe("at once");
  });

  it("asks for a history with any change, because every change writes to it", () => {
    const query = queryFor(getOperationLogListQueryKey("Order", "SO-1"));
    expect(isAbout(query, ["availability"])).toBe(true);
    expect(isAbout(query, [])).toBe(false);
    expect(whenChanged(query)).toBe("refresh");
  });

  it("leaves alone what is not live, and what a person did", () => {
    const all: LiveList[] = ["orders", "documents", "workflows"];
    const options = queryFor(["auth", "options"]);
    expect(isAbout(options, all)).toBe(false);
    expect(isLive(options)).toBe(false);
    expect(isAbout(queryFor([{ orders: true }]), all)).toBe(false);
    // The start of the address counts, and not only its length.
    expect(isAbout(queryFor(["/api/v2/orders"]), all)).toBe(false);
    // A generated POST names its method first.
    expect(isAbout(queryFor(["POST", "/api/v1/orders"]), all)).toBe(false);
  });

  it("takes a query's own word before its address", () => {
    const query = queryFor(["/api/v1/orders/SO-2"], { whenChanged: "refresh" });
    expect(whenChanged(query)).toBe("refresh");
  });
});

describe("a count that comes with the page it leads to", () => {
  it("names it for as long as the page says so, whoever else shows the count", () => {
    const { queryKey, meta } = listCountQuery("/workflows/tasks?source=stored");
    const shown = (own?: LiveMeta) => {
      const observer = new QueryObserver(client, {
        queryKey,
        enabled: false,
        meta: { ...meta, ...own },
      });
      return observer.subscribe(() => undefined);
    };
    const closePage = shown({ broughtBy: "the page's list" });
    // The menu, which was drawn last.
    const closeMenu = shown();
    const query = queryFor(queryKey);
    expect(query.meta).toEqual(meta);
    expect(broughtBy(query)).toBe("the page's list");
    closePage();
    expect(broughtBy(query)).toBeUndefined();
    closeMenu();
  });
});

describe("a query that asks again by itself", () => {
  it("is one whose page is made to change, for as long as it asks", () => {
    const key = ["/api/v1/documents/d-7"];
    let reading = true;
    const observer = new QueryObserver(client, {
      queryKey: key,
      queryFn: () => Promise.resolve(1),
      refetchInterval: () => (reading ? 1_000 : false),
    });
    const stop = observer.subscribe(() => undefined);
    const query = queryFor(key);
    expect(asksByItself(query)).toBe(true);
    expect(whenChanged(query)).toBe("refresh");
    reading = false;
    expect(asksByItself(query)).toBe(false);
    expect(whenChanged(query)).toBe("tell");
    stop();
  });

  it("may say how often with a number", () => {
    const key = ["/api/v1/documents/d-8"];
    const observer = new QueryObserver(client, {
      queryKey: key,
      queryFn: () => Promise.resolve(1),
      refetchInterval: 30_000,
    });
    const stop = observer.subscribe(() => undefined);
    expect(asksByItself(queryFor(key))).toBe(true);
    stop();
  });
});

describe("looksTheSame", () => {
  it.each(["version", "documentVersion", "fieldVersion", "updatedAt"])(
    "does not mind %s, which only the server compares",
    (name) => {
      const seen = (value: number) => ({
        data: { fields: [{ value: "10", review: { [name]: value } }] },
      });
      expect(looksTheSame(seen(1), seen(2))).toBe(true);
    },
  );

  it.each([
    ["another value", { a: 1 }, { a: 2 }],
    ["a value of another kind", { a: 1 }, { a: "1" }],
    ["one row more", [1], [1, 2]],
    ["rows in another order", [1, 2], [2, 1]],
    ["a field that came", { a: 1 }, { a: 1, b: 2 }],
    ["a field that went", { a: 1, b: 2 }, { a: 1 }],
    ["nothing instead of something", { a: { b: 1 } }, { a: null }],
    ["a list instead of a record", { a: [] }, { a: {} }],
    ["a difference deep inside", { a: [{ b: [1] }] }, { a: [{ b: [2] }] }],
  ])("sees %s", (_what, one, other) => {
    expect(looksTheSame(one, other)).toBe(false);
  });

  it("does not mind the order in which the names of a record come", () => {
    expect(looksTheSame({ a: 1, b: null }, { b: null, a: 1 })).toBe(true);
  });
});
