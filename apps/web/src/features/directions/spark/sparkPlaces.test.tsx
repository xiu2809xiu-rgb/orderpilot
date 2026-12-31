import { renderHook } from "@testing-library/react";
import { isValidElement } from "react";
import { matchRoutes } from "react-router";
import { beforeAll, describe, expect, it } from "vitest";
import {
  DOCUMENT_STATES,
  documentSearchSchema,
  ROLES,
  SPARK_ORDER_TABS,
  SPARK_PAGE_NAMES,
  SPARK_PAGES,
  SPARK_RECORD_NAMES,
  SPARK_RECORDS,
  SPARK_SETTINGS_SECTIONS,
  sparkPlaceNeeds,
  type DocumentSearch,
  type Permission,
  type SparkPageName,
  type SparkRecordName,
} from "@orderpilot/shared";
import { RequirePermission } from "@/app/guards";
import { SECTIONS } from "@/app/pages/settings/sections";
import { buildRoutes } from "@/app/router";
import { useUploadEntry } from "@/app/shell/demoParts";
import { queryFromUrl } from "@/components/common";
import type { MenuEntry } from "@/features/define";
import { tabsFor } from "@/features/directions/screens/order/orderTabList";
import {
  DOCUMENT_ADDRESS,
  DOCUMENT_FILTERS,
} from "@/features/documents/documentFilters";
import { allFeatures, reachableFeatures } from "@/features/registry";
import i18n from "@/i18n";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { PAGE_ADDRESSES, placeAddress, placeWords } from "./sparkPlaces";

// The shared list of places (packages/shared) held to the app's own routes and
// menu: a page whose address or permission moves in the web fails here.

beforeAll(async () => {
  await i18n.loadNamespaces([
    "directions-spark",
    "directions-orders",
    "settings",
    ...allFeatures.map((feature) => feature.namespace),
  ]);
});

// As a production build has them: no planned page.
const routes = buildRoutes(allFeatures, false);
const features = reachableFeatures(allFeatures, false);

const RECORD_ADDRESSES: Readonly<Record<SparkRecordName, string>> = {
  order: placeAddress({ place: "order", id: "SO-0001" }),
  item: placeAddress({ place: "item", id: "I-0001" }),
  customer: placeAddress({ place: "customer", id: "C-0001" }),
  vendor: placeAddress({ place: "vendor", id: "V-0001" }),
  document: placeAddress({ place: "document", id: "abc", name: "a.pdf" }),
};

/** The routes an address goes through. None of them may be the not-found page. */
function matched(address: string) {
  const matches = matchRoutes(routes, address) ?? [];
  expect(matches.length).toBeGreaterThan(0);
  expect(matches.map((match) => match.route.path)).not.toContain("*");
  return matches;
}

/** The permission the address's route asks for, read from its guard. */
function guardOf(address: string): Permission | undefined {
  for (const { route } of matched(address)) {
    const element: unknown = route.element;
    if (
      isValidElement<{ permission?: Permission }>(element) &&
      element.type === RequirePermission
    ) {
      return element.props.permission;
    }
  }
  return undefined;
}

const menuEntry = (address: string): MenuEntry | undefined =>
  features.flatMap(({ menu }) => menu).find((entry) => entry.to === address);

/** Which roles the upload page's own entry is shown to. */
function uploadRoles() {
  return ROLES.filter((role) => {
    useSessionStore.setState({ status: "active", session: sessionFor(role) });
    return renderHook(() => useUploadEntry()).result.current;
  });
}

const holders = (permission: Permission) =>
  ROLES.filter((role) => sessionFor(role).permissions.includes(permission));

/** Pages of the shell itself, which are no feature's menu entry. */
const SHELL: Partial<Record<SparkPageName, string>> = {
  home: "common:nav.home",
  upload: "common:shell.upload",
  settings: "common:nav.settings",
};

describe("the pages Spark may offer", () => {
  it.each(SPARK_PAGE_NAMES)(
    "%s has an address in the app, with the permission the shared list says",
    (name) => {
      const address = PAGE_ADDRESSES[name];
      const guard = guardOf(address);
      if (name === "upload") {
        // A demo page with no route permission: its way in is shown by role.
        const permission = SPARK_PAGES.upload;
        expect(permission).not.toBeNull();
        expect(uploadRoles()).toEqual(permission && holders(permission));
        return;
      }
      if (name === "home" || name === "settings") {
        expect(guard).toBeUndefined();
        expect(SPARK_PAGES[name]).toBeNull();
        return;
      }
      const entry = menuEntry(address);
      expect(entry, `no menu entry leads to ${address}`).toBeDefined();
      // The stricter of the two: the menu entry's own permission, else the route's.
      expect(SPARK_PAGES[name]).toBe(entry?.permission ?? guard);
      // And whoever holds it passes the route's guard too.
      const allowed = SPARK_PAGES[name];
      const past = guard === undefined ? ROLES : holders(guard);
      for (const role of allowed === null ? ROLES : holders(allowed)) {
        expect(past).toContain(role);
      }
    },
  );

  it.each(SPARK_PAGE_NAMES)("%s is named as the menu names it", (name) => {
    const label = SHELL[name] ?? menuEntry(PAGE_ADDRESSES[name])?.label;
    expect(label).toBeDefined();
    expect(i18n.t(`directions-spark:opens.page.${name}`)).toBe(
      i18n.t(label ?? ""),
    );
  });

  it.each(SPARK_SETTINGS_SECTIONS)(
    "the section %s of Settings has its address and its name, for whoever sees it there",
    (section) => {
      const place = { place: "settings", section } as const;
      expect(placeAddress(place)).toBe(`/settings?section=${section}`);
      expect(i18n.t(`directions-spark:opens.section.${section}`)).toBe(
        i18n.t(`settings:nav.sections.${section}`),
      );
      const shown = SECTIONS.find(({ id }) => id === section);
      for (const role of ROLES) {
        const session = sessionFor(role);
        expect(shown?.visible(session), role).toBe(
          sparkPlaceNeeds(place).every((one) =>
            session.permissions.includes(one),
          ),
        );
      }
    },
  );

  it.each(SPARK_RECORD_NAMES)(
    "the page of a %s is reachable with the permission the shared list says",
    (name) => {
      const guard = guardOf(RECORD_ADDRESSES[name]);
      if (name === "document") {
        expect(uploadRoles()).toEqual(holders(SPARK_RECORDS.document));
        return;
      }
      expect(guard).toBe(SPARK_RECORDS[name]);
    },
  );

  it.each(SPARK_ORDER_TABS)(
    "the order tab %s has its label on the order page",
    (tab) => {
      const key = `directions-orders:order.tabs.${tab}`;
      expect(i18n.exists(key)).toBe(true);
      expect(i18n.t(`directions-spark:opens.tab.${tab}`)).toBe(i18n.t(key));
    },
  );

  it.each(SPARK_ORDER_TABS)(
    "the order tab %s is drawn for whoever holds what the shared list says",
    (tab) => {
      const needs = sparkPlaceNeeds({ place: "order", tab });
      for (const role of holders(SPARK_RECORDS.order)) {
        const session = sessionFor(role);
        expect(tabsFor(session).includes(tab), role).toBe(
          needs.every((one) => session.permissions.includes(one)),
        );
      }
    },
  );
});

describe("a search of the documents", () => {
  const placeOf = (filters: DocumentSearch, matched = 12) =>
    ({ place: "documents", find: { filters, matched } }) as const;

  /** What the Documents page itself takes from an address, whole. */
  function readByThePage(address: string): DocumentSearch {
    const { pathname, searchParams } = new URL(address, "https://app.test");
    expect(pathname).toBe(PAGE_ADDRESSES.documents);
    const { search, filters, page, sort } = queryFromUrl(
      searchParams,
      DOCUMENT_FILTERS,
      DOCUMENT_ADDRESS,
    );
    // Nothing else is set: the first page, in the order of the page itself.
    expect([page, sort]).toEqual([1, null]);
    return { ...(search === "" ? {} : { search }), ...filters };
  }

  const ALL = {
    search: "Quillon",
    type: "PACKING_LIST",
    state: "needs_review",
    documentDateFrom: "2026-12-01",
    documentDateTo: "2026-12-31",
  } as const satisfies Required<DocumentSearch>;

  it.each<[string, DocumentSearch]>([
    ["the words", { search: ALL.search }],
    ["the type", { type: ALL.type }],
    ["the state", { state: ALL.state }],
    ["the first day", { documentDateFrom: ALL.documentDateFrom }],
    ["the last day", { documentDateTo: ALL.documentDateTo }],
    ["all of them together", ALL],
    ["nothing", {}],
    // Marks that mean something in an address.
    ["a name with marks", { search: "A&B #12 + 50% / Ü?" }],
    ["a text as long as the API takes", { search: "x".repeat(100) }],
  ])("opens as the same search on the page, by %s", (_case, filters) => {
    expect(readByThePage(placeAddress(placeOf(filters)))).toEqual(filters);
  });

  it("has every state that the page knows", () => {
    for (const state of DOCUMENT_STATES) {
      expect(readByThePage(placeAddress(placeOf({ state })))).toEqual({
        state,
      });
    }
  });

  // A filter that the contract gets later has to reach the address too.
  it("knows every filter of the contract", () => {
    expect(Object.keys(ALL).sort()).toEqual(
      Object.keys(documentSearchSchema.shape).sort(),
    );
  });

  it("is the page alone when nothing narrows it", () => {
    expect(placeAddress(placeOf({}))).toBe("/documents");
  });

  it("is called by how many there are, as the server counted them", () => {
    const words = (matched: number) =>
      placeWords(
        (...args) => i18n.t(`directions-spark:${args[0]}`, args[1] ?? {}),
        placeOf(ALL, matched),
      );
    expect(words(12)).toBe("all 12 in Documents");
    expect(words(2)).toBe("all 2 in Documents");
  });
});
